/** 独立启动只读取进程配置与明确的部署锁。导入不监听、不读 .env；bootstrap 的调用者负责执行授权。
 * 原 body/身份/员工路由/Guard/请求作用域依序装配，退出交给唯一生命周期排空。 */
import "reflect-metadata";
import { ValidationPipe, type DynamicModule } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import type { Server } from "node:net";
import { isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CORE_CONTRACT_VERSION, CoreDeploymentLockSchema, type CoreDeploymentLock } from "@rental-os/core-contracts";
import { CoreCapabilityActivationLockSchema, type CoreCapabilityActivationLock } from "@rental-os/core-contracts/capability-activation";
import { requestIdentityMiddleware } from "@rental-os/platform-server";
import { createRentalStaffApiRouting } from "@rental-os/rental-core/staff-routing";
import { AI_STAFF_INSPECTION_HTTP_DRAFT, AI_INSPECTION_RECOGNITION_TASK_HTTP_DRAFT } from "@rental-os/shared";
import type { createRentalHttpRequestScope } from "./http-request-scope";
import { attachRentalBootstrapIngress, type RentalBootstrapIngress } from "./bootstrap-ingress";
import { createRentalHostPortableHttp } from "./openapi";
import { readCorePackageOrdinaryFile } from "@rental-os/platform-core-host/core-package-preflight";

export interface RentalBootstrapExtension {
  createIngress(application: NestExpressApplication): RentalBootstrapIngress | Promise<RentalBootstrapIngress>;
}

type RentalStartupProgress = {
  fixed: boolean;
  phase: "configuration" | "lock" | "materials" | "assembly" | "initialization" | "listen" | "receipt";
  failureReported?: true;
};

function reportRentalStartupFailure(progress: RentalStartupProgress, error: unknown): void {
  if (!progress.fixed || progress.failureReported) return;
  progress.failureReported = true;
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  const reason = progress.phase === "listen" && code === "EADDRINUSE" ? "port_in_use"
    : progress.phase === "listen" && (code === "EACCES" || code === "EADDRNOTAVAIL") ? "address_unavailable"
    : progress.phase === "initialization" && code === "core_unavailable" ? "data_unavailable" : "failed";
  // 监督器继承 stderr。只投影阶段和稳定原因，排空前先留下原失败以免关停遮住它。
  process.stderr.write(JSON.stringify({ type: "zelo-candidate-api-startup-failed", phase: progress.phase, reason }) + "\n");
}

async function runRentalStartup<T>(fixed: boolean, start: (progress: RentalStartupProgress) => Promise<T>): Promise<T> {
  const progress: RentalStartupProgress = { fixed, phase: "configuration" };
  try { return await start(progress); }
  catch (error) {
    reportRentalStartupFailure(progress, error);
    throw error;
  }
}

/** 固定开发候选由本次 API 进程报告实际监听及已读取锁，不探测可能仍在运行的旧服务。 */
function candidateListeningSignal(bytes: Buffer): ((port: number) => Promise<void>) | undefined {
  const expected = process.env.ZELO_DEV_API_LOCK_SHA256;
  if (expected === undefined) return;
  const lockSha256 = createHash("sha256").update(bytes).digest("hex"), send = process.send?.bind(process);
  if (expected !== lockSha256 || !send || !process.connected)
    throw new Error("固定候选 API 的锁摘要或启动通道不一致");
  return port => new Promise<void>((resolve, reject) => {
    send({ type: "zelo-candidate-api-listening", lockSha256, port }, error => {
      if (error) reject(new Error("固定候选 API 启动回执发送失败"));
      else resolve();
    });
  });
}

/** 固定候选只使用两个 Client 各自归档的原 Node-API 引擎，禁止进程配置替换路径或引擎模式。 */
export function requirePinnedRentalPrismaRuntime(environment: NodeJS.ProcessEnv): void {
  for (const key of ["PRISMA_QUERY_ENGINE_LIBRARY", "PRISMA_QUERY_ENGINE_BINARY"]) {
    if (environment[key] !== undefined) throw new Error(`固定候选不接受 ${key} 覆盖随包引擎`);
  }
  if (environment.PRISMA_CLIENT_ENGINE_TYPE !== undefined && environment.PRISMA_CLIENT_ENGINE_TYPE !== "library")
    throw new Error("固定候选只接受原 Prisma library 引擎模式");
}

/** 与原宿主相同的完整 origin 约束；CORS 从不代替业务权限。 */
export function rentalCorsOrigins(value = ""): Array<string | RegExp> {
  const origins: Array<string | RegExp> = [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/];
  for (const entry of value.split(",").map(part => part.trim()).filter(Boolean)) {
    const url = new URL(entry), local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password
      || url.pathname !== "/" || url.search || url.hash || url.hostname.includes("*")) {
      throw new Error("CORS_ALLOWED_ORIGINS 必须是完整 HTTPS origin，不含路径或通配符");
    }
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  return origins;
}

export function readRentalStartupConfiguration<Mode extends "enabled" | "disabled" = "disabled">(
  environment: NodeJS.ProcessEnv, aiMode: Mode = "disabled" as Mode) {
  for (const key of ["PLATFORM_DATA_SOURCE", "RENTAL_OS_DATA_SOURCE", "INFRA_DATA_SOURCE"]) {
    if (environment[key] !== undefined && environment[key]?.trim().toLowerCase() !== "mysql")
      throw new Error(`${key} 须使用 mysql，独立 Rental 宿主不回退内存模式`);
  }
  try {
    const database = new URL(environment.DATABASE_URL ?? "");
    if (database.protocol !== "mysql:" || !database.hostname || database.pathname.length < 2) throw new Error();
  } catch { throw new Error("Rental 宿主须提供明确的 MySQL DATABASE_URL"); }
  if (!environment.AUTH_TOKEN_SECRET?.trim()) throw new Error("Rental 宿主须提供 AUTH_TOKEN_SECRET");
  if (environment.RENTAL_AI_MODE !== aiMode) throw new Error(`当前独立启动须显式选择 RENTAL_AI_MODE=${aiMode}`);
  const lockPath = environment.RENTAL_DEPLOYMENT_LOCK?.trim();
  if (!lockPath || !isAbsolute(lockPath)) throw new Error("RENTAL_DEPLOYMENT_LOCK 须指定实际固定部署锁的绝对路径");
  const port = Number(environment.API_PORT ?? 3000), trustProxyHops = Number(environment.TRUST_PROXY_HOPS ?? 0);
  const host = environment.API_HOST?.trim();
  if (host && !["127.0.0.1", "::1", "0.0.0.0", "::"].includes(host)) throw new Error("API_HOST 须为明确的本机或监听地址");
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("API_PORT 须为 1-65535 的整数");
  if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) throw new Error("TRUST_PROXY_HOPS 须为非负整数");
  return { lockPath, port, host, trustProxyHops, origins: rentalCorsOrigins(environment.CORS_ALLOWED_ORIGINS), aiMode };
}

export async function bootstrapRental() {
  return bootstrapRentalComposition("disabled", async lock => {
    const { RentalAppModule } = await import("./app.module.js");
    return RentalAppModule.register({ lock, aiMode: "disabled" });
  });
}

/** 同一 HTTP/生命周期实现，选择由源码入口固定。包路径、请求和环境不能加载任意模块。 */
export async function bootstrapRentalComposition(aiMode: "enabled" | "disabled",
  register: (lock: CoreDeploymentLock) => DynamicModule | Promise<DynamicModule>,
  extension?: RentalBootstrapExtension) {
  return runRentalStartup(process.env.ZELO_DEV_API_LOCK_SHA256 !== undefined, async progress => {
    const settings = readRentalStartupConfiguration(process.env, aiMode);
    if (progress.fixed) requirePinnedRentalPrismaRuntime(process.env);
    progress.phase = "lock";
    let bytes: Buffer;
    if (progress.fixed) {
      bytes = await readCorePackageOrdinaryFile(settings.lockPath, 8 * 1024 * 1024);
    } else {
      const stat = statSync(settings.lockPath);
      if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error("Rental 部署锁须为不超过 8 MiB 的实际文件");
      bytes = readFileSync(settings.lockPath);
    }
    const signal = candidateListeningSignal(bytes);
    const lock = CoreDeploymentLockSchema.parse(JSON.parse(bytes.toString("utf8")));
    return startRentalComposition(settings, lock, register, progress, extension, signal);
  });
}

/** The explicit fresh entry owns the complete phased lock and optional original ingress.
 * Original v1 and teaching hosts keep their own parser. */
export async function bootstrapFreshRentalComposition(select: (value: unknown) => Promise<{
  base: CoreDeploymentLock; register(): DynamicModule | Promise<DynamicModule>
}>, extension?: RentalBootstrapExtension) {
  return bootstrapSelectedRentalComposition(select, extension);
}

/** 显式存量启用入口必须消费完整 v3；v1 与 fresh 的原读取器保持原限制。 */
export async function bootstrapActivatedRentalComposition(select: (value: CoreCapabilityActivationLock) => Promise<{
  base: CoreDeploymentLock; register(): DynamicModule | Promise<DynamicModule>
}>, extension?: RentalBootstrapExtension) {
  return bootstrapSelectedRentalComposition(async value => {
    const lock = CoreCapabilityActivationLockSchema.parse(value), selected = await select(lock);
    if (!isDeepStrictEqual(selected.base, lock.base)) throw new Error("存量启动选择与完整增量锁不同");
    return selected;
  }, extension, true);
}

async function bootstrapSelectedRentalComposition(select: (value: unknown) => Promise<{
  base: CoreDeploymentLock; register(): DynamicModule | Promise<DynamicModule>
}>, extension?: RentalBootstrapExtension, activated = false) {
  return runRentalStartup(activated || process.env.ZELO_DEV_API_LOCK_SHA256 !== undefined, async progress => {
    if (activated) requirePinnedRentalPrismaRuntime(process.env);
    const settings = readRentalStartupConfiguration(process.env, "enabled");
    progress.phase = "lock";
    const bytes = await readCorePackageOrdinaryFile(settings.lockPath, 8 * 1024 * 1024);
    const signal = candidateListeningSignal(bytes);
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    progress.phase = "materials";
    const selected = await select(value);
    return startRentalComposition(settings, selected.base, selected.register, progress, extension, signal);
  });
}

async function startRentalComposition(settings: ReturnType<typeof readRentalStartupConfiguration<"enabled" | "disabled">>,
  lock: CoreDeploymentLock, register: (lock: CoreDeploymentLock) => DynamicModule | Promise<DynamicModule>,
  progress: RentalStartupProgress, extension?: RentalBootstrapExtension, listeningSignal?: (port: number) => Promise<void>) {
  progress.phase = "lock";
  if (lock.platform.versions.node !== process.versions.node || lock.platform.versions.contract !== CORE_CONTRACT_VERSION)
    throw new Error(`Rental 部署锁须与当前 Node ${process.versions.node} 和 Core 合同 ${CORE_CONTRACT_VERSION} 一致`);
  progress.phase = "assembly";
  const { RENTAL_HTTP_REQUEST_SCOPE } = await import("./app.module.js");
  // 两种合法文档入口共用同一实际处理器，文档文件名不决定规范业务路径是否挂载。
  const portable = createRentalHostPortableHttp();
  // 注册全量原路由前核定各接点，失败发生在 Client 构造/连接/监听之前。
  const module = await register(lock);
  const app = await NestFactory.create<NestExpressApplication>(module, { rawBody: true,
    ...(progress.fixed ? { abortOnError: false } : {}) });
  try {
    // 选装入口先消费原始流，再进入 Nest 的 body parser、CORS 或业务中间件。
    // 它与原请求使用同一模块实例，在 app.close / 进程信号时先于 Native 和 DB 排空。
    const ingress = await extension?.createIngress(app);
    if (ingress) attachRentalBootstrapIngress(app, ingress);
    if (settings.trustProxyHops > 0) app.set("trust proxy", settings.trustProxyHops);
    app.use((request: { method: string; url: string }, _response: unknown, next: () => void) => {
      const original = portable.originalUrl(request.method, request.url);
      if (original) request.url = original;
      next();
    });
    app.use(requestIdentityMiddleware);
    app.use(createRentalStaffApiRouting({ AI_STAFF_INSPECTION_HTTP_DRAFT, AI_INSPECTION_RECOGNITION_TASK_HTTP_DRAFT }));
    const scope = app.get<ReturnType<typeof createRentalHttpRequestScope>>(RENTAL_HTTP_REQUEST_SCOPE);
    app.use(scope.middleware.use.bind(scope.middleware));
    // 已注册的公共 RequestIdInterceptor 在外层；作用域看到原处理器值，随后才包响应信封。
    app.useGlobalInterceptors(scope.interceptor);
    app.setGlobalPrefix("api");
    app.enableCors({ credentials: true, origin: settings.origins });
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    if (!ingress) app.enableShutdownHooks();
    if (progress.fixed) {
      // Nest 的 listen 原本会先执行 init；显式分开以区分原账门禁与端口失败。
      progress.phase = "initialization";
      await app.init();
    }
    progress.phase = "listen";
    if (settings.host) await app.listen(settings.port, settings.host);
    else await app.listen(settings.port);
    if (listeningSignal) {
      progress.phase = "receipt";
      const address = (app.getHttpServer() as Server).address();
      if (!address || typeof address === "string" || address.port !== settings.port
        || settings.host && address.address !== settings.host)
        throw new Error("实际监听地址或端口与固定候选启动配置不同");
      await listeningSignal(address.port);
    }
    return app;
  } catch (error) {
    reportRentalStartupFailure(progress, error);
    try { await app.close(); }
    catch (closingError) {
      if (progress.fixed) process.stderr.write(JSON.stringify({ type: "zelo-candidate-api-cleanup-failed", cleanup: "incomplete" }) + "\n");
      throw new AggregateError([error, closingError], "Rental 启动失败且资源排空未完成");
    }
    throw error;
  }
}
