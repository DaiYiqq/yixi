export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseError";
  }
}

export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function extractUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (trimmed.length > 4000) throw new ParseError("内容太长了，只贴一条链接就好。");
  const match = trimmed.match(/https?:\/\/[^\s<>"'，。！？、]+/i);
  const candidate =
    match?.[0] ?? (/^[\w.-]+\.[a-z]{2,}([/:?#]|$)/i.test(trimmed) ? `https://${trimmed}` : "");
  if (!candidate) throw new ParseError("没有找到链接。整段分享文案直接贴进来也可以。");
  const cleaned = candidate.replace(/[)）】\].,!！?？#]+$/g, "");
  let url: URL;
  try {
    url = new URL(cleaned);
  } catch {
    throw new ParseError("这个链接格式不对。");
  }
  assertPublic(url);
  return url;
}

export function assertPublic(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ParseError("只接受网页链接。");
  }
  if (isBlockedHost(url.hostname)) throw new ParseError("这个地址不能解析。");
}

export function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.+$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  const bare = h.startsWith("[") && h.endsWith("]") ? h.slice(1, -1) : h;
  if (bare.includes(":")) {
    const v = bare.toLowerCase();
    return v === "::1" || v.startsWith("fe80:") || v.startsWith("fc") || v.startsWith("fd");
  }
  const m = bare.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const n = m.slice(1).map(Number);
  if (n.some((x) => x > 255)) return true;
  const a = n[0] ?? 0;
  const b = n[1] ?? 0;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export async function fetchText(
  url: string,
  headers: Record<string, string> = {},
  ms = 14000,
): Promise<{ status: number; text: string; finalUrl: string }> {
  assertPublic(new URL(url));
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        Accept: "*/*",
        ...headers,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(ms),
    });
  } catch {
    throw new ParseError("平台没有回应，稍后再试。");
  }
  const finalUrl = res.url || url;
  try {
    assertPublic(new URL(finalUrl));
  } catch {
    throw new ParseError("链接跳转到了不允许的地址。");
  }
  const buf = await res.arrayBuffer();
  const slice = buf.byteLength > 1_800_000 ? buf.slice(0, 1_800_000) : buf;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(slice);
  return { status: res.status, text, finalUrl };
}

export async function fetchJson<T>(url: string, headers: Record<string, string> = {}, ms = 14000): Promise<T> {
  const { text, status } = await fetchText(
    url,
    { Accept: "application/json,text/plain,*/*", ...headers },
    ms,
  );
  if (status === 403 || status === 401 || status === 429) {
    throw new ParseError("平台拒绝了这次解析，可能是临时风控。");
  }
  if (status >= 400) throw new ParseError("平台暂时没有返回可用数据。");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ParseError("平台没有返回可识别的数据。");
  }
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

export function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

export function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function decodeHtml(value: string): string {
  return value
    .replace(/&/g, "&")
    .replace(/"/g, '"')
    .replace(/&#39;|'/g, "'")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/\\u0026/g, "&")
    .replace(/\\\//g, "/");
}

export function metaContent(html: string, key: string): string | undefined {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${esc}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${esc}["']`, "i"),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return decodeHtml(match[1]);
  }
  return undefined;
}

export function hostEnds(hostname: string, suffix: string): boolean {
  const h = hostname.toLowerCase();
  return h === suffix || h.endsWith(`.${suffix}`);
}
