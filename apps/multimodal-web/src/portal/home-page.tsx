/** 多式联运公开官网首页：直接复用 UIArc 官方官网区块（HeroContent / StatsBand / ComparisonTable / FaqSection / CtaSection）。 */
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Building2,
  Download,
  Globe,
  Handshake,
  Layers,
  Newspaper,
  Plane,
  Search,
  Ship,
  Train,
} from "lucide-react";
import { HeroContent } from "@/registry/blocks/hero-section/hero-content";
import { StatsBand, type Stat } from "@/registry/blocks/stats-band/stats-band";
import { ComparisonTable, type ComparisonColumn, type ComparisonSection } from "@/registry/blocks/comparison-table/comparison-table";
import { FaqSection, type FaqItem } from "@/registry/blocks/faq-section/faq-section";
import { CtaSection } from "@/registry/blocks/cta-section/cta-section";
import { Badge } from "@/registry/components/badge/badge";
import { Button } from "@/registry/components/button/button";
import { Input } from "@/registry/components/input/input";
import { EmptyState } from "@/registry/components/empty-state/empty-state";
import { PublicPortalPage } from "@rental-os/multimodal-core/portal-contracts";
import type { PortalPublicHttp, PortalPublicLocation } from "./public";

type PublicPage = ReturnType<typeof PublicPortalPage.parse>;

const CAPABILITY_STATS: Stat[] = [
  {
    value: 4,
    suffix: " 类",
    label: "多式联运方式",
    detail: "公 / 铁 / 水 / 空全程分段衔接与交接留痕",
  },
  {
    value: 2,
    suffix: " 种",
    label: "法定签约模式",
    detail: "单主承运总包与多直接合同分段协同",
  },
  {
    value: 16,
    suffix: " 项",
    label: "前后台货主能力",
    detail: "公开门户免登直达与认证货主中心双区协同",
  },
  {
    value: 100,
    suffix: "%",
    label: "真实回执口径",
    detail: "计划、预计、实际与外部回执同屏分离展示",
  },
];

const MODE_COLUMNS: ComparisonColumn[] = [
  { id: "road", name: "公路干线", caption: "门到门 / 首末接驳", highlight: true },
  { id: "rail", name: "铁路班列", caption: "大宗 / 中欧跨境班列" },
  { id: "sea", name: "水运航线", caption: "内河 / 沿海 / 远洋船期" },
  { id: "air", name: "空运货运", caption: "高时效航空干线" },
];

const MODE_SECTIONS: ComparisonSection[] = [
  {
    id: "schedule-and-booking",
    title: "班期查询与订舱规则",
    rows: [
      {
        id: "public-schedule",
        feature: "公开班期与截单时间",
        hint: "标明数据提供方、当地时区与来源更新时间",
        values: { road: "按线路与企业发车计划", rail: "班列站点与车皮/箱位配额", sea: "船名航次、挂靠港与截港", air: "航班号、机场时刻与舱位" },
      },
      {
        id: "quota-truth",
        feature: "配额与订妥口径",
        hint: "未知配额、零配额与已确认凭据严格区分",
        values: { road: true, rail: true, sea: true, air: true },
      },
      {
        id: "partial-confirm",
        feature: "部分可供与改班二次确认",
        hint: "未经货主确认不自动生效或覆盖原合同",
        values: { road: true, rail: true, sea: true, air: true },
      },
    ],
  },
  {
    id: "tracking-and-settlement",
    title: "在途运踪与对账结算",
    rows: [
      {
        id: "tracking-source",
        feature: "节点位置与外部来源",
        values: { road: "场站交接 + 车队定位", rail: "站段节点 + 跨境口岸换装", sea: "港口动态 + 获权 AIS/船期", air: "起降事件 + 航空运单动态" },
      },
      {
        id: "separate-billing",
        feature: "按签约主体独立出账开票",
        hint: "不同承运企业债权与预收绝不跨企抵销",
        values: { road: true, rail: true, sea: true, air: true },
      },
    ],
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: "anon-tracking",
    question: "未登录可以直接查询货物运踪吗？",
    answer: "可以。在首页或「物流查询」输入联运项目号／主订单号与委托查询验证码（或收货手机后 4 位），即可查看脱敏后的发运、中转与到达节点摘要；合同单价、总价、货值及完整联系方式仅向已登录且获权的货主开放。",
  },
  {
    id: "dual-mode",
    question: "单主承运与多合同模式有什么区别？",
    answer: "单主承运模式下，货主仅与一家主承运企业签署主合同并由其组织分段委托；多合同模式下，货主按区段与多家承运企业分别签署直接合同，平台按项目号串联全程进度，同时严格隔离各企业的费用、账单与发票主体。",
  },
  {
    id: "schedule-confirm",
    question: "在空运、水运、铁运班期页面提交订舱申请就等于订妥了吗？",
    answer: "不等于。提交申请后会返回可回查的申请号；只有当服务企业审核并登记真实承运确认凭据后，系统才显示已订妥。如出现部分可供、改班或调价，需经货主再次确认新条件。",
  },
  {
    id: "account-opening",
    question: "新货主如何开通认证货主中心账号？",
    answer: "可点击「申请货主开户」在线提交主体信息与联系资料，由平台公共运营审核并通过统一身份接口开通绑定；已有租户账号的货主可直接点击右上角「货主中心 / 登录」进入在线下单、账单、开票与智能查运助手。",
  },
];

export interface PortalHomePageProps {
  http: PortalPublicHttp;
  onNavigateSection: (location: PortalPublicLocation) => void;
  onOpenTracking: (initial?: { orderNo?: string; code?: string }) => void;
  onOpenRegister: () => void;
  onEnterClient: () => void;
  clientAuthenticated: boolean;
}

export function PortalHomePage({
  http,
  onNavigateSection,
  onOpenTracking,
  onOpenRegister,
  onEnterClient,
  clientAuthenticated,
}: PortalHomePageProps) {
  const [orderNo, setOrderNo] = useState("");
  const [code, setCode] = useState("");
  const [quickError, setQuickError] = useState<string | undefined>();
  const [newsState, setNewsState] = useState<
    { status: "loading" } | { status: "ready"; page: PublicPage } | { status: "unavailable" }
  >({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    void http
      .get("/public/portal/content", { contentKind: "news", offset: 0, limit: 3, sort: "latest", archive: false, windowDays: "7" }, controller.signal)
      .then(raw => {
        if (controller.signal.aborted) return;
        setNewsState({ status: "ready", page: PublicPortalPage.parse(raw) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setNewsState({ status: "unavailable" });
      });
    return () => controller.abort();
  }, [http]);

  const handleQuickTrack = (event: FormEvent) => {
    event.preventDefault();
    const trimmedOrder = orderNo.trim();
    const trimmedCode = code.trim();
    if (trimmedOrder.length < 3 || trimmedCode.length < 4) {
      setQuickError("请填写联运项目号／主订单号（至少 3 位）及查询验证码／收货手机后 4 位。");
      return;
    }
    setQuickError(undefined);
    onOpenTracking({ orderNo: trimmedOrder, code: trimmedCode });
  };

  return (
    <div>
      <HeroContent
        layout="split"
        announcement={{
          label: "同源双区官网 · 免登录浏览公开班期、资讯与受限运踪",
          onClick: () => onNavigateSection({ section: "schedules" }),
        }}
        title="公铁水空一站式多式联运服务平台"
        description="面向货主、物流承运企业与公共运营的统一联运门户。无需登录即可查询空水铁公开班期、合作企业目录、业务服务与脱敏货物运踪；登录货主中心即刻办理在线下单、分段签收、对账开票与智能查运。"
        primaryAction={{
          label: clientAuthenticated ? "进入货主中心" : "货主中心 / 登录",
          onClick: onEnterClient,
        }}
        secondaryAction={{
          label: "申请货主开户",
          onClick: onOpenRegister,
        }}
        meta={["公 / 铁 / 水 / 空全程衔接", "单主承运 · 多合同并行", "真实凭据与独立主体结算"]}
        media={
          <div className="mm-hero-track-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <Badge tone="neutral">公开运踪查询</Badge>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>免登录 · 脱敏摘要</span>
            </div>
            <h3>快速查询货物在途节点</h3>
            <p>凭联运项目号或主订单号，配合委托查询码（或收货手机后 4 位）读取经核实的发运、中转与到货节点。</p>
            <form className="mm-form-stack" onSubmit={handleQuickTrack}>
              <Input
                label="联运项目号 / 主订单号"
                placeholder="例如：MM-2026-0001"
                value={orderNo}
                onChange={event => setOrderNo(event.target.value)}
              />
              <Input
                label="查询验证码 / 收货手机后 4 位"
                placeholder="请输入 4 位及以上验证码"
                value={code}
                onChange={event => setCode(event.target.value)}
                error={quickError}
              />
              <div style={{ display: "flex", gap: 10, alignItems: "center", paddingTop: 4 }}>
                <Button type="submit" variant="primary" size="md" style={{ flex: 1 }}>
                  <Search size={15} />
                  立即查询运踪
                </Button>
                <Button type="button" variant="secondary" size="md" onClick={() => onOpenTracking()}>
                  完整查询页
                </Button>
              </div>
            </form>
          </div>
        }
      />

      <StatsBand
        layout="divided"
        title="面向真实联运履约的业务口径"
        description="从公开信息检索到合同履约与财务核销，全链路保持主体清晰、事实可追溯。"
        stats={CAPABILITY_STATS}
      />

      <section className="mm-section">
        <div className="mm-container">
          <div className="mm-section-head">
            <div>
              <Badge tone="neutral">公开服务与工具中心</Badge>
              <h2 style={{ marginTop: 10 }}>班期工具、企业目录与业务服务直达</h2>
              <p>所有公开栏目均支持免登录匿名浏览；涉及订舱申请、在线下单、评论订阅与订单办理时自动衔接认证货主中心。</p>
            </div>
          </div>
          <div className="mm-grid-4">
            {[
              {
                icon: <Plane size={18} />,
                code: "空运",
                title: "空运航班查询",
                desc: "按日期、起讫机场与班号查询货运航班时刻、截单与可核舱位。",
                onClick: () => onNavigateSection({ section: "schedules", mode: "air" }),
              },
              {
                icon: <Ship size={18} />,
                code: "水运",
                title: "水运船期查询",
                desc: "查询船公司航次、挂靠港顺序、截港时刻与可用箱位。",
                onClick: () => onNavigateSection({ section: "schedules", mode: "water" }),
              },
              {
                icon: <Train size={18} />,
                code: "铁运",
                title: "铁运班列查询",
                desc: "查询国内及跨境货运班列、经停站、换装口岸与车皮箱位配额。",
                onClick: () => onNavigateSection({ section: "schedules", mode: "rail" }),
              },
              {
                icon: <Layers size={18} />,
                code: "服务",
                title: "业务服务目录",
                desc: "运输方案、仓储、保险、报关与定制组合服务，直达实际服务企业。",
                onClick: () => onNavigateSection({ section: "service" }),
              },
              {
                icon: <Building2 size={18} />,
                code: "企业",
                title: "合作企业展示",
                desc: "经公共运营审核公开的承运与物流企业档案、服务方式与公开联系。",
                onClick: () => onNavigateSection({ section: "enterprise" }),
              },
              {
                icon: <Handshake size={18} />,
                code: "合作",
                title: "企业合作机会",
                desc: "物流企业、技术服务商与仓储资源合作机会发布及在线提案入口。",
                onClick: () => onNavigateSection({ section: "opportunity" }),
              },
              {
                icon: <Download size={18} />,
                code: "下载",
                title: "客户端下载",
                desc: "按 Android / iOS 展示经核准的真实发布版本、权限声明与安装指引。",
                onClick: () => onNavigateSection({ section: "download" }),
              },
              {
                icon: <Globe size={18} />,
                code: "生态",
                title: "综合外部服务",
                desc: "经平台运营核准的口岸、通关、保险等第三方快捷业务入口。",
                onClick: () => onNavigateSection({ section: "external_link" }),
              },
            ].map(item => (
              <article key={item.code} className="mm-surface-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14 }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 36, height: 36, borderRadius: 10, background: "var(--surface-muted)", border: "1px solid var(--border)", color: "var(--foreground)" }}>
                      {item.icon}
                    </span>
                    <Badge tone="neutral" size="sm">{item.code}</Badge>
                  </div>
                  <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 600, color: "var(--foreground)" }}>{item.title}</h3>
                  <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: "var(--text-secondary)" }}>{item.desc}</p>
                </div>
                <div>
                  <Button type="button" variant="ghost" size="sm" onClick={item.onClick}>
                    进入栏目 <ArrowRight size={14} />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mm-section mm-section-muted">
        <div className="mm-container">
          <ComparisonTable
            title="四类运输方式协同对比"
            description="按货物特性与时效目标组合公、铁、水、空区段，同一项目号下透明呈现各段承运方、班期与对账主体。"
            columns={MODE_COLUMNS}
            sections={MODE_SECTIONS}
            cta={{ label: "查询公开班期", onClick: () => onNavigateSection({ section: "schedules" }) }}
          />
        </div>
      </section>

      <section className="mm-section">
        <div className="mm-container">
          <div className="mm-section-head">
            <div>
              <Badge tone="neutral">新闻与公告</Badge>
              <h2 style={{ marginTop: 10 }}>最新动态与平台公告</h2>
              <p>实时同步公共运营审核发布的行业动态、政策通知与服务公告，支持分类检索、年月归档与公开链接分享。</p>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <Button type="button" variant="secondary" size="sm" onClick={() => onNavigateSection({ section: "announcement" })}>
                平台公告
              </Button>
              <Button type="button" variant="primary" size="sm" onClick={() => onNavigateSection({ section: "news" })}>
                全部资讯 <ArrowRight size={14} />
              </Button>
            </div>
          </div>

          {newsState.status === "loading" && (
            <div className="mm-notice-box" role="status">正在读取最新公开发布动态…</div>
          )}
          {newsState.status === "ready" && newsState.page.rows.length > 0 && (
            <div className="mm-grid-3">
              {newsState.page.rows.map(item => (
                <article key={`${item.id}:${item.revision}`} className="mm-surface-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
                  <div>
                    <div className="mm-meta-row" style={{ marginBottom: 8 }}>
                      {item.priority > 0 && <Badge tone="info" size="sm">置顶</Badge>}
                      <span>{item.publishedAt ?? "最新发布"}</span>
                    </div>
                    <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 600, color: "var(--foreground)" }}>{item.title}</h3>
                    <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.6 }}>{item.summary}</p>
                  </div>
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onNavigateSection({ section: "news", id: item.id, revision: item.revision })}
                    >
                      阅读全文 <ArrowRight size={14} />
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
          {newsState.status === "ready" && newsState.page.rows.length === 0 && (
            <EmptyState
              icon={<Newspaper size={22} />}
              title="暂无公开发布的新闻动态"
              description="公共运营审核发布资讯后，将在此自动展示。"
              action={<Button type="button" variant="secondary" size="sm" onClick={() => onNavigateSection({ section: "news" })}>进入新闻中心</Button>}
            />
          )}
          {newsState.status === "unavailable" && (
            <EmptyState
              icon={<Newspaper size={22} />}
              title="公开资讯接口暂未在当前开发后端挂载"
              description="前端已对接正式只读接口 GET /api/cores/multimodal/public/portal/content，待后端开放匿名公开受众路由后自动加载真实内容。"
              action={<Button type="button" variant="secondary" size="sm" onClick={() => onNavigateSection({ section: "news" })}>进入新闻中心查看</Button>}
            />
          )}
        </div>
      </section>

      <section className="mm-section mm-section-muted">
        <div className="mm-container">
          <FaqSection
            variant="accordion"
            title="常见问题与业务口径"
            description="关于匿名运踪查询、双模式合同、班期订舱确认与货主开户的说明。"
            items={FAQ_ITEMS}
            contact={{
              label: "进入货主中心或提交开户申请",
              description: "需要提交定制运输需求、查看账单或发起客服工单？",
              onClick: onEnterClient,
            }}
          />
        </div>
      </section>

      <CtaSection
        variant="centered"
        title="准备好管理您的多式联运订单了吗？"
        description="登录认证货主中心，一站办理在线下单、我的订单与分段签收、往来账单与异议、账户 KYC 与地址簿以及智能查运助手。"
        primaryAction={{ label: clientAuthenticated ? "进入货主中心" : "立即登录货主中心", onClick: onEnterClient }}
        secondaryAction={{ label: "申请货主开户", onClick: onOpenRegister }}
        note="统一复用平台安全身份与幂等操作存储 · 历史合同与票据快照永久可溯"
        faces={[]}
      />
    </div>
  );
}
