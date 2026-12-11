/** UIArc 风格公开门户栏目页：完整承载 Q03/Q04 新闻公告、Q05 企业合作、Q06 业务服务、Q07-Q09 空水铁班期、Q15 客户端下载、Q32 企业展示与 Q33 外部服务。 */
import { createElement, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarClock,
  Download,
  ExternalLink,
  FileText,
  Handshake,
  Image as ImageIcon,
  Layers,
  Newspaper,
  RefreshCw,
  Search,
  Share2,
  Smartphone,
} from "lucide-react";
import { Badge } from "@/registry/components/badge/badge";
import { PortalBreadcrumb as Breadcrumb } from "./breadcrumb";
import { Button } from "@/registry/components/button/button";
import { EmptyState } from "@/registry/components/empty-state/empty-state";
import { SearchField } from "@/registry/components/search-field/search-field";
import SegmentedControl from "@/registry/components/segmented-control/segmented-control";
import {
  ContentKind,
  PortalPageQuery,
  PortalReference,
  PublicPortalCategory,
  PublicPortalCategoryPage,
  PublicPortalComments,
  PublicPortalContent,
  PublicPortalPage,
  PublicPortalSchedule,
  PublicPortalSchedules,
} from "@rental-os/multimodal-core/portal-contracts";
import { parseClientRichText, type ClientRichTextNode } from "@rental-os/multimodal-core/client-portal";
import type { PortalPublicHost, PortalPublicLocation, PortalSection } from "./public";

type PublicContent = ReturnType<typeof PublicPortalContent.parse>;
type PublicPage = ReturnType<typeof PublicPortalPage.parse>;
type PublicSchedules = ReturnType<typeof PublicPortalSchedules.parse>;
type PublicComments = ReturnType<typeof PublicPortalComments.parse>;
type PublicCategory = ReturnType<typeof PublicPortalCategory.parse>;
type PublicSchedule = ReturnType<typeof PublicPortalSchedule.parse>;

const SECTION_META: Record<PortalSection, { badge: string; title: string; subtitle: string; endpoint: string }> = {
  news: {
    badge: "新闻中心",
    title: "最新动态与行业资讯",
    subtitle: "浏览平台新闻、行业动态与市场资讯，支持分类筛选、热门排行、历史归档与公开链接分享。",
    endpoint: "GET /api/cores/multimodal/public/portal/content?contentKind=news",
  },
  announcement: {
    badge: "平台公告",
    title: "政策通知与服务公告",
    subtitle: "查看公共运营审核发布的置顶公告、政策规则变更与服务窗口通知。",
    endpoint: "GET /api/cores/multimodal/public/portal/content?contentKind=announcement",
  },
  schedules: {
    badge: "空运 · 水运 · 铁运 · 公路",
    title: "公开班期与舱位查询",
    subtitle: "统一查询空运航班、水运船期、铁运班列与公路干线，标明来源企业、截单时刻与可核配额。",
    endpoint: "GET /api/cores/multimodal/public/portal/schedules",
  },
  service: {
    badge: "业务服务",
    title: "多式联运与配套业务服务目录",
    subtitle: "按运输方案、仓储、保险、报关与咨询筛选已审核服务，直达真实服务提供方提交定制需求。",
    endpoint: "GET /api/cores/multimodal/public/portal/content?contentKind=service",
  },
  enterprise: {
    badge: "合作企业",
    title: "合作承运与物流企业目录",
    subtitle: "展示经公共运营审核公开的企业简介、服务方式、覆盖区域与公开联系方式。",
    endpoint: "GET /api/cores/multimodal/public/portal/content?contentKind=enterprise",
  },
  opportunity: {
    badge: "企业合作",
    title: "长期合作机会与在线提案",
    subtitle: "面向物流企业、技术服务商与仓储资源方的公开合作机会，查看受理期限与材料要求。",
    endpoint: "GET /api/cores/multimodal/public/portal/content?contentKind=opportunity",
  },
  download: {
    badge: "应用下载",
    title: "客户端版本与安装说明",
    subtitle: "按 Android 与 iOS 分别展示当前已核准的真实发布版本、权限声明、安装指引与核验下载入口。",
    endpoint: "GET /api/cores/multimodal/public/portal/content?contentKind=download",
  },
  external_link: {
    badge: "外部服务",
    title: "经核准的第三方业务与友情链接",
    subtitle: "查看平台公共运营审核发布的口岸、通关及外部综合服务入口，打开前自动核对当前发布状态。",
    endpoint: "GET /api/cores/multimodal/public/portal/content?contentKind=external_link",
  },
};

const localPath = (value: string) => {
  if (!/^\/(?!\/)/.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) throw new Error("当前站点路径不可用");
  return value;
};

function canonicalUrl(origin: string, path: string) {
  const root = new URL(origin);
  const loopback = root.protocol === "http:" && (root.hostname === "127.0.0.1" || root.hostname === "localhost" || root.hostname === "[::1]");
  if ((root.protocol !== "https:" && !loopback) || root.username || root.password || root.pathname !== "/" || root.search || root.hash) {
    throw new Error("公开站点地址未登记");
  }
  return new URL(localPath(path), root.origin).toString();
}

function RichBody({ value }: { value: string }) {
  const nodes = parseClientRichText(value);
  const render = (list: ClientRichTextNode[], prefix: string): ReactNode =>
    list.map((node, index) =>
      node.type === "text"
        ? node.text
        : createElement(
            node.name === "a" ? "span" : node.name,
            { key: `${prefix}:${index}` },
            ["hr", "br"].includes(node.name) ? undefined : render(node.children, `${prefix}:${index}`),
          ),
    );
  return <div className="mm-detail-body">{nodes ? render(nodes, "body") : value.split("\n").map((line, i) => <p key={i}>{line}</p>)}</div>;
}

export function PortalDirectoryPage({
  host,
  onBackHome,
}: {
  host: PortalPublicHost;
  onBackHome?: () => void;
}) {
  const { location } = host;
  const [generation, setGeneration] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | undefined>();
  const [page, setPage] = useState<PublicPage | undefined>();
  const [schedules, setSchedules] = useState<PublicSchedules | undefined>();
  const [content, setContent] = useState<PublicContent | undefined>();
  const [comments, setComments] = useState<PublicComments>([]);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [searchDraft, setSearchDraft] = useState(location.search ?? "");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSearchDraft(location.search ?? "");
  }, [location.search, location.section]);

  useEffect(() => {
    const controller = new AbortController();
    setContent(undefined);
    setPage(undefined);
    setSchedules(undefined);
    setComments([]);
    setError(undefined);
    setLoading(true);

    const run = async () => {
      if (location.section === "schedules") {
        const data = await host.http.get(
          "/public/portal/schedules",
          {
            offset: location.offset ?? 0,
            limit: 20,
            mode: location.mode,
            search: location.search,
            fromNodeId: location.fromNodeId,
            toNodeId: location.toNodeId,
            fromTime: location.fromTime,
            toTime: location.toTime,
            sort: "departure_asc",
          },
          controller.signal,
        );
        const parsed = PublicPortalSchedules.parse(data);
        if (!controller.signal.aborted) setSchedules(parsed);
      } else if (location.id) {
        const id = PortalReference.shape.id.parse(location.id);
        const data = PublicPortalContent.parse(
          await host.http.get(`/public/portal/content/${id}`, { archive: location.archive ?? false, revision: location.revision }, controller.signal),
        );
        if (data.id !== id || data.contentKind !== location.section || (location.revision !== undefined && data.revision !== location.revision)) {
          throw new Error("内容范围已变化");
        }
        let nextComments: PublicComments = [];
        if (data.commentsEnabled) {
          nextComments = PublicPortalComments.parse(await host.http.get(`/public/portal/content/${id}/comments`, {}, controller.signal));
        }
        if (!controller.signal.aborted) {
          setContent(data);
          setComments(nextComments);
        }
      } else {
        const query = PortalPageQuery.parse({
          offset: location.offset ?? 0,
          limit: 20,
          search: location.search,
          contentKind: ContentKind.parse(location.section),
          categoryId: location.categoryId,
          archive: location.archive ?? false,
          sort: location.sort ?? "public",
          windowDays: location.windowDays ?? "7",
          year: location.year,
          month: location.month,
          enterpriseId: location.enterpriseId,
          cooperationType: location.cooperationType,
          serviceType: location.serviceType,
          from: location.from,
          until: location.until,
        });
        const [result, rawCategories] = await Promise.all([
          host.http.get("/public/portal/content", query, controller.signal),
          host.http.get("/public/portal/categories", {}, controller.signal),
        ]);
        const parsed = PublicPortalPage.parse(result);
        const choices = PublicPortalCategoryPage.parse(rawCategories);
        if (!controller.signal.aborted) {
          setPage(parsed);
          setCategories(choices.rows.filter(c => c.contentKinds.includes(ContentKind.parse(location.section))));
        }
      }
    };

    void run()
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err : new Error("读取失败"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [host.http, location, generation]);

  const meta = SECTION_META[location.section];
  const retry = () => setGeneration(v => v + 1);
  const total = page?.total ?? schedules?.total ?? 0;
  const offset = location.offset ?? 0;

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    host.navigate({ ...location, offset: 0, search: searchDraft.trim() || undefined });
  };

  const sectionIcon = () => {
    switch (location.section) {
      case "news":
      case "announcement":
        return <Newspaper size={22} />;
      case "schedules":
        return <CalendarClock size={22} />;
      case "service":
        return <Layers size={22} />;
      case "enterprise":
        return <Building2 size={22} />;
      case "opportunity":
        return <Handshake size={22} />;
      case "download":
        return <Smartphone size={22} />;
      case "external_link":
        return <ExternalLink size={22} />;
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
                items={
                  content
                    ? [
                        { label: "首页", onClick: onBackHome },
                        { label: meta.badge, onClick: () => host.navigate({ ...location, id: undefined, revision: undefined }) },
                        { label: content.title },
                      ]
                    : [
                        { label: "首页", onClick: onBackHome },
                        { label: meta.badge },
                      ]
                }
              />
            </div>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <Badge tone="neutral">{meta.badge}</Badge>
            <Button type="button" variant="ghost" size="sm" onClick={retry}>
              <RefreshCw size={14} /> 刷新数据
            </Button>
          </div>
          <h1>{content ? content.title : meta.title}</h1>
          <p>{content ? content.summary : meta.subtitle}</p>
        </div>
      </section>

      <section className="mm-section">
        <div className="mm-container">
          {location.id && (
            <div style={{ marginBottom: 20 }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => host.navigate({ ...location, id: undefined, revision: undefined })}
              >
                <ArrowLeft size={14} /> 返回列表
              </Button>
            </div>
          )}

          {!location.id && (
            <div className="mm-surface-card" style={{ marginBottom: 24 }}>
              <div className="mm-toolbar" style={{ marginBottom: location.section === "schedules" || categories.length > 0 ? 16 : 0 }}>
                {location.section === "schedules" ? (
                  <div className="mm-scroll-x">
                    <SegmentedControl
                      value={location.mode ?? "all"}
                      onValueChange={val => host.navigate({ ...location, offset: 0, mode: val === "all" ? undefined : val })}
                      options={[
                        { value: "all", label: "全部方式" },
                        { value: "air", label: "空运航班" },
                        { value: "water", label: "水运船期" },
                        { value: "rail", label: "铁运班列" },
                        { value: "road", label: "公路干线" },
                      ]}
                    />
                  </div>
                ) : (
                  <div className="mm-pill-row">
                    {(["public", "latest", "popular"] as const).map(sortKey => (
                      <button
                        key={sortKey}
                        type="button"
                        className="mm-pill"
                        data-active={(location.sort ?? "public") === sortKey}
                        onClick={() => host.navigate({ ...location, offset: 0, sort: sortKey })}
                      >
                        {sortKey === "public" ? "公共排序" : sortKey === "latest" ? "最新发布" : "热门资讯"}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="mm-pill"
                      data-active={Boolean(location.archive)}
                      onClick={() => host.navigate({ ...location, offset: 0, archive: !location.archive })}
                    >
                      {location.archive ? "正在查看归档" : "查看历史归档"}
                    </button>
                  </div>
                )}

                <form onSubmit={handleSearchSubmit} style={{ display: "flex", gap: 8, alignItems: "flex-end", flex: "1 1 280px", maxWidth: 420 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <SearchField
                      label="关键词检索"
                      placeholder={location.section === "schedules" ? "班号 / 航次 / 港口 / 站名" : "输入标题或关键词"}
                      value={searchDraft}
                      onValueChange={setSearchDraft}
                    />
                  </div>
                  <Button type="submit" variant="primary" size="md">
                    <Search size={14} /> 查询
                  </Button>
                </form>
              </div>

              {location.section === "service" && (
                <div className="mm-pill-row" style={{ marginTop: 12 }}>
                  {[
                    ["", "全部服务"],
                    ["transport", "运输方案"],
                    ["storage", "仓储服务"],
                    ["insurance", "保险服务"],
                    ["tracking", "货物跟踪"],
                    ["customs", "报关通关"],
                    ["consulting", "业务咨询"],
                  ].map(([val, label]) => (
                    <button
                      key={val || "all"}
                      type="button"
                      className="mm-pill"
                      data-active={(location.serviceType ?? "") === val}
                      onClick={() => host.navigate({ ...location, offset: 0, serviceType: val || undefined })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {location.section === "opportunity" && (
                <div className="mm-pill-row" style={{ marginTop: 12 }}>
                  {[
                    ["", "全部合作"],
                    ["logistics", "物流企业合作"],
                    ["technology", "技术服务商"],
                    ["storage", "仓储资源合作"],
                    ["other", "其他合作"],
                  ].map(([val, label]) => (
                    <button
                      key={val || "all"}
                      type="button"
                      className="mm-pill"
                      data-active={(location.cooperationType ?? "") === val}
                      onClick={() => host.navigate({ ...location, offset: 0, cooperationType: val || undefined })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {categories.length > 0 && (
                <div className="mm-pill-row" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="mm-pill"
                    data-active={!location.categoryId}
                    onClick={() => host.navigate({ ...location, offset: 0, categoryId: undefined })}
                  >
                    全部分类
                  </button>
                  {categories.map(cat => (
                    <button
                      key={cat.id}
                      type="button"
                      className="mm-pill"
                      data-active={location.categoryId === cat.id}
                      onClick={() => host.navigate({ ...location, offset: 0, categoryId: cat.id })}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {loading && <div className="mm-notice-box" role="status">正在加载栏目内容…</div>}

          {location.section === "download" && !location.id && (
            <div className="mm-surface-card mm-app-preview-card" style={{ marginBottom: 24 }}>
              <div style={{ display: "grid", gap: 14 }}>
                <div>
                  <Badge tone="neutral">移动端货主助手</Badge>
                </div>
                <h2 style={{ margin: 0, fontSize: "clamp(20px, 2.4vw, 26px)", fontWeight: 600, letterSpacing: "-0.02em" }}>
                  随时随地掌握货物在途动态与签收进度
                </h2>
                <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.65, color: "var(--text-secondary)" }}>
                  支持 Android 与 iOS 设备安装使用，接收发运、到港、换装与异常提醒；未安装客户端时亦可直接通过移动浏览器访问完整货主中心。
                </p>
                <div className="mm-meta-row">
                  <span>实时运踪推送</span>
                  <span>扫码核验签收</span>
                  <span>对账单随时查阅</span>
                </div>
              </div>
              <div className="mm-phone-frame" role="img" aria-label="移动端应用界面视觉占位图">
                <div>
                  <div className="mm-phone-notch" />
                  <div className="mm-visual-frame" style={{ aspectRatio: "4 / 5", padding: 12 }}>
                    <div className="mm-visual-frame-grid" aria-hidden="true" />
                    <div className="mm-visual-frame-top">
                      <span className="mm-visual-tag">
                        <ImageIcon size={11} /> App 界面图位
                      </span>
                    </div>
                    <div className="mm-visual-frame-bottom">
                      <span className="mm-visual-caption">移动端实景预览</span>
                    </div>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", textAlign: "center", paddingTop: 10 }}>
                  Zelo 联运客户端 · 9:14 视觉占位
                </div>
              </div>
            </div>
          )}

          {!loading && error && (
            <EmptyState
              icon={sectionIcon()}
              title="当前栏目内容正在同步中"
              description="暂时未能加载公开发布资料，请稍后点击刷新重试，或先浏览其他服务栏目。"
              action={<Button type="button" variant="secondary" size="sm" onClick={retry}>重新读取</Button>}
            />
          )}

          {!loading && !error && content && (
            <article className="mm-surface-card mm-detail-article">
              <div className="mm-meta-row">
                <Badge tone="neutral">{content.categoryName}</Badge>
                <span>来源：{content.sourceName}</span>
                <span>发布于：{content.publishedAt}</span>
                <span>版本 {content.revision}</span>
                {content.archived && <Badge tone="warning" size="sm">历史归档</Badge>}
              </div>

              <RichBody value={content.body} />

              {content.details.length > 0 && (
                <div className="mm-notice-box" style={{ marginTop: 20 }}>
                  <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px 20px", margin: 0 }}>
                    {content.details.map((item, i) => (
                      <div key={i}>
                        <dt style={{ fontSize: 12, color: "var(--text-muted)" }}>{item.label}</dt>
                        <dd style={{ margin: "2px 0 0", fontWeight: 500, color: "var(--foreground)" }}>{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {content.media.length > 0 && (
                <div className="mm-grid-2" style={{ marginTop: 20 }}>
                  {content.media.map((media, index) => (
                    <figure key={index} className="mm-surface-card" style={{ margin: 0 }}>
                      {media.path ? (
                        media.kind === "image" || media.kind === "chart" ? (
                          <img
                            src={localPath(host.href({ kind: "media", id: content.id, revision: content.revision, mediaIndex: index }))}
                            alt={media.caption}
                            loading="lazy"
                            style={{ width: "100%", borderRadius: 10 }}
                          />
                        ) : media.kind === "video" ? (
                          <video
                            controls
                            preload="none"
                            src={localPath(host.href({ kind: "media", id: content.id, revision: content.revision, mediaIndex: index }))}
                            style={{ width: "100%", borderRadius: 10 }}
                          />
                        ) : (
                          <a href={localPath(host.href({ kind: "media", id: content.id, revision: content.revision, mediaIndex: index }))}>
                            <FileText size={15} /> 查看公开附件
                          </a>
                        )
                      ) : (
                        <p style={{ margin: 0, color: "var(--text-secondary)" }}>该媒体文件当前不可用</p>
                      )}
                      <figcaption style={{ marginTop: 8, fontSize: 12, color: "var(--text-secondary)" }}>{media.caption}</figcaption>
                    </figure>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const url = canonicalUrl(host.siteOrigin, host.href({ kind: "share", id: content.id, revision: content.revision }));
                    void navigator.clipboard?.writeText(url);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  <Share2 size={14} /> {copied ? "已复制公开分享链接" : "复制分享链接"}
                </Button>

                {content.target && content.targetAvailable && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const targetHref = canonicalUrl(host.siteOrigin, host.href({ kind: content.target!, id: content.id, revision: content.revision }));
                      window.location.assign(targetHref);
                    }}
                  >
                    {content.target === "download" ? <Download size={14} /> : <ExternalLink size={14} />}
                    {content.target === "download" ? "核验并下载此版本" : "访问已核准外部服务"}
                  </Button>
                )}

                {content.opportunity && !content.archived && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={Date.parse(content.opportunity.deadline) <= Date.now()}
                    onClick={() => host.enterClient({ routeId: "portal-cooperation-request", params: { id: content.id, revision: String(content.revision) } })}
                  >
                    {Date.parse(content.opportunity.deadline) <= Date.now() ? "新申请已截止" : "登录并提交合作申请"}
                  </Button>
                )}

                {content.serviceRequest && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => host.enterClient({ routeId: content.serviceRequest!.routeId, params: { enterpriseId: content.serviceRequest!.enterpriseId } })}
                  >
                    登录后填写定制服务需求
                  </Button>
                )}

                {content.contentKind === "enterprise" && content.enterpriseId && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => host.navigate({ section: "service", enterpriseId: content.enterpriseId! })}
                  >
                    查看该企业已发布服务
                  </Button>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => host.enterClient({ routeId: "message-news-subscription", params: { categoryId: content.categoryId } })}
                >
                  登录后订阅该分类
                </Button>
              </div>

              {content.commentsEnabled && (
                <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 16 }}>审核通过的评论与回复（{comments.filter(c => c.state === "approved").length}）</h3>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => host.enterClient({ routeId: "portal-comments", params: { id: content.id } })}
                    >
                      登录后参与评论
                    </Button>
                  </div>
                  <div style={{ display: "grid", gap: 10 }}>
                    {comments
                      .filter(c => c.state === "approved")
                      .map(comment => (
                        <div key={comment.id} className="mm-notice-box">
                          <div className="mm-meta-row" style={{ marginBottom: 4 }}>
                            <strong style={{ color: "var(--foreground)" }}>{comment.author}</strong>
                            <span>{comment.createdAt}</span>
                          </div>
                          <p style={{ margin: 0, color: "var(--foreground)" }}>{comment.body}</p>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </article>
          )}

          {!loading && !error && schedules && (
            <ScheduleCards rows={schedules.rows} enterClient={host.enterClient} />
          )}

          {!loading && !error && page && (
            <div style={{ display: "grid", gap: 20 }}>
              {location.section === "download" && (
                <div className="mm-grid-2">
                  {(["android", "ios"] as const).map(os => {
                    const matched = page.rows.find(row => row.details.some(d => d.label === "系统" && d.value.toLowerCase() === os));
                    return (
                      <div key={os} className="mm-surface-card">
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                          <h3 style={{ margin: 0, fontSize: 18 }}>{os === "android" ? "Android 客户端" : "iOS 客户端"}</h3>
                          <Badge tone={matched ? "success" : "neutral"}>{matched ? "已发布" : "尚未提供"}</Badge>
                        </div>
                        {matched ? (
                          <>
                            <p style={{ margin: "0 0 12px", fontSize: 14, color: "var(--text-secondary)" }}>{matched.summary}</p>
                            <Button type="button" variant="primary" size="sm" onClick={() => host.navigate({ ...location, id: matched.id, revision: matched.revision })}>
                              <Download size={14} /> 查看版本说明与下载
                            </Button>
                          </>
                        ) : (
                          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
                            当前公共运营尚未发布 {os === "android" ? "Android" : "iOS"} 正式安装包，您可直接通过响应式网页端访问完整货主中心功能。
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {page.rows.length === 0 ? (
                <EmptyState
                  icon={sectionIcon()}
                  title="当前筛选条件下暂无公开发布资料"
                  description="您可以调整关键词或分类条件，或稍后刷新查看公共运营新发布的内容。"
                />
              ) : (
                <div className="mm-grid-2">
                  {page.rows.map(row => (
                    <article key={`${row.id}:${row.revision}`} className="mm-surface-card mm-surface-card-interactive" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14 }}>
                      <div style={{ display: "grid", gap: 12 }}>
                        {(location.section === "news" || location.section === "service" || location.section === "enterprise") && (
                          <div className="mm-visual-frame mm-visual-frame-wide" role="img" aria-label={`${row.title}封面占位图`}>
                            <div className="mm-visual-frame-grid" aria-hidden="true" />
                            <div className="mm-visual-frame-top">
                              <span className="mm-visual-tag">
                                <ImageIcon size={11} /> 封面图位
                              </span>
                              <span className="mm-visual-ratio">16:9</span>
                            </div>
                            <div className="mm-visual-frame-bottom">
                              <span className="mm-visual-caption">{row.categoryName}</span>
                            </div>
                          </div>
                        )}
                        <div className="mm-meta-row" style={{ marginBottom: 8 }}>
                          <Badge tone="neutral" size="sm">{row.categoryName}</Badge>
                          {row.priority > 0 && <Badge tone="info" size="sm">置顶</Badge>}
                          <span>{row.publishedAt}</span>
                        </div>
                        <h3 style={{ margin: "0 0 8px", fontSize: 17, fontWeight: 600, color: "var(--foreground)" }}>{row.title}</h3>
                        <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.6 }}>{row.summary}</p>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>来源：{row.sourceName} · v{row.revision}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => host.navigate({ ...location, id: row.id, revision: row.revision })}
                        >
                          查看详情 <ArrowRight size={14} />
                        </Button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {!location.id && !loading && !error && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 24 }}>
              <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>共 {total} 条记录</span>
              <div style={{ display: "flex", gap: 8 }}>
                <Button type="button" variant="secondary" size="sm" disabled={!offset} onClick={() => host.navigate({ ...location, offset: Math.max(0, offset - 20) })}>
                  上一页
                </Button>
                <Button type="button" variant="secondary" size="sm" disabled={offset + 20 >= total} onClick={() => host.navigate({ ...location, offset: offset + 20 })}>
                  下一页
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function ScheduleCards({ rows, enterClient }: { rows: PublicSchedule[]; enterClient: PortalPublicHost["enterClient"] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<CalendarClock size={22} />}
        title="暂无符合条件的公开班期"
        description="请尝试切换运输方式（空运 / 水运 / 铁运 / 公路）或放宽关键词检索条件。"
      />
    );
  }

  return (
    <div className="mm-grid-2">
      {rows.map(row => (
        <article key={`${row.id}:${row.version}`} className="mm-surface-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
              <Badge tone="neutral" size="sm">{row.code}</Badge>
              <Badge tone={row.movementState === "cancelled" ? "danger" : row.movementState === "delayed" ? "warning" : "success"} size="sm">
                {row.movementState === "cancelled" ? "已取消" : row.movementState === "delayed" ? "已知晚点" : "计划班期"}
              </Badge>
            </div>
            <h3 style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 600 }}>{row.title}</h3>
            <p style={{ margin: "0 0 10px", fontSize: 14, fontWeight: 500, color: "var(--foreground)" }}>
              {row.from.title} → {row.to.title}
            </p>
            <div className="mm-meta-row">
              <span>承接企业：{row.enterpriseName}</span>
              <span>出发：{row.departureAt}</span>
              <span>到达：{row.arrivalAt}</span>
              <span>截单：{row.cutoffAt ?? "未提供"}</span>
            </div>
            <div className="mm-notice-box" style={{ marginTop: 12 }}>
              {row.capacities.map(c => `${c.unit}：申报 ${c.declared ?? "未知"} / 确认 ${c.confirmed ?? "未知"}`).join("；") || "动态配额待受理企业核实"}
              <div style={{ marginTop: 4, fontSize: 12 }}>
                来源：{row.source.provider} · {row.source.observedAt} · {row.source.connectionStatus === "not_connected" ? "人工登记" : row.source.connectionStatus}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button type="button" variant="primary" size="sm" disabled={!row.bookingAvailable} onClick={() => enterClient(row.booking)}>
              {row.bookingAvailable ? "登录后申请此班期" : "当前不可申请"}
            </Button>
          </div>
        </article>
      ))}
    </div>
  );
}
