
import { AnimatedIcon } from "@rental-os/platform-admin/source/components/ui/AnimatedIcon";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@rental-os/platform-admin/source/components/animate-sidebar/runtime/sidebar";
import { useOperator } from "./OperatorContext";
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { useLocale } from "@rental-os/platform-admin/locale";

export function OperatorModeSwitch({ ai, onChange }: { ai: boolean; onChange: (ai: boolean) => void }) {
  const { t, locale } = useLocale();
  const label = ai ? (locale === "en-US" ? "Business management" : "业务管理") : t("Agent工作台");
  return <SidebarMenu><SidebarMenuItem><SidebarMenuButton tooltip={label} onClick={() => onChange(!ai)} data-sound="page">
    <AnimatedIcon name={ai ? "dashboard" : "ai"} /><span>{label}</span>
  </SidebarMenuButton></SidebarMenuItem></SidebarMenu>;

}
export function AiOperatorNavigation({ query }: { query: string }) {
  const operator = useOperator();
  const { setOpenMobile } = useSidebar();
  const select = (action: () => void) => { setOpenMobile(false); action(); };
  const { t } = useLocale();
  const matches = (text: string) => !query.trim() || text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const selected = operator.view === "chat" ? operator.available.some(item => item.id === operator.active.capabilityId && matches(item.name)) ? operator.active.capabilityId : null : operator.view;
  return <Highlight mode="parent" controlledItems value={selected} enabled={selected !== null} hover={false} click={false} containerClassName="rental-sidebar-navigation operator-navigation" className="rental-sidebar-route-highlight">
    <SidebarGroup><SidebarMenu>
      <SidebarMenuItem><SidebarMenuButton tooltip={t("新任务")} onClick={() => select(() => operator.createConversation())} data-sound="press"><AnimatedIcon name="ai" /><span>{t("新任务")}</span></SidebarMenuButton></SidebarMenuItem>
      {([['home', '工作台', 'dashboard'], ['tasks', '我的任务', 'schedule'], ['attention', '待我处理', 'messages'], ['recent', '最近任务', 'messages'], ['plugins', '插件', 'plugins'], ['automations', '自动化任务', 'schedule']] as const).filter(([, title]) => matches(title)).map(([view, title, icon]) => <SidebarMenuItem key={view}>
        <HighlightItem value={view} asChild><div className="rental-sidebar-route-target"><SidebarMenuButton tooltip={title} isActive={operator.view === view} aria-current={operator.view === view ? "page" : undefined} onClick={() => select(() => operator.setView(view))} data-sound="press"><AnimatedIcon name={icon} /><span>{title}</span></SidebarMenuButton></div></HighlightItem>
      </SidebarMenuItem>)}
    </SidebarMenu></SidebarGroup>
    <SidebarGroup><SidebarGroupLabel>经营能力</SidebarGroupLabel><SidebarMenu>
      {operator.available.filter(item => matches(item.name)).map(item => <SidebarMenuItem key={item.id}>
        <HighlightItem value={item.id} asChild><div className="rental-sidebar-route-target"><SidebarMenuButton tooltip={item.name} isActive={operator.view === "chat" && operator.active.capabilityId === item.id} aria-current={operator.view === "chat" && operator.active.capabilityId === item.id ? "page" : undefined} onClick={() => select(() => operator.chooseCapability(item.id))} data-sound="press"><AnimatedIcon name={item.icon} /><span>{item.name}</span></SidebarMenuButton></div></HighlightItem>
      </SidebarMenuItem>)}
    </SidebarMenu></SidebarGroup>
    {operator.capability.nativeScene && <SidebarGroup className="operator-history"><SidebarGroupLabel>当前能力的对话</SidebarGroupLabel><SidebarMenu>
      <SidebarMenuItem><SidebarMenuButton onClick={() => void operator.history('active')}>查看最近对话</SidebarMenuButton></SidebarMenuItem>
      <SidebarMenuItem><SidebarMenuButton onClick={() => void operator.history('archived')}>查看已归档对话</SidebarMenuButton></SidebarMenuItem>
      {operator.capabilityThreads.filter(thread => (thread.messages.length || thread.native || thread.hasOriginal) && matches(thread.title)).map(thread => <SidebarMenuItem key={thread.id}><SidebarMenuButton tooltip={thread.title} onClick={() => select(() => operator.selectConversation(thread.id))} data-sound="press"><AnimatedIcon name="messages" /><span>{thread.group === '已归档' ? '已归档 · ' : ''}{thread.title}</span></SidebarMenuButton></SidebarMenuItem>)}
      {operator.historyPage?.next && <SidebarMenuItem><SidebarMenuButton onClick={() => void operator.history(operator.historyPage!.status, operator.historyPage!.next!)}>加载更多{operator.historyPage.status === 'archived' ? '已归档对话' : '最近对话'}</SidebarMenuButton></SidebarMenuItem>}
    </SidebarMenu></SidebarGroup>}
  </Highlight>;
}
