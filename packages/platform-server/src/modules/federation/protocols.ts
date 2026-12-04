/** 成熟协议库适配：OIDC仅Authorization Code+S256，SAML仅SP发起+持久NameID。
 * URL、原文和IdP密钥不写日志；库完成密码协议核验，平台只投影稳定标识，不读取邮箱/角色授予。 */
import { createHash, createPrivateKey, X509Certificate } from "node:crypto";
import * as oidc from "openid-client";
import { SAML, ValidateInResponseTo } from "@node-saml/node-saml";
import { FederationStableIdentitySchema, isFederationSocialProvider, type FederationProtocol,
  type FederationStableIdentity, type FederationProviderDefinition } from "@rental-os/core-contracts/federation";
import { IntegrationHttpTransport } from "../integrations/system-outbound";
import { FederationSamlCache } from "./saml-cache";
import { FEDERATION_POLICY, jsonValue, type FederationDatabase, type StoredFederationVersion } from "./store";
import type { SecretBox } from "../../common/secret-box";
import { FederationSocialProtocols, socialCallback, type SocialConfiguration } from "./social-protocols";

export interface OidcConfiguration { protocol: "oidc"; issuer: string; clientId: string; server: oidc.ServerMetadata }
export interface SamlConfiguration {
  protocol: "saml"; entityId: string; entryPoint: string; metadataSource: string; metadataHash: string;
  idpCertificates: string[]; spCertificate: string; previousCertificateUntil: string | null;
}
export type FederationConfiguration = OidcConfiguration | SamlConfiguration | SocialConfiguration;
export interface FederationProtocolFlow { state: string; nonce: string; verifier: string }
export class FederationProtocolError extends Error {
  constructor(readonly code: "configuration_invalid" | "protocol_rejected" | "unstable_subject") { super(`federation_${code}`); }
}
function certificate(pem: string, expires: Date) {
  const cert = new X509Certificate(pem), now = Date.now();
  if (Date.parse(cert.validFrom) > now || Date.parse(cert.validTo) < expires.getTime()
    || cert.publicKey.asymmetricKeyType !== "rsa" || (cert.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
    throw new FederationProtocolError("configuration_invalid");
  return cert;
}

export class FederationProtocols {
  readonly origin: string;
  constructor(private readonly database: FederationDatabase, private readonly secrets: Pick<SecretBox, "encrypt" | "decrypt">,
    private readonly transport: IntegrationHttpTransport, publicOrigin: string, localBrowserOrigin?: string) {
    const local = localBrowserOrigin === publicOrigin ? new URL(publicOrigin) : undefined;
    if (localBrowserOrigin !== undefined && (!local || local.protocol !== "http:"
      || !["localhost", "127.0.0.1", "[::1]"].includes(local.hostname) || local.username || local.password
      || local.origin !== localBrowserOrigin)) throw new FederationProtocolError("configuration_invalid");
    const url = local ?? transport.parse(publicOrigin);
    if (url.origin !== publicOrigin) throw new FederationProtocolError("configuration_invalid");
    this.origin = publicOrigin;
  }
  callback(providerId: string, protocol: FederationProtocol) { return isFederationSocialProvider(protocol)
    ? socialCallback(this.origin, providerId) : `${this.origin}/api/auth/federation/${providerId}/${protocol}/callback`; }
  private social() { return new FederationSocialProtocols(this.secrets, this.transport, this.origin); }
  entityId(providerId: string) { return `${this.origin}/api/auth/federation/${providerId}/saml/metadata`; }
  private fetcher(issuer: string): oidc.CustomFetch {
    const allowedOrigins = [new URL(issuer).origin];
    return async (url, options) => {
      const target = String(url), method = options?.method?.toUpperCase() ?? "GET";
      if (method !== "GET" && method !== "POST") throw new FederationProtocolError("configuration_invalid");
      const headers = Object.fromEntries(new Headers(options?.headers).entries());
      let body: Buffer | undefined;
      if (options?.body != null) {
        if (typeof options.body === "string" || options.body instanceof URLSearchParams) body = Buffer.from(String(options.body));
        else if (options.body instanceof Uint8Array) body = Buffer.from(options.body);
        else throw new FederationProtocolError("configuration_invalid");
      }
      const result = await this.transport.request({ url: target, method, headers, body, allowedOrigins, maxResponseBytes: 262144 });
      return new Response(new Uint8Array(result.bytes), { status: result.status, headers: result.headers });
    };
  }
  private oidc(configuration: OidcConfiguration, secret: string) {
    const client = new oidc.Configuration(configuration.server, configuration.clientId, secret);
    client[oidc.customFetch] = this.fetcher(configuration.issuer);
    client.timeout = 10;
    if (this.transport.parse(configuration.issuer).protocol === "http:") oidc.allowInsecureRequests(client);
    oidc.enableNonRepudiationChecks(client);
    return client;
  }
  async inspect(input: FederationProviderDefinition): Promise<{ configuration: FederationConfiguration; credentialsEncrypted: string;
    issuer: string; signingFingerprints: string[] }> {
    try {
      const expires = new Date(input.metadataExpiresAt);
      if (!Number.isFinite(expires.getTime()) || expires.getTime() <= Date.now()
        || expires.getTime() > Date.now() + (isFederationSocialProvider(input.protocol)
          ? FEDERATION_POLICY.socialConfigurationDays : FEDERATION_POLICY.metadataDays) * 86400000) throw new Error();
      if (input.protocol === "google" || input.protocol === "apple" || input.protocol === "github" || input.protocol === "wechat")
        return this.social().inspect(input);
      if (input.protocol === "oidc") {
        const issuer = await this.transport.validate(input.issuer);
        if (issuer.search || issuer.hash || issuer.href !== input.issuer) throw new Error();
        const client = await oidc.discovery(issuer, input.clientId, input.clientSecret, undefined, {
          [oidc.customFetch]: this.fetcher(input.issuer), timeout: 10,
          execute: [oidc.enableNonRepudiationChecks, ...(issuer.protocol === "http:" ? [oidc.allowInsecureRequests] : [])]
        });
        const server = client.serverMetadata();
        if (server.issuer !== input.issuer || !server.authorization_endpoint || !server.token_endpoint || !server.jwks_uri) throw new Error();
        for (const value of [server.authorization_endpoint, server.token_endpoint, server.jwks_uri])
          await this.transport.validate(value, [issuer.origin]);
        const configuration: OidcConfiguration = { protocol: "oidc", issuer: input.issuer, clientId: input.clientId,
          server: { issuer: server.issuer, authorization_endpoint: server.authorization_endpoint, token_endpoint: server.token_endpoint,
            jwks_uri: server.jwks_uri, response_types_supported: ["code"], id_token_signing_alg_values_supported: ["RS256", "PS256", "ES256"],
            code_challenge_methods_supported: ["S256"] } };
        return { configuration, issuer: input.issuer, credentialsEncrypted: this.secrets.encrypt({ clientSecret: input.clientSecret }), signingFingerprints: [] };
      }
      const entry = await this.transport.validate(input.entryPoint), source = await this.transport.validate(input.metadataSource, [entry.origin]);
      if (entry.search || source.search) throw new Error();
      const response = await this.transport.request({ url: source.href, method: "GET", allowedOrigins: [entry.origin], maxResponseBytes: 131072 });
      if (response.status !== 200) throw new Error();
      // 原文摘要固定元数据来源；端点、实体与证书由下方成熟XML解析器核同后方可启用。
      const certificates = input.idpCertificates.map((pem, index) => certificate(pem,
        index === 0 || !input.previousCertificateUntil ? expires : new Date(input.previousCertificateUntil)));
      if (certificates.length === 2 && (!input.previousCertificateUntil || Date.parse(input.previousCertificateUntil) <= Date.now()
        || Date.parse(input.previousCertificateUntil) > Date.now() + 86400000)) throw new Error();
      const sp = certificate(input.spCertificate, expires), key = createPrivateKey(input.spPrivateKey);
      if (!sp.checkPrivateKey(key)) throw new Error();
      const configuration: SamlConfiguration = { protocol: "saml", entityId: input.entityId, entryPoint: entry.href,
        metadataSource: source.href, metadataHash: createHash("sha256").update(response.bytes).digest("hex"),
        idpCertificates: certificates.map(cert => cert.toString()), spCertificate: sp.toString(),
        previousCertificateUntil: input.previousCertificateUntil };
      // 校验正式元数据采用node-saml依赖的已许可xml2js，不自研XML或XML签名。
      await this.assertSamlMetadata(response.bytes, configuration, expires);
      return { configuration, issuer: input.entityId, credentialsEncrypted: this.secrets.encrypt({ privateKey: input.spPrivateKey }),
        signingFingerprints: certificates.map(cert => cert.fingerprint256) };
    } catch { throw new FederationProtocolError("configuration_invalid"); }
  }
  private async assertSamlMetadata(bytes: Buffer, configuration: SamlConfiguration, expires: Date) {
    // Metadata parser is supplied by the same mature package closure, with bounded text and no DTD/entity declarations.
    const { parseStringPromise } = await import("xml2js");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/iu.test(text)) throw new Error();
    const xml = await parseStringPromise(text, { explicitArray: true, xmlns: true, strict: true });
    const root = Object.values(xml)[0] as any;
    if (!root || root.$ns?.local !== "EntityDescriptor" || root.$ns?.uri !== "urn:oasis:names:tc:SAML:2.0:metadata"
      || root.$?.entityID?.value !== configuration.entityId) throw new Error();
    const validUntil = root.$?.validUntil?.value;
    if (validUntil && (!Number.isFinite(Date.parse(validUntil)) || Date.parse(validUntil) < expires.getTime())) throw new Error();
    const children = (value: any, local: string, uri: string) => Object.values(value).flatMap(child => Array.isArray(child)
      ? child.filter(row => row && typeof row === "object" && (row as any).$ns?.local === local && (row as any).$ns?.uri === uri) : []) as any[];
    const md = "urn:oasis:names:tc:SAML:2.0:metadata", ds = "http://www.w3.org/2000/09/xmldsig#";
    const descriptors = children(root, "IDPSSODescriptor", md);
    if (descriptors.length !== 1) throw new Error();
    const descriptor = descriptors[0], endpoints = children(descriptor, "SingleSignOnService", md);
    if (!endpoints.some(row => row.$?.Binding?.value === "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
      && row.$?.Location?.value === configuration.entryPoint)) throw new Error();
    const fingerprints: string[] = [];
    for (const key of children(descriptor, "KeyDescriptor", md)) {
      if (key.$?.use?.value && key.$.use.value !== "signing") continue;
      for (const info of children(key, "KeyInfo", ds)) for (const data of children(info, "X509Data", ds))
        for (const cert of children(data, "X509Certificate", ds)) {
          const value = String(cert._ ?? "").replace(/\s/gu, "");
          fingerprints.push(new X509Certificate(Buffer.from(value, "base64")).fingerprint256);
        }
    }
    if (configuration.idpCertificates.some(pem => !fingerprints.includes(new X509Certificate(pem).fingerprint256))) throw new Error();
  }
  private saml(version: StoredFederationVersion, flowState = "metadata") {
    const config = jsonValue<SamlConfiguration>(version.configuration), credentials = this.secrets.decrypt(version.credentialsEncrypted);
    const certs = config.idpCertificates.filter((_cert, index) => index === 0
      || config.previousCertificateUntil && Date.parse(config.previousCertificateUntil) > Date.now());
    certs.forEach(cert => certificate(cert, new Date()));
    return new SAML({ callbackUrl: this.callback(version.providerId, "saml"), issuer: this.entityId(version.providerId),
      idpIssuer: config.entityId, entryPoint: config.entryPoint, idpCert: certs,
      privateKey: credentials.privateKey, publicCert: config.spCertificate,
      signatureAlgorithm: "sha256", digestAlgorithm: "sha256", acceptedClockSkewMs: 30000,
      validateInResponseTo: ValidateInResponseTo.always, requestIdExpirationPeriodMs: FEDERATION_POLICY.flowSeconds * 1000,
      rejectReplayedAssertions: true, wantAssertionsSigned: true, wantAuthnResponseSigned: true,
      maxAssertionAgeMs: FEDERATION_POLICY.flowSeconds * 1000,
      identifierFormat: "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent", allowCreate: true,
      audience: this.entityId(version.providerId), disableRequestedAuthnContext: true,
      cacheProvider: new FederationSamlCache(this.database, version.tenantId, version.providerId, version.version, flowState) });
  }
  async start(version: StoredFederationVersion, flow: FederationProtocolFlow): Promise<string> {
    const config = jsonValue<FederationConfiguration>(version.configuration);
    if (config.protocol === "saml") return this.saml(version, flow.state).getAuthorizeUrlAsync(flow.state, {});
    if (config.protocol !== "oidc") return this.social().start(config, version.credentialsEncrypted, version.providerId, flow);
    const client = this.oidc(config, this.secrets.decrypt(version.credentialsEncrypted).clientSecret);
    return oidc.buildAuthorizationUrl(client, { redirect_uri: this.callback(version.providerId, "oidc"), scope: "openid",
      response_type: "code", state: flow.state, nonce: flow.nonce, code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
      code_challenge_method: "S256", max_age: "0", prompt: "login" }).href;
  }
  async callbackIdentity(version: StoredFederationVersion, flow: FederationProtocolFlow,
    input: { url?: string; samlResponse?: string; form?: Record<string, string | undefined> }): Promise<FederationStableIdentity> {
    try {
      const config = jsonValue<FederationConfiguration>(version.configuration);
      if (config.protocol !== "oidc" && config.protocol !== "saml")
        return await this.social().identity(config, version.credentialsEncrypted, version.providerId, flow, input);
      if (config.protocol === "oidc") {
        if (!input.url || input.url.length > 16384) throw new Error();
        const current = new URL(input.url), callback = new URL(this.callback(version.providerId, "oidc"));
        if (current.origin !== callback.origin || current.pathname !== callback.pathname || current.hash || current.username || current.password) throw new Error();
        const result = await oidc.authorizationCodeGrant(this.oidc(config, this.secrets.decrypt(version.credentialsEncrypted).clientSecret), current,
          { expectedState: flow.state, expectedNonce: flow.nonce, pkceCodeVerifier: flow.verifier, idTokenExpected: true, maxAge: 60 });
        const claims = result.claims();
        return FederationStableIdentitySchema.parse({ protocol: "oidc", issuer: claims?.iss, subject: claims?.sub });
      }
      if (!input.samlResponse || input.samlResponse.length > 262144 || !/^[A-Za-z0-9+/=\r\n]+$/u.test(input.samlResponse)) throw new Error();
      const result = await this.saml(version, flow.state).validatePostResponseAsync({ SAMLResponse: input.samlResponse });
      if (result.loggedOut || !result.profile || result.profile.issuer !== config.entityId) throw new Error();
      return FederationStableIdentitySchema.parse({ protocol: "saml", issuer: result.profile.issuer, nameId: result.profile.nameID,
        format: result.profile.nameIDFormat, nameQualifier: result.profile.nameQualifier ?? null, spNameQualifier: result.profile.spNameQualifier ?? null });
    } catch { throw new FederationProtocolError("protocol_rejected"); }
  }
  metadata(version: StoredFederationVersion): string { return this.saml(version).generateServiceProviderMetadata(null); }
}
