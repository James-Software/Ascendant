"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import type { Command, Workspace } from "@/lib/server/chat";

export const ShellContext = createContext<{
  data: Workspace;
  refresh: () => void;
  show: (taskId: string, tab?: string) => void;
} | null>(null);

export function useShell() {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error("Missing shell");
  return shell;
}

export async function request<T>(query: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/chat${query}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Couldn’t load updates.");
  return response.json();
}

export async function command(body: Command, signal?: AbortSignal) {
  const response = await fetch("/api/chat", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "Couldn’t confirm the change. Refresh to check.");
  }
  return response;
}

export function useMedia(query: string) {
  return useSyncExternalStore(callback => {
    const media = matchMedia(query);
    media.addEventListener("change", callback);
    return () => media.removeEventListener("change", callback);
  }, () => matchMedia(query).matches, () => false);
}

export function useUpdates(refresh: () => void, interval: number) {
  useEffect(() => {
    const check = () => { if (!document.hidden) refresh(); };
    const timer = interval ? window.setInterval(check, interval) : undefined;
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [refresh, interval]);
}

export function money(minor: string | number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(minor) / 100);
}

export function time(value: string) {
  const date = new Date(value);
  const days = (Date.now() - date.getTime()) / 86400000;
  return date.toLocaleString("en-US", {
    ...(days >= 7 ? { month: "short", day: "numeric" } : days >= 1 ? { weekday: "short" } : {}),
    hour: "numeric", minute: "2-digit",
  });
}

export function active(status: string) {
  return ["running", "queued", "verifying"].includes(status);
}
