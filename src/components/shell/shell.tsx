"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Activity, PanelLeft, PanelRight, Pause } from "lucide-react";
import type { Workspace } from "@/lib/server/chat";
import { active, request, ShellContext, useMedia, useUpdates } from "./client";
import { IconButton } from "./controls";
import { Sidebar, sections } from "./sidebar";
import { EvidenceDrawer } from "./evidence";

export function Shell({ initial, dev, children }: { initial: Workspace; dev: boolean; children: React.ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const evidence = params.get("evidence");
  const tab = params.get("view") ?? (evidence === "activity" ? "Activity" : "Evidence");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileKeyboard, setMobileKeyboard] = useState(false);
  const [evidenceKeyboard, setEvidenceKeyboard] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  const focus = useRef<HTMLElement | null>(null);
  const navHeading = useRef<HTMLHeadingElement>(null);
  const searchOnOpen = useRef(false);
  const mobileQuery = "(max-width: 767px)";
  const mobile = useMedia(mobileQuery);
  const chat = pathname === "/" || pathname.startsWith("/c/");
  const title = pathname.startsWith("/c/") ? data.recent.find(item => pathname === `/c/${item.id}`)?.title :
    sections.find(item => pathname === item.path || pathname.startsWith(`${item.path}/`))?.name;
  const refresh = useCallback(() => {
    request<Workspace>("").then(next => {
      setData(next);
      setOffline(false);
    }).catch(() => setOffline(true));
  }, []);
  useUpdates(refresh, data.activity.some(task => active(task.status)) ? 2500 : 15000);

  const openEvidence = useCallback((id: string | null, section = "Evidence") => {
    const url = new URL(location.href);
    if (Boolean(id) !== url.searchParams.has("evidence")) {
      setEvidenceKeyboard(document.documentElement.dataset.input === "key");
    }
    if (id) {
      if (!url.searchParams.has("evidence")) focus.current = document.activeElement as HTMLElement;
      url.searchParams.set("evidence", id);
    } else {
      url.searchParams.delete("evidence");
    }
    if (id && section !== "Evidence") url.searchParams.set("view", section);
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  }, []);
  const toggleEvidence = useCallback(() => {
    const task = data.activity.find(item => pathname === `/c/${item.conversation_id}`) ?? data.activity[0];
    openEvidence(evidence ? null : task?.id ?? "activity", task ? "Evidence" : "Activity");
  }, [data.activity, evidence, openEvidence, pathname]);
  const toggleSidebar = useCallback(() => {
    if (matchMedia(mobileQuery).matches) {
      setMobileKeyboard(document.documentElement.dataset.input === "key");
      setMobileOpen(open => !open);
    } else setCollapsed(value => !value);
  }, []);

  useLayoutEffect(() => {
    if (!mobile && !collapsed && searchOnOpen.current) {
      document.getElementById("chat-search")?.focus();
      searchOnOpen.current = false;
    }
  }, [mobile, collapsed]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      document.documentElement.dataset.input = "key";
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        toggleSidebar();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCollapsed(false);
        const narrow = matchMedia(mobileQuery).matches;
        const search = document.getElementById("chat-search");
        if (search?.getClientRects().length) {
          search.focus();
        } else {
          searchOnOpen.current = true;
          if (narrow) {
            setMobileKeyboard(true);
            setMobileOpen(true);
          }
        }
      }
      if (event.key === "]" && !(event.target as HTMLElement).closest("input,textarea,[contenteditable]")) toggleEvidence();
    }
    const pointer = () => { document.documentElement.dataset.input = "pointer"; };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", pointer, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", pointer, true);
    };
  }, [toggleEvidence, toggleSidebar]);

  function openNavigation(open: boolean) {
    setMobileKeyboard(document.documentElement.dataset.input === "key");
    setMobileOpen(open);
  }
  const side = <Sidebar close={() => openNavigation(false)} dev={dev} />;
  return (
    <ShellContext.Provider value={{ data, refresh, show: openEvidence }}>
      <div className="shell-root tabular">
        {chat && <a href="#composer" className="shell-skip">Skip to composer</a>}
        {!collapsed && !mobile && <aside className="hidden md:block">{side}</aside>}
        {mobile && <Dialog.Root open={mobileOpen} onOpenChange={openNavigation}>
          <Dialog.Portal>
            <Dialog.Overlay className="shell-overlay" data-keyboard={mobileKeyboard} />
            <Dialog.Content className="shell-mobile" aria-describedby={undefined}
              data-keyboard={mobileKeyboard}
              onOpenAutoFocus={e => {
                e.preventDefault();
                if (searchOnOpen.current) document.getElementById("chat-search")?.focus();
                else navHeading.current?.focus();
                searchOnOpen.current = false;
              }}
              onCloseAutoFocus={e => { e.preventDefault(); document.getElementById("navigation-toggle")?.focus(); }}>
              <Dialog.Title ref={navHeading} tabIndex={-1} className="sr-only">Navigation</Dialog.Title>{side}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="shell-header" data-scrolled={scrolled}>
            <IconButton id="navigation-toggle" label="Toggle navigation" onClick={toggleSidebar} aria-expanded={mobile ? mobileOpen : !collapsed}><PanelLeft /></IconButton>
            <span className="min-w-0 truncate px-1 font-medium">{title || "Chat"}</span>
            <button className="shell-pill ml-auto" onClick={() => openEvidence("activity", "Activity")}>
              {data.paused ? <Pause size={14} /> : <Activity size={16} />}
              {offline ? "Offline" : data.paused ? "Paused" : `${data.running} running`}
            </button>
            <IconButton id="evidence-toggle" label="Toggle evidence" onClick={toggleEvidence} aria-expanded={!!evidence}><PanelRight /></IconButton>
          </header>
          <div className={`min-h-0 flex-1 ${chat ? "overflow-hidden" : "overflow-auto"}`}
            onScrollCapture={event => {
              if (event.target === event.currentTarget || (event.target as HTMLElement).id === "thread-scroll") {
                setScrolled((event.target as HTMLElement).scrollTop > 0);
              }
            }}>
            {children}
          </div>
        </div>
        <EvidenceDrawer id={evidence} tab={tab} keyboard={evidenceKeyboard} close={() => openEvidence(null)}
          returnFocus={() => (focus.current?.isConnected ? focus.current : document.getElementById("evidence-toggle"))?.focus()} />
      </div>
    </ShellContext.Provider>
  );
}
