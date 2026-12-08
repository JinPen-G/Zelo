/** 自助开通仅消费匿名原入口。刷新只读原申请；恢复/邮箱凭证分别保管，密码不进入URL或持久存储。 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { CommerceOnboardingResult, CommercePlanVersion, StartCommerceOnboardingRequest } from "@rental-os/platform-contracts/commerce";
import { ActionButton, Alert, Button, Form, Input, PasswordStrength, SaveButton, Select } from "../../components/ui";
import { createCommerceOnboardingClient, onboardingWasNotCreated, type OnboardingRecovery } from "./client";
import { commerceAmount } from "./presentation";
import { commerceError, useCommerceText } from "./state";
import { useLocale } from "../../app/locale";
import loginStyles from "@/registry/blocks/login-centered/login-centered.module.css";
import styles from "./Commerce.module.css";

export interface CommerceOnboardingPageProps { apiBaseURL: string; brandName: string }
type ApplicationValues = Omit<StartCommerceOnboardingRequest, "operationKey" | "recoverySecret">;
type PasswordValues = { password: string; confirmation: string };
const recoveryPattern = /^[A-Za-z0-9_-]{43}$/u;
function restore(value: string | null): OnboardingRecovery | undefined {
  if (value === null) return undefined;
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || !("operationKey" in parsed) || !("recoverySecret" in parsed)
    || typeof parsed.operationKey !== "string" || !/^[A-Za-z0-9_-]{16,80}$/u.test(parsed.operationKey)
    || typeof parsed.recoverySecret !== "string" || !recoveryPattern.test(parsed.recoverySecret)) throw new Error("commerce_recovery_invalid");
  return { operationKey: parsed.operationKey, recoverySecret: parsed.recoverySecret };
}
function secret() { return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, ""); }
const sameRecovery = (left: OnboardingRecovery | undefined, right: OnboardingRecovery) =>
  left?.operationKey === right.operationKey && left.recoverySecret === right.recoverySecret;

export function CommerceOnboardingPage({ apiBaseURL, brandName }: CommerceOnboardingPageProps) {
  const text = useCommerceText(), { locale } = useLocale(), navigate = useNavigate(), location = useLocation();
  const api = useMemo(() => createCommerceOnboardingClient(apiBaseURL), [apiBaseURL]);
  const storageKey = `commerce-onboarding-v1:${apiBaseURL}`, tokenKey = `${storageKey}:email`, finishKey = `${storageKey}:finish`;
  const [application] = Form.useForm<ApplicationValues>(), [password] = Form.useForm<PasswordValues>(), [recoveryForm] = Form.useForm<OnboardingRecovery>();
  const [recovery, setRecovery] = useState<OnboardingRecovery>(), [result, setResult] = useState<CommerceOnboardingResult>();
  const [availability, setAvailability] = useState<{ enabled: boolean; plans: (CommercePlanVersion | null)[]; minPasswordLength: number }>();
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const [verifiedToken, setVerifiedToken] = useState<string>();
  const verified = !!token && verifiedToken === token;
  const [finishUncertain, setFinishUncertain] = useState(false), [blocked, setBlocked] = useState(false), [restoreOpen, setRestoreOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const mounted = useRef(true), running = useRef<Promise<unknown> | null>(null);
  const withRecovery = <T,>(work: () => T): Promise<T> => {
    if (!navigator.locks) return Promise.reject(new Error("commerce_recovery_storage_unavailable"));
    return navigator.locks.request(storageKey, work);
  };
  const accepted = (value: CommerceOnboardingResult, original: OnboardingRecovery, email = token) => withRecovery(() => {
    const current = restore(localStorage.getItem(storageKey));
    // A late result may only consume its own recovery slot. Every writer uses
    // the same browser lock, so a new tab cannot replace it between check/delete.
    if (!sameRecovery(current, original)) return;
    if (value.status === "completed") {
      localStorage.removeItem(storageKey);
      if (localStorage.getItem(finishKey) === original.operationKey) localStorage.removeItem(finishKey);
      if (email && sessionStorage.getItem(tokenKey) === email) sessionStorage.removeItem(tokenKey);
    }
    if (!mounted.current) return;
    setResult(value); setRecovery(value.status === "completed" ? undefined : current);
    if (value.status === "completed") { setToken(currentToken => currentToken === email ? "" : currentToken); password.resetFields(); }
  });
  useEffect(() => {
    mounted.current = true; const abort = new AbortController();
    try {
      const saved = restore(localStorage.getItem(storageKey)); setRecovery(saved);
      setFinishUncertain(localStorage.getItem(finishKey) !== null);
      const original = sessionStorage.getItem(tokenKey) ?? "";
      if (original && !recoveryPattern.test(original)) throw new Error("commerce_verification_invalid");
      if (original) { sessionStorage.setItem(tokenKey, original); setToken(original); }
      Promise.allSettled([api.availability(abort.signal), saved ? api.read(saved) : Promise.resolve(undefined)])
        .then(async ([current, prior]) => { if (!abort.signal.aborted) {
          if (current.status === "fulfilled") setAvailability(current.value); else setError(commerceError(current.reason, locale === "en-US"));
          if (prior.status === "fulfilled") { if (prior.value && saved) await accepted(prior.value, saved, original); } else setError(commerceError(prior.reason, locale === "en-US"));
        } })
        .catch(caught => { if (!abort.signal.aborted) setError(commerceError(caught, locale === "en-US")); })
        .finally(() => { if (!abort.signal.aborted) setReady(true); });
    } catch {
      setBlocked(true); setReady(true); setError(text("原恢复记录不可读取，不能另建申请。请联系经营者或恢复原凭证。", "The original recovery record cannot be read. Restore it or contact the operator; do not start another request."));
    }
    return () => { mounted.current = false; abort.abort(); };
  }, [api, storageKey]);
  useEffect(() => {
    const incoming = new URLSearchParams(location.hash.slice(1)).get("verify");
    if (incoming === null) return;
    try {
      if (!recoveryPattern.test(incoming)) throw new Error("commerce_verification_invalid");
      sessionStorage.setItem(tokenKey, incoming); setToken(incoming); setVerifiedToken(undefined); password.resetFields();
    } catch (caught) { setError(commerceError(caught, locale === "en-US")); }
    // A same-tab email navigation changes only the fragment. Consume it without
    // restarting the application read, submitting a command or exposing it in history.
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [location.hash, location.pathname, location.search, tokenKey, navigate, password, locale]);
  useEffect(() => { document.title = `${text("自助开通", "Self-service onboarding")} · ${brandName}`; }, [brandName, locale]);
  const run = <T,>(work: () => Promise<T>, accept?: (value: T) => void | Promise<void>): Promise<T> => {
    if (running.current) return Promise.reject(new Error("commerce_onboarding_in_progress"));
    setBusy(true); setError(undefined);
    const request = Promise.resolve().then(work).then(async value => { if (mounted.current) await accept?.(value); return value; })
      .catch(caught => { if (mounted.current) setError(commerceError(caught, locale === "en-US")); throw caught; })
      .finally(() => { running.current = null; if (mounted.current) setBusy(false); });
    running.current = request; return request;
  };
  const start = (values: ApplicationValues) => run(async () => {
    const original = { operationKey: crypto.randomUUID(), recoverySecret: secret() };
    await withRecovery(() => {
      if (restore(localStorage.getItem(storageKey))) throw new Error("commerce_original_requires_read");
      localStorage.setItem(storageKey, JSON.stringify(original)); setRecovery(original);
    });
    try { return { value: await api.start({ ...values, ...original }), original }; }
    catch (caught) {
      if (onboardingWasNotCreated(caught, original)) await withRecovery(() => {
        const saved = restore(localStorage.getItem(storageKey));
        // 不清理另一标签页后来保存的原申请或邮箱凭证；只有本次待建引用可释放。
        if (sameRecovery(saved, original)) {
          localStorage.removeItem(storageKey);
          if (mounted.current) { setRecovery(undefined); setResult(undefined); application.setFieldsValue(values); }
        }
      });
      throw caught;
    }
  }, ({ value, original }) => accepted(value, original));
  const read = () => run(async () => {
    const original = restore(localStorage.getItem(storageKey)); if (!original) throw new Error("commerce_original_missing");
    return { value: await api.read(original), original };
  }, ({ value, original }) => accepted(value, original));
  const finish = (values: PasswordValues) => run(async () => {
    if (!recovery || !token || finishUncertain) throw new Error("commerce_original_proof_required");
    const original = recovery, email = token;
    await withRecovery(() => {
      if (!sameRecovery(restore(localStorage.getItem(storageKey)), original)) throw new Error("commerce_original_requires_read");
      if (localStorage.getItem(finishKey) !== null) throw new Error("commerce_original_requires_read");
      localStorage.setItem(finishKey, original.operationKey);
    });
    try { return { value: await api.finish({ ...original, verificationToken: email, password: values.password }), original, email }; }
    catch (caught) {
      const status = (caught as { response?: { status?: number } })?.response?.status;
      // 原服务写后不确定为503。只有明确的输入/当前准入拒绝才允许改正；旧状态未完成不证明可重发。
      if ([400, 401, 403, 409, 422].includes(status ?? 0)) await withRecovery(() => {
        if (sameRecovery(restore(localStorage.getItem(storageKey)), original)
          && localStorage.getItem(finishKey) === original.operationKey) localStorage.removeItem(finishKey);
      });
      else if (mounted.current) setFinishUncertain(true);
      throw caught;
    }
    finally { if (mounted.current) password.resetFields(); }
  }, ({ value, original, email }) => accepted(value, original, email));
  const plans = availability?.plans.filter((plan): plan is CommercePlanVersion => !!plan && plan.policy.trialDays > 0 && !plan.retiredAt) ?? [];
  return <main className={`${loginStyles.screen} ${loginStyles.fullScreen}`}>
    <header className={loginStyles.bar}><span className={loginStyles.mark}>{brandName}</span><Button onClick={() => navigate("/login")}>{text("登录已有账号", "Sign in")}</Button></header>
    <div className={loginStyles.stage}><section className={loginStyles.card}><div className={`${loginStyles.step} ${styles.stack}`}>
      <div className={loginStyles.heading}><h1>{result?.status === "completed" ? text("开通已完成", "Onboarding complete") : text("开通你的工作空间", "Start your tenant")}</h1>
        <p>{text("验证邮箱后设置账号；中断后继续原申请。", "Verify your email, then set up your account. Resume the original request after an interruption.")}</p></div>
      {error && <Alert type="warning" title={error} />}
      {!ready && <p role="status">{text("正在读取开通状态…", "Reading onboarding state…")}</p>}
      {result?.status === "completed" ? <>
        <p>{text("请使用邮箱和刚设置的密码登录。此页面不会自动签发会话。", "Sign in with your email and chosen password. This page does not automatically create a session.")}</p>
        <Button type="primary" onClick={() => navigate(`/login/${encodeURIComponent(result.tenantCode!)}`)}>{text("前往租户登录", "Go to tenant sign-in")}</Button>
      </> : <>
        {recovery && <>
          <p className={styles.note}>{text("已保留原申请。请勿清除本浏览器站点数据；恢复凭证不可分享给他人。", "The original request is retained. Keep this browser's site data; do not share its recovery credential.")}</p>
          <Button disabled={busy} aria-expanded={backupOpen} aria-controls="commerce-recovery-backup" onClick={() => setBackupOpen(value => !value)}>
            {backupOpen ? text("收起恢复凭证", "Hide recovery credential") : text("查看并保管恢复凭证", "View and keep recovery credential")}
          </Button>
          {backupOpen && <div id="commerce-recovery-backup" className={styles.stack}>
            <label>{text("原操作键", "Original operation key")}<Input value={recovery.operationKey} readOnly autoComplete="off" /></label>
            <label>{text("原恢复凭证", "Original recovery credential")}<Input.Password value={recovery.recoverySecret} readOnly autoComplete="off" /></label>
            <p className={styles.note}>{text("请保存在你控制的安全位置。恢复仍须原邮箱验证，不会跳过验证或登录。", "Keep it in a secure place you control. Recovery still requires the original email verification; it does not bypass verification or sign-in.")}</p>
          </div>}
          {result && <p>{result.status === "expired" ? text("原申请已到期，请联系经营者核对。", "The original request expired. Contact the operator.")
            : verified || result.status === "verified" ? text("邮箱已验证，可完成原申请。", "Email verified. Complete the original request.")
            : result.delivery === "unknown" ? text("邮件投递结果待核，请查收原邮件，不自动重发。", "Mail delivery is unconfirmed. Check for the original message; it will not be resent automatically.")
            : result.delivery === "failed" ? text("邮件明确失败，请联系经营者处理原申请。", "Mail failed. Contact the operator about this request.")
            : text("请查收验证邮件并回到本浏览器继续。", "Check your verification email and continue in this browser.")}</p>}
          <ActionButton variant="secondary" label={text("读取原开通结果", "Read original onboarding result")} disabled={busy} onAction={read} />
          {result?.delivery === "queued" && result.status !== "expired" && <ActionButton variant="secondary" label={text("发送尚未派发的原邮件", "Send the undispatched original mail")} disabled={busy}
            onAction={() => { const original = recovery; return run(() => api.dispatch(original), value => accepted(value, original)); }} />}
        </>}
        {token && !verified && result?.status !== "expired" && <ActionButton label={text("验证原邮件", "Verify original email")} disabled={busy}
          onAction={() => { const originalEmail = token; return run(() => api.verify(originalEmail), () => { setVerifiedToken(originalEmail); }); }} />}
        {token && !recovery && <p>{text("已打开原邮件。请回到提交申请的浏览器，或输入原恢复凭证。", "This is the original email link. Return to the browser used to apply, or restore the original recovery credential.")}</p>}
        {recovery && token && (verified || result?.status === "verified") && result?.status !== "expired" && availability && <Form form={password} layout="vertical"
          disabled={busy || finishUncertain} onFinish={values => { void finish(values).catch(() => undefined); }}>
          <Form.Item name="password" rules={[{ required: true, min: availability.minPasswordLength, max: 128 },
            { validator: (_, value: string) => value && /[A-Za-z]/u.test(value) && /\d/u.test(value) && /[^A-Za-z0-9]/u.test(value)
              ? Promise.resolve() : Promise.reject(new Error(text("须包含字母、数字和特殊字符", "Include a letter, number and symbol"))) }]}>
          <PasswordStrength label={text("设置密码", "Set password")} autoComplete="new-password" aria-required maxLength={128} rules={[
            { id: "length", label: text(`至少${availability.minPasswordLength}个字符`, `At least ${availability.minPasswordLength} characters`), test: value => value.length >= availability.minPasswordLength },
            { id: "letter", label: text("字母", "Letter"), test: value => /[A-Za-z]/u.test(value) },
            { id: "number", label: text("数字", "Number"), test: value => /\d/u.test(value) },
            { id: "symbol", label: text("特殊字符", "Symbol"), test: value => /[^A-Za-z0-9]/u.test(value) }
          ]} /></Form.Item>
          <Form.Item name="confirmation" label={text("确认密码", "Confirm password")} dependencies={["password"]} rules={[{ required: true },
            { validator: (_, value) => value === password.getFieldValue("password") ? Promise.resolve() : Promise.reject(new Error(text("两次输入不一致", "Passwords do not match"))) }]}><Input.Password autoComplete="new-password" /></Form.Item>
          <SaveButton form={password} label={text("完成原开通申请", "Complete original onboarding")} pending={busy} disabled={finishUncertain} onSave={finish} />
        </Form>}
        {ready && !recovery && !token && !blocked && (availability?.enabled && plans.length ? <Form form={application} layout="vertical" disabled={busy}
          onFinish={values => { void start(values).catch(() => undefined); }}>
          <Form.Item name="planVersionId" label={text("试用套餐版本", "Trial plan version")} rules={[{ required: true }]}><Select options={plans.map(plan => ({ value: plan.id,
            label: `${plan.name} v${plan.version} · ${plan.policy.trialDays}${text("天试用", "-day trial")} · ${commerceAmount(plan.policy.price)}/${text("月", "month")}` }))} /></Form.Item>
          <Form.Item name="email" label={text("邮箱", "Email")} rules={[{ required: true, type: "email", max: 191 }]}><Input autoComplete="email" /></Form.Item>
          <Form.Item name="tenantName" label={text("租户名称", "Tenant name")} rules={[{ required: true, whitespace: true, max: 120 }]}><Input autoComplete="organization" /></Form.Item>
          <Form.Item name="tenantCode" label={text("租户编码", "Tenant code")} rules={[{ required: true, pattern: /^[a-z][a-z0-9-]{2,31}$/u },
            { validator: (_, value: string) => value === "platform" ? Promise.reject(new Error(text("此编码为平台保留，请使用其他编码", "This code is reserved. Choose another code."))) : Promise.resolve() }]}><Input autoComplete="off" /></Form.Item>
          <Form.Item name="displayName" label={text("管理员姓名", "Administrator name")} rules={[{ required: true, whitespace: true, max: 100 }]}><Input autoComplete="name" /></Form.Item>
          <p className={styles.note}>{text("试用到期不自动扣款，也不自动宽限。完成后可明确选择付费办理。", "Trials do not charge automatically or add a grace period. Choose a paid plan explicitly afterwards.")}</p>
          <SaveButton form={application} label={text("创建申请并发送验证邮件", "Apply and send verification mail")} pending={busy} onSave={start} />
        </Form> : <Alert type="info" title={text("当前未开放自助试用，请联系经营者办理。", "Self-service trials are unavailable. Contact the operator.")} />)}
        {!recovery && <><Button disabled={busy} onClick={() => setRestoreOpen(value => !value)}>{text("恢复已有申请", "Restore existing request")}</Button>
          {restoreOpen && <Form form={recoveryForm} layout="vertical" disabled={busy}>
            <Form.Item name="operationKey" label={text("原操作键", "Original operation key")} rules={[{ required: true, pattern: /^[A-Za-z0-9_-]{16,80}$/u }]}><Input autoComplete="off" /></Form.Item>
            <Form.Item name="recoverySecret" label={text("原恢复凭证", "Original recovery credential")} rules={[{ required: true, pattern: recoveryPattern }]}><Input.Password autoComplete="off" /></Form.Item>
            <SaveButton form={recoveryForm} label={text("读取并恢复原申请", "Read and restore original request")} onSave={value => run(async () => {
              const prior = await api.read(value);
              await withRecovery(() => {
                const current = restore(localStorage.getItem(storageKey));
                if (current && !sameRecovery(current, value)) throw new Error("commerce_original_requires_read");
                localStorage.setItem(storageKey, JSON.stringify(value));
              });
              return { value, prior };
            }, async ({ value, prior }) => { setRecovery(value); setBlocked(false); setRestoreOpen(false); recoveryForm.resetFields(); await accepted(prior, value); })} />
          </Form>}
        </>}
      </>}
    </div></section></div>
  </main>;
}
