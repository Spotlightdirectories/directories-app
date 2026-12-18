// ===============================================================
// src/lib/notifications.ts
//
// Notifications for the app. The list itself is built in the database
// (get_my_notifications), the same one the website uses. This file only
// fetches it, keeps a short-lived copy so the bottom bar can show a red
// count without asking the server on every tap, and tells the database
// when the person has looked (mark_notifications_seen).
// Partner items are web-only, so they are dropped here.
// ===============================================================

import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type AppNotification = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  target: string | null;
  ref: string | null;
  at: string;
  unread: boolean;
  action: boolean;
};

type State = { count: number; items: AppNotification[]; at: number };

let state: State = { count: 0, items: [], at: 0 };
const listeners = new Set<() => void>();
function emit() { listeners.forEach((l) => l()); }

const FRESH_MS = 60_000;

export async function refreshNotifications(force = false): Promise<State> {
  if (!force && Date.now() - state.at < FRESH_MS) return state;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { state = { count: 0, items: [], at: Date.now() }; emit(); return state; }
    const { data, error } = await supabase.rpc("get_my_notifications");
    if (!error && data) {
      const items = ((data as any).items || []).filter((i: AppNotification) => !(i.target || "").startsWith("partner_")) as AppNotification[];
      state = { count: items.filter((i) => i.unread).length, items, at: Date.now() };
      emit();
    }
  } catch { /* keep what we have */ }
  return state;
}

export async function markNotificationsSeen() {
  try { await supabase.rpc("mark_notifications_seen"); } catch { /* best effort */ }
  state = { ...state, count: 0 };
  emit();
}

export function clearNotifications() {
  state = { count: 0, items: [], at: 0 };
  emit();
}

export function useNotifications(): State {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

export function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
