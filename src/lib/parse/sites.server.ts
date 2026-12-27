import crypto from "node:crypto";
import type { MediaFormat, MediaKind, ParseOk } from "@/lib/parse/types";
import { extOf, formatOf, pack } from "@/lib/parse/media";
import {
  ParseError,
  decodeHtml,
  fetchJson,
  fetchText,
  hostEnds,
  isRecord,
  metaContent,
  num,
  str,
} from "@/lib/parse/net.server";

const TWITCH_CLIENT = "kimne78kx3ncx6brgo4mv6wki5h1ko";

function absolute(file: string, base: string): string | undefined {
  try {
    const url = new URL(decodeHtml(file), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function push(
  formats: MediaFormat[],
  file: string | undefined,
  label: string,
  kind?: MediaKind,
  bytes?: number,
): void {
  if (!file || formats.some((item) => item.url === file)) return;
  const stream = /\.m3u8(\?|$)/i.test(file);
  const audio = kind === "audio" || (!kind && /\.mp3(\?|$)/i.test(file));
  const image = kind === "image" || (!kind && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(file));
  const resolved: MediaKind = kind ?? (stream ? "stream" : audio ? "audio" : image ? "image" : "video");
  formats.push(
    formatOf({
      id: `${formats.length}`,
      label,
      ext: extOf(file, stream ? "m3u8" : resolved === "audio" ? "mp3" : resolved === "image" ? "jpg" : "mp4"),
      kind: resolved,
      url: file,
      bytes,
    }),
  );
}

function firstId(url: URL, pattern: RegExp): string | undefined {
  return url.href.match(pattern)?.[1] || url.hash.match(pattern)?.[1];
}

async function tryOpen(url: URL, label: string): Promise<ParseOk> {
  return extractOpenPage(url, "web", label);
}

export async function extractByPlatform(url: URL, platform: { id: string; label: string }): Promise<ParseOk> {
  const run = async (): Promise<ParseOk> => {
    switch (platform.id) {
      case "streamable":
        return extractStreamable(url);
      case "coub":
        return extractCoub(url);
      case "ted":
        return extractTed(url);
      case "archive":
        return extractArchive(url);
      case "twitch":
        return extractTwitch(url);
      case "bsky":
        return extractBluesky(url);
      case "reddit":
        return extractReddit(url);
      case "netease":
        return extractNetease(url);
      case "acfun":
        return extractAcfun(url);
      case "telegram":
        return extractTelegram(url);
      case "facebook":
        return extractFacebook(url);
      case "pinterest":
        return extractPinterest(url);
      case "rumble":
        return extractRumble(url);
      case "kick":
        return extractKick(url);
      case "niconico":
        return extractNico(url);
      case "okru":
        return extractOk(url);
      case "loom":
        return extractLoom(url);
      case "imgur":
        return extractImgur(url);
      case "mixcloud":
        return extractMixcloud(url);
      case "bandcamp":
        return extractBandcamp(url);
      case "xhs":
        return extractXhs(url);
      case "ixigua":
        return extractToutiao(url);
      case "pipix":
        return extractPipix(url);
      case "threads":
      case "vk":
      case "odysee":
      case "gag":
      case "weishi":
      case "linkedin":
      case "tumblr":
      case "kuaishou":
        return tryOpen(url, platform.label);
      default: {
        if (/\/(?:videos\/(?:watch|embed)|w)\//.test(url.pathname)) {
          try {
            return await extractPeerTube(url);
          } catch {
            /* not this instance */
          }
        }
        return extractOpenPage(url, platform.id === "web" ? "web" : platform.id, platform.label);
      }
    }
  };
  try {
    return await run();
  } catch (error) {
    if (platform.id === "web") throw error;
    try {
      return await extractOpenPage(url, platform.id, platform.label);
    } catch {
      throw error;
    }
  }
}

async function extractStreamable(url: URL): Promise<ParseOk> {
  const id = url.pathname.split("/").filter((part) => part && !["o", "e", "s"].includes(part))[0];
  if (!id) throw new ParseError("没有找到 Streamable 编号。");
  const payload = await fetchJson<unknown>(`https://api.streamable.com/videos/${encodeURIComponent(id)}`);
  if (!isRecord(payload)) throw new ParseError("Streamable 没有返回视频。");
  const files = isRecord(payload.files) ? payload.files : {};
  const formats: MediaFormat[] = [];
  for (const [key, label] of [
    ["mp4", "MP4"],
    ["original", "原始"],
    ["webm", "WebM"],
  ] as const) {
    const item = isRecord(files[key]) ? files[key] : {};
    push(formats, str(item.url), label, "video");
  }
  if (!formats.length) throw new ParseError("这条 Streamable 还没准备好，或已经删除。");
  return pack({
    platform: "streamable",
    platformLabel: "Streamable",
    title: str(payload.title) || "Streamable",
    thumbnail: str(payload.thumbnail_url),
    sourceUrl: `https://streamable.com/${id}`,
    formats,
  });
}

async function extractCoub(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/\/(?:view|embed|coubs)\/([^/?#]+)/)?.[1];
  if (!id) throw new ParseError("没有找到 Coub 编号。");
  const payload = await fetchJson<unknown>(`https://coub.com/api/v2/coubs/${encodeURIComponent(id)}`);
  if (!isRecord(payload)) throw new ParseError("Coub 没有返回内容。");
  const versions = isRecord(payload.file_versions) ? payload.file_versions : {};
  const html5 = isRecord(versions.html5) ? versions.html5 : {};
  const video = isRecord(html5.video) ? html5.video : {};
  const audio = isRecord(html5.audio) ? html5.audio : {};
  const formats: MediaFormat[] = [];
  for (const [key, label] of [
    ["high", "高清"],
    ["med", "标清"],
  ] as const) {
    const item = isRecord(video[key]) ? video[key] : {};
    push(formats, str(item.url), label, "video", num(item.size));
  }
  const sound = isRecord(audio.high) ? audio.high : isRecord(audio.med) ? audio.med : {};
  push(formats, str(sound.url), "音频", "audio", num(sound.size));
  if (!formats.length) throw new ParseError("这条 Coub 没有公开文件。");
  const channel = isRecord(payload.channel) ? payload.channel : {};
  return pack({
    platform: "coub",
    platformLabel: "Coub",
    title: str(payload.title) || "Coub",
    author: str(channel.title),
    thumbnail: str(payload.picture) || undefined,
    duration: num(payload.duration),
    sourceUrl: `https://coub.com/view/${str(payload.permalink) || id}`,
    formats,
    note: "画面和原声是分开的文件，这是 Coub 的公开格式。",
  });
}

async function extractTed(url: URL): Promise<ParseOk> {
  const slug = url.pathname.match(/\/talks\/([^/?#]+)/)?.[1];
  if (!slug || slug === "oembed") throw new ParseError("没有找到 TED 演讲。");
  const canonical = `https://www.ted.com/talks/${slug}`;
  const oembed = await fetchJson<unknown>(
    `https://www.ted.com/services/v1/oembed.json?url=${encodeURIComponent(canonical)}`,
  ).catch(() => null);
  const page = await fetchText(canonical);
  const formats: MediaFormat[] = [];
  const streams = [...page.text.matchAll(/https:\/\/[^"'\\\s]+?\.m3u8[^"'\\\s]*/g)].map((match) =>
    decodeHtml(match[0]),
  );
  streams.slice(0, 3).forEach((file, index) => push(formats, file, index === 0 ? "HLS 流" : `流 ${index + 1}`, "stream"));
  const downloads = [...page.text.matchAll(/https:\/\/[^"'\\\s]+?\.mp4[^"'\\\s]*/g)].map((match) => decodeHtml(match[0]));
  downloads.slice(0, 3).forEach((file, index) => push(formats, file, index === 0 ? "视频" : `视频 ${index + 1}`, "video"));
  if (!formats.length) throw new ParseError("这场 TED 没有公开出可保存的流。");
  const meta = isRecord(oembed) ? oembed : {};
  return pack({
    platform: "ted",
    platformLabel: "TED",
    title: str(meta.title) || metaContent(page.text, "og:title") || "TED",
    author: str(meta.author_name),
    thumbnail: str(meta.thumbnail_url) || metaContent(page.text, "og:image"),
    sourceUrl: canonical,
    formats,
    note: formats.some((item) => item.kind === "video") ? undefined : "TED 公开的是 HLS 流，Safari 可直接播。",
  });
}

async function extractArchive(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/\/(?:details|embed|download|stream)\/([^/?#]+)/)?.[1];
  if (!id) throw new ParseError("没有找到 Internet Archive 条目。");
  const payload = await fetchJson<unknown>(`https://archive.org/metadata/${encodeURIComponent(id)}`);
  if (!isRecord(payload) || !Array.isArray(payload.files)) throw new ParseError("这个档案馆条目没有文件。");
  const metadata = isRecord(payload.metadata) ? payload.metadata : {};
  const rank = (name: string, format: string) => {
    const value = `${name} ${format}`.toLowerCase();
    if (value.includes("mpeg4") || value.endsWith(".mp4") || value.includes("h.264")) return 0;
    if (value.includes("ogv") || value.includes("webm")) return 1;
    if (value.includes("mp3") || value.includes("vbr")) return 2;
    if (value.includes("jpeg") || value.includes("png")) return 4;
    return 3;
  };
  const files = payload.files.filter(isRecord).filter((item) => str(item.name));
  files.sort((a, b) => rank(str(a.name) || "", str(a.format) || "") - rank(str(b.name) || "", str(b.format) || ""));
  const formats: MediaFormat[] = [];
  for (const item of files) {
    const name = str(item.name);
    if (!name || name.startsWith("__") || name.endsWith(".xml") || name.endsWith(".torrent") || name.endsWith(".sqlite")) continue;
    const file = `https://archive.org/download/${encodeURIComponent(id)}/${name.split("/").map(encodeURIComponent).join("/")}`;
    const format = str(item.format) || "";
    const audio = /mp3|flac|ogg vorbis|aiff/i.test(format);
    const image = /jpeg|png|gif/i.test(format);
    const video = /mpeg4|h\.264|ogg video|matroska|webm|quicktime|windows media/i.test(format) || /\.(mp4|webm|ogv|mkv|mov)$/i.test(name);
    if (!audio && !image && !video) continue;
    const height = num(item.height);
    push(
      formats,
      file,
      height ? `${height}p` : format || (audio ? "音频" : "文件"),
      audio ? "audio" : image ? "image" : "video",
      Number(str(item.size) ?? item.size) || undefined,
    );
    if (formats.length >= 6) break;
  }
  if (!formats.length) throw new ParseError("这个条目没有公开的视频或音频。");
  return pack({
    platform: "archive",
    platformLabel: "Internet Archive",
    title: str(metadata.title) || id,
    author: str(metadata.creator),
    sourceUrl: `https://archive.org/details/${id}`,
    formats,
    note: "文件来自 Internet Archive 的原始副本。",
  });
}

async function extractPeerTube(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/\/(?:videos\/(?:watch|embed)|w)\/([^/?#]+)/)?.[1];
  if (!id) throw new ParseError("没有找到 PeerTube 视频。");
  const payload = await fetchJson<unknown>(`${url.origin}/api/v1/videos/${encodeURIComponent(id)}`);
  if (!isRecord(payload)) throw new ParseError("这个站点不是 PeerTube，或视频不公开。");
  const formats: MediaFormat[] = [];
  const files = Array.isArray(payload.files) ? payload.files.filter(isRecord) : [];
  for (const item of files) {
    const resolution = isRecord(item.resolution) ? item.resolution : {};
    push(formats, str(item.fileUrl), str(resolution.label) || "视频", "video", num(item.size));
  }
  const lists = Array.isArray(payload.streamingPlaylists) ? payload.streamingPlaylists.filter(isRecord) : [];
  for (const list of lists) {
    push(formats, str(list.playlistUrl), "HLS 流", "stream");
    const nested = Array.isArray(list.files) ? list.files.filter(isRecord) : [];
    for (const item of nested) {
      const resolution = isRecord(item.resolution) ? item.resolution : {};
      push(formats, str(item.fileUrl), str(resolution.label) || "视频", "video", num(item.size));
    }
  }
  if (!formats.length) throw new ParseError("这条 PeerTube 视频没有可下载的文件。");
  const account = isRecord(payload.account) ? payload.account : {};
  const thumb = isRecord(payload.thumbnailPath) ? undefined : str(payload.thumbnailUrl) || (str(payload.thumbnailPath) ? new URL(String(payload.thumbnailPath), url.origin).toString() : undefined);
  return pack({
    platform: "peertube",
    platformLabel: "PeerTube",
    title: str(payload.name) || "PeerTube",
    author: str(account.displayName) || str(account.name),
    thumbnail: thumb,
    duration: num(payload.duration),
    sourceUrl: str(payload.url) || url.toString(),
    formats,
  });
}

async function twitchGql(query: string, variables: Record<string, unknown>): Promise<unknown> {
  const response = await fetch("https://gql.twitch.tv/gql", {
    method: "POST",
    headers: { "Client-ID": TWITCH_CLIENT, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(12000),
  });
  return response.json();
}

async function extractTwitch(url: URL): Promise<ParseOk> {
  const clip = url.pathname.match(/\/clip\/([^/?#]+)/)?.[1] || (hostEnds(url.hostname, "clips.twitch.tv") ? url.pathname.split("/").filter(Boolean)[0] : undefined);
  const vod = url.pathname.match(/\/videos\/(\d+)/)?.[1];
  if (clip) {
    const payload = await twitchGql(
      "query($slug:ID!){clip(slug:$slug){title durationSeconds broadcaster{displayName} thumbnailURL videoQualities{quality sourceURL}}}",
      { slug: clip },
    );
    const data = isRecord(payload) && isRecord(payload.data) ? payload.data : {};
    const item = isRecord(data.clip) ? data.clip : null;
    if (!item) throw new ParseError("这个 Twitch 剪辑不存在，或不是公开的。");
    const formats: MediaFormat[] = [];
    const qualities = Array.isArray(item.videoQualities) ? item.videoQualities.filter(isRecord) : [];
    qualities
      .sort((a, b) => (num(b.quality) ?? 0) - (num(a.quality) ?? 0))
      .forEach((quality) => {
        const height = num(quality.quality);
        push(formats, str(quality.sourceURL), height ? `${height}p` : "视频", "video");
      });
    if (!formats.length) throw new ParseError("这个剪辑没有公开文件。");
    const broadcaster = isRecord(item.broadcaster) ? item.broadcaster : {};
    return pack({
      platform: "twitch",
      platformLabel: "Twitch",
      title: str(item.title) || "Twitch 剪辑",
      author: str(broadcaster.displayName),
      thumbnail: str(item.thumbnailURL),
      duration: num(item.durationSeconds),
      sourceUrl: url.toString(),
      formats,
    });
  }
  if (!vod) throw new ParseError("只支持公开的 Twitch 剪辑和点播。");
  const meta = await twitchGql(
    "query($id:ID!){video(id:$id){title lengthSeconds previewThumbnailURL owner{displayName}}}",
    { id: vod },
  );
  const token = await twitchGql(
    "query($id:ID!){videoPlaybackAccessToken(id:$id,params:{platform:\"web\",playerBackend:\"mediaplayer\",playerType:\"site\"}){signature value}}",
    { id: vod },
  );
  const video = isRecord(meta) && isRecord(meta.data) && isRecord(meta.data.video) ? meta.data.video : {};
  const access =
    isRecord(token) && isRecord(token.data) && isRecord(token.data.videoPlaybackAccessToken)
      ? token.data.videoPlaybackAccessToken
      : {};
  const signature = str(access.signature);
  const value = str(access.value);
  if (!signature || !value) throw new ParseError("这个 Twitch 点播没有公开播放权限。");
  const stream = `https://usher.ttvnw.net/vod/${vod}.m3u8?sig=${encodeURIComponent(signature)}&token=${encodeURIComponent(value)}&allow_source=true&allow_audio_only=true`;
  const owner = isRecord(video.owner) ? video.owner : {};
  return pack({
    platform: "twitch",
    platformLabel: "Twitch",
    title: str(video.title) || "Twitch 点播",
    author: str(owner.displayName),
    thumbnail: str(video.previewThumbnailURL),
    duration: num(video.lengthSeconds),
    sourceUrl: url.toString(),
    formats: [formatOf({ id: "vod", label: "HLS 流", ext: "m3u8", kind: "stream", url: stream })],
    note: "Twitch 点播公开的是 HLS 流。",
  });
}

async function extractBluesky(url: URL): Promise<ParseOk> {
  const handle = url.pathname.match(/\/profile\/([^/]+)\/post\/([^/?#]+)/);
  if (!handle?.[1] || !handle[2]) throw new ParseError("没有找到 Bluesky 帖子。");
  let did = decodeURIComponent(handle[1]);
  if (!did.startsWith("did:")) {
    const resolved = await fetchJson<unknown>(
      `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(did)}`,
    );
    did = (isRecord(resolved) && str(resolved.did)) || "";
  }
  if (!did) throw new ParseError("没有解析到 Bluesky 账号。");
  const uri = `at://${did}/app.bsky.feed.post/${handle[2]}`;
  const payload = await fetchJson<unknown>(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`,
  );
  const posts = isRecord(payload) && Array.isArray(payload.posts) ? payload.posts.filter(isRecord) : [];
  const post = posts[0];
  if (!post) throw new ParseError("这条 Bluesky 帖子不存在，或不是公开的。");
  const record = isRecord(post.record) ? post.record : {};
  const formats: MediaFormat[] = [];
  const visit = (embed: unknown) => {
    if (!isRecord(embed)) return;
    const type = str(embed.$type) || "";
    if (type.includes("video")) push(formats, str(embed.playlist), "视频流", "stream");
    if (type.includes("images") && Array.isArray(embed.images)) {
      embed.images.filter(isRecord).forEach((image, index) => push(formats, str(image.fullsize) || str(image.thumb), `图片 ${index + 1}`, "image"));
    }
    if (type.includes("external") && isRecord(embed.external)) {
      push(formats, str(embed.external.uri), "外链", "video");
    }
    if (isRecord(embed.media)) visit(embed.media);
    if (isRecord(embed.record)) {
      const quoted = embed.record;
      if (Array.isArray(quoted.embeds)) quoted.embeds.forEach(visit);
    }
  };
  visit(post.embed);
  const formatsClean = formats.filter((item) => item.kind !== "video" || item.url.includes(".mp4") || item.url.includes(".m3u8"));
  const usable = formatsClean.length ? formatsClean : formats.filter((item) => item.kind === "image" || item.kind === "stream");
  if (!usable.length) throw new ParseError("这条帖子没有视频或图片。");
  const author = isRecord(post.author) ? post.author : {};
  return pack({
    platform: "bsky",
    platformLabel: "Bluesky",
    title: (str(record.text) || "Bluesky").slice(0, 180),
    author: str(author.displayName) || str(author.handle),
    thumbnail: usable.find((item) => item.kind === "image")?.url,
    sourceUrl: url.toString(),
    formats: usable,
  });
}

async function extractReddit(url: URL): Promise<ParseOk> {
  const target = url.toString().replace(/\/$/, "");
  const endpoint = target.endsWith(".json") ? target : `${target}.json?raw_json=1`;
  const response = await fetchText(endpoint, { "User-Agent": "web:liuli:1.0 (public parser)" });
  if (response.status === 403) throw new ParseError("Reddit 拒绝了服务器解析。换一条公开帖，或稍后再试。");
  let payload: unknown;
  try {
    payload = JSON.parse(response.text);
  } catch {
    throw new ParseError("Reddit 没有返回帖子数据。");
  }
  const listing = Array.isArray(payload) ? payload[0] : payload;
  const children =
    isRecord(listing) && isRecord(listing.data) && Array.isArray(listing.data.children)
      ? listing.data.children.filter(isRecord)
      : [];
  const post = isRecord(children[0]?.data) ? children[0].data : null;
  if (!post) throw new ParseError("没有找到这条 Reddit 帖子。");
  const cross = Array.isArray(post.crosspost_parent_list) ? post.crosspost_parent_list.find(isRecord) : undefined;
  const data = cross && isRecord(cross) ? { ...post, ...cross } : post;
  const formats: MediaFormat[] = [];
  const media = isRecord(data.secure_media) ? data.secure_media : isRecord(data.media) ? data.media : {};
  const redditVideo = isRecord(media.reddit_video) ? media.reddit_video : {};
  push(formats, str(redditVideo.fallback_url)?.replace(/&/g, "&"), "视频", "video");
  push(formats, str(redditVideo.hls_url), "HLS 流", "stream");
  const preview = isRecord(data.preview) ? data.preview : {};
  const images = Array.isArray(preview.images) ? preview.images.filter(isRecord) : [];
  images.forEach((image, index) => {
    const source = isRecord(image.source) ? image.source : {};
    push(formats, str(source.url)?.replace(/&/g, "&"), images.length > 1 ? `图片 ${index + 1}` : "图片", "image");
  });
  if (typeof data.url === "string" && /\.(mp4|gifv|jpg|png|webp)(\?|$)/i.test(data.url)) {
    const file = data.url.replace(/\.gifv(\?|$)/i, ".mp4$1");
    push(formats, file, "原文件", file.includes(".mp4") ? "video" : "image");
  }
  if (!formats.length) throw new ParseError("这条帖子没有公开视频或图片。");
  return pack({
    platform: "reddit",
    platformLabel: "Reddit",
    title: (str(data.title) || "Reddit").slice(0, 180),
    author: str(data.author),
    thumbnail: str(data.thumbnail)?.startsWith("http") ? str(data.thumbnail) : formats.find((item) => item.kind === "image")?.url,
    sourceUrl: str(data.url_overridden_by_dest) && str(data.permalink) ? `https://www.reddit.com${data.permalink}` : url.toString(),
    formats,
  });
}

function neteaseWeapi(text: string): { params: string; encSecKey: string } {
  const iv = Buffer.from("0102030405060708");
  const preset = "0CoJUm6Qyw8W8jud";
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let secret = "";
  for (let i = 0; i < 16; i += 1) secret += alphabet[Math.floor(Math.random() * alphabet.length)];
  const aes = (value: string, key: string) => {
    const cipher = crypto.createCipheriv("aes-128-cbc", Buffer.from(key), iv);
    return Buffer.concat([cipher.update(value, "utf8"), cipher.final()]).toString("base64");
  };
  const modulus = BigInt(
    "0x00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7",
  );
  const reversed = Buffer.from(secret.split("").reverse().join("")).toString("hex");
  let base = BigInt(`0x${reversed}`);
  let result = 1n;
  let exp = 65537n;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % modulus;
    base = (base * base) % modulus;
    exp >>= 1n;
  }
  return { params: aes(aes(text, preset), secret), encSecKey: result.toString(16).padStart(256, "0") };
}

async function extractNetease(url: URL): Promise<ParseOk> {
  const id = firstId(url, /[?&#]id=(\d+)/) || url.pathname.match(/\/song\/(\d+)/)?.[1];
  if (!id) throw new ParseError("没有找到网易云歌曲编号。歌单和电台页请点开单曲。");
  const detail = await fetchJson<unknown>(`https://music.163.com/api/song/detail/?id=${id}&ids=%5B${id}%5D`, {
    Referer: "https://music.163.com/",
  }).catch(() => null);
  const songs = isRecord(detail) && Array.isArray(detail.songs) ? detail.songs.filter(isRecord) : [];
  const song = songs[0];
  const artists = song && Array.isArray(song.artists) ? song.artists.filter(isRecord) : [];
  const album = song && isRecord(song.album) ? song.album : {};
  const body = neteaseWeapi(JSON.stringify({ ids: `[${id}]`, level: "exstandard", encodeType: "mp3", csrf_token: "" }));
  const response = await fetch("https://music.163.com/weapi/song/enhance/player/url/v1?csrf_token=", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: "https://music.163.com/",
      Cookie: "os=pc; appver=8.9.70",
      "User-Agent": "Mozilla/5.0",
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(12000),
  });
  const payload: unknown = await response.json().catch(() => null);
  const row =
    isRecord(payload) && Array.isArray(payload.data) ? payload.data.find(isRecord) : undefined;
  const file = row ? str(row.url) : undefined;
  if (!file) {
    throw new ParseError(
      song
        ? `《${str(song.name) || "这首歌"}》没有公开音频，可能是会员或版权限制。`
        : "这首歌没有公开音频。",
    );
  }
  return pack({
    platform: "netease",
    platformLabel: "网易云音乐",
    title: (song && str(song.name)) || "网易云音乐",
    author: artists.map((item) => str(item.name)).filter(Boolean).join(" / ") || undefined,
    thumbnail: str(album.picUrl),
    duration: song && num(song.duration) ? (num(song.duration) ?? 0) / 1000 : undefined,
    sourceUrl: `https://music.163.com/song?id=${id}`,
    formats: [formatOf({ id: "mp3", label: "音频", ext: "mp3", kind: "audio", url: file, bytes: num(row?.size) })],
  });
}

async function extractAcfun(url: URL): Promise<ParseOk> {
  const acid = url.pathname.match(/ac(\d+)/i)?.[1];
  if (!acid) throw new ParseError("没有找到 AcFun 稿件号。");
  const page = await fetchText(`https://www.acfun.cn/v/ac${acid}`, { Referer: "https://www.acfun.cn/" });
  const formats: MediaFormat[] = [];
  const links = [...page.text.matchAll(/https?:[^"'\\\s]+?\.(?:mp4|m3u8)/gi)].map((match) => decodeHtml(match[0]));
  links.slice(0, 4).forEach((file, index) => push(formats, absolute(file, page.finalUrl), index === 0 ? "视频" : `视频 ${index + 1}`));
  if (!formats.length) throw new ParseError("这篇 AcFun 稿件没有公开出播放地址，可能要登录。");
  return pack({
    platform: "acfun",
    platformLabel: "AcFun",
    title: metaContent(page.text, "og:title") || `ac${acid}`,
    thumbnail: metaContent(page.text, "og:image"),
    sourceUrl: page.finalUrl,
    formats,
  });
}

async function extractTelegram(url: URL): Promise<ParseOk> {
  const parts = url.pathname.split("/").filter(Boolean);
  const channel = parts[0] === "s" ? parts[1] : parts[0];
  const message = parts[0] === "s" ? parts[2] : parts[1];
  if (!channel || !message || !/^\d+$/.test(message)) throw new ParseError("请贴公开频道里的具体消息链接。");
  const page = await fetchText(`https://t.me/s/${channel}/${message}`, {});
  return fromHtml(page.text, page.finalUrl, "telegram", "Telegram", "这条 Telegram 消息没有公开视频或图片。");
}

async function extractFacebook(url: URL): Promise<ParseOk> {
  const plugin = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url.toString())}&show_text=false`;
  const page = await fetchText(plugin, { Referer: "https://www.facebook.com/" });
  const formats: MediaFormat[] = [];
  const hd = page.text.match(/hd_src\\?":\\?"([^"\\]+)/)?.[1] || page.text.match(/"hd_src":"([^"]+)"/)?.[1];
  const sd = page.text.match(/sd_src\\?":\\?"([^"\\]+)/)?.[1] || page.text.match(/"sd_src":"([^"]+)"/)?.[1];
  push(formats, hd ? decodeHtml(hd) : undefined, "高清", "video");
  push(formats, sd ? decodeHtml(sd) : undefined, "标清", "video");
  if (!formats.length) {
    const open = await fetchText(url.toString()).catch(() => null);
    if (open) return fromHtml(open.text, open.finalUrl, "facebook", "Facebook", "Facebook 没有公开出文件。登录后才能看的视频解析不了。");
    throw new ParseError("Facebook 没有公开出文件。");
  }
  return pack({
    platform: "facebook",
    platformLabel: "Facebook",
    title: metaContent(page.text, "og:title") || "Facebook",
    thumbnail: metaContent(page.text, "og:image"),
    sourceUrl: url.toString(),
    formats,
  });
}

async function extractPinterest(url: URL): Promise<ParseOk> {
  const page = await fetchText(url.toString(), { Referer: "https://www.pinterest.com/" });
  return fromHtml(page.text, page.finalUrl, "pinterest", "Pinterest", "这条 Pin 没有公开视频。");
}

async function extractRumble(url: URL): Promise<ParseOk> {
  const page = await fetchText(url.toString());
  const embed = page.text.match(/embed\/([a-z0-9]+)/i)?.[1] || page.text.match(/"video":"(v[a-z0-9]+)"/i)?.[1];
  if (embed) {
    const payload = await fetchJson<unknown>(`https://rumble.com/embedJS/u3/?request=video&ver=2&v=${encodeURIComponent(embed)}`).catch(
      () => null,
    );
    if (isRecord(payload)) {
      const formats: MediaFormat[] = [];
      const ua = isRecord(payload.ua) ? payload.ua : {};
      for (const [key, value] of Object.entries(ua)) {
        if (!isRecord(value)) continue;
        push(formats, str(value.url), key.toUpperCase(), "video");
      }
      if (formats.length) {
        const author = isRecord(payload.author) ? payload.author : {};
        return pack({
          platform: "rumble",
          platformLabel: "Rumble",
          title: str(payload.title) || "Rumble",
          author: str(author.name),
          thumbnail: str(payload.i),
          duration: num(payload.duration),
          sourceUrl: url.toString(),
          formats,
        });
      }
    }
  }
  return fromHtml(page.text, page.finalUrl, "rumble", "Rumble", "这条 Rumble 视频没有公开文件。");
}

async function extractKick(url: URL): Promise<ParseOk> {
  const clip = url.pathname.match(/\/clips\/([^/?#]+)/)?.[1];
  const video = url.pathname.match(/\/video\/([^/?#]+)/)?.[1];
  const endpoint = clip
    ? `https://kick.com/api/v2/clips/${encodeURIComponent(clip)}`
    : video
      ? `https://kick.com/api/v1/video/${encodeURIComponent(video)}`
      : "";
  if (!endpoint) throw new ParseError("请贴 Kick 的剪辑或点播链接，直播不能保存成文件。");
  const payload = await fetchJson<unknown>(endpoint, { Accept: "application/json" });
  const data = isRecord(payload) && isRecord(payload.clip) ? payload.clip : payload;
  if (!isRecord(data)) throw new ParseError("Kick 没有返回视频。");
  const formats: MediaFormat[] = [];
  push(formats, str(data.clip_url) || str(data.video_url) || str(data.source), "视频", "video");
  if (!formats.length) throw new ParseError("这条 Kick 视频没有公开文件。");
  const creator = isRecord(data.creator) ? data.creator : isRecord(data.channel) ? data.channel : {};
  return pack({
    platform: "kick",
    platformLabel: "Kick",
    title: str(data.title) || "Kick",
    author: str(creator.username) || str(creator.slug),
    thumbnail: str(data.thumbnail_url) || str(data.thumbnail),
    duration: num(data.duration),
    sourceUrl: url.toString(),
    formats,
  });
}

async function extractNico(url: URL): Promise<ParseOk> {
  const id = url.href.match(/(?:sm|nm|so)\d+/)?.[0];
  if (!id) throw new ParseError("没有找到 Niconico 视频号。");
  const payload = await fetchJson<unknown>(`https://www.nicovideo.jp/api/watch/v3_guest/${id}`, {
    "X-Frontend-Id": "6",
    "X-Frontend-Version": "0",
    Referer: "https://www.nicovideo.jp/",
  });
  const data = isRecord(payload) && isRecord(payload.data) ? payload.data : {};
  const video = isRecord(data.video) ? data.video : {};
  const owner = isRecord(data.owner) ? data.owner : {};
  const media = isRecord(data.media) ? data.media : {};
  const delivery = isRecord(media.delivery) ? media.delivery : {};
  const movie = isRecord(delivery.movie) ? delivery.movie : {};
  const session = isRecord(movie.session) ? movie.session : {};
  const formats: MediaFormat[] = [];
  const urls = Array.isArray(session.urls) ? session.urls.filter(isRecord) : [];
  urls.forEach((item) => push(formats, str(item.url), "流媒体", "stream"));
  const audios = isRecord(media.domand) && Array.isArray(media.domand.audios) ? media.domand.audios : [];
  const videos = isRecord(media.domand) && Array.isArray(media.domand.videos) ? media.domand.videos : [];
  if (!formats.length && (audios.length || videos.length)) {
    throw new ParseError("Niconico 这次只给了加密会话，没有公开直链。");
  }
  if (!formats.length) throw new ParseError("这条 Niconico 视频没有公开文件。");
  return pack({
    platform: "niconico",
    platformLabel: "Niconico",
    title: str(video.title) || id,
    author: str(owner.nickname),
    thumbnail: isRecord(video.thumbnail) ? str(video.thumbnail.url) : str(video.thumbnail),
    duration: num(video.duration),
    sourceUrl: `https://www.nicovideo.jp/watch/${id}`,
    formats,
  });
}

async function extractOk(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/video\/(\d+)/)?.[1];
  if (!id) throw new ParseError("没有找到 OK 视频编号。");
  const payload = await fetchJson<unknown>(`https://ok.ru/dk?cmd=videoPlayerMetadata&mid=${id}`, {
    Referer: "https://ok.ru/",
  });
  if (!isRecord(payload)) throw new ParseError("OK 没有返回视频。");
  const movie = isRecord(payload.movie) ? payload.movie : {};
  const formats: MediaFormat[] = [];
  const videos = Array.isArray(payload.videos) ? payload.videos.filter(isRecord) : [];
  videos.forEach((item) => push(formats, str(item.url), str(item.name) || "视频", "video"));
  push(formats, str(payload.hlsManifestUrl), "HLS 流", "stream");
  if (!formats.length) throw new ParseError("这条 OK 视频没有公开文件。");
  return pack({
    platform: "okru",
    platformLabel: "OK",
    title: str(movie.title) || "OK",
    author: str(movie.author),
    thumbnail: str(movie.poster),
    duration: num(movie.duration),
    sourceUrl: url.toString(),
    formats,
  });
}

async function extractLoom(url: URL): Promise<ParseOk> {
  const id = url.pathname.match(/\/(?:share|embed)\/([^/?#]+)/)?.[1];
  if (!id) throw new ParseError("没有找到 Loom 编号。");
  const page = await fetchText(`https://www.loom.com/share/${id}`);
  const formats: MediaFormat[] = [];
  const files = [...page.text.matchAll(/https:\/\/[^"'\\\s]+?\.mp4[^"'\\\s]*/g)].map((match) => decodeHtml(match[0]));
  files.slice(0, 3).forEach((file, index) => push(formats, file, index === 0 ? "视频" : `视频 ${index + 1}`, "video"));
  if (!formats.length) throw new ParseError("这条 Loom 没有公开文件，可能需要登录。");
  return pack({
    platform: "loom",
    platformLabel: "Loom",
    title: metaContent(page.text, "og:title") || "Loom",
    thumbnail: metaContent(page.text, "og:image"),
    sourceUrl: `https://www.loom.com/share/${id}`,
    formats,
  });
}

async function extractImgur(url: URL): Promise<ParseOk> {
  const id = url.pathname.split("/").filter(Boolean).pop()?.replace(/\.(gifv|mp4|jpg|png|webp)$/i, "");
  if (!id) throw new ParseError("没有找到 Imgur 编号。");
  const formats: MediaFormat[] = [];
  if (url.pathname.includes(".gifv") || url.pathname.includes(".mp4")) {
    push(formats, `https://i.imgur.com/${id}.mp4`, "视频", "video");
  }
  const page = await fetchText(url.toString()).catch(() => null);
  if (page) {
    const video = metaContent(page.text, "og:video") || metaContent(page.text, "og:video:secure_url");
    push(formats, video, "视频", video?.includes(".mp4") ? "video" : "stream");
    if (!formats.length && metaContent(page.text, "og:image")) {
      push(formats, metaContent(page.text, "og:image"), "图片", "image");
    }
    if (formats.length) {
      return pack({
        platform: "imgur",
        platformLabel: "Imgur",
        title: metaContent(page.text, "og:title") || "Imgur",
        sourceUrl: page.finalUrl,
        formats,
      });
    }
  }
  if (!formats.length) throw new ParseError("这条 Imgur 没有公开视频。");
  return pack({ platform: "imgur", platformLabel: "Imgur", title: "Imgur", sourceUrl: url.toString(), formats });
}

async function extractMixcloud(url: URL): Promise<ParseOk> {
  const page = await fetchText(url.toString());
  const preview = page.text.match(/https:\/\/[^"'\\\s]+?preview[^"'\\\s]+\.mp3[^"'\\\s]*/)?.[0];
  const stream = page.text.match(/https:\/\/[^"'\\\s]+?\.m3u8[^"'\\\s]*/)?.[0];
  const formats: MediaFormat[] = [];
  push(formats, preview ? decodeHtml(preview) : undefined, "预览音频", "audio");
  push(formats, stream ? decodeHtml(stream) : undefined, "流媒体", "stream");
  if (!formats.length) throw new ParseError("这期 Mixcloud 没有公开音频。完整节目常常只给预览。");
  return pack({
    platform: "mixcloud",
    platformLabel: "Mixcloud",
    title: metaContent(page.text, "og:title") || "Mixcloud",
    thumbnail: metaContent(page.text, "og:image"),
    sourceUrl: page.finalUrl,
    formats,
    note: preview && !stream ? "Mixcloud 公开的通常只是预览片段。" : undefined,
  });
}

async function extractBandcamp(url: URL): Promise<ParseOk> {
  const page = await fetchText(url.toString());
  const raw = page.text.match(/data-tralbum="([^"]+)"/)?.[1];
  if (!raw) throw new ParseError("这张 Bandcamp 页面没有公开曲目。");
  let album: unknown;
  try {
    album = JSON.parse(decodeHtml(raw));
  } catch {
    throw new ParseError("Bandcamp 曲目数据读不出来。");
  }
  if (!isRecord(album)) throw new ParseError("Bandcamp 没有返回曲目。");
  const tracks = Array.isArray(album.trackinfo) ? album.trackinfo.filter(isRecord) : [];
  const formats: MediaFormat[] = [];
  tracks.forEach((track, index) => {
    const file = isRecord(track.file) ? str(track.file["mp3-128"]) : undefined;
    push(formats, file, str(track.title) || `曲目 ${index + 1}`, "audio");
  });
  if (!formats.length) throw new ParseError("这些曲目没有免费试听文件。");
  const art = isRecord(album.art) ? undefined : str(album.art_id);
  return pack({
    platform: "bandcamp",
    platformLabel: "Bandcamp",
    title: metaContent(page.text, "og:title") || "Bandcamp",
    author: str(album.artist) || (isRecord(album.artist) ? str(album.artist.name) : undefined),
    thumbnail: art ? `https://f4.bcbits.com/img/a${art}_16.jpg` : metaContent(page.text, "og:image"),
    sourceUrl: page.finalUrl,
    formats,
  });
}

async function extractXhs(url: URL): Promise<ParseOk> {
  const page = await fetchText(url.toString(), { Referer: "https://www.xiaohongshu.com/" });
  const formats: MediaFormat[] = [];
  const keys = [...page.text.matchAll(/"(?:originVideoKey|videoKey)"\s*:\s*"([^"]+)"/g)].map((match) => match[1]);
  keys.slice(0, 2).forEach((key, index) => {
    if (!key) return;
    push(formats, `https://sns-video-bd.xhscdn.com/${key}`, index === 0 ? "视频" : "备用", "video");
  });
  const masters = [...page.text.matchAll(/"(?:masterUrl|backupUrl)"\s*:\s*"(https?:[^"]+)"/g)].map((match) =>
    decodeHtml(match[1] ?? ""),
  );
  masters.slice(0, 3).forEach((file) => push(formats, file, file.includes(".m3u8") ? "流媒体" : "视频"));
  if (!formats.length) {
    return fromHtml(page.text, page.finalUrl, "xhs", "小红书", "这条小红书没有公开视频。笔记若要求登录，就解析不了。");
  }
  return pack({
    platform: "xhs",
    platformLabel: "小红书",
    title: (metaContent(page.text, "og:title") || "小红书").slice(0, 180),
    thumbnail: metaContent(page.text, "og:image"),
    sourceUrl: page.finalUrl,
    formats,
    note: "直链有时效，请尽快保存。",
  });
}

async function extractToutiao(url: URL): Promise<ParseOk> {
  const page = await fetchText(url.toString(), { Referer: "https://www.ixigua.com/" });
  const formats: MediaFormat[] = [];
  const encoded = [...page.text.matchAll(/"main_url"\s*:\s*"([A-Za-z0-9+/=]+)"/g)].map((match) => match[1]);
  encoded.slice(0, 4).forEach((token, index) => {
    try {
      const file = Buffer.from(token ?? "", "base64").toString("utf8");
      if (file.startsWith("http")) push(formats, file, index === 0 ? "高清" : "备用", "video");
    } catch {
      /* skip */
    }
  });
  if (!formats.length) return fromHtml(page.text, page.finalUrl, "ixigua", "西瓜 / 头条", "这条视频没有公开文件。");
  return pack({
    platform: "ixigua",
    platformLabel: hostEnds(url.hostname, "toutiao.com") ? "今日头条" : "西瓜视频",
    title: metaContent(page.text, "og:title") || "视频",
    thumbnail: metaContent(page.text, "og:image"),
    sourceUrl: page.finalUrl,
    formats,
  });
}

async function extractPipix(url: URL): Promise<ParseOk> {
  const page = await fetchText(url.toString());
  const id = page.finalUrl.match(/item\/(\d+)/)?.[1] || page.text.match(/"item_id"\s*:\s*"?(\d+)/)?.[1];
  if (id) {
    const payload = await fetchJson<unknown>(`https://h5.pipix.com/bds/webapi/item/detail/?item_id=${id}`, {
      Referer: "https://h5.pipix.com/",
    }).catch(() => null);
    const data = isRecord(payload) && isRecord(payload.data) ? payload.data : {};
    const item = isRecord(data.item) ? data.item : data;
    const video = isRecord(item) && isRecord(item.video) ? item.video : {};
    const formats: MediaFormat[] = [];
    const list = Array.isArray(video.video_list) ? video.video_list.filter(isRecord) : [video].filter(isRecord);
    list.forEach((entry, index) => {
      const play = isRecord(entry.play_addr) ? entry.play_addr : entry;
      const urls = Array.isArray(play.url_list) ? play.url_list : [];
      push(formats, str(urls[0]) || str(play.url), index === 0 ? "无水印" : "备用", "video");
    });
    if (formats.length && isRecord(item)) {
      const author = isRecord(item.author) ? item.author : {};
      const cover = isRecord(video.cover_image) ? str(video.cover_image.url) : str(video.cover_image);
      return pack({
        platform: "pipix",
        platformLabel: "皮皮虾",
        title: str(item.content) || str(item.title) || "皮皮虾",
        author: str(author.name),
        thumbnail: cover,
        sourceUrl: page.finalUrl,
        formats,
      });
    }
  }
  return fromHtml(page.text, page.finalUrl, "pipix", "皮皮虾", "这条皮皮虾没有公开视频。");
}

function fromHtml(html: string, base: string, platform: string, label: string, empty: string): ParseOk {
  const built = collectPage(html, base);
  if (!built.formats.length) throw new ParseError(empty);
  return pack({
    platform,
    platformLabel: label,
    title: built.title,
    author: built.author,
    thumbnail: built.thumbnail,
    sourceUrl: base,
    formats: built.formats,
    note: "这条是从公开页面里读到的媒体地址。",
  });
}

function collectPage(html: string, base: string): { title: string; author?: string; thumbnail?: string; formats: MediaFormat[] } {
  const title = decodeHtml(metaContent(html, "og:title") || html.match(/<title>([^<]+)<\/title>/i)?.[1] || "网页").slice(0, 180);
  const thumbnail = metaContent(html, "og:image");
  const author = metaContent(html, "author") || metaContent(html, "og:site_name");
  const formats: MediaFormat[] = [];
  const scripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const script of scripts) {
    try {
      const parsed: unknown = JSON.parse(script[1] ?? "");
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        const graph = isRecord(item) && Array.isArray(item["@graph"]) ? item["@graph"] : [];
        for (const node of [item, ...graph]) {
          if (!isRecord(node)) continue;
          const type = node["@type"];
          const types = Array.isArray(type) ? type.map(String) : [String(type ?? "")];
          if (!types.some((value) => /VideoObject|AudioObject|ImageObject/i.test(value))) continue;
          const file = str(node.contentUrl) || str(node.embedUrl);
          const kind: MediaKind | undefined = types.some((value) => /Audio/i.test(value))
            ? "audio"
            : types.some((value) => /Image/i.test(value))
              ? "image"
              : "video";
          push(formats, file ? absolute(file, base) : undefined, kind === "audio" ? "音频" : "视频", kind);
        }
      }
    } catch {
      /* ignore broken json-ld */
    }
  }
  for (const key of ["og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream"]) {
    const file = metaContent(html, key);
    if (file) push(formats, absolute(file, base), "视频");
  }
  const tags = [...html.matchAll(/<(?:video|audio|source)\b[^>]+src=["']([^"']+)["']/gi)];
  tags.forEach((match) => push(formats, absolute(match[1] ?? "", base), "页面内媒体"));
  if (formats.length < 4) {
    const loose = [...html.matchAll(/https?:[^"'\\\s>]+\.(?:mp4|m3u8|mp3|webm)/gi)].map((match) => decodeHtml(match[0]));
    for (const file of loose) {
      push(formats, absolute(file, base), file.includes(".m3u8") ? "流媒体" : file.includes(".mp3") ? "音频" : "视频");
      if (formats.length >= 6) break;
    }
  }
  return { title, author, thumbnail, formats };
}

export async function extractOpenPage(url: URL, platform: string, label: string): Promise<ParseOk> {
  const page = await fetchText(url.toString(), { Accept: "text/html,application/xhtml+xml" });
  const oembedHref = page.text.match(/<link[^>]+type=["']application\/json\+oembed["'][^>]*>/i)?.[0];
  const oembedUrl = oembedHref?.match(/href=["']([^"']+)["']/i)?.[1];
  let html = page.text;
  if (oembedUrl) {
    const endpoint = absolute(decodeHtml(oembedUrl), page.finalUrl);
    if (endpoint) {
      try {
        const extra = await fetchJson<unknown>(endpoint);
        if (isRecord(extra)) {
          const file = str(extra.url);
          if (file && /\.(mp4|m3u8|mp3|webm)(\?|$)/i.test(file)) html += `\n${file}`;
        }
      } catch {
        /* oembed is optional */
      }
    }
  }
  return fromHtml(html, page.finalUrl, platform, label, `${label} 没有公开出可保存的文件。私人内容、会员和登录后才能看的页面解析不了。`);
}
