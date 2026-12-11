/** UIArc 风格认证货主中心登录页：复用官方 Input / PasswordField / Button / Alert，直连原平台 client-auth 会话。 */
import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, LockKeyhole, ShieldCheck, Truck } from "lucide-react";
import { Alert } from "@/registry/components/alert/alert";
import { Badge } from "@/registry/components/badge/badge";
import { Button } from "@/registry/components/button/button";
import { Input } from "@/registry/components/input/input";
import { PasswordField } from "@/registry/components/password-field/password-field";
import type { ClientView, ClientViewState } from "@rental-os/platform-client-contracts";

export interface PortalLoginPageProps {
  view: ClientView;
  snapshot: ClientViewState;
  onBackHome: () => void;
  onOpenRegister: () => void;
  onOpenTracking: () => void;
}

const ERROR_MESSAGES: Record<string, string> = {
  unauthenticated: "账号或密码不正确，请核对后重试。",
  forbidden: "当前账号未获得货主中心访问权限，请联系所属企业管理员或平台运营。",
  not_found: "当前站点未找到对应的客户认证入口。",
  conflict: "当前会话状态发生变化，请重新提交登录。",
  validation: "请完整填写账号与密码。",
  stale: "登录请求已过期，请重试。",
  unavailable: "认证服务暂不可用，请确认后端服务已启动后重试。",
};

export function PortalLoginPage({
  view,
  snapshot,
  onBackHome,
  onOpenRegister,
  onOpenTracking,
}: PortalLoginPageProps) {
  const fields = view.runtime.session.loginFields;
  const [values, setValues] = useState<Record<string, string>>({});
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [localError, setLocalError] = useState<string | undefined>();

  const session = snapshot.session;
  const busy = snapshot.sessionBusy || session.status === "loading";
  const feedbackError =
    snapshot.feedback && snapshot.feedback.status === "error"
      ? ERROR_MESSAGES[snapshot.feedback.code] ?? "登录失败，请稍后重试。"
      : undefined;
  const errorText = localError ?? feedbackError;

  const handleSignIn = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const payload: Record<string, string> = {};
    for (const field of fields) {
      const val = (values[field.name] ?? "").trim();
      if (!val) {
        setLocalError(`请填写${field.label["zh-CN"]}`);
        return;
      }
      payload[field.name] = val;
    }
    setLocalError(undefined);
    void view.signIn(payload);
  };

  const handleChangePassword = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!currentPassword || !newPassword) {
      setLocalError("请填写当前密码与新密码。");
      return;
    }
    if (newPassword !== confirmPassword) {
      setLocalError("两次输入的新密码不一致。");
      return;
    }
    setLocalError(undefined);
    void view.changePassword({ currentPassword, newPassword });
  };

  return (
    <div className="mm-login-stage">
      <svg className="mm-login-rings" viewBox="-720 -720 1440 1440" aria-hidden="true">
        {[180, 260, 340, 420, 500, 580, 660].map((r, idx) => (
          <circle key={r} cx={0} cy={0} r={r} className={idx % 2 === 1 ? "mm-login-ring-major" : "mm-login-ring"} />
        ))}
      </svg>

      <div className="mm-login-card-wrap">
        <div className="mm-login-card">
          <div className="mm-login-brand-head">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                <span className="mm-brand-mark" aria-hidden="true">Z</span>
                <span style={{ fontWeight: 600, fontSize: 15, color: "var(--foreground)" }}>Zelo 多式联运</span>
              </div>
              <Badge tone="neutral">
                {session.status === "password_required" ? "安全改密" : "认证货主中心"}
              </Badge>
            </div>

            <h1 className="mm-login-title">
              {session.status === "password_required" ? "请先更新登录密码" : "登录多式联运货主中心"}
            </h1>
            <p className="mm-login-subtitle">
              {session.status === "password_required"
                ? "首次登录或安全策略要求更新密码后方可进入订单、签收与对账工作台。"
                : "使用您的企业或个人货主账号登录，一站办理在线下单、分段签收、往来对账与智能查运。"}
            </p>
          </div>

          {errorText && (
            <Alert tone="danger" title="无法完成认证">
              {errorText}
            </Alert>
          )}

          {session.status === "password_required" ? (
            <form className="mm-form-stack" onSubmit={handleChangePassword} aria-busy={busy}>
              <PasswordField
                label="当前密码"
                autoComplete="current-password"
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                disabled={busy}
                required
              />
              <PasswordField
                label="新密码"
                autoComplete="new-password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                disabled={busy}
                required
              />
              <PasswordField
                label="确认新密码"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                disabled={busy}
                required
              />
              <Button type="submit" variant="primary" size="md" disabled={busy} style={{ width: "100%", marginTop: 4 }}>
                <LockKeyhole size={15} />
                {busy ? "正在更新密码…" : "确认更新并进入货主中心"}
              </Button>
            </form>
          ) : (
            <form className="mm-form-stack" onSubmit={handleSignIn} aria-busy={busy}>
              {fields.map(field =>
                field.kind === "password" ? (
                  <PasswordField
                    key={field.name}
                    label={field.label["zh-CN"]}
                    name={field.name}
                    autoComplete={field.autocomplete}
                    placeholder={`请输入${field.label["zh-CN"]}`}
                    value={values[field.name] ?? ""}
                    onChange={e => setValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                    disabled={busy}
                    required
                  />
                ) : (
                  <Input
                    key={field.name}
                    label={field.label["zh-CN"]}
                    name={field.name}
                    type={field.kind}
                    autoComplete={field.autocomplete}
                    placeholder={`请输入${field.label["zh-CN"]}`}
                    value={values[field.name] ?? ""}
                    onChange={e => setValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                    disabled={busy}
                    required
                  />
                ),
              )}
              <Button type="submit" variant="primary" size="md" disabled={busy} style={{ width: "100%", marginTop: 4 }}>
                {busy ? "正在验证身份…" : "登录货主中心"}
                {!busy && <ArrowRight size={15} />}
              </Button>
            </form>
          )}

          <div className="mm-login-divider" />

          <div className="mm-login-footer-links">
            <button type="button" className="mm-text-link" onClick={onOpenRegister}>
              还没有货主账号？申请开户
            </button>
            <button type="button" className="mm-text-link" onClick={onOpenTracking}>
              <Truck size={14} /> 快速查运踪
            </button>
          </div>

          <div className="mm-login-meta-note">
            <ShieldCheck size={14} style={{ flex: "none", marginTop: 2 }} />
            <span>采用加密通道保护您的账号与业务数据，历史合同、签收与票据按签约主体严格隔离。</span>
          </div>
        </div>

        <div style={{ textAlign: "center", marginTop: 18 }}>
          <Button type="button" variant="ghost" size="sm" onClick={onBackHome}>
            <ArrowLeft size={14} /> 返回首页
          </Button>
        </div>
      </div>
    </div>
  );
}
