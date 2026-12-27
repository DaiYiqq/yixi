import { isBlockedHost } from "@/lib/parse/net.server";

const ALLOW_SUFFIXES = [
  "bilivideo.com",
  "bilivideo.cn",
  "hdslb.com",
  "akamaized.net",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokv.com",
  "bytecdn.cn",
  "byteimg.com",
  "ibyteimg.com",
  "douyinvod.com",
  "douyincdn.com",
  "amemv.com",
  "snssdk.com",
  "twimg.com",
  "vimeocdn.com",
  "dmcdn.net",
  "dailymotion.com",
  "sndcdn.com",
  "fbcdn.net",
  "cdninstagram.com",
  "xhscdn.com",
  "yximgs.com",
  "gifshow.com",
  "weibocdn.com",
  "sinaimg.cn",
  "googlevideo.com",
  "ytimg.com",
  "redd.it",
  "redditmedia.com",
  "reddit.com",
  "pinimg.com",
  "streamable.com",
  "coub.com",
  "ted.com",
  "tedcdn.com",
  "archive.org",
  "twitch.tv",
  "ttvnw.net",
  "jtvnw.net",
  "126.net",
  "acgvideo.com",
  "ixigua.com",
  "ixiguavideo.com",
  "pstatp.com",
  "okcdn.ru",
  "vkuser.net",
  "vkuservideo.ru",
  "userapi.com",
  "loom.com",
  "loomcdn.com",
  "bsky.app",
  "9cache.com",
  "bcbits.com",
  "nicovideo.jp",
  "nimg.jp",
  "dmc.nico",
  "kick.com",
  "kickcdn.com",
  "rumble.com",
  "imgur.com",
  "pipix.com",
];

function allowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return ALLOW_SUFFIXES.some((suffix) => h === suffix || h.endsWith(`.${suffix}`));
}

function refererFor(hostname: string): string | undefined {
  const h = hostname.toLowerCase();
  if (h.includes("bili") || h.includes("hdslb") || h.includes("akamaized")) return "https://www.bilibili.com/";
  if (h.includes("tiktok")) return "https://www.tiktok.com/";
  if (h.includes("douyin") || h.includes("byte") || h.includes("amemv") || h.includes("snssdk")) {
    return "https://www.douyin.com/";
  }
  if (h.includes("twimg")) return "https://x.com/";
  if (h.includes("googlevideo") || h.includes("ytimg")) return "https://www.youtube.com/";
  if (h.includes("xhscdn")) return "https://www.xiaohongshu.com/";
  if (h.includes("yximgs") || h.includes("gifshow")) return "https://www.kuaishou.com/";
  if (h.includes("weibo") || h.includes("sinaimg")) return "https://m.weibo.cn/";
  if (h.includes("sndcdn")) return "https://soundcloud.com/";
  if (h.includes("twitch") || h.includes("ttvnw") || h.includes("jtvnw")) return "https://www.twitch.tv/";
  if (h.includes("music.126") || h.endsWith("126.net")) return "https://music.163.com/";
  return undefined;
}

function decodeToken(token: string): string {
  const pad = token.length % 4 === 0 ? "" : "=".repeat(4 - (token.length % 4));
  const b64 = token.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function safeFilename(name: string | null): string {
  const raw = (name ?? "media").replace(/[\\/:*?"<>|\n\r]+/g, " ").trim().slice(0, 90);
  return raw || "media";
}

export async function streamMedia(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const token = reqUrl.searchParams.get("u") ?? "";
  if (!token || token.length > 8000) return new Response("链接无效", { status: 400 });
  let target: URL;
  try {
    target = new URL(decodeToken(token));
  } catch {
    return new Response("链接无效", { status: 400 });
  }
  if (target.protocol !== "https:" || isBlockedHost(target.hostname) || !allowedHost(target.hostname)) {
    return new Response("这个文件地址不能转发", { status: 400 });
  }

  const headers = new Headers();
  headers.set(
    "User-Agent",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  );
  const range = request.headers.get("range");
  if (range) headers.set("Range", range);
  const referer = refererFor(target.hostname);
  if (referer) headers.set("Referer", referer);

  let upstream: Response;
  try {
    upstream = await fetch(target, { headers, redirect: "follow" });
  } catch {
    return new Response("文件源没有回应", { status: 502 });
  }
  let finalHost = "";
  try {
    finalHost = new URL(upstream.url || target).hostname;
  } catch {
    finalHost = "";
  }
  if (!finalHost || isBlockedHost(finalHost) || !allowedHost(finalHost)) {
    return new Response("文件源跳转不被允许", { status: 502 });
  }
  if (!upstream.ok && upstream.status !== 206) {
    return new Response("文件源拒绝了下载", { status: 502 });
  }

  const out = new Headers();
  for (const key of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const value = upstream.headers.get(key);
    if (value) out.set(key, value);
  }
  if (!out.has("accept-ranges")) out.set("accept-ranges", "bytes");
  out.set("cache-control", "private, max-age=120");
  if (reqUrl.searchParams.get("dl") === "1") {
    const filename = safeFilename(reqUrl.searchParams.get("name"));
    out.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  }

  return new Response(upstream.body, { status: upstream.status, headers: out });
}
