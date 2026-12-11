/** 货主中心专用业务视图：按需求 Q02/Q10-Q14/Q16 将平铺 ClientItem 重组为账户设置、收件箱、订阅中心、地址簿、工单中心、账务分组与详情键值卡，不修改原后端合同。 */
import {
  Bell,
  CalendarClock,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Inbox,
  Mail,
  MapPin,
  MessageSquare,
  MessageSquareWarning,
  Package,
  Plus,
  Repeat,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { Badge } from "@/registry/components/badge/badge";
import { Button } from "@/registry/components/button/button";
import { EmptyState } from "@/registry/components/empty-state/empty-state";
import SegmentedControl from "@/registry/components/segmented-control/segmented-control";
import type { ClientDestination, ClientItem } from "@rental-os/platform-client-contracts";
import { DiagonalArrowIcon } from "./animated-icons";

export interface ShipperViewRenderProps {
  shortRouteId: string;
  items: ClientItem[];
  emptyText?: string;
  statusFilter: string;
  onNavigate: (dest: ClientDestination) => void;
  onOpenFirstAction?: () => void;
  firstActionLabel?: string;
  headerShortcuts?: ClientItem[];
}

export function statusBadgeTone(status: string): "success" | "warning" | "danger" | "info" | "neutral" {
  if (/(已确认|已完成|已签收|已生效|已付|已结清|已开票|已通过|正常|启用|已订妥|已核实|已验证|原接口已提供|可用|可维护|默认|接收)/.test(status)) {
    return "success";
  }
  if (/(异常|拒绝|驳回|争议|异议|失败|逾期|退回|取消拒绝|受损|已撤回|已失效|已停用)/.test(status)) {
    return "danger";
  }
  if (/(待|草稿|审核中|处理中|部分|未知|暂停|核实中|未取得|未接入)/.test(status)) {
    return "warning";
  }
  if (/(在途|执行中|已提交|已发运|未读|当前)/.test(status)) {
    return "info";
  }
  return "neutral";
}

function splitDetailSegments(detail: string | undefined): string[] {
  if (!detail) return [];
  return detail
    .split(/\s*(?:·|｜|\||；)\s*/u)
    .map(part => part.trim())
    .filter(Boolean);
}

/** 提取应提升到页头右上角的快捷跳转项（新建需求、新建工单、新增地址、管理订阅等），绝不混入业务数据列表。 */
export function extractHeaderShortcutItems(shortRouteId: string, items: ClientItem[]): {
  shortcuts: ClientItem[];
  remaining: ClientItem[];
} {
  const shortcuts: ClientItem[] = [];
  const remaining: ClientItem[] = [];
  for (const item of items) {
    const isShortcut =
      Boolean(item.destination) &&
      (item.id === "new" ||
        item.id === "new-transport" ||
        item.id === "new-service" ||
        item.id === "create" ||
        item.id === "create-report" ||
        item.id === "edit" ||
        (shortRouteId === "profile-account" && item.id === "addresses") ||
        (shortRouteId === "customer-communications-inbox" && item.id === "subscriptions"));
    if (isShortcut) shortcuts.push(item);
    else remaining.push(item);
  }
  return { shortcuts, remaining };
}

/** 判断该路由是否应将唯一主表单直接内嵌展示在页面正文区（而不是隐藏在抽屉里显示空白页）。 */
export function isInlineFormRoute(shortRouteId: string, actionCount: number, itemCount: number): boolean {
  if (actionCount !== 1) return false;
  if (
    shortRouteId.endsWith("-draft") ||
    shortRouteId.endsWith("-create") ||
    shortRouteId.endsWith("-edit") ||
    shortRouteId === "message-news-subscriptions" ||
    shortRouteId === "portal-preferences" ||
    shortRouteId === "portal-application" ||
    shortRouteId === "transport-booking-request" ||
    shortRouteId === "transport-demand-addresses" ||
    shortRouteId === "transport-demand-lines" ||
    shortRouteId === "transport-demand-share" ||
    shortRouteId === "finance-transfer" ||
    shortRouteId === "finance-refund-draft" ||
    shortRouteId === "finance-payment-prepare"
  ) {
    return true;
  }
  return itemCount === 0;
}

/** 仅在真正的业务列表页启用本地状态筛选胶囊；账户设置、收件箱、订阅中心、工单页和纯详情页由各自专用视图控制。 */
export function shouldShowGenericStatusBar(shortRouteId: string, items: ClientItem[]): boolean {
  if (
    shortRouteId === "profile-account" ||
    shortRouteId === "profile-account-edit" ||
    shortRouteId === "profile-address-books" ||
    shortRouteId === "customer-communications-inbox" ||
    shortRouteId === "customer-communications-subscriptions" ||
    shortRouteId === "customer-communications-support" ||
    shortRouteId === "customer-finance"
  ) {
    return false;
  }
  const navigableCount = items.filter(i => Boolean(i.destination)).length;
  const staticCount = items.length - navigableCount;
  if (staticCount > navigableCount) return false;
  return true;
}

const PROFILE_BASIC_IDS = new Set(["name", "account", "tenant", "phone", "email", "contact"]);
const PROFILE_SECURITY_IDS = new Set([
  "profile",
  "password",
  "two_factor",
  "security_questions",
  "verification",
  "identity_bindings",
  "payment_bindings",
  "closure",
]);

function formatProfileStatus(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  if (raw === "原接口已提供") return "已接入";
  if (raw === "未取得已验证结果") return "未验证";
  if (raw === "原身份已验证") return "已验证";
  return raw;
}

function ProfileAccountView({ items }: { items: ClientItem[] }) {
  const basicFields = items.filter(i => PROFILE_BASIC_IDS.has(i.id));
  const identityNote = items.find(i => i.id === "identity");
  const capabilities = items.filter(i => PROFILE_SECURITY_IDS.has(i.id));
  const others = items.filter(
    i => !PROFILE_BASIC_IDS.has(i.id) && !PROFILE_SECURITY_IDS.has(i.id) && i.id !== "identity",
  );

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section className="mm-ws-section-card">
        <div className="mm-ws-section-head">
          <h2>基本资料与主体归属</h2>
          <p>账号基本信息与联系方式由平台身份服务统一维护。</p>
        </div>
        <dl className="mm-ws-kv-grid">
          {basicFields.map(field => {
            const labelStatus = formatProfileStatus(field.status);
            const valueText = field.detail === "原接口未提供" ? "暂未填写" : field.detail || "—";
            return (
              <div key={field.id} className="mm-ws-kv-cell">
                <dt className="mm-ws-kv-label">
                  <span>{field.title}</span>
                  {labelStatus && (
                    <Badge tone={labelStatus === "已验证" ? "success" : "neutral"} size="sm">
                      {labelStatus}
                    </Badge>
                  )}
                </dt>
                <dd className="mm-ws-kv-value">{valueText}</dd>
              </div>
            );
          })}
        </dl>
        {identityNote?.detail && <div className="mm-ws-section-note">{identityNote.detail}</div>}
      </section>

      {capabilities.length > 0 && (
        <section className="mm-ws-section-card">
          <div className="mm-ws-section-head">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <ShieldCheck size={17} strokeWidth={1.75} />
              <h2>安全设置与实名认证</h2>
            </div>
            <p>按当前平台已启用的身份与合规能力展示可用状态。</p>
          </div>
          <div className="mm-ws-settings-list">
            {capabilities.map(cap => {
              const badgeText = formatProfileStatus(cap.status);
              return (
                <div key={cap.id} className="mm-ws-settings-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="mm-ws-settings-title">{cap.title}</div>
                    {cap.detail && <div className="mm-ws-settings-desc">{cap.detail}</div>}
                  </div>
                  {badgeText && (
                    <Badge tone={badgeText === "已接入" ? "success" : "neutral"} size="sm">
                      {badgeText}
                    </Badge>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="mm-ws-section-card">
          <dl className="mm-ws-kv-grid">
            {others.map(item => (
              <div key={item.id} className="mm-ws-kv-cell">
                <dt className="mm-ws-kv-label">{item.title}</dt>
                <dd className="mm-ws-kv-value">{item.detail || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

function SubscriptionsView({
  items,
  onNavigate,
}: {
  items: ClientItem[];
  onNavigate: (dest: ClientDestination) => void;
}) {
  const channels = items.filter(i => i.id.startsWith("channel-"));
  const topics = items.filter(i => !i.id.startsWith("channel-"));

  const channelIcon = (id: string) => {
    if (id === "channel-in_app") return <Inbox size={18} strokeWidth={1.65} />;
    if (id === "channel-sms") return <MessageSquare size={18} strokeWidth={1.65} />;
    if (id === "channel-email") return <Mail size={18} strokeWidth={1.65} />;
    return <Smartphone size={18} strokeWidth={1.65} />;
  };

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {channels.length > 0 && (
        <section className="mm-ws-section-card">
          <div className="mm-ws-section-head">
            <h2>通知触达渠道</h2>
            <p>站内收件箱已启用并支持跨设备同步；外部短信、邮件与推送按平台接入状态如实显示。</p>
          </div>
          <div className="mm-ws-channel-grid">
            {channels.map(ch => (
              <div key={ch.id} className="mm-ws-channel-card">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ color: "var(--foreground)", display: "inline-flex" }}>{channelIcon(ch.id)}</span>
                  <span style={{ fontSize: 14, fontWeight: 600, color: "var(--foreground)" }}>{ch.title}</span>
                </div>
                {ch.status && (
                  <Badge tone={ch.status === "可用" ? "success" : "neutral"} size="sm">
                    {ch.status === "可用" ? "已启用" : "未接入"}
                  </Badge>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mm-ws-section-card">
        <div className="mm-ws-section-head">
          <h2>业务事件通知项</h2>
          <p>点击任意事件卡片可单独开启或停用后续站内提醒。</p>
        </div>
        {topics.length > 0 ? (
          <div className="mm-ws-topic-grid">
            {topics.map(topic => (
              <button
                key={topic.id}
                type="button"
                className="mm-ws-topic-card"
                onClick={() => topic.destination && onNavigate(topic.destination)}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <Bell size={16} strokeWidth={1.7} style={{ color: "var(--text-secondary)", flex: "none" }} />
                  <span style={{ fontSize: 14.5, fontWeight: 600, color: "var(--foreground)" }}>{topic.title}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flex: "none" }}>
                  {topic.status && (
                    <Badge tone={statusBadgeTone(topic.status)} size="sm">
                      {topic.status}
                    </Badge>
                  )}
                  <ChevronRight size={15} className="mm-ws-row-chevron" />
                </div>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState icon={<Bell size={22} />} title="暂无可配置的事件订阅项" description="当前账号暂无可用业务通知类别。" />
        )}
      </section>
    </div>
  );
}

function AddressBooksView({
  shortRouteId,
  items,
  emptyText,
  onNavigate,
  createShortcut,
}: {
  shortRouteId: string;
  items: ClientItem[];
  emptyText?: string;
  onNavigate: (dest: ClientDestination) => void;
  createShortcut?: ClientItem;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<MapPin size={22} />}
        title={emptyText || "尚未保存常用收发地址"}
        description="保存常用发货与收货联系人地址后，提交运输需求时可直接选用并自动固化快照。"
        action={
          createShortcut?.destination ? (
            <Button type="button" variant="primary" size="sm" onClick={() => onNavigate(createShortcut.destination!)}>
              <Plus size={14} /> {createShortcut.title}
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="mm-grid-2">
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          className="mm-ws-address-card"
          onClick={() => item.destination && onNavigate(item.destination)}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, width: "100%" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <MapPin size={17} strokeWidth={1.7} style={{ color: "var(--foreground)", flex: "none" }} />
              <span style={{ fontSize: 15.5, fontWeight: 600, color: "var(--foreground)" }}>{item.title}</span>
            </div>
            {item.status && (
              <Badge tone={statusBadgeTone(item.status)} size="sm">
                {item.status}
              </Badge>
            )}
          </div>
          {item.detail ? (
            <div className="mm-ws-record-detail mm-tabular">{item.detail}</div>
          ) : (
            <div className="mm-ws-record-detail">
              {shortRouteId === "profile-address-books" ? "点击进入查看并维护该地址簿中的发货与收货地址" : "点击查看地址详情与默认设置"}
            </div>
          )}
        </button>
      ))}
    </div>
  );
}

function InboxView({
  items,
  emptyText,
  onNavigate,
}: {
  items: ClientItem[];
  emptyText?: string;
  onNavigate: (dest: ClientDestination) => void;
}) {
  const stateItems = items.filter(i => i.id.startsWith("state-") && i.destination);
  const topicItems = items.filter(i => (i.id === "all-topics" || i.id.startsWith("topic-")) && i.destination);
  const messages = items.filter(
    i =>
      !i.id.startsWith("state-") &&
      i.id !== "all-topics" &&
      !i.id.startsWith("topic-") &&
      i.id !== "empty",
  );

  const activeState = stateItems.find(i => i.status === "当前")?.id ?? stateItems[0]?.id ?? "state-inbox";
  const hasActiveTopic = topicItems.some(i => i.status === "当前类型");

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {(stateItems.length > 0 || topicItems.length > 0) && (
        <div className="mm-ws-filter-panel">
          {stateItems.length > 0 && (
            <SegmentedControl
              value={activeState}
              onValueChange={val => {
                const target = stateItems.find(i => i.id === val);
                if (target?.destination) onNavigate(target.destination);
              }}
              options={stateItems.map(i => ({ value: i.id, label: i.title }))}
            />
          )}
          {topicItems.length > 0 && (
            <div className="mm-pill-row">
              {topicItems.map(t => {
                const active = t.id === "all-topics" ? !hasActiveTopic : t.status === "当前类型";
                return (
                  <button
                    key={t.id}
                    type="button"
                    className="mm-pill"
                    data-active={active ? "true" : undefined}
                    onClick={() => t.destination && onNavigate(t.destination)}
                  >
                    {t.id === "all-topics" ? "全部类型" : t.title}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {messages.length > 0 ? (
        <div className="mm-ws-table-card">
          {messages.map(msg => {
            const unread = msg.status === "未读";
            return msg.destination ? (
              <button
                key={msg.id}
                type="button"
                className="mm-ws-table-row mm-ws-table-row-clickable"
                onClick={() => onNavigate(msg.destination!)}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    {unread && <span className="mm-ws-unread-dot" aria-hidden="true" />}
                    <span className="mm-ws-record-title" style={{ fontWeight: unread ? 650 : 500 }}>
                      {msg.title}
                    </span>
                    {msg.status && (
                      <Badge tone={statusBadgeTone(msg.status)} size="sm">
                        {msg.status}
                      </Badge>
                    )}
                  </div>
                  {msg.detail && <div className="mm-ws-record-detail mm-tabular">{msg.detail}</div>}
                </div>
                <ChevronRight size={16} className="mm-ws-row-chevron" />
              </button>
            ) : (
              <div key={msg.id} className="mm-ws-table-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="mm-ws-record-title">{msg.title}</div>
                  {msg.detail && <div className="mm-ws-record-detail">{msg.detail}</div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<Inbox size={22} />}
          title="暂无符合条件的系统消息"
          description={emptyText || "业务进度通知、账期提醒与公告发布后将在此展示。"}
        />
      )}
    </div>
  );
}

function SupportCasesView({
  items,
  emptyText,
  onNavigate,
  createShortcut,
}: {
  items: ClientItem[];
  emptyText?: string;
  onNavigate: (dest: ClientDestination) => void;
  createShortcut?: ClientItem;
}) {
  const catItems = items.filter(i => (i.id === "all" || i.id.startsWith("category-")) && i.destination);
  const stateItems = items.filter(i => i.id.startsWith("state-") && i.destination);
  const cases = items.filter(
    i =>
      i.id !== "all" &&
      !i.id.startsWith("category-") &&
      !i.id.startsWith("state-") &&
      i.id !== "empty",
  );

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {(catItems.length > 0 || stateItems.length > 0) && (
        <div className="mm-ws-filter-panel">
          {catItems.length > 0 && (
            <div className="mm-pill-row">
              {catItems.map(c => (
                <button
                  key={c.id}
                  type="button"
                  className="mm-pill"
                  onClick={() => c.destination && onNavigate(c.destination)}
                >
                  {c.id === "all" ? "全部类型" : c.title}
                </button>
              ))}
            </div>
          )}
          {stateItems.length > 0 && (
            <div className="mm-pill-row">
              {stateItems.map(s => (
                <button
                  key={s.id}
                  type="button"
                  className="mm-pill"
                  onClick={() => s.destination && onNavigate(s.destination)}
                >
                  {s.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {cases.length > 0 ? (
        <div className="mm-ws-table-card">
          {cases.map(row => (
            <button
              key={row.id}
              type="button"
              className="mm-ws-table-row mm-ws-table-row-clickable"
              onClick={() => row.destination && onNavigate(row.destination)}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="mm-ws-record-title">{row.title}</span>
                  {row.status && (
                    <Badge tone={statusBadgeTone(row.status)} size="sm">
                      {row.status}
                    </Badge>
                  )}
                </div>
                {row.detail && <div className="mm-ws-record-detail mm-tabular">{row.detail}</div>}
              </div>
              <ChevronRight size={16} className="mm-ws-row-chevron" />
            </button>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<MessageSquareWarning size={22} />}
          title="暂无咨询或投诉工单"
          description={emptyText || "如在运输履约、对账核销或开票过程中需要协助，可随时发起工单。"}
          action={
            createShortcut?.destination ? (
              <Button type="button" variant="primary" size="sm" onClick={() => onNavigate(createShortcut.destination!)}>
                <Plus size={14} /> {createShortcut.title}
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

function FinanceHubView({
  items,
  emptyText,
  onNavigate,
}: {
  items: ClientItem[];
  emptyText?: string;
  onNavigate: (dest: ClientDestination) => void;
}) {
  const groups = new Map<
    string,
    { orderNo: string; seller?: string; order?: ClientItem; finance?: ClientItem; invoices?: ClientItem }
  >();
  const loose: ClientItem[] = [];

  for (const item of items) {
    const match = /^(.+):(order|finance|invoices)$/.exec(item.id);
    if (!match) {
      loose.push(item);
      continue;
    }
    const [, orderId, kind] = match;
    const existing = groups.get(orderId) ?? { orderNo: item.title.split(" · ")[0] ?? orderId };
    if (kind === "order") existing.order = item;
    if (kind === "finance") {
      existing.finance = item;
      if (item.detail) existing.seller = item.detail;
    }
    if (kind === "invoices") existing.invoices = item;
    groups.set(orderId, existing);
  }

  const list = [...groups.values()];
  if (list.length === 0 && loose.length === 0) {
    return (
      <EmptyState
        icon={<Package size={22} />}
        title={emptyText || "当前暂无可办理账务的已确认订单"}
        description="合同订单成立后，可在此按签约企业独立核对费用、提交付款凭证与申请发票。"
      />
    );
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {list.map(group => (
        <div key={group.orderNo} className="mm-ws-record-card">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="mm-ws-record-title mm-tabular">{group.orderNo}</div>
            {group.seller && <div className="mm-ws-record-detail">签约收款企业：{group.seller}</div>}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {group.finance?.destination && (
              <Button type="button" variant="primary" size="sm" onClick={() => onNavigate(group.finance!.destination!)}>
                费用与账单
              </Button>
            )}
            {group.invoices?.destination && (
              <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate(group.invoices!.destination!)}>
                发票与申请
              </Button>
            )}
            {group.order?.destination && (
              <Button type="button" variant="ghost" size="sm" onClick={() => onNavigate(group.order!.destination!)}>
                合同详情 <DiagonalArrowIcon size={13} />
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function emptyIconFor(shortRouteId: string) {
  if (shortRouteId.includes("demand")) return <FileText size={22} />;
  if (shortRouteId.includes("quote")) return <FileSpreadsheet size={22} />;
  if (shortRouteId.includes("booking")) return <CalendarClock size={22} />;
  if (shortRouteId.includes("recurring")) return <Repeat size={22} />;
  if (shortRouteId.includes("address")) return <MapPin size={22} />;
  return <Package size={22} />;
}

export function ShipperRouteBody({
  shortRouteId,
  items,
  emptyText,
  statusFilter,
  onNavigate,
  onOpenFirstAction,
  firstActionLabel,
  headerShortcuts = [],
  inlineFormMode = false,
}: ShipperViewRenderProps & { inlineFormMode?: boolean }) {
  if (shortRouteId === "profile-account" || shortRouteId === "profile-account-edit") {
    return <ProfileAccountView items={items} />;
  }
  if (shortRouteId === "customer-communications-subscriptions") {
    return <SubscriptionsView items={items} onNavigate={onNavigate} />;
  }
  if (shortRouteId === "profile-address-books" || shortRouteId === "profile-addresses") {
    return (
      <AddressBooksView
        shortRouteId={shortRouteId}
        items={items}
        emptyText={emptyText}
        onNavigate={onNavigate}
        createShortcut={headerShortcuts[0]}
      />
    );
  }
  if (shortRouteId === "customer-communications-inbox") {
    return <InboxView items={items} emptyText={emptyText} onNavigate={onNavigate} />;
  }
  if (shortRouteId === "customer-communications-support") {
    return (
      <SupportCasesView
        items={items}
        emptyText={emptyText}
        onNavigate={onNavigate}
        createShortcut={headerShortcuts[0]}
      />
    );
  }
  if (shortRouteId === "customer-finance") {
    return <FinanceHubView items={items} emptyText={emptyText} onNavigate={onNavigate} />;
  }

  const filtered =
    statusFilter === "all" ? items : items.filter(item => item.status === statusFilter);
  const staticFacts = filtered.filter(item => !item.destination);
  const linkedItems = filtered.filter(item => Boolean(item.destination));

  // 草稿选址与分类配置等已被内联结构化表单接管的辅助项，不再重复渲染在表单上方
  if (
    inlineFormMode &&
    (shortRouteId === "transport-draft" ||
      shortRouteId === "service-draft" ||
      shortRouteId === "transport-demand-addresses" ||
      shortRouteId === "message-news-subscriptions" ||
      shortRouteId === "portal-preferences")
  ) {
    return null;
  }
  if (filtered.length === 0) {
    if (inlineFormMode) return null;
    return (
      <EmptyState
        icon={emptyIconFor(shortRouteId)}
        title={emptyText || "当前暂无记录"}
        description={
          headerShortcuts.length > 0 || firstActionLabel
            ? "您可以点击下方按钮立即发起办理，或切换左侧栏目查看其他业务。"
            : "相关业务数据产生后将自动在此展示。"
        }
        action={
          headerShortcuts.length > 0 ? (
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10 }}>
              {headerShortcuts.map((shortcut, idx) => (
                <Button
                  key={shortcut.id}
                  type="button"
                  variant={idx === 0 ? "primary" : "secondary"}
                  size="sm"
                  onClick={() => shortcut.destination && onNavigate(shortcut.destination)}
                >
                  <Plus size={14} /> {shortcut.title}
                </Button>
              ))}
            </div>
          ) : firstActionLabel && onOpenFirstAction ? (
            <Button type="button" variant="primary" size="sm" onClick={onOpenFirstAction}>
              {firstActionLabel}
            </Button>
          ) : undefined
        }
      />
    );
  }

  // 详情页模式：静态事实字段用紧凑 2 列键值卡，关联入口用底部操作条
  const isDetailLayout = staticFacts.length >= 2;
  if (isDetailLayout) {
    return (
      <div style={{ display: "grid", gap: 18 }}>
        <section className="mm-ws-section-card">
          <dl className="mm-ws-kv-grid">
            {staticFacts.map(fact => (
              <div key={fact.id} className="mm-ws-kv-cell">
                <dt className="mm-ws-kv-label">
                  <span>{fact.title}</span>
                  {fact.status && (
                    <Badge tone={statusBadgeTone(fact.status)} size="sm">
                      {fact.status}
                    </Badge>
                  )}
                </dt>
                <dd className="mm-ws-kv-value mm-tabular">{fact.detail || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>

        {linkedItems.length > 0 && (
          <section className="mm-ws-section-card">
            <div className="mm-ws-section-head">
              <h2>关联业务与办理入口</h2>
            </div>
            <div className="mm-ws-table-card" style={{ border: 0, borderRadius: 0 }}>
              {linkedItems.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="mm-ws-table-row mm-ws-table-row-clickable"
                  onClick={() => onNavigate(item.destination!)}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className="mm-ws-record-title">{item.title}</span>
                      {item.status && (
                        <Badge tone={statusBadgeTone(item.status)} size="sm">
                          {item.status}
                        </Badge>
                      )}
                    </div>
                    {item.detail && <div className="mm-ws-record-detail mm-tabular">{item.detail}</div>}
                  </div>
                  <ChevronRight size={16} className="mm-ws-row-chevron" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="mm-ws-table-card">
      {filtered.map(item => {
        const segments = splitDetailSegments(item.detail);
        const body = (
          <>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="mm-ws-record-title">{item.title}</span>
                {item.status && (
                  <Badge tone={statusBadgeTone(item.status)} size="sm">
                    {item.status}
                  </Badge>
                )}
              </div>
              {segments.length > 1 ? (
                <div className="mm-ws-record-meta" style={{ marginTop: 4 }}>
                  {segments.map((seg, idx) => (
                    <span key={idx} className="mm-tabular">
                      {seg}
                    </span>
                  ))}
                </div>
              ) : item.detail ? (
                <div className="mm-ws-record-detail mm-tabular">{item.detail}</div>
              ) : null}
            </div>
            {item.destination && <ChevronRight size={16} className="mm-ws-row-chevron" />}
          </>
        );
        return item.destination ? (
          <button
            key={item.id}
            type="button"
            className="mm-ws-table-row mm-ws-table-row-clickable"
            onClick={() => onNavigate(item.destination!)}
          >
            {body}
          </button>
        ) : (
          <div key={item.id} className="mm-ws-table-row">
            {body}
          </div>
        );
      })}
    </div>
  );
}
