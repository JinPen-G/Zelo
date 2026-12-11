/** 货主开户申请页：采用 UIArc RadioCards + Stepper + Alert 双栏布局，预留后端开户申请提交契约。 */
import { useState, type FormEvent } from "react";
import { ArrowRight, Building2, CheckCircle2, ShieldCheck, User, UserPlus } from "lucide-react";
import { Alert } from "@/registry/components/alert/alert";
import { Badge } from "@/registry/components/badge/badge";
import { PortalBreadcrumb as Breadcrumb } from "./breadcrumb";
import { Button } from "@/registry/components/button/button";
import { Input } from "@/registry/components/input/input";
import { RadioCards, type RadioCardOption } from "@/registry/components/radio-cards/radio-cards";
import { Stepper, type StepperStep } from "@/registry/components/stepper/stepper";
import {
  ShipperAccountApplicationSchema,
  submitShipperAccountApplication,
  type ShipperApplicationResult,
} from "./reserved-api";

export interface PortalRegisterPageProps {
  onBackHome?: () => void;
  onEnterLogin: () => void;
}

const APPLICANT_TYPES: RadioCardOption[] = [
  {
    value: "enterprise",
    label: "企业货主",
    description: "适用于企业级发运、对公结算与专票开具",
    icon: <Building2 size={16} />,
  },
  {
    value: "individual",
    label: "个人货主",
    description: "适用于个人或个体货主托运与在线查运",
    icon: <User size={16} />,
  },
];

const ONBOARDING_STEPS: StepperStep[] = [
  { id: "submit", label: "提交主体资料", description: "填写主体名称、联系人及常发线路说明" },
  { id: "review", label: "运营核验资料", description: "审核主体资质并绑定对应客户档案" },
  { id: "ready", label: "开通货主中心", description: "通知登录账号，即刻办理下单、签收与对账" },
];

export function PortalRegisterPage({ onBackHome, onEnterLogin }: PortalRegisterPageProps) {
  const [applicantType, setApplicantType] = useState<"enterprise" | "individual">("enterprise");
  const [entityName, setEntityName] = useState("");
  const [registrationCode, setRegistrationCode] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [businessSummary, setBusinessSummary] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ShipperApplicationResult | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = ShipperAccountApplicationSchema.safeParse({
      applicantType,
      entityName,
      registrationCode: applicantType === "enterprise" ? registrationCode : undefined,
      contactName,
      phone,
      email,
      businessSummary,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "请完整填写开户申请信息");
      return;
    }
    setError(undefined);
    setSubmitting(true);
    try {
      const res = await submitShipperAccountApplication(parsed.data);
      setResult(res);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <section className="mm-page-banner">
        <div className="mm-container">
          {onBackHome && (
            <div className="mm-breadcrumb-row">
              <Breadcrumb
                ariaLabel="当前位置"
                items={[
                  { label: "首页", onClick: onBackHome },
                  { label: "申请货主开户" },
                ]}
              />
            </div>
          )}
          <Badge tone="neutral">货主开户申请</Badge>
          <h1>申请开通多式联运货主中心账号</h1>
          <p>
            填写主体与联系资料后，运营团队将在 1 个工作日内完成审核并为您开通账号。开通后即可一站办理在线下单、班期预订、分段签收与对账开票。
          </p>
        </div>
      </section>

      <section className="mm-section">
        <div className="mm-container">
          <div className="mm-split-main-aside">
            <div className="mm-surface-card">
              {result?.status === "submitted" ? (
                <div style={{ display: "grid", gap: 14, textAlign: "center", padding: "20px 0" }}>
                  <div style={{ display: "inline-flex", justifyContent: "center", color: "var(--success)" }}>
                    <CheckCircle2 size={38} />
                  </div>
                  <h2 style={{ margin: 0, fontSize: 20 }}>货主开户申请已提交</h2>
                  <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                    申请编号：{result.applicationNo}。审核通过后将通过您预留的联系方式通知开通结果。
                  </p>
                  <div style={{ display: "flex", justifyContent: "center", gap: 12, marginTop: 8 }}>
                    <Button type="button" variant="primary" onClick={onEnterLogin}>
                      前往货主中心登录 <ArrowRight size={14} />
                    </Button>
                  </div>
                </div>
              ) : (
                <form className="mm-form-stack" onSubmit={handleSubmit}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: "var(--foreground)" }}>选择申请主体类型</div>
                    <RadioCards
                      layout="grid"
                      minColumnWidth={200}
                      options={APPLICANT_TYPES}
                      value={applicantType}
                      onValueChange={val => setApplicantType(val === "individual" ? "individual" : "enterprise")}
                      aria-label="申请主体类型"
                    />
                  </div>

                <Input
                  label={applicantType === "enterprise" ? "企业法定名称" : "个人姓名"}
                  placeholder={applicantType === "enterprise" ? "请输入营业执照上的企业全称" : "请输入真实姓名"}
                  value={entityName}
                  onChange={event => setEntityName(event.target.value)}
                />

                {applicantType === "enterprise" && (
                  <Input
                    label="统一社会信用代码（选填，审核时核验）"
                    placeholder="18 位统一社会信用代码"
                    value={registrationCode}
                    onChange={event => setRegistrationCode(event.target.value)}
                  />
                )}

                <div className="mm-grid-2">
                  <Input
                    label="业务联系人"
                    placeholder="联系人姓名"
                    value={contactName}
                    onChange={event => setContactName(event.target.value)}
                  />
                  <Input
                    label="联系电话"
                    placeholder="用于接收审核通知"
                    value={phone}
                    onChange={event => setPhone(event.target.value)}
                  />
                </div>

                <Input
                  label="业务联系邮箱（选填）"
                  type="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                />

                <Input
                  label="拟办运输与联运业务说明"
                  placeholder="例如：主要起讫地、常见货类（集装箱/大宗/冷链）及月度发运频次"
                  value={businessSummary}
                  onChange={event => setBusinessSummary(event.target.value)}
                />

                  {error && (
                    <Alert tone="danger" title="请完善申请信息">
                      {error}
                    </Alert>
                  )}

                  {result?.status === "endpoint_reserved" && (
                    <Alert tone="info" title="在线申请通道即将开放">
                      当前自助提交通道正在接入中。若您已获得企业账号，可直接登录货主中心；如需加急开通请联系所属业务对接人。
                    </Alert>
                  )}
                  {result?.status === "error" && (
                    <Alert tone="danger" title="提交未能完成">
                      {result.message}
                    </Alert>
                  )}

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", paddingTop: 6 }}>
                    <Button type="submit" variant="primary" size="md" loading={submitting}>
                      <UserPlus size={15} />
                      提交开户申请
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={onEnterLogin}>
                      已有货主账号？直接登录 <ArrowRight size={14} />
                    </Button>
                  </div>
                </form>
              )}
            </div>

            <aside className="mm-surface-card" style={{ display: "grid", gap: 20 }}>
              <div>
                <Badge tone="neutral">开通流程</Badge>
                <h2 style={{ margin: "10px 0 6px", fontSize: 18, fontWeight: 600 }}>三步完成货主开户</h2>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  审核通过后自动关联您的企业或个人档案，后续可在货主中心随时补充地址簿与开票资料。
                </p>
              </div>
              <Stepper
                orientation="vertical"
                steps={ONBOARDING_STEPS}
                current={result?.status === "submitted" ? 1 : 0}
                label="货主开户审核流程"
              />
              <div className="mm-login-meta-note">
                <ShieldCheck size={15} style={{ flex: "none", marginTop: 2 }} />
                <span>您的企业资质与联系信息仅用于账号审核与业务联系，不会对外公开展示。</span>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </div>
  );
}
