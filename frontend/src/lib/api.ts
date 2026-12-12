import { streamlitBridge } from "../utils/streamlitBridge";

export const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
export const WS_BASE_URL =
  import.meta.env.VITE_WS_URL || (API_BASE_URL.replace(/^http/, "ws") + "/ws/stream");

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${cleanPath}`;
}

export async function apiGet<T = any>(path: string): Promise<T> {
  if (streamlitBridge.isEmbedded()) {
    return streamlitBridge.apiGet<T>(path);
  }
  const res = await fetch(resolveApiUrl(path));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function apiPost<T = any>(path: string, body: Record<string, any> = {}): Promise<T> {
  if (streamlitBridge.isEmbedded()) {
    return streamlitBridge.apiPost<T>(path, body);
  }
  const res = await fetch(resolveApiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function apiDelete<T = any>(path: string): Promise<T> {
  if (streamlitBridge.isEmbedded()) {
    return streamlitBridge.apiDelete<T>(path);
  }
  const res = await fetch(resolveApiUrl(path), { method: "DELETE" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `HTTP ${res.status}`);
  }
  return data as T;
}
