"use client";
import { useCallback, useEffect, useState } from "react";
import { getDemoUser } from "./session";

export class ApiFail extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}

async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
  const u = getDemoUser();
  const headers = new Headers(init.headers);
  if (u) headers.set("x-demo-user", u.id);
  let res: Response;
  try { res = await fetch(path, { ...init, headers }); } catch { throw new ApiFail(0, "network", "Can't reach the server. Check your connection."); }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new ApiFail(res.status, data?.error?.code ?? "error", data?.error?.message ?? `Request failed (${res.status})`, data?.error?.details);
  return data as T;
}

export const get = <T>(path: string) => send<T>(path);
export const post = <T>(path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  send<T>(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
export const postForm = <T>(path: string, form: FormData) => send<T>(path, { method: "POST", body: form });
export const newKey = (prefix: string) => ({ "idempotency-key": `${prefix}-${crypto.randomUUID()}` });

/** Documents need the demo header, so they are fetched and opened as a blob URL. */
export async function openDoc(id: string) {
  const u = getDemoUser();
  const res = await fetch(`/api/documents/${id}`, { headers: u ? { "x-demo-user": u.id } : {} });
  if (!res.ok) { const d = await res.json().catch(() => null); throw new ApiFail(res.status, d?.error?.code ?? "error", d?.error?.message ?? "Could not open the document"); }
  const url = URL.createObjectURL(await res.blob());
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Loads a GET endpoint; `reload` refetches after an action. Pass null to skip. */
export function useData<T>(path: string | null) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean; path: string | null }>({ data: null, error: null, loading: true, path });
  const load = useCallback(async () => {
    if (!path) return;
    try {
      const data = await get<T>(path);
      setState({ data, error: null, loading: false, path });
    } catch (e) {
      setState((s) => ({ ...s, error: (e as Error).message, loading: false, path }));
    }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  const stale = state.path !== path;
  return { data: stale ? null : state.data, error: stale ? null : state.error, loading: stale || state.loading, reload: load };
}
