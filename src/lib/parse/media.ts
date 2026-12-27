import type { MediaFormat, MediaKind, ParseOk } from "@/lib/parse/types";

export function needsProxy(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /bilivideo|hdslb|akamaized|tiktokcdn|tiktokv|douyin|bytecdn|byteimg|ibyteimg|amemv|snssdk|xhscdn|weibocdn|sinaimg|googlevideo|yximgs|gifshow|sndcdn|fbcdn|cdninstagram|twitch|ttvnw|jtvnw|redd\.it|redditmedia|music\.126|126\.net|acgvideo|ixigua|pstatp|vkuservideo|vkvd|okcdn|loomcdn|bsky\.app|9cache|bcbits|nicovideo|dmc\.nico|kick\.com|rumble|coub\.com|streamable|archive\.org|tedcdn|pinimg|imgur/.test(
      host,
    );
  } catch {
    return true;
  }
}

export function extOf(url: string, fallback: string): string {
  const clean = url.split("?")[0] ?? url;
  const match = clean.match(/\.([a-z0-9]{2,5})$/i);
  return (match?.[1] ?? fallback).toLowerCase();
}

export function formatOf(input: {
  id: string;
  label: string;
  ext: string;
  kind: MediaKind;
  url: string;
  bytes?: number;
  width?: number;
  height?: number;
}): MediaFormat {
  return { ...input, needsProxy: needsProxy(input.url) };
}

export function pack(input: Omit<ParseOk, "ok">): ParseOk {
  const thumbnail = input.thumbnail?.startsWith("//") ? `https:${input.thumbnail}` : input.thumbnail;
  return { ok: true, ...input, thumbnail };
}
