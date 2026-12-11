/** §1.4.1 访客在线提交货主开户申请页（底座自助注册合入前的过渡兜底，严格预留后端提交契约）。 */
import { useState, type FormEvent } from "react";
import { ArrowRight, CheckCircle2, UserPlus } from "lucide-react";
import { Badge } from "@/registry/components/badge/badge";
import { Button } from "@/registry/components/button/button";
import { Input } from "@/registry/components/input/input";
import SegmentedControl from "@/registry/components/segmented-control/segmented-control";
import {
  ShipperAccountApplicationSchema,
  submitShipperAccountApplication,
  type ShipperApplicationResult,
} from "./reserved-api";

export interface PortalRegisterPageProps {
  onEnterLogin: () => void;
}

export function PortalRegisterPage({ onEnterLogin }: PortalRegisterPageProps) {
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
          <Badge tone="neutral">§1.4.1 货主开户申请</Badge>
          <h1>申请开通多式联运货主中心账号</h1>
          <p>
            提交货主主体与联系信息后，由平台公共运营审核并通过统一身份体系开通并绑定客户档案（不私建独立账号表）。开通后即可办理在线下单、班期预订、对账开票与实名 KYC 维护。
          </p>
        </div>
      </section>

      <section className="mm-section">
        <div className="mm-container" style={{ maxWidth: 760 }}>
          <div className="mm-surface-card">
            {result?.status === "submitted" ? (
              <div style={{ display: "grid", gap: 14, textAlign: "center", padding: "16px 0" }}>
                <div style={{ display: "inline-flex", justifyContent: "center", color: "var(--success)" }}>
                  <CheckCircle2 size={36} />
                </div>
                <h2 style={{ margin: 0, fontSize: 20 }}>货主开户申请已提交</h2>
                <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                  申请编号：{result.applicationNo}。公共运营审核通过后将通过您预留的联系方式通知开通结果。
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
                  <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 8, color: "var(--foreground)" }}>申请主体类型</div>
                  <SegmentedControl
                    value={applicantType}
                    onValueChange={val => setApplicantType(val === "individual" ? "individual" : "enterprise")}
                    options={[
                      { value: "enterprise", label: "企业货主" },
                      { value: "individual", label: "个人货主" },
                    ]}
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
                  <p role="alert" style={{ margin: 0, fontSize: 13, color: "var(--danger)" }}>
                    {error}
                  </p>
                )}

                {result?.status === "endpoint_reserved" && (
                  <div className="mm-notice-box" role="status">
                    <strong>后端接口已预留：</strong> {result.message}（契约：{result.endpoint}）
                  </div>
                )}
                {result?.status === "error" && (
                  <p role="alert" style={{ margin: 0, fontSize: 13, color: "var(--danger)" }}>
                    {result.message}
                  </p>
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
        </div>
      </section>
    </div>
  );
}
