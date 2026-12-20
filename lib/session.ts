"use client";
import { useSyncExternalStore } from "react";
import type { DemoUser, Role } from "./types";

export const SESSION_KEY = "propertysphere-user";

let cache: { raw: string | null; val: DemoUser | null } = { raw: null, val: null };
const read = (): DemoUser | null => {
  const raw = localStorage.getItem(SESSION_KEY);
  if (raw !== cache.raw) {
    let val: DemoUser | null = null;
    try { val = raw ? JSON.parse(raw) : null; } catch { val = null; }
    cache = { raw, val };
  }
  return cache.val;
};
const subscribe = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };

/** undefined while rendering on the server, null when signed out. */
export const useDemoUser = () => useSyncExternalStore<DemoUser | null | undefined>(subscribe, read, () => undefined);

export const getDemoUser = (): DemoUser | null => (typeof window === "undefined" ? null : read());
export const setDemoUser = (u: DemoUser | null) => {
  if (u) localStorage.setItem(SESSION_KEY, JSON.stringify(u));
  else localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("storage"));
};

const HOME: Record<Role, string> = { tenant: "/home", owner: "/portfolio", broker: "/pipeline", facility: "/jobs", admin: "/admin" };
export const homeFor = (u: Pick<DemoUser, "role">) => HOME[u.role];
