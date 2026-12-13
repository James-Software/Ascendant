"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useTheme } from "next-themes";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Archive, ArchiveRestore, BookOpen, ChartNoAxesColumn, ChevronDown, Ellipsis, House, ListChecks, LogOut, Monitor, Moon, Orbit, Pause, Pencil, Play, Search, Settings, SquarePen, Sun, Trash2, Users, X } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { Brand } from "./brand";
import { IconButton } from "./controls";
import { command, useShell } from "./client";
import type { Workspace } from "@/lib/server/chat";

export const sections = [
  { path: "/", name: "Home", icon: House },
  { path: "/dreams", name: "Dreams", icon: Orbit },
  { path: "/tasks", name: "Tasks", icon: ListChecks },
  { path: "/collective", name: "Collective", icon: Users },
  { path: "/memory", name: "Memory", icon: BookOpen },
  { path: "/settings", name: "Settings", icon: Settings },
  { path: "/benchmark", name: "Benchmarks", icon: ChartNoAxesColumn },
];

type Recent = Workspace["recent"][number];

function Recents({ close }: { close: () => void }) {
  const { data, refresh } = useShell();
  const pathname = usePathname();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [edit, setEdit] = useState<{ item: Recent; action: "delete" | "rename" } | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const rows = data.recent.filter(r => (query ? r.title.toLowerCase().includes(query.toLowerCase()) : r.archived === archived));

  async function update(item: Recent, action: "delete" | "rename" | "archive", title = "") {
    setPending(true);
    setError("");
    try {
      await command(action === "archive" ? { action, id: item.id, archived: !item.archived } :
        action === "rename" ? { action, id: item.id, title } : { action, id: item.id });
      if (action !== "rename" && pathname === `/c/${item.id}`) router.replace("/");
      setEdit(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col pt-4" aria-label="Conversations">
      <div className="flex items-center justify-between pl-3">
        <h2 className="text-[12px] font-medium tracking-[.01em] text-fg-3">{query ? "Results" : archived ? "Archived" : "Recents"}</h2>
        <IconButton label={archived ? "Show recents" : "Show archived chats"} aria-pressed={archived} onClick={() => { setArchived(!archived); setQuery(""); }}><Archive /></IconButton>
      </div>
      <label className="shell-search">
        <Search size={16} />
        <input id="chat-search" type="search" aria-label="Search chats" placeholder="Search chats" value={query} onChange={e => setQuery(e.target.value)} />
        {!query && <kbd>⌘K</kbd>}
      </label>
      <div className="min-h-0 overflow-y-auto py-1">
        {!rows.length && <p className="px-3 py-2 text-fg-3">{query ? "No matching chats" : archived ? "No archived chats" : "Your chats will appear here."}</p>}
        {rows.map(item => <div key={item.id} className="shell-recent" data-selected={pathname === `/c/${item.id}`}>
          <Link href={`/c/${item.id}`} prefetch={false} onClick={close} className="truncate" aria-current={pathname === `/c/${item.id}` ? "page" : undefined}>{item.title}</Link>
          <Menu.Root>
            <Menu.Trigger className="shell-icon" aria-label={`Options for ${item.title}`}><Ellipsis /></Menu.Trigger>
            <Menu.Portal><Menu.Content className="shell-menu" side="right" align="start" collisionPadding={8}>
              <Menu.Item onSelect={() => setEdit({ item, action: "rename" })}><Pencil />Rename</Menu.Item>
              <Menu.Item onSelect={() => update(item, "archive")}>{item.archived ? <ArchiveRestore /> : <Archive />}{item.archived ? "Restore" : "Archive"}</Menu.Item>
              <Menu.Item className="text-danger" onSelect={() => setEdit({ item, action: "delete" })}><Trash2 />Delete</Menu.Item>
            </Menu.Content></Menu.Portal>
          </Menu.Root>
        </div>)}
        {!edit && error && <p className="px-3 text-danger" role="alert">{error}</p>}
      </div>
      <Dialog.Root open={!!edit} onOpenChange={open => { if (!open) setEdit(null); }}>
        {edit && <Dialog.Portal>
          <Dialog.Overlay className="shell-overlay" />
          <Dialog.Content className="shell-dialog">
            <Dialog.Title className="text-[17px] font-medium">{edit.action === "delete" ? "Delete this chat?" : "Rename chat"}</Dialog.Title>
            <Dialog.Description className="mt-2 text-fg-2">
              {edit.action === "delete" ? "Messages will be permanently deleted. Tasks and receipts remain in Tasks." : "Choose a title for this conversation."}
            </Dialog.Description>
            <form onSubmit={e => { e.preventDefault(); update(edit.item, edit.action, String(new FormData(e.currentTarget).get("title"))); }}>
              {edit.action === "rename" && <input name="title" aria-label="Title" required maxLength={120} defaultValue={edit.item.title} className="shell-input" />}
              <p className="min-h-6 text-danger" role="alert">{error}</p>
              <div className="flex justify-end gap-2">
                <Dialog.Close type="button" className="shell-button">Cancel</Dialog.Close>
                <button disabled={pending} className="shell-button primary">{edit.action === "delete" ? "Delete" : "Save"}</button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>}
      </Dialog.Root>
    </section>
  );
}

export function Sidebar({ close, dev }: { close: () => void; dev: boolean }) {
  const { data, refresh } = useShell();
  const { theme, setTheme } = useTheme();
  const pathname = usePathname();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function togglePause() {
    setError("");
    setSaving(true);
    try {
      await command({ action: "pause", paused: !data.paused });
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const nav = sections.map(({ path, name, icon: Icon }) => (
    <Link className="shell-row" key={path} href={path} prefetch={false} onClick={close}
      aria-current={pathname === path || pathname.startsWith(`${path}/`) ? "page" : undefined}><Icon />{name}</Link>
  ));
  return (
    <div className="shell-nav">
      <div className="flex h-[52px] shrink-0 items-center justify-between pl-3">
        <Brand />
        <span className="md:hidden"><IconButton label="Close navigation" onClick={close}><X /></IconButton></span>
      </div>
      <nav aria-label="Workspace" className="mt-3">
        <Link className="shell-row mb-3 border border-border-strong bg-surface font-medium" href="/" onClick={() => { close(); document.getElementById("composer")?.focus(); }}><SquarePen />New chat</Link>
        {nav.slice(0, 5)}
      </nav>
      <Recents close={close} />
      <div className="mt-2 border-t border-border py-2">
        <button disabled={saving} className="shell-row" onClick={togglePause}>{data.paused ? <Play /> : <Pause />}{data.paused ? "Resume errands" : "Pause errands"}</button>
        {data.paused && <p className="px-3 pb-2 text-[12px] leading-4 text-fg-2">New errands are paused. In-flight errands, Dreams and schedules continue.</p>}
        {error && <p role="alert" className="px-3 text-danger">{error}</p>}
        {nav.slice(5)}
        <Menu.Root>
          <Menu.Trigger className="shell-row">
            <span className="shell-avatar">{data.display_name.trim().slice(0, 1).toUpperCase() || "A"}</span>
            <span className="truncate">{data.display_name || "Account"}</span>
            {dev && <span className="shrink-0 text-[12px] text-fg-3">Dev mode</span>}<ChevronDown className="ml-auto" />
          </Menu.Trigger>
          <Menu.Portal><Menu.Content className="shell-menu" align="start" side="top" sideOffset={4}>
            <Menu.Label className="px-3 py-1 text-[12px] text-fg-3">Appearance</Menu.Label>
            <Menu.RadioGroup value={theme} onValueChange={setTheme}>
              <Menu.RadioItem value="system"><Monitor />System</Menu.RadioItem>
              <Menu.RadioItem value="light"><Sun />Light</Menu.RadioItem>
              <Menu.RadioItem value="dark"><Moon />Dark</Menu.RadioItem>
            </Menu.RadioGroup>
            <Menu.Separator className="my-1 border-t border-border" />
            <Menu.Item onSelect={() => logout()}><LogOut />Sign out</Menu.Item>
          </Menu.Content></Menu.Portal>
        </Menu.Root>
      </div>
    </div>
  );
}
