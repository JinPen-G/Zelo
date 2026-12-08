/** Sidebar-only route snapshots. React keeps one live page; snapshots never
 * retain another page's forms, effects or business requests. Stack geometry is
 * adapted from Animate UI PageTransition (source/permission in sources.json).
 */
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useReducedMotion } from "motion/react";
import { pickInteractionSound, playInteractionSound } from "../../features/sound/soundService";
import "./WorkspaceNavigation.css";
import { useContentTransition } from "./ContentTransition";

const NavigationContext = createContext({ suppressPageEnter: false, ready: (_path: string) => {} });
export const WorkspaceNavigationProvider = NavigationContext.Provider;
export function useWorkspaceEntry() { return useContext(NavigationContext).suppressPageEnter; }

/** Inside Suspense: resolve only after the destination's route module commits,
 * not when the lazy-loading fallback first replaces the old page. */
export function WorkspaceRouteReady({ children }: { children: ReactNode }) {
  const { pathname } = useLocation(), { ready } = useContext(NavigationContext);
  useLayoutEffect(() => { ready(pathname); }, [pathname, ready]);
  return children;
}

type Capture = { finished: Promise<void>; skipTransition: () => void };
type Pending = { target: string; from: string; release: () => void };
const ROOT_MARK = "data-workspace-navigation";

export function useWorkspaceNavigation(container: RefObject<HTMLElement | null>, sidebar?: RefObject<HTMLElement | null>, identity?: string) {
  const navigate = useNavigate(), { pathname } = useLocation(), reduced = useReducedMotion();
  const owner = useId();
  const enter = useContentTransition();
  const enteredPath = useRef<string | null>(null);
  const mounted = useRef(true), generation = useRef(0), navigationRequest = useRef(0);
  const capture = useRef<Capture | null>(null), pending = useRef<Pending | null>(null);
  const restore = useRef<(() => void) | null>(null), deadline = useRef<number | undefined>(undefined);
  const stop = useCallback(() => {
    ++generation.current;
    capture.current?.skipTransition(); capture.current = null;
    pending.current?.release(); pending.current = null;
    window.clearTimeout(deadline.current); deadline.current = undefined;
    restore.current?.(); restore.current = null;
    if (document.documentElement.getAttribute(ROOT_MARK) === owner) document.documentElement.removeAttribute(ROOT_MARK);
  }, [owner]);
  useLayoutEffect(() => {
    ++navigationRequest.current;
    stop();
    enteredPath.current = null;
  }, [identity, stop]);
  useEffect(() => { if (reduced) stop(); }, [reduced, stop]);
  useEffect(() => {
    mounted.current = true;
    const hide = () => { if (document.hidden) stop(); };
    window.addEventListener("resize", stop);
    document.addEventListener("visibilitychange", hide);
    return () => { mounted.current = false; ++navigationRequest.current; stop(); window.removeEventListener("resize", stop); document.removeEventListener("visibilitychange", hide); };
  }, [stop]);

  useEffect(() => {
    // Chrome retargets clicks to <html> during the snapshot capture itself.
    // Replay only a primary click inside a currently visible sidebar menu item,
    // through that item's original handler (including its route/permission rules).
    const replayShellClick = (event: MouseEvent) => {
      const host = sidebar?.current;
      if (!host || event.target !== document.documentElement || event.button !== 0 || !event.detail
        || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
        || document.documentElement.getAttribute(ROOT_MARK) !== owner) return;
      const bounds = host.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
      const item = Array.from(host.querySelectorAll<HTMLElement>('[data-route], [role="menuitem"], [data-sidebar="menu-button"][aria-haspopup="menu"]')).find(node => {
        const rect = node.getBoundingClientRect();
        return !node.matches('[aria-disabled="true"], .ant-menu-item-disabled') && rect.width > 0 && rect.height > 0
          && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      });
      if (item) {
        event.preventDefault(); event.stopPropagation();
        // The original trusted click targets <html>; its replay is synthetic and
        // correctly ignored by GlobalInteractionSounds. Emit once via the same preference gate.
        if (event.isTrusted) void playInteractionSound(pickInteractionSound(item));
        item.click();
      }
    };
    document.addEventListener("click", replayShellClick, true);
    return () => document.removeEventListener("click", replayShellClick, true);
  }, [owner, sidebar]);

  const ready = useCallback((path: string) => {
    const waiting = pending.current;
    if (!waiting) {
      if (enteredPath.current !== path) {
        enteredPath.current = path;
        enter(container.current);
      }
      return;
    }
    if (path === waiting.target) {
      enteredPath.current = path;
      container.current?.scrollTo({ top: 0, left: 0 });
      waiting.release(); pending.current = null;
    } else if (path !== waiting.from) {
      stop(); // Redirect/another navigation wins.
      enteredPath.current = path;
      enter(container.current);
    }
  }, [container, enter, stop]);

  const fromSidebar = useCallback((target: string) => {
    const request = ++navigationRequest.current;
    stop();
    const node = container.current;
    // Existing dialogs (including mobile navigation) own their own exit. Never
    // freeze them into a page snapshot or interrupt a theme transition.
    const externalTransition = (document as Document & { activeViewTransition?: Capture }).activeViewTransition;
    if (!node || target === pathname || reduced || !document.startViewTransition || document.hidden
      || document.querySelector('[role="dialog"]') || externalTransition) {
      navigate(target); return;
    }
    const version = generation.current;
    const root = document.documentElement;
    const wasInert = node.inert;
    node.inert = true;
    node.setAttribute("data-workspace-page-transition", "");
    root.setAttribute(ROOT_MARK, owner);
    restore.current = () => { node.inert = wasInert; node.removeAttribute("data-workspace-page-transition"); };
    const committed = new Promise<void>(release => { pending.current = { target, from: pathname, release }; });
    try {
      const transition = document.startViewTransition(async () => {
        // Resize/hiding cancels only the animation. It must not eat an accepted
        // click before the browser runs this callback; only a newer click wins.
        if (!mounted.current || navigationRequest.current !== request) return;
        navigate(target);
        await committed;
      });
      // Interrupting a superseded navigation rejects ready even when finished is handled.
      void transition.ready.catch(() => {});
      capture.current = transition;
      // Slow modules/errors must never hold the document's rendering lock.
      deadline.current = window.setTimeout(() => { if (generation.current === version) stop(); }, 2000);
      void transition.finished.catch(() => {}).finally(() => { if (generation.current === version) stop(); });
    } catch {
      stop(); navigate(target);
    }
  }, [container, navigate, owner, pathname, reduced, stop]);

  // The workspace owns every route entrance; legacy page wrappers must not fade again.
  return { fromSidebar, context: useMemo(() => ({ suppressPageEnter: true, ready }), [ready]) };
}
