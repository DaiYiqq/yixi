import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { MediaFormat, MediaKind, ParseOk } from "@/lib/parse/types";
import { extOf, formatOf } from "@/lib/parse/media";
import { isRecord, num, str } from "@/lib/parse/net.server";

const BINS = ["/root/.local/bin/yt-dlp", "/usr/local/bin/yt-dlp", "/usr/bin/yt-dlp"];

function binary(): string | null {
  const fromEnv = process.env.YT_DLP_PATH;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  return BINS.find((item) => existsSync(item)) ?? null;
}

function run(bin: string, url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      ["--dump-single-json", "--no-warnings", "--no-playlist", "--skip-download", "--no-check-certificates", url],
      { timeout: 16000, maxBuffer: 12_000_000 },
      (error, stdout) => {
        if (error || !stdout) reject(error ?? new Error("empty"));
        else resolve(stdout);
      },
    );
  });
}

export async function extractWithYtDlp(url: string, platform: { id: string; label: string }): Promise<ParseOk | null> {
  const bin = binary();
  if (!bin) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(await run(bin, url));
  } catch {
    return null;
  }
  if (!isRecord(payload)) return null;
  const rows = Array.isArray(payload.formats) ? payload.formats.filter(isRecord) : [];
  const formats: MediaFormat[] = [];
  const ranked = rows
    .map((item) => {
      const file = str(item.url);
      const protocol = str(item.protocol) ?? "";
      if (!file?.startsWith("http")) return null;
      if (protocol.includes("mhtml") || str(item.format_note) === "storyboard") return null;
      const vcodec = str(item.vcodec) ?? "none";
      const acodec = str(item.acodec) ?? "none";
      const height = num(item.height) ?? 0;
      const audio = vcodec === "none" && acodec !== "none";
      const video = vcodec !== "none";
      if (!audio && !video) return null;
      return { item, file, height, audio, video, both: video && acodec !== "none" };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => Number(b.both) - Number(a.both) || b.height - a.height);
  const seen = new Set<string>();
  for (const row of ranked) {
    const kind: MediaKind = row.audio ? "audio" : /\.m3u8(\?|$)/i.test(row.file) ? "stream" : "video";
    const height = row.height ? `${row.height}p` : row.audio ? "音频" : "视频";
    const label = row.both ? height : row.audio ? "仅音频" : `${height} · 画面`;
    const key = `${kind}:${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    formats.push(
      formatOf({
        id: str(row.item.format_id) || `yt-${formats.length}`,
        label,
        ext: str(row.item.ext) || extOf(row.file, kind === "audio" ? "m4a" : "mp4"),
        kind,
        url: row.file,
        width: num(row.item.width),
        height: num(row.item.height),
        bytes: num(row.item.filesize) || num(row.item.filesize_approx),
      }),
    );
    if (formats.length >= 6) break;
  }
  if (!formats.length) return null;
  return {
    ok: true,
    platform: platform.id,
    platformLabel: platform.label,
    title: (str(payload.title) || platform.label).slice(0, 180),
    author: str(payload.uploader) || str(payload.channel),
    thumbnail: str(payload.thumbnail),
    duration: num(payload.duration),
    sourceUrl: str(payload.webpage_url) || url,
    formats,
    note: "这条走通用解析器，直链来自平台，不转码、不限速。",
  };
}
