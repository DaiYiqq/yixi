import { previewPathPrefix } from "@/lib/preview-path-prefix";

const PORT_ID_PREFIX = /^\/hds-[a-z0-9]+-\d+-[a-z0-9]+(?=\/|$)/i;

/** Preview frames serve the app under /hds-…/; absolute /api calls miss that prefix. */
export function withAppPrefix(path: string): string {
  if (typeof window === "undefined") return path;
  const known = previewPathPrefix(window.location.hostname, window.location.pathname);
  const prefix = known ?? window.location.pathname.match(PORT_ID_PREFIX)?.[0] ?? "";
  if (!prefix || path.startsWith(`${prefix}/`) || path === prefix) return path;
  return `${prefix}${path.startsWith("/") ? path : `/${path}`}`;
}

export function proxyPath(fileUrl: string, downloadName?: string): string {
  const bytes = new TextEncoder().encode(fileUrl);
  let bin = "";
  bytes.forEach((byte) => {
    bin += String.fromCharCode(byte);
  });
  const token = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const params = new URLSearchParams({ u: token });
  if (downloadName) {
    params.set("dl", "1");
    params.set("name", downloadName);
  }
  return withAppPrefix(`/api/media?${params.toString()}`);
}

export function fileName(title: string, ext: string): string {
  const base = title.replace(/[\\/:*?"<>|\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 72) || "亿析";
  const clean = ext.replace(/^\./, "").toLowerCase() || "mp4";
  return `${base}.${clean}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
