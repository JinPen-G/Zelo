/** Controlled context picker. Hosts provide permitted options and their original
 * switch command; presentation never creates an authenticated identity. */
import { useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { HugeiconsIcon } from "@hugeicons/react";
import { UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { SidebarMenu, SidebarMenuItem, SidebarMenuButton, useSidebar } from "./runtime/sidebar";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuItem } from "./runtime/dropdown-menu";

export interface ShellContextOption { id: string; name: string; description?: string; icon?: ReactNode }
export function NativeContextSwitcher({ title, fullTitle = title, subtitle, brand, brandUnframed, compact = true, options, value, label, onChange, onError }: {
  title: string; fullTitle?: string; subtitle: string; brand: ReactNode; brandUnframed?: boolean; compact?: boolean;
  options: ShellContextOption[]; value: string; label: string;
  onChange: (id: string) => void | Promise<void>; onError?: () => void;
}) {
  const { isMobile, state, setOpenMobile } = useSidebar();
  const [switching, setSwitching] = useState(false), switchingNow = useRef(false);
  const fullName = `${title === fullTitle ? title : `${title} · ${fullTitle}`} · ${subtitle}`;
  const triggerClass = compact ? "rental-workspace-trigger" : "";
  // 侧栏展开与移动端在触发器正下方弹出，与向下箭头方向一致；收起图标栏态向右侧展开。
  const popupSide = !isMobile && state === "collapsed" ? "right" : "bottom";
  const popupOffset = popupSide === "right" ? 8 : 6;
  const identity = <><div data-sidebar="brand-mark" data-brand-unframed={brandUnframed || undefined}
    className={`flex aspect-square size-8 items-center justify-center${brandUnframed ? "" : " rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"}`}>{brand}</div>
    {compact ? <span className="rental-workspace-identity">
      <span className="rental-workspace-tenant-name" title={fullTitle}>{title}</span>
      <span className="rental-workspace-name" title={subtitle}>{subtitle}</span>
    </span> : <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium" title={fullTitle}>{title}</span><span className="truncate text-xs">{subtitle}</span></div>}</>;
  const change = async (id: string) => {
    if (id === value || switchingNow.current || !options.some(option => option.id === id)) return;
    switchingNow.current = true; setSwitching(true);
    try { await onChange(id); setOpenMobile(false); }
    catch { onError?.(); }
    finally { switchingNow.current = false; setSwitching(false); }
  };
  if (options.length < 2) return <SidebarMenu className={compact ? "rental-workspace-menu" : undefined}><SidebarMenuItem>
    <SidebarMenuButton size="lg" className={triggerClass} render={<div role="group" tabIndex={compact ? 0 : undefined} aria-label={fullName} title={fullName} />}>{identity}</SidebarMenuButton>
  </SidebarMenuItem></SidebarMenu>;
  return <SidebarMenu className={compact ? "rental-workspace-menu" : undefined}><SidebarMenuItem><DropdownMenu>
    <DropdownMenuTrigger aria-label={fullName} title={fullName} disabled={switching}
      render={<SidebarMenuButton size="lg" className={`${triggerClass} data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground`} />}>
      {identity}{compact ? <ChevronDown size={14} strokeWidth={1.75} className="rental-workspace-chevron" aria-hidden="true" /> : <HugeiconsIcon icon={UnfoldMoreIcon} strokeWidth={2} className="ml-auto" />}
    </DropdownMenuTrigger>
    <DropdownMenuContent className={`w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg${compact ? " rental-workspace-popup" : ""}`} align="start" side={popupSide} sideOffset={popupOffset}>
      <DropdownMenuGroup className={compact ? "rental-workspace-popup-group" : undefined}>
        <DropdownMenuLabel className={compact ? "rental-workspace-popup-header" : "text-xs text-muted-foreground"}>
          <span className={compact ? "rental-workspace-popup-title" : undefined}>{label}</span>
          {compact && <span className="rental-workspace-popup-count" aria-hidden="true">{options.length}</span>}
        </DropdownMenuLabel>
        {options.map(option => {
          const active = option.id === value;
          return <DropdownMenuItem key={option.id} data-icon-hover="" className={compact ? "rental-workspace-option" : "gap-2 p-2"} disabled={switching}
            aria-label={option.name} aria-current={active ? "true" : undefined} onClick={() => void change(option.id)}>
            {option.icon && <span data-sidebar="workspace-icon" className={compact ? "rental-workspace-option-icon" : "flex size-6 shrink-0 items-center justify-center"}>{option.icon}</span>}
            {compact ? <span className="rental-workspace-option-copy">
              <span className="rental-workspace-option-name">{option.name}</span>
              {option.description && <span className="rental-workspace-option-desc">{option.description}</span>}
            </span> : <span className="truncate">{option.name}</span>}
            {compact && active && <Check size={15} strokeWidth={2.25} className="rental-workspace-option-check" aria-hidden="true" />}
          </DropdownMenuItem>;
        })}
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu></SidebarMenuItem></SidebarMenu>;
}
