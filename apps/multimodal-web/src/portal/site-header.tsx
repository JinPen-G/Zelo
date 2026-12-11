/** 直接复用 UIArc 官方 site-header.module.css 样式与动效规范，适配 Vite 零 next/image 运行。 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { ChevronDown, Menu, X } from "lucide-react";
import { motionTokens } from "@/lib/motion-tokens";
import styles from "@/registry/blocks/site-header/site-header.module.css";

export interface PortalHeaderLink {
  label: string;
  description?: string;
  icon?: ReactNode;
}

export interface PortalHeaderItem {
  value: string;
  label: string;
  links?: PortalHeaderLink[];
}

export interface PortalHeaderAction {
  label: string;
  onClick: () => void;
}

export interface PortalSiteHeaderProps {
  brandName: string;
  items: PortalHeaderItem[];
  current?: string;
  onNavigate: (dest: { label: string; section?: string }) => void;
  themeControl?: ReactNode;
  secondaryAction?: PortalHeaderAction;
  primaryAction?: PortalHeaderAction;
  label?: string;
}

export function PortalSiteHeader({
  brandName,
  items,
  current,
  onNavigate,
  themeControl,
  secondaryAction,
  primaryAction,
  label = "主导航",
}: PortalSiteHeaderProps) {
  const id = useId();
  const reduced = !!useReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [openValue, setOpenValue] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const openItem = openValue ? items.find(i => i.value === openValue && i.links?.length) : undefined;

  const scheduleClose = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpenValue(null), 140);
  };

  const cancelClose = () => window.clearTimeout(closeTimer.current);

  return (
    <header
      className={`${styles.header} ${styles.sticky}`}
      data-variant="mega"
      data-scrolled={scrolled ? "" : undefined}
      onMouseLeave={scheduleClose}
      onMouseEnter={cancelClose}
    >
      <div className={styles.inner}>
        <div className={styles.bar}>
          <div className={styles.brandSlot}>
            <button
              type="button"
              className={styles.brand}
              onClick={() => {
                setOpenValue(null);
                setMenuOpen(false);
                onNavigate({ label: "首页" });
              }}
            >
              <span
                className={styles.brandMark}
                aria-hidden="true"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 6,
                  background: "var(--accent)",
                  color: "var(--accent-foreground)",
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                Z
              </span>
              <span>{brandName}</span>
            </button>
          </div>

          <nav className={styles.nav} aria-label={label}>
            <LayoutGroup id={`${id}-nav`}>
              <ul className={styles.navList} onMouseLeave={() => setHovered(null)}>
                {items.map(item => {
                  const hasLinks = Boolean(item.links?.length);
                  const isCurrent = current === item.value;
                  const isOpen = openValue === item.value;
                  return (
                    <li key={item.value} className={styles.navCell}>
                      <button
                        type="button"
                        className={styles.navItem}
                        data-current={isCurrent ? "" : undefined}
                        data-open={isOpen ? "" : undefined}
                        onMouseEnter={() => {
                          setHovered(item.value);
                          cancelClose();
                          if (hasLinks) setOpenValue(item.value);
                          else setOpenValue(null);
                        }}
                        onClick={() => {
                          if (hasLinks) {
                            setOpenValue(prev => (prev === item.value ? null : item.value));
                          } else {
                            setOpenValue(null);
                            onNavigate({ label: item.label, section: item.value });
                          }
                        }}
                      >
                        {hovered === item.value && (
                          <motion.span
                            layoutId={`${id}-hover`}
                            className={styles.hover}
                            transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}
                          />
                        )}
                        <span className={styles.navLabel}>{item.label}</span>
                        {hasLinks && <ChevronDown className={styles.chevron} size={14} strokeWidth={1.75} aria-hidden="true" />}
                        {isCurrent && (
                          <motion.span
                            layoutId={`${id}-indicator`}
                            className={styles.indicator}
                            transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </LayoutGroup>
          </nav>

          <div className={styles.actions}>
            {themeControl && <div className="mm-header-theme-slot">{themeControl}</div>}
            {secondaryAction && (
              <button
                type="button"
                className={`${styles.action} mm-header-desktop-only`}
                data-kind="secondary"
                onClick={() => {
                  setOpenValue(null);
                  secondaryAction.onClick();
                }}
              >
                {secondaryAction.label}
              </button>
            )}
            {primaryAction && (
              <button
                type="button"
                className={`${styles.action} mm-header-desktop-only`}
                data-kind="primary"
                onClick={() => {
                  setOpenValue(null);
                  primaryAction.onClick();
                }}
              >
                {primaryAction.label}
              </button>
            )}
            <button
              type="button"
              className={styles.menuButton}
              aria-label={menuOpen ? "关闭导航菜单" : "打开导航菜单"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(v => !v)}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {openItem && (
          <motion.div
            key={openItem.value}
            initial={reduced ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: "100%",
              background: "var(--surface)",
              borderBottom: "1px solid var(--border)",
              boxShadow: "var(--shadow-floating)",
              padding: "18px 0",
            }}
          >
            <div className="mm-container">
              <div className="mm-grid-2">
                {openItem.links?.map(link => (
                  <button
                    key={link.label}
                    type="button"
                    onClick={() => {
                      setOpenValue(null);
                      onNavigate({ label: link.label, section: openItem.value });
                    }}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 12,
                      padding: "12px 14px",
                      borderRadius: 12,
                      border: "1px solid transparent",
                      background: "transparent",
                      textAlign: "left",
                      cursor: "pointer",
                      color: "var(--foreground)",
                      font: "inherit",
                    }}
                  >
                    {link.icon && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: "var(--surface-muted)",
                          border: "1px solid var(--border)",
                          flex: "none",
                        }}
                      >
                        {link.icon}
                      </span>
                    )}
                    <span>
                      <span style={{ display: "block", fontSize: 14, fontWeight: 600 }}>{link.label}</span>
                      {link.description && (
                        <span style={{ display: "block", marginTop: 2, fontSize: 12.5, color: "var(--text-secondary)" }}>
                          {link.description}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {menuOpen && (
        <div
          style={{
            borderTop: "1px solid var(--border)",
            background: "var(--surface)",
            padding: "14px 20px 20px",
          }}
        >
          <div style={{ display: "grid", gap: 8 }}>
            {items.map(item =>
              item.links?.length ? (
                <div key={item.value} style={{ display: "grid", gap: 4 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", paddingTop: 6 }}>{item.label}</div>
                  {item.links.map(link => (
                    <button
                      key={link.label}
                      type="button"
                      className={styles.navItem}
                      style={{ justifyContent: "flex-start" }}
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate({ label: link.label, section: item.value });
                      }}
                    >
                      {link.label}
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  key={item.value}
                  type="button"
                  className={styles.navItem}
                  style={{ justifyContent: "flex-start" }}
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate({ label: item.label, section: item.value });
                  }}
                >
                  {item.label}
                </button>
              ),
            )}
            {(secondaryAction || primaryAction) && (
              <div className="mm-mobile-drawer-actions">
                {secondaryAction && (
                  <button
                    type="button"
                    className={styles.action}
                    data-kind="secondary"
                    style={{ width: "100%", justifyContent: "center" }}
                    onClick={() => {
                      setMenuOpen(false);
                      secondaryAction.onClick();
                    }}
                  >
                    {secondaryAction.label}
                  </button>
                )}
                {primaryAction && (
                  <button
                    type="button"
                    className={styles.action}
                    data-kind="primary"
                    style={{ width: "100%", justifyContent: "center" }}
                    onClick={() => {
                      setMenuOpen(false);
                      primaryAction.onClick();
                    }}
                  >
                    {primaryAction.label}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
