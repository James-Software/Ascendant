"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpRight, ListChecks, Moon, Phone, ReceiptText, Square } from "lucide-react";
import type { Thread } from "@/lib/server/chat";
import { active, command, request, time, useShell, useUpdates } from "@/components/shell/client";
import { Approval } from "./approval";
import "./chat.css";

const suggestion = "Pay my Bayview Power bill (fixture)";

function Welcome({ select }: { select: (text: string) => void }) {
  const { data, show } = useShell();
  const [greeting, setGreeting] = useState("Hello");
  useEffect(() => {
    let hour = new Date().getHours();
    try {
      hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: data.timezone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
    } catch {}
    const timer = requestAnimationFrame(() => setGreeting(hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"));
    return () => cancelAnimationFrame(timer);
  }, [data.timezone]);
  const firstName = data.display_name.trim().split(/\s/)[0];
  return (
    <div className="chat-welcome">
      <h1>{greeting}{firstName ? `, ${firstName}` : ""}</h1>
      <p className="mb-6 mt-2 text-fg-2">What can I take off your plate?</p>
      <div className="chat-suggestions">
        <button onClick={() => select(suggestion)}><ReceiptText />{suggestion}<ArrowUpRight /></button>
        <Link href="/tasks"><ListChecks />Review my tasks<ArrowUpRight /></Link>
        <Link href="/dreams"><Moon />Plan a Dream<ArrowUpRight /></Link>
      </div>
      {(data.running > 0 || data.lesson || data.next) && <div className="chat-brief">
        {data.running > 0 && <button onClick={() => show("activity", "Activity")}>{data.running} running</button>}
        {data.lesson && <Link className="min-w-0 truncate" href="/collective">Latest discovery: {data.lesson}</Link>}
        {data.next && <Link href="/dreams">Next Dream: {new Date(data.next).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</Link>}
      </div>}
    </div>
  );
}

export function Chat({ initial, realtime }: { initial: Thread | null; realtime: boolean }) {
  const router = useRouter();
  const { data, refresh: updateShell } = useShell();
  const [thread, setThread] = useState(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [pinned, setPinned] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const id = initial?.id;
  const running = thread?.tasks.some(t => active(t.status));
  const awaiting = thread?.tasks.some(t => t.status === "awaiting_approval");
  const refresh = useCallback(async () => {
    if (!id || controller.current) return;
    try {
      const current = await request<Thread>(`?thread=${id}`);
      if (!controller.current) setThread(current);
    } catch {
      setError("Couldn’t refresh the conversation. Check your connection.");
    }
  }, [id]);
  useUpdates(refresh, running ? 1200 : awaiting ? 5000 : 0);
  useEffect(() => {
    if (!realtime || !id) return;
    let stopped = false;
    let dispose: (() => void) | undefined;
    void import("@supabase/ssr").then(({ createBrowserClient }) => {
      if (stopped) return;
      const client = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
      const channel = client.channel(`thread:${id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `conversation_id=eq.${id}` }, refresh)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` }, refresh)
        .subscribe();
      dispose = () => { void client.removeChannel(channel); };
    });
    return () => { stopped = true; dispose?.(); };
  }, [realtime, id, refresh]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node && pinned) node.scrollTop = node.scrollHeight;
  }, [thread, pinned, sending, reply]);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [text]);

  function select(value: string) {
    setText(value);
    input.current?.focus();
  }

  async function callMe() {
    if (controller.current) return;
    const conversation = id ?? crypto.randomUUID();
    const abort = new AbortController();
    controller.current = abort;
    setError("");
    setPinned(true);
    setSending("Call me");
    let accepted = false;
    try {
      await command({ action: "call_me", id: conversation, fresh: !id, clientId: crypto.randomUUID() }, abort.signal);
      accepted = true;
    } catch (err) {
      if (!abort.signal.aborted) setError((err as Error).message);
    } finally {
      controller.current = null;
      if (mounted.current && accepted) {
        updateShell();
        if (!id) {
          router.push(`/c/${conversation}`);
          return;
        }
        await refresh();
      }
      if (mounted.current) setSending("");
    }
  }

  async function submit(value: string) {
    const message = value.trim();
    if (!message || controller.current) return;
    const conversation = id ?? crypto.randomUUID();
    const abort = new AbortController();
    controller.current = abort;
    setText("");
    setError("");
    setPinned(true);
    setSending(message);
    setReply("");
    let accepted = false;
    try {
      const response = await command({ action: "send", text: message, id: conversation, fresh: !id, clientId: crypto.randomUUID() }, abort.signal);
      accepted = true;
      const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
      if (reader) {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          setReply(previous => previous + part.value);
        }
      }
    } catch (err) {
      if (!abort.signal.aborted) {
        setError((err as Error).message);
        if (!accepted) setText(message);
      }
    } finally {
      controller.current = null;
      if (mounted.current && (accepted || abort.signal.aborted)) {
        updateShell();
        if (!id) {
          const exists = accepted || await request(`?thread=${conversation}`).catch(() => null);
          if (mounted.current && exists) {
            router.push(`/c/${conversation}`);
            return;
          }
        } else await refresh();
      }
      if (mounted.current) {
        setSending("");
        setReply("");
      }
    }
  }

  return (
    <main className="chat-main">
      <div className="chat-scroll" id="thread-scroll" ref={scroller}
        onScroll={e => {
          const node = e.currentTarget;
          setPinned(node.scrollHeight - node.clientHeight - node.scrollTop < 80);
        }}>
        <div className="chat-column chat-history">
          {!thread && !sending && <Welcome select={select} />}
          {thread?.messages.map((message, i) => {
            const task = message.task && thread.tasks.find(t => t.id === message.task);
            const previous = thread.messages[i - 1];
            const failed = ["stopped", "error"].includes(message.status);
            return (
              <article key={message.id} className="chat-message">
                <div className="chat-meta">{message.role === "user" ? "You" : message.role === "system" ? "System" : data.name} · <time dateTime={message.time} suppressHydrationWarning>{time(message.time)}</time></div>
                {task ? <Approval task={task} limits={thread.limits} refresh={refresh} /> :
                  <p className="chat-copy">{message.content}</p>}
                {failed && previous?.role === "user" && <div className="flex items-center gap-3 text-[13px] text-fg-2">
                  {message.role === "assistant" && (message.status === "stopped" ? "Reply stopped" : "Reply interrupted")}
                  {data.configured && <button className="shell-button text-accent" disabled={!!sending} onClick={() => submit(previous.content)}>Retry reply</button>}
                </div>}
              </article>
            );
          })}
          {sending && <>
            <article className="chat-message"><div className="chat-meta">You</div><p className="chat-copy">{sending}</p></article>
            {reply && <article className="chat-message"><div className="chat-meta">{data.name}</div><p className="chat-copy">{reply}</p></article>}
          </>}
        </div>
      </div>
      <div className="chat-column chat-bottom">
        {!pinned && <button className="chat-jump shell-button" onClick={() => setPinned(true)}><ArrowDown size={16} />Jump to latest</button>}
        {error && <p role="alert" className="mb-2 text-danger">{error}</p>}
        {!data.configured && <p className="mb-2 text-center text-[13px] leading-5 text-fg-2">Model unconfigured · Fixture tasks still work</p>}
        {data.callMe && <div className="mb-2 flex justify-end">
          <button type="button" className="shell-button text-[13px] text-fg-2" disabled={!!sending} onClick={callMe}><Phone size={14} />Call me</button>
        </div>}
        <form className="chat-composer" onSubmit={e => { e.preventDefault(); submit(text); }}>
          <textarea ref={input} id="composer" rows={1} aria-label={`Message ${data.name}`} placeholder={`Message ${data.name}`}
            value={text} maxLength={4000} onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit(text);
              }
            }} />
          {sending ? <button key="stop" className="chat-send" aria-label="Stop reply" type="button" onClick={() => controller.current?.abort()}><Square size={14} fill="currentColor" /></button> :
            <button key="send" className="chat-send" aria-label="Send message" disabled={!text.trim()}><ArrowUp size={20} /></button>}
        </form>
      </div>
    </main>
  );
}
