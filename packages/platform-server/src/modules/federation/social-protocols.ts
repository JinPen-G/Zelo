/** 四种固定社交提供方的协议适配。仅交换授权码并投影稳定身份；不保存外部token、邮箱或角色。
 * OIDC校验沿openid-client，OAuth仅访问下列固定官方端点；不接受租户自定义主机。 */
import { createPrivateKey, sign } from "node:crypto";
import { isIP } from "node:net";
import * as oidc from "openid-client";
import { FederationStableIdentitySchema, type FederationProviderDefinition, type FederationSocialProvider } from "@rental-os/core-contracts/federation";
import type { SecretBox } from "../../common/secret-box";
import type { IntegrationHttpTransport } from "../integrations/system-outbound";
import type { FederationProtocolFlow } from "./protocols";

export interface SocialConfiguration {
  protocol: FederationSocialProvider;
  clientId: string;
  issuer: string;
  teamId?: string;
  keyId?: string;
}
const endpoints = {
  google: { issuer: "https://accounts.google.com", authorization: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token", jwks: "https://www.googleapis.com/oauth2/v3/certs" },
  apple: { issuer: "https://appleid.apple.com", authorization: "https://appleid.apple.com/auth/authorize",
    token: "https://appleid.apple.com/auth/token", jwks: "https://appleid.apple.com/auth/keys" },
  github: { issuer: "https://github.com", authorization: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token", user: "https://api.github.com/user" },
  wechat: { issuer: "https://open.weixin.qq.com", authorization: "https://open.weixin.qq.com/connect/qrconnect",
    token: "https://api.weixin.qq.com/sns/oauth2/access_token", user: "https://api.weixin.qq.com/sns/userinfo" },
} as const;
export const socialCallback = (origin: string, providerId: string) => `${origin}/api/auth/federation/${providerId}/social/callback`;

export class FederationSocialProtocols {
  constructor(private readonly secrets: Pick<SecretBox, "encrypt" | "decrypt">, private readonly transport: IntegrationHttpTransport,
    private readonly origin: string) {}
  inspect(input: Extract<FederationProviderDefinition, { protocol: FederationSocialProvider }>) {
    const configuration: SocialConfiguration = { protocol: input.protocol, clientId: input.clientId,
      issuer: input.protocol === "wechat" ? `${endpoints.wechat.authorization}?appid=${encodeURIComponent(input.clientId)}` : endpoints[input.protocol].issuer };
    let credentials: Record<string, string>;
    if (input.protocol === "apple") {
      const callbackOrigin = new URL(this.origin);
      if (callbackOrigin.protocol !== "https:" || isIP(callbackOrigin.hostname.replace(/^\[|\]$/g, ""))
        || callbackOrigin.hostname === "localhost") throw new Error("apple_requires_public_https_callback");
      const key = createPrivateKey(input.privateKey);
      if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("apple_key_invalid");
      configuration.teamId = input.teamId; configuration.keyId = input.keyId;
      credentials = { privateKey: input.privateKey };
    } else credentials = { clientSecret: input.clientSecret };
    return { configuration, issuer: configuration.issuer, credentialsEncrypted: this.secrets.encrypt(credentials), signingFingerprints: [] };
  }
  private client(config: SocialConfiguration, encrypted: string) {
    if (config.protocol !== "google" && config.protocol !== "apple") throw new Error("social_oidc_provider_invalid");
    const provider = endpoints[config.protocol], credentials = this.secrets.decrypt(encrypted);
    let secret = credentials.clientSecret;
    if (config.protocol === "apple") {
      if (!config.teamId || !config.keyId) throw new Error("apple_client_invalid");
      const now = Math.floor(Date.now() / 1000);
      const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
      const payload = `${encode({ alg: "ES256", kid: config.keyId })}.${encode({ iss: config.teamId, sub: config.clientId,
        aud: provider.issuer, iat: now, exp: now + 300 })}`;
      secret = `${payload}.${sign("sha256", Buffer.from(payload), { key: createPrivateKey(credentials.privateKey), dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
    }
    const client = new oidc.Configuration({ issuer: provider.issuer, authorization_endpoint: provider.authorization,
      token_endpoint: provider.token, jwks_uri: provider.jwks, response_types_supported: ["code"],
      id_token_signing_alg_values_supported: ["RS256"], ...(config.protocol === "google" ? { code_challenge_methods_supported: ["S256"] } : {}) }, config.clientId, secret);
    client.timeout = 10;
    client[oidc.customFetch] = async (value, options) => {
      const url = new URL(String(value)), method = options?.method?.toUpperCase() ?? "GET";
      if (!(url.href === provider.token && method === "POST" || url.href === provider.jwks && method === "GET")) throw new Error("social_endpoint_denied");
      const body = options?.body;
      if (body != null && typeof body !== "string" && !(body instanceof URLSearchParams) && !(body instanceof Uint8Array)) throw new Error("social_body_invalid");
      const result = await this.transport.request({ url: url.href, method, allowedOrigins: [url.origin],
        headers: Object.fromEntries(new Headers(options?.headers).entries()),
        ...(body != null ? { body: body instanceof Uint8Array ? body : Buffer.from(String(body)) } : {}) });
      return new Response(new Uint8Array(result.bytes), { status: result.status, headers: result.headers });
    };
    oidc.enableNonRepudiationChecks(client);
    return client;
  }
  async start(config: SocialConfiguration, encrypted: string, providerId: string, flow: FederationProtocolFlow) {
    const redirect = socialCallback(this.origin, providerId), provider = endpoints[config.protocol];
    if (config.protocol === "google" || config.protocol === "apple") {
      const client = this.client(config, encrypted);
      return oidc.buildAuthorizationUrl(client, { redirect_uri: redirect, response_type: "code", state: flow.state, nonce: flow.nonce,
        ...(config.protocol === "google" ? { scope: "openid", code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier), code_challenge_method: "S256", prompt: "select_account" }
          : { response_mode: "form_post" }) }).href;
    }
    const url = new URL(provider.authorization);
    if (config.protocol === "github") {
      url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: redirect, state: flow.state,
        code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier), code_challenge_method: "S256" }).toString();
    } else {
      url.search = new URLSearchParams({ appid: config.clientId, redirect_uri: redirect, response_type: "code", scope: "snsapi_login", state: flow.state }).toString();
      url.hash = "wechat_redirect";
    }
    return url.href;
  }
  private async json(url: URL, method: "GET" | "POST", body?: URLSearchParams, headers?: Record<string, string>) {
    const result = await this.transport.request({ url: url.href, method, allowedOrigins: [url.origin],
      headers: { Accept: "application/json", "User-Agent": "Zelo", ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...headers },
      ...(body ? { body: Buffer.from(body.toString()) } : {}), maxResponseBytes: 65536 });
    if (result.status !== 200) throw new Error("social_response_rejected");
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(result.bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("social_response_invalid");
    return value as Record<string, unknown>;
  }
  async identity(config: SocialConfiguration, encrypted: string, providerId: string, flow: FederationProtocolFlow,
    input: { url?: string; form?: Record<string, string | undefined> }) {
    const expected = socialCallback(this.origin, providerId);
    let parameters: URLSearchParams;
    if (input.form) {
      if (config.protocol !== "apple" || input.url) throw new Error("social_callback_method_invalid");
      parameters = new URLSearchParams(Object.entries(input.form).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    } else {
      if (config.protocol === "apple" || !input.url || input.url.length > 16384) throw new Error("social_callback_method_invalid");
      const url = new URL(input.url);
      if (`${url.origin}${url.pathname}` !== expected || url.username || url.password || url.hash) throw new Error("social_callback_invalid");
      parameters = url.searchParams;
    }
    if (parameters.getAll("state").length !== 1 || parameters.get("state") !== flow.state || parameters.has("error")
      || parameters.getAll("code").length !== 1 || !parameters.get("code") || parameters.get("code")!.length > 4096) throw new Error("social_callback_rejected");
    let subject: string;
    if (config.protocol === "google" || config.protocol === "apple") {
      // Apple仅请求code；响应里的user/id_token不作为身份依据，以原token端点已验签ID token为准。
      const response = input.form ? new Request(expected, { method: "POST", body: parameters,
        headers: { "Content-Type": "application/x-www-form-urlencoded" } }) : new URL(input.url!);
      const result = await oidc.authorizationCodeGrant(this.client(config, encrypted), response,
        { expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true,
          ...(config.protocol === "google" ? { pkceCodeVerifier: flow.verifier } : {}) });
      const claims = result.claims();
      if (claims?.iss !== config.issuer || typeof claims.sub !== "string") throw new Error("social_subject_invalid");
      subject = claims.sub;
    } else if (config.protocol === "github") {
      const credentials = this.secrets.decrypt(encrypted);
      const token = await this.json(new URL(endpoints.github.token), "POST", new URLSearchParams({ client_id: config.clientId,
        client_secret: credentials.clientSecret, code: parameters.get("code")!, redirect_uri: expected, code_verifier: flow.verifier }));
      if (token.error || typeof token.access_token !== "string" || !token.access_token || token.access_token.length > 4096
        || String(token.token_type).toLowerCase() !== "bearer") throw new Error("social_token_invalid");
      const user = await this.json(new URL(endpoints.github.user), "GET", undefined, { Authorization: `Bearer ${token.access_token}`, "X-GitHub-Api-Version": "2022-11-28" });
      if (user.type !== "User" || !Number.isSafeInteger(user.id) || Number(user.id) <= 0) throw new Error("social_subject_invalid");
      subject = String(user.id);
    } else {
      const credentials = this.secrets.decrypt(encrypted), url = new URL(endpoints.wechat.token);
      url.search = new URLSearchParams({ appid: config.clientId, secret: credentials.clientSecret, code: parameters.get("code")!, grant_type: "authorization_code" }).toString();
      const token = await this.json(url, "GET");
      if (token.errcode || typeof token.access_token !== "string" || !token.access_token || token.access_token.length > 4096
        || typeof token.openid !== "string" || !/^[A-Za-z0-9_-]{1,255}$/.test(token.openid)
        || typeof token.scope !== "string" || !token.scope.split(",").includes("snsapi_login")) throw new Error("social_token_invalid");
      const profileUrl = new URL(endpoints.wechat.user);
      profileUrl.search = new URLSearchParams({ access_token: token.access_token, openid: token.openid, lang: "zh_CN" }).toString();
      const user = await this.json(profileUrl, "GET");
      if (user.errcode || user.openid !== token.openid) throw new Error("social_subject_invalid");
      subject = token.openid;
    }
    return FederationStableIdentitySchema.parse({ protocol: config.protocol, issuer: config.issuer, subject });
  }
}
