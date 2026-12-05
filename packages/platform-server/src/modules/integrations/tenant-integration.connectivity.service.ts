/** 公共连接测试保留原配置CAS与30秒占用。支付探针由实际宿主供给，测试结果与业务提交分别核验。 */
import { ConflictException, Inject, Injectable, Optional, ServiceUnavailableException } from "@nestjs/common";
import type {
  TenantIntegrationCapability,
  TenantIntegrationProvider,
  TenantIntegrationTestResult
} from "@rental-os/platform-contracts/tenant-integrations";
import type { SystemUserRow } from "@rental-os/platform-contracts";
import { ObjectStorageProviderService } from "./object-storage.provider.service";
import { INTEGRATION_PAYMENT_PROBE, INTEGRATION_EMAIL_PROBE, type PaymentIntegrationProbe, type EmailIntegrationProbe } from "./integration-probe";
import { TenantIntegrationRuntimeService } from "./tenant-integration.runtime.service";
import { TenantIntegrationService } from "./tenant-integration.service";

const LIVE_TEST_COOLDOWN_MS = 30_000;

function safeFailureMessage(error: unknown) {
  // 本地材料校验（证书序列号、密钥长度等）抛出的是我们自己措辞的 ServiceUnavailableException，
  // 不含第三方原始响应，可以原样展示；其余错误只保留 HTTP 状态码，避免回显第三方内容。
  if (error instanceof ServiceUnavailableException && !/\bHTTP\s+\d{3}\b/iu.test(error.message)) return error.message;
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const status = raw.match(/\bHTTP\s+\d{3}\b/iu)?.[0];
  return status
    ? `第三方平台连接测试失败（${status}），请检查配置、权限和网络。`
    : "第三方平台连接测试失败，请检查配置、权限和网络。";
}

@Injectable()
export class TenantIntegrationConnectivityService {
  constructor(
    private readonly integrations: TenantIntegrationService,
    private readonly sms: TenantIntegrationRuntimeService,
    private readonly fileStorage: ObjectStorageProviderService,
    @Optional() @Inject(INTEGRATION_PAYMENT_PROBE) private readonly payment?: PaymentIntegrationProbe,
    @Optional() @Inject(INTEGRATION_EMAIL_PROBE) private readonly email?: EmailIntegrationProbe
  ) {}

  async test(
    capability: TenantIntegrationCapability,
    provider: TenantIntegrationProvider,
    user?: SystemUserRow
  ): Promise<TenantIntegrationTestResult> {
    const config = await this.integrations.testConfig(capability, provider, user);
    const checkedAt = new Date();
    const complete = async (result: Pick<TenantIntegrationTestResult, "ok" | "mode" | "message" | "missingFields">,
      startedAt?: Date): Promise<TenantIntegrationTestResult> => {
      let recorded: boolean;
      try {
        recorded = await this.integrations.recordTestResult({
          tenantId: config.tenantId,
          configId: config.id,
          revision: config.revision,
          status: result.ok ? "passed" : "failed",
          mode: result.mode,
          checkedAt,
          startedAt,
          error: result.ok ? undefined : result.message
        });
      } catch {
        // 落账失败不是供应商失败；可能已提交，不能再写一个相反结论或重跑探针。
        throw new ServiceUnavailableException("无法确认连接检查结果，请刷新配置核对。");
      }
      return recorded
        ? { capability, provider, ...result, checkedAt: checkedAt.toISOString() }
        : { capability, provider, ok: false, mode: result.mode, checkedAt: checkedAt.toISOString(), missingFields: [],
          message: "配置或检查记录已在测试期间变更，未采用旧测试结果，请刷新配置核对。" };
    };
    if (config.missingFields.length > 0) return complete({ ok: false, mode: "configuration",
      message: `配置不完整，请补齐：${config.missingFields.join("、")}`, missingFields: config.missingFields });
    if (config.configurationError) return complete({ ok: false, mode: "configuration",
      message: config.configurationError, missingFields: [] });
    if (capability === "payment" && !this.payment) throw new ServiceUnavailableException("当前宿主未装配支付连接探针");
    if (capability === "email" && !this.email) throw new ServiceUnavailableException("当前宿主未装配邮箱连接探针");
    const claimed = await this.integrations.claimLiveTest({
      tenantId: config.tenantId,
      configId: config.id,
      revision: config.revision,
      startedAt: checkedAt,
      cooldownMs: LIVE_TEST_COOLDOWN_MS
    });
    if (!claimed) {
      throw new ConflictException("配置已变化或连接测试刚刚执行过，请刷新配置并在 30 秒后再试");
    }

    let result: Pick<TenantIntegrationTestResult, "ok" | "message">;
    try {
      const message = capability === "payment"
        ? await this.payment!.testConnection(config)
        : capability === "sms"
          ? await this.sms.testConnection(config)
          : capability === "email"
            ? await this.email!.testConnection(config)
            : await this.fileStorage.testConnection(config);
      result = { ok: true, message };
    } catch (error) {
      result = { ok: false, message: safeFailureMessage(error) };
    }
    return complete({ ...result, mode: "live", missingFields: [] }, checkedAt);
  }
}
