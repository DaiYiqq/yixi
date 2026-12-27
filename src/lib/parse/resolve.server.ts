import type { MediaFormat, MediaKind, ParseOk } from "@/lib/parse/types";
import { extOf, formatOf } from "@/lib/parse/media";
import { extractByPlatform } from "@/lib/parse/sites.server";
import { extractWithYtDlp } from "@/lib/parse/ytdlp.server";
import {
  ParseError,
  decodeHtml,
  extractUrl,
  fetchJson,
  fetchText,
  hostEnds,
  isRecord,
  metaContent,
  num,
  str,
} from "@/lib/parse/net.server";

type Mode = "auto" | "video" | "audio";

function uniqFormats(formats: MediaFormat[]): MediaFormat[] {
  const seen = new Set<string>();
  const out: MediaFormat[] = [];
  for (const format of formats) {
    if (!format.url.startsWith("http")) continue;
    const key = `${format.kind}:${format.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(format);
  }
  return out;
}

function applyMode(formats: MediaFormat[], mode: Mode): MediaFormat[] {
  const all = uniqFormats(formats);
  if (mode === "audio") {
    const audio = all.filter((item) => item.kind === "audio");
    return audio.length ? audio : all.filter((item) => item.kind === "video" || item.kind === "stream");
  }
  if (mode === "video") {
    const visual = all.filter((item) => item.kind !== "audio");
    return visual.length ? visual : all;
  }
  return all;
}

async function extractBilibili(url: URL): Promise<ParseOk> {
  let page = url;
  if (hostEnds(url.hostname, "b23.tv")) {
    const hopped = await fetchText(url.toString(), { Referer: "https://www.bilibili.com/" });
    page = new URL(hopped.finalUrl);
  }
  const bvid = page.pathname.match(/BV[0-9A-Za-z]+/)?.[0];
  const aid = page.pathname.match(/\/av(\d+)/i)?.[1] ?? page.searchParams.get("aid") ?? undefined;
  if (!bvid && !aid) throw new ParseError("没有识别到 B 站视频号。番剧和课程页暂不支持。");
  const viewUrl = bvid
    ? `https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`
    : `https://api.bilibili.com/x/web-interface/view?aid=${aid}`;
  const view = await fetchJson<unknown>(viewUrl, { Referer: "https://www.bilibili.com/" });
  if (!isRecord(view) || view.code !== 0 || !isRecord(view.data)) {
    throw new ParseError("这条 B 站视频不存在，或需要登录才能看。");
  }
  const data = view.data;
  const pages = Array.isArray(data.pages) ? data.pages.filter(isRecord) : [];
  const wanted = Math.max(1, Number(page.searchParams.get("p") ?? "1") || 1);
  const selected = pages[wanted - 1] ?? pages[0];
  const cid = num(selected?.cid) ?? num(data.cid);
  const resolvedBvid = str(data.bvid) ?? bvid;
  if (!cid || !resolvedBvid) throw new ParseError("没有拿到 B 站播放信息。");
  const referer = `https://www.bilibili.com/video/${resolvedBvid}`;
  const playUrl = `https://api.bilibili.com/x/player/playurl?bvid=${resolvedBvid}&cid=${cid}&qn=80&fnval=1&fourk=1`;
  const lowUrl = `https://api.bilibili.com/x/player/playurl?bvid=${resolvedBvid}&cid=${cid}&qn=16&fnval=1`;
  const [high, low] = await Promise.all([
    fetchJson<unknown>(playUrl, { Referer: referer }),
    fetchJson<unknown>(lowUrl, { Referer: referer }).catch(() => null),
  ]);
  const formats: MediaFormat[] = [];
  const pushDurl = (payload: unknown, fallback: string) => {
    if (!isRecord(payload) || payload.code !== 0 || !isRecord(payload.data)) return;
    const q = num(payload.data.quality);
    const qnLabel: Record<number, string> = {
      16: "360P",
      32: "480P",
      64: "720P",
      80: "1080P",
      112: "1080P 高码率",
      116: "1080P60",
      120: "4K",
    };
    const labelBase = (q && qnLabel[q]) || fallback;
    const durl = Array.isArray(payload.data.durl) ? payload.data.durl.filter(isRecord) : [];
    durl.forEach((item, index) => {
      const file = str(item.url);
      if (!file) return;
      const piece = durl.length > 1 ? ` · 分段 ${index + 1}/${durl.length}` : "";
      formats.push(
        formatOf({
          id: `bili-${q ?? fallback}-${index}`,
          label: `${labelBase}${piece}`,
          ext: "mp4",
          kind: "video",
          url: file,
          bytes: num(item.size),
        }),
      );
    });
  };
  pushDurl(high, "高清");
  pushDurl(low, "流畅");
  const durationMs = num(isRecord(high) && isRecord(high.data) ? high.data.timelength : undefined);
  const title = str(data.title) ?? "哔哩哔哩视频";
  const owner = isRecord(data.owner) ? str(data.owner.name) : undefined;
  const parts =
    pages.length > 1
      ? pages.map((item, index) => ({
          index: index + 1,
          title: str(item.part) || `第 ${index + 1} 集`,
        }))
      : undefined;
  if (!formats.length) throw new ParseError("B 站没有给出可下载的公开文件，可能是大会员专属。");
  return {
    ok: true,
    platform: "bilibili",
    platformLabel: "哔哩哔哩",
    title,
    author: owner,
    thumbnail: str(data.pic),
    duration: durationMs ? durationMs / 1000 : num(data.duration),
    sourceUrl: page.toString(),
    formats: applyMode(formats, "auto"),
    parts,
    partIndex: parts ? Math.min(wanted, parts.length) : undefined,
    note: "直链来自哔哩哔哩 CDN。下载走本站转发，只为补上来源头，不限速。",
  };
}

async function extractTikwm(url: URL, platform: string, platformLabel: string): Promise<ParseOk> {
  const endpoint = `https://www.tikwm.com/api/?hd=1&url=${encodeURIComponent(url.toString())}`;
  const payload = await fetchJson<unknown>(endpoint, {}, 18000);
  if (!isRecord(payload) || payload.code !== 0 || !isRecord(payload.data)) {
    const msg = isRecord(payload) ? str(payload.msg) : undefined;
    throw new ParseError(msg || "这条短视频暂时解析不到。");
  }
  const data = payload.data;
  const formats: MediaFormat[] = [];
  const hd = str(data.hdplay);
  const play = str(data.play);
  const wm = str(data.wmplay);
  const music = str(data.music);
  if (hd) {
    formats.push(
      formatOf({
        id: "hd",
        label: "无水印 · 高清",
        ext: extOf(hd, "mp4"),
        kind: "video",
        url: hd,
        bytes: num(data.hd_size),
      }),
    );
  }
  if (play && play !== hd) {
    formats.push(
      formatOf({
        id: "play",
        label: "无水印",
        ext: extOf(play, "mp4"),
        kind: "video",
        url: play,
        bytes: num(data.size),
      }),
    );
  }
  if (wm && wm !== play && wm !== hd) {
    formats.push(
      formatOf({
        id: "wm",
        label: "带水印",
        ext: extOf(wm, "mp4"),
        kind: "video",
        url: wm,
        bytes: num(data.wm_size),
      }),
    );
  }
  if (Array.isArray(data.images)) {
    data.images.forEach((item, index) => {
      const file = str(item);
      if (!file) return;
      formats.push(
        formatOf({
          id: `img-${index}`,
          label: `图片 ${index + 1}`,
          ext: extOf(file, "jpg"),
          kind: "image",
          url: file,
        }),
      );
    });
  }
  if (music) {
    formats.push(
      formatOf({
        id: "audio",
        label: "原声",
        ext: extOf(music, "mp3"),
        kind: "audio",
        url: music,
      }),
    );
  }
  const author = isRecord(data.author) ? str(data.author.nickname) || str(data.author.unique_id) : undefined;
  if (!formats.length) throw new ParseError("这条内容没有公开的视频或图片。");
  return {
    ok: true,
    platform,
    platformLabel,
    title: str(data.title) || `${platformLabel} 视频`,
    author,
    thumbnail: str(data.cover) || str(data.origin_cover),
    duration: num(data.duration),
    sourceUrl: url.toString(),
    formats,
    note: "无水印地址由公开解析接口提供，链接有时效，请尽快保存。",
  };
}

async function extractTwitter(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/status(?:es)?\/(\d+)/)?.[1];
  if (!id) throw new ParseError("没有找到帖子编号。");
  const response = await fetchText(`https://api.fxtwitter.com/status/${id}`);
  let payload: unknown;
  try {
    payload = JSON.parse(response.text);
  } catch {
    throw new ParseError("X 没有返回可识别的数据。");
  }
  if (!isRecord(payload) || !isRecord(payload.tweet)) {
    throw new ParseError(response.status === 404 ? "这条帖子不存在，或不是公开的。" : "这条帖子解析不到。");
  }
  const tweet = payload.tweet;
  const formats: MediaFormat[] = [];
  const media = isRecord(tweet.media) ? tweet.media : {};
  const videos = Array.isArray(media.videos) ? media.videos.filter(isRecord) : [];
  videos.forEach((video, index) => {
    const variants = Array.isArray(video.variants) ? video.variants.filter(isRecord) : [];
    const mp4s = variants
      .map((item) => ({
        url: str(item.url),
        bitrate: num(item.bitrate) ?? 0,
        type: str(item.content_type) ?? "",
      }))
      .filter((item) => item.url && item.type.includes("mp4"))
      .sort((a, b) => b.bitrate - a.bitrate);
    if (mp4s.length) {
      mp4s.forEach((item, variantIndex) => {
        const heightGuess = item.bitrate >= 2_000_000 ? "高清" : item.bitrate >= 800_000 ? "标清" : "流畅";
        formats.push(
          formatOf({
            id: `x-${index}-${variantIndex}`,
            label: videos.length > 1 ? `视频 ${index + 1} · ${heightGuess}` : heightGuess,
            ext: "mp4",
            kind: "video",
            url: item.url!,
            width: num(video.width),
            height: num(video.height),
          }),
        );
      });
      return;
    }
    const direct = str(video.url);
    if (direct) {
      formats.push(
        formatOf({
          id: `x-${index}`,
          label: videos.length > 1 ? `视频 ${index + 1}` : "视频",
          ext: extOf(direct, "mp4"),
          kind: direct.includes(".m3u8") ? "stream" : "video",
          url: direct,
          width: num(video.width),
          height: num(video.height),
        }),
      );
    }
  });
  const photos = Array.isArray(media.photos) ? media.photos.filter(isRecord) : [];
  photos.forEach((photo, index) => {
    const file = str(photo.url);
    if (!file) return;
    formats.push(
      formatOf({
        id: `photo-${index}`,
        label: `图片 ${index + 1}`,
        ext: "jpg",
        kind: "image",
        url: file,
        width: num(photo.width),
        height: num(photo.height),
      }),
    );
  });
  const author = isRecord(tweet.author) ? str(tweet.author.name) || str(tweet.author.screen_name) : undefined;
  if (!formats.length) throw new ParseError("这条帖子没有视频或图片。");
  return {
    ok: true,
    platform: "x",
    platformLabel: "X",
    title: (str(tweet.text) ?? "X 帖子").slice(0, 180),
    author,
    thumbnail: str(videos[0]?.thumbnail_url) || str(photos[0]?.url),
    duration: num(videos[0]?.duration),
    sourceUrl: str(tweet.url) ?? url.toString(),
    formats,
    note: "多档清晰度都是平台直接给出的 MP4，不转码、不限速。",
  };
}

async function extractVimeo(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/(\d{6,})/)?.[1];
  if (!id) throw new ParseError("没有找到 Vimeo 视频编号。");
  const payload = await fetchJson<unknown>(`https://player.vimeo.com/video/${id}/config`, {
    Referer: "https://vimeo.com/",
  });
  if (!isRecord(payload)) throw new ParseError("Vimeo 没有返回播放信息。");
  const video = isRecord(payload.video) ? payload.video : {};
  const request = isRecord(payload.request) ? payload.request : {};
  const files = isRecord(request.files) ? request.files : {};
  const formats: MediaFormat[] = [];
  const progressive = Array.isArray(files.progressive) ? files.progressive.filter(isRecord) : [];
  progressive.forEach((item, index) => {
    const file = str(item.url);
    if (!file) return;
    formats.push(
      formatOf({
        id: `prog-${index}`,
        label: str(item.quality) ? `${item.quality}p` : "视频",
        ext: "mp4",
        kind: "video",
        url: file,
        width: num(item.width),
        height: num(item.height),
      }),
    );
  });
  const hls = isRecord(files.hls) ? files.hls : {};
  const cdns = isRecord(hls.cdns) ? hls.cdns : {};
  const def = str(hls.default_cdn);
  const cdn = def && isRecord(cdns[def]) ? cdns[def] : Object.values(cdns).find(isRecord);
  const stream = isRecord(cdn) ? str(cdn.url) || str(cdn.avc_url) : undefined;
  if (stream) {
    formats.push(formatOf({ id: "hls", label: "HLS 流媒体", ext: "m3u8", kind: "stream", url: stream }));
  }
  if (!formats.length) throw new ParseError("这条 Vimeo 视频没有公开文件。");
  return {
    ok: true,
    platform: "vimeo",
    platformLabel: "Vimeo",
    title: str(video.title) ?? "Vimeo 视频",
    author: isRecord(video.owner) ? str(video.owner.name) : undefined,
    thumbnail: str(video.thumbnail_url),
    duration: num(video.duration),
    sourceUrl: url.toString(),
    formats,
    note: progressive.length
      ? undefined
      : "Vimeo 只公开了 HLS 流。Safari 可直接播；要保存成单个 MP4 需要支持流媒体的播放器。",
  };
}

async function extractDailymotion(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/video\/([a-zA-Z0-9]+)/)?.[1];
  if (!id) throw new ParseError("没有找到 Dailymotion 视频编号。");
  const payload = await fetchJson<unknown>(`https://www.dailymotion.com/player/metadata/video/${id}`);
  if (!isRecord(payload)) throw new ParseError("Dailymotion 没有返回数据。");
  const qualities = isRecord(payload.qualities) ? payload.qualities : {};
  const formats: MediaFormat[] = [];
  for (const [quality, value] of Object.entries(qualities)) {
    const list = Array.isArray(value) ? value.filter(isRecord) : [];
    list.forEach((item, index) => {
      const file = str(item.url);
      if (!file) return;
      const type = str(item.type) ?? "";
      const stream = type.includes("mpegURL") || file.includes(".m3u8");
      formats.push(
        formatOf({
          id: `dm-${quality}-${index}`,
          label: stream ? (quality === "auto" ? "自动流媒体" : `${quality} 流媒体`) : `${quality}p`,
          ext: stream ? "m3u8" : "mp4",
          kind: stream ? "stream" : "video",
          url: file,
        }),
      );
    });
  }
  if (!formats.length) throw new ParseError("这条 Dailymotion 视频没有公开文件。");
  return {
    ok: true,
    platform: "dailymotion",
    platformLabel: "Dailymotion",
    title: str(payload.title) ?? "Dailymotion 视频",
    author: str(payload.owner_screenname),
    thumbnail: str(payload.thumbnail_url) || str(payload.poster_url),
    duration: num(payload.duration),
    sourceUrl: url.toString(),
    formats,
  };
}

async function extractYouTube(url: URL): Promise<ParseOk> {
  const id =
    url.searchParams.get("v") ||
    url.pathname.match(/\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] ||
    (hostEnds(url.hostname, "youtu.be") ? url.pathname.split("/").filter(Boolean)[0] : undefined);
  if (!id) throw new ParseError("没有找到 YouTube 视频编号。");
  let title = "YouTube 视频";
  let author: string | undefined;
  let thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  try {
    const oembed = await fetchJson<unknown>(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
    );
    if (isRecord(oembed)) {
      title = str(oembed.title) ?? title;
      author = str(oembed.author_name);
      thumbnail = str(oembed.thumbnail_url) ?? thumbnail;
    }
  } catch {
    /* metadata is optional */
  }
  const clients = [
    {
      clientName: "ANDROID_VR",
      clientVersion: "1.60.19",
      deviceMake: "Oculus",
      deviceModel: "Quest 3",
      osName: "Android",
      osVersion: "12L",
      androidSdkVersion: 32,
      hl: "en",
      gl: "US",
    },
    {
      clientName: "IOS",
      clientVersion: "20.10.4",
      deviceModel: "iPhone16,2",
      hl: "en",
      gl: "US",
    },
  ];
  const formats: MediaFormat[] = [];
  for (const client of clients) {
    try {
      const res = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
        body: JSON.stringify({
          videoId: id,
          context: { client },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
        signal: AbortSignal.timeout(7000),
      });
      const payload: unknown = await res.json();
      if (!isRecord(payload)) continue;
      const details = isRecord(payload.videoDetails) ? payload.videoDetails : {};
      title = str(details.title) ?? title;
      author = str(details.author) ?? author;
      const length = Number(str(details.lengthSeconds) ?? "");
      const streaming = isRecord(payload.streamingData) ? payload.streamingData : {};
      const lists = [streaming.formats, streaming.adaptiveFormats].flatMap((item) =>
        Array.isArray(item) ? item.filter(isRecord) : [],
      );
      for (const item of lists) {
        const file = str(item.url);
        if (!file) continue;
        const mime = str(item.mimeType) ?? "";
        const kind: MediaKind = mime.startsWith("audio/") ? "audio" : "video";
        const height = num(item.height);
        formats.push(
          formatOf({
            id: `yt-${kind}-${height ?? item.itag ?? formats.length}`,
            label: kind === "audio" ? "仅音频" : height ? `${height}p` : "视频",
            ext: mime.includes("webm") ? "webm" : "mp4",
            kind,
            url: file,
            width: num(item.width),
            height,
            bytes: num(item.contentLength) ? Number(item.contentLength) : undefined,
          }),
        );
      }
      if (formats.length) {
        return {
          ok: true,
          platform: "youtube",
          platformLabel: "YouTube",
          title,
          author,
          thumbnail,
          duration: Number.isFinite(length) ? length : undefined,
          sourceUrl: `https://www.youtube.com/watch?v=${id}`,
          formats,
          note: "直链来自 YouTube，可能很快过期。",
        };
      }
    } catch {
      /* try the next client */
    }
  }
  const mirrored = await youtubeMirrors(id);
  if (mirrored.length) {
    return {
      ok: true,
      platform: "youtube",
      platformLabel: "YouTube",
      title,
      author,
      thumbnail,
      sourceUrl: `https://www.youtube.com/watch?v=${id}`,
      formats: mirrored,
      note: "YouTube 直连被拦截时，改从公开镜像拿到文件。链接有时效。",
    };
  }
  return {
    ok: true,
    platform: "youtube",
    platformLabel: "YouTube",
    title,
    author,
    thumbnail,
    sourceUrl: `https://www.youtube.com/watch?v=${id}`,
    formats: [],
    note: "封面和标题已解析。YouTube 目前会拦截服务器拉取文件，所以这里不假装给你一个假下载。",
  };
}

async function youtubeMirrors(id: string): Promise<MediaFormat[]> {
  const bases = ["https://inv.nadeko.net", "https://yewtu.be", "https://invidious.nerdvpn.de"];
  const jobs = [...bases.map((base) => invidiousFormats(base, id)), pipedFormats(id)];
  const settled = await Promise.allSettled(jobs);
  for (const item of settled) {
    if (item.status === "fulfilled" && item.value.length) return item.value;
  }
  return [];
}

async function invidiousFormats(base: string, id: string): Promise<MediaFormat[]> {
  const payload = await fetchJson<unknown>(`${base}/api/v1/videos/${encodeURIComponent(id)}`, {}, 7000);
  if (!isRecord(payload)) return [];
  const formats: MediaFormat[] = [];
  const progressive = Array.isArray(payload.formatStreams) ? payload.formatStreams.filter(isRecord) : [];
  progressive.forEach((item, index) => {
    const file = str(item.url);
    if (!file || !file.startsWith("http")) return;
    formats.push(
      formatOf({
        id: `inv-${index}`,
        label: str(item.qualityLabel) || "视频",
        ext: str(item.container) || extOf(file, "mp4"),
        kind: "video",
        url: file,
        bytes: num(item.size) ? Number(item.size) : undefined,
      }),
    );
  });
  const adaptive = Array.isArray(payload.adaptiveFormats) ? payload.adaptiveFormats.filter(isRecord) : [];
  adaptive.forEach((item, index) => {
    const file = str(item.url);
    if (!file || !file.startsWith("http")) return;
    const type = str(item.type) ?? "";
    const audio = type.startsWith("audio/");
    formats.push(
      formatOf({
        id: `inv-a-${index}`,
        label: audio ? "仅音频" : str(item.qualityLabel) || "视频",
        ext: type.includes("webm") ? "webm" : "mp4",
        kind: audio ? "audio" : "video",
        url: file,
      }),
    );
  });
  return uniqFormats(formats).slice(0, 8);
}

async function pipedFormats(id: string): Promise<MediaFormat[]> {
  const payload = await fetchJson<unknown>(`https://pipedapi.kavin.rocks/streams/${encodeURIComponent(id)}`, {}, 7000);
  if (!isRecord(payload)) return [];
  const formats: MediaFormat[] = [];
  const videos = Array.isArray(payload.videoStreams) ? payload.videoStreams.filter(isRecord) : [];
  videos.forEach((item, index) => {
    const file = str(item.url);
    if (!file?.startsWith("http")) return;
    formats.push(
      formatOf({
        id: `pipe-${index}`,
        label: str(item.quality) || "视频",
        ext: String(item.mimeType ?? "").includes("webm") ? "webm" : "mp4",
        kind: "video",
        url: file,
      }),
    );
  });
  const audios = Array.isArray(payload.audioStreams) ? payload.audioStreams.filter(isRecord) : [];
  audios.slice(0, 2).forEach((item, index) => {
    const file = str(item.url);
    if (!file?.startsWith("http")) return;
    formats.push(formatOf({ id: `pipe-a-${index}`, label: "仅音频", ext: "m4a", kind: "audio", url: file }));
  });
  return uniqFormats(formats).slice(0, 8);
}

async function extractSoundCloud(url: URL): Promise<ParseOk> {
  const home = await fetchText("https://soundcloud.com/");
  const scripts = [...home.text.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)]
    .map((match) => match[1])
    .slice(0, 8);
  let clientId = "";
  for (const script of scripts) {
    const js = await fetchText(script, {}, 12000);
    const found = js.text.match(/client_id:"([0-9a-zA-Z]{32})"/) ?? js.text.match(/client_id=([0-9a-zA-Z]{32})/);
    if (found?.[1]) {
      clientId = found[1];
      break;
    }
  }
  if (!clientId) throw new ParseError("SoundCloud 暂时解析不到。");
  const resolved = await fetchJson<unknown>(
    `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(url.toString())}&client_id=${clientId}`,
  );
  if (!isRecord(resolved)) throw new ParseError("SoundCloud 没有返回曲目。");
  const media = isRecord(resolved.media) ? resolved.media : {};
  const transcodings = Array.isArray(media.transcodings) ? media.transcodings.filter(isRecord) : [];
  const formats: MediaFormat[] = [];
  for (const [index, item] of transcodings.entries()) {
    const protocol = str(item.format && isRecord(item.format) ? item.format.protocol : undefined);
    const mime = str(item.format && isRecord(item.format) ? item.format.mime_type : undefined) ?? "";
    const endpoint = str(item.url);
    if (!endpoint) continue;
    try {
      const stream = await fetchJson<unknown>(`${endpoint}?client_id=${clientId}`);
      const file = isRecord(stream) ? str(stream.url) : undefined;
      if (!file) continue;
      const progressive = protocol === "progressive";
      formats.push(
        formatOf({
          id: `sc-${index}`,
          label: progressive ? "音频" : "流媒体音频",
          ext: mime.includes("mpeg") || progressive ? "mp3" : "m3u8",
          kind: progressive ? "audio" : "stream",
          url: file,
        }),
      );
    } catch {
      /* skip one rendition */
    }
  }
  if (!formats.length) throw new ParseError("这首 SoundCloud 没有公开音频。");
  const user = isRecord(resolved.user) ? resolved.user : {};
  return {
    ok: true,
    platform: "soundcloud",
    platformLabel: "SoundCloud",
    title: str(resolved.title) ?? "SoundCloud",
    author: str(user.username),
    thumbnail: str(resolved.artwork_url)?.replace("-large", "-t500x500"),
    duration: num(resolved.duration) ? (num(resolved.duration) ?? 0) / 1000 : undefined,
    sourceUrl: str(resolved.permalink_url) ?? url.toString(),
    formats,
  };
}

async function extractWeibo(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/(\d{6,})/)?.[1] ?? url.searchParams.get("id") ?? undefined;
  if (!id) throw new ParseError("没有找到微博编号。");
  const payload = await fetchJson<unknown>(`https://m.weibo.cn/statuses/show?id=${id}`, {
    Referer: "https://m.weibo.cn/",
  });
  if (!isRecord(payload) || !isRecord(payload.data)) throw new ParseError("这条微博没有公开数据。");
  const data = payload.data;
  const pageInfo = isRecord(data.page_info) ? data.page_info : {};
  const media = isRecord(pageInfo.media_info) ? pageInfo.media_info : {};
  const formats: MediaFormat[] = [];
  const pairs: Array<[string, string | undefined]> = [
    ["高清", str(media.mp4_hd_url) || str(media.stream_url_hd)],
    ["标清", str(media.mp4_sd_url) || str(media.stream_url)],
  ];
  pairs.forEach(([label, file], index) => {
    if (!file) return;
    formats.push(formatOf({ id: `wb-${index}`, label, ext: "mp4", kind: "video", url: file }));
  });
  const pics = Array.isArray(data.pics) ? data.pics.filter(isRecord) : [];
  pics.forEach((pic, index) => {
    const large = isRecord(pic.large) ? str(pic.large.url) : undefined;
    const file = large || str(pic.url);
    if (!file) return;
    formats.push(formatOf({ id: `wb-pic-${index}`, label: `图片 ${index + 1}`, ext: "jpg", kind: "image", url: file }));
  });
  if (!formats.length) throw new ParseError("这条微博没有视频或图片。");
  const user = isRecord(data.user) ? data.user : {};
  return {
    ok: true,
    platform: "weibo",
    platformLabel: "微博",
    title: (str(data.text_raw) || str(pageInfo.page_title) || "微博").replace(/<[^>]+>/g, "").slice(0, 180),
    author: str(user.screen_name),
    thumbnail: str(pageInfo.page_pic) || str(media.thumbnail),
    duration: num(media.duration),
    sourceUrl: url.toString(),
    formats,
  };
}

async function extractInstagram(url: URL): Promise<ParseOk> {
  const code = url.pathname.match(/\/(?:p|reel|reels|tv)\/([^/?#]+)/)?.[1];
  if (!code) throw new ParseError("没有找到 Instagram 帖子编号。");
  const embed = await fetchText(`https://www.instagram.com/p/${code}/embed/captioned/`, {
    Referer: "https://www.instagram.com/",
  });
  const title =
    metaContent(embed.text, "og:title") ||
    decodeHtml(embed.text.match(/"caption"\s*:\s*"([^"]*)"/)?.[1] ?? "") ||
    "Instagram";
  const thumb = metaContent(embed.text, "og:image");
  const video =
    embed.text.match(/video_url\\?"\s*:\s*\\?"([^"\\]+)/)?.[1] ||
    embed.text.match(/"contentUrl"\s*:\s*"([^"]+)"/)?.[1];
  const formats: MediaFormat[] = [];
  if (video) {
    const file = decodeHtml(video);
    formats.push(formatOf({ id: "ig", label: "视频", ext: "mp4", kind: "video", url: file }));
  } else if (thumb) {
    formats.push(formatOf({ id: "ig-img", label: "封面图", ext: "jpg", kind: "image", url: thumb }));
  }
  if (!formats.length) {
    throw new ParseError("Instagram 没有公开出文件。私人帖子和登录墙解析不了。");
  }
  return {
    ok: true,
    platform: "instagram",
    platformLabel: "Instagram",
    title: title.slice(0, 180),
    thumbnail: thumb,
    sourceUrl: url.toString(),
    formats,
    note: video ? undefined : "只拿到了封面图，视频文件被登录墙挡住了。",
  };
}

async function extractGeneric(url: URL, platform: string, platformLabel: string): Promise<ParseOk> {
  const page = await fetchText(url.toString(), { Accept: "text/html,application/xhtml+xml" });
  const html = page.text;
  const title = metaContent(html, "og:title") || html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() || platformLabel;
  const thumbnail = metaContent(html, "og:image");
  const author = metaContent(html, "og:site_name") || metaContent(html, "author");
  const candidates = [
    metaContent(html, "og:video"),
    metaContent(html, "og:video:url"),
    metaContent(html, "og:video:secure_url"),
    metaContent(html, "twitter:player:stream"),
  ].filter((item): item is string => Boolean(item));
  const loose = [...html.matchAll(/https?:[^"'\\\s>]+\.(?:mp4|m3u8|mp3)/gi)].map((match) =>
    decodeHtml(match[0]),
  );
  const formats: MediaFormat[] = [];
  for (const [index, file] of [...candidates, ...loose].entries()) {
    let absolute = file;
    try {
      absolute = new URL(file, page.finalUrl).toString();
    } catch {
      continue;
    }
    const stream = absolute.includes(".m3u8");
    const audio = absolute.includes(".mp3");
    formats.push(
      formatOf({
        id: `og-${index}`,
        label: stream ? "流媒体" : audio ? "音频" : index === 0 ? "视频" : `视频 ${index + 1}`,
        ext: extOf(absolute, stream ? "m3u8" : audio ? "mp3" : "mp4"),
        kind: stream ? "stream" : audio ? "audio" : "video",
        url: absolute,
      }),
    );
    if (formats.length >= 6) break;
  }
  if (!formats.length && thumbnail) {
    formats.push(formatOf({ id: "cover", label: "封面图", ext: "jpg", kind: "image", url: thumbnail }));
  }
  if (!formats.length) {
    throw new ParseError(`${platformLabel} 没有公开出可保存的文件。私人内容、会员和登录后才能看的页面解析不了。`);
  }
  return {
    ok: true,
    platform,
    platformLabel,
    title: decodeHtml(title).slice(0, 180),
    author,
    thumbnail,
    sourceUrl: page.finalUrl,
    formats,
    note: "这条是从公开页面里读到的媒体地址，清晰度以平台给出的为准。",
  };
}

function detect(url: URL): { id: string; label: string } {
  const host = url.hostname.toLowerCase();
  const rules: Array<[string, string, string[]]> = [
    ["bilibili", "哔哩哔哩", ["bilibili.com", "b23.tv"]],
    ["douyin", "抖音", ["douyin.com", "iesdouyin.com"]],
    ["tiktok", "TikTok", ["tiktok.com"]],
    ["x", "X", ["x.com", "twitter.com", "fxtwitter.com", "vxtwitter.com", "fixupx.com"]],
    ["vimeo", "Vimeo", ["vimeo.com"]],
    ["dailymotion", "Dailymotion", ["dailymotion.com", "dai.ly"]],
    ["youtube", "YouTube", ["youtube.com", "youtu.be", "youtube-nocookie.com", "music.youtube.com"]],
    ["soundcloud", "SoundCloud", ["soundcloud.com"]],
    ["weibo", "微博", ["weibo.com", "weibo.cn"]],
    ["instagram", "Instagram", ["instagram.com", "instagr.am"]],
    ["kuaishou", "快手", ["kuaishou.com", "gifshow.com", "chenzhongtech.com", "kuaishouapp.com"]],
    ["xhs", "小红书", ["xiaohongshu.com", "xhslink.com"]],
    ["facebook", "Facebook", ["facebook.com", "fb.watch", "fb.com", "fb.me"]],
    ["reddit", "Reddit", ["reddit.com", "redd.it", "redditmedia.com"]],
    ["pinterest", "Pinterest", ["pinterest.com", "pin.it"]],
    ["acfun", "AcFun", ["acfun.cn"]],
    ["netease", "网易云音乐", ["music.163.com", "163cn.tv"]],
    ["twitch", "Twitch", ["twitch.tv", "clips.twitch.tv"]],
    ["streamable", "Streamable", ["streamable.com"]],
    ["coub", "Coub", ["coub.com"]],
    ["ted", "TED", ["ted.com"]],
    ["archive", "Internet Archive", ["archive.org"]],
    ["bsky", "Bluesky", ["bsky.app"]],
    ["telegram", "Telegram", ["t.me", "telegram.me"]],
    ["rumble", "Rumble", ["rumble.com"]],
    ["kick", "Kick", ["kick.com"]],
    ["niconico", "Niconico", ["nicovideo.jp", "nico.ms"]],
    ["vk", "VK", ["vk.com", "vk.ru", "vkvideo.ru"]],
    ["okru", "OK", ["ok.ru"]],
    ["loom", "Loom", ["loom.com"]],
    ["odysee", "Odysee", ["odysee.com"]],
    ["imgur", "Imgur", ["imgur.com"]],
    ["gag", "9GAG", ["9gag.com"]],
    ["mixcloud", "Mixcloud", ["mixcloud.com"]],
    ["bandcamp", "Bandcamp", ["bandcamp.com"]],
    ["threads", "Threads", ["threads.net", "threads.com"]],
    ["ixigua", "西瓜 / 头条", ["ixigua.com", "toutiao.com", "365yg.com"]],
    ["pipix", "皮皮虾", ["pipix.com", "pipixia.com"]],
    ["weishi", "微视", ["weishi.qq.com"]],
    ["linkedin", "LinkedIn", ["linkedin.com"]],
    ["tumblr", "Tumblr", ["tumblr.com"]],
  ];
  for (const [id, label, hosts] of rules) {
    if (hosts.some((item) => hostEnds(host, item))) return { id, label };
  }
  return { id: "web", label: "网页" };
}

const SHORTENERS = ["t.co", "bit.ly", "tinyurl.com", "goo.gl", "ow.ly", "buff.ly", "t.cn", "url.cn", "dwz.cn", "b23.tv", "xhslink.com", "v.douyin.com", "v.kuaishou.com", "pin.it", "fb.watch", "dai.ly", "redd.it", "nico.ms", "vm.tiktok.com", "vt.tiktok.com"];

async function unwrap(url: URL): Promise<URL> {
  const host = url.hostname.toLowerCase();
  const short = SHORTENERS.some((item) => host === item || host.endsWith(`.${item}`));
  if (!short) return url;
  try {
    const hopped = await fetchText(url.toString(), {}, 9000);
    const next = new URL(hopped.finalUrl);
    return next.href === url.href ? url : next;
  } catch {
    return url;
  }
}

export async function resolveMedia(raw: string, modeInput: string, page?: number): Promise<ParseOk> {
  const mode: Mode = modeInput === "video" || modeInput === "audio" ? modeInput : "auto";
  let url = await unwrap(extractUrl(raw));
  if (page && page > 1 && (hostEnds(url.hostname, "bilibili.com") || hostEnds(url.hostname, "b23.tv"))) {
    url.searchParams.set("p", String(page));
  }
  const platform = detect(url);
  let result: ParseOk;
  try {
    result = await dispatch(url, platform);
  } catch (error) {
    if (platform.id === "bilibili") throw error;
    try {
      result = await extractByPlatform(url, { id: "web", label: platform.label });
    } catch {
      const extra = await extractWithYtDlp(url.toString(), platform);
      if (!extra) throw error;
      result = extra;
    }
  }
  const playable = result.formats.some((item) => item.kind !== "image");
  if (!playable) {
    const extra = await extractWithYtDlp(url.toString(), platform);
    if (extra?.formats.length) result = { ...extra, platform: result.platform || extra.platform, platformLabel: result.platformLabel || extra.platformLabel };
  }
  if (!result.formats.length && result.platform !== "youtube") {
    try {
      const alt = await extractByPlatform(url, { id: "web", label: platform.label });
      if (alt.formats.length) result = { ...alt, platform: result.platform, platformLabel: result.platformLabel };
    } catch {
      /* keep the primary result */
    }
  }
  const formats = applyMode(result.formats, mode);
  const note =
    mode === "audio" && formats.length && !formats.some((item) => item.kind === "audio")
      ? [result.note, "这个平台没有单独音轨，下面仍是完整视频。"].filter(Boolean).join(" ")
      : result.note;
  return { ...result, formats, note };
}

async function dispatch(url: URL, platform: { id: string; label: string }): Promise<ParseOk> {
  switch (platform.id) {
    case "bilibili":
      return extractBilibili(url);
    case "tiktok":
      return extractTikwm(url, "tiktok", "TikTok");
    case "douyin":
      return extractTikwm(url, "douyin", "抖音");
    case "x":
      return extractTwitter(url);
    case "vimeo":
      return extractVimeo(url);
    case "dailymotion":
      return extractDailymotion(url);
    case "youtube":
      return extractYouTube(url);
    case "soundcloud":
      return extractSoundCloud(url);
    case "weibo":
      return extractWeibo(url);
    case "instagram":
      return extractInstagram(url);
    case "kuaishou":
      try {
        return await extractTikwm(url, "kuaishou", "快手");
      } catch {
        return extractByPlatform(url, platform);
      }
    default:
      return extractByPlatform(url, platform);
  }
}
