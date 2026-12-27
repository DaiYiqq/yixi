import { useEffect, useRef, useState } from "react";
import { ClipboardPaste, Download, Film, History, LoaderCircle, Music, TriangleAlert } from "lucide-react";
import type { MediaFormat, ParseOk, ParseResponse } from "@/lib/parse/types";
import { fileName, formatBytes, formatDuration, proxyPath, withAppPrefix } from "@/lib/parse/link";

const CONSENT_KEY = "yixi-consent-v1";
const HISTORY_KEY = "yixi-history-v1";

const EXAMPLES = [
  { label: "B 站", url: "https://www.bilibili.com/video/BV1YmUKzLEyc" },
  { label: "TikTok", url: "https://www.tiktok.com/@scout2015/video/6718335390845095173" },
  { label: "X", url: "https://x.com/SpaceX/status/2133450016438018557" },
  { label: "TED", url: "https://www.ted.com/talks/ken_robinson_says_schools_kill_creativity" },
  { label: "Streamable", url: "https://streamable.com/ifjh" },
];

const GROUPS = [
  {
    title: "国内",
    names: ["哔哩哔哩", "抖音", "快手", "小红书", "微博", "西瓜", "头条", "皮皮虾", "微视", "AcFun", "网易云音乐"],
  },
  {
    title: "国际",
    names: [
      "YouTube",
      "TikTok",
      "Instagram",
      "Threads",
      "X",
      "Facebook",
      "Reddit",
      "Twitch",
      "Kick",
      "Vimeo",
      "Dailymotion",
      "SoundCloud",
      "TED",
      "Bluesky",
      "Telegram",
      "Pinterest",
      "Tumblr",
      "VK",
      "OK",
      "Niconico",
      "Rumble",
      "PeerTube",
      "Odysee",
      "Streamable",
      "Coub",
      "Loom",
      "Imgur",
      "9GAG",
      "Mixcloud",
      "Bandcamp",
      "Internet Archive",
      "LinkedIn",
    ],
  },
];

const MODES = [
  ["auto", "自动"],
  ["video", "视频"],
  ["audio", "音频"],
] as const;

type Mode = (typeof MODES)[number][0];
type HistoryItem = { title: string; url: string; platform: string; at: number };

function declineConsent() {
  const host = window as Window & {
    Yixi?: { exit?: () => void };
    webkit?: { messageHandlers?: { yixiExit?: { postMessage: (body: string) => void } } };
  };
  try {
    host.Yixi?.exit?.();
  } catch {
    /* browser */
  }
  try {
    host.webkit?.messageHandlers?.yixiExit?.postMessage("exit");
  } catch {
    /* browser */
  }
  window.close();
}

function ConsentScreen({ onAgree, onDecline }: { onAgree: () => void; onDecline: () => void }) {
  return (
    <div className="app-bg">
      <main className="shell consent">
        <header className="brand">
          <span className="mark" aria-hidden="true">
            <svg viewBox="0 0 32 32">
              <g transform="rotate(-14 16 17)">
                <path d="M3.2 7.4h3.1l3.2 5.2 3.2-5.2h3.1L10.6 15v7.2H7.4V15L3.2 7.4z" />
                <rect x="16.7" y="12.6" width="2.7" height="9.6" rx="1.3" />
                <circle cx="18.05" cy="9.5" r="1.65" />
                <path d="M22.3 13.6h2.15v2.2h2.2v2.15h-2.2v2.2h-2.15v-2.2h-2.2v-2.15h2.2z" />
              </g>
            </svg>
          </span>
          <div>
            <h1 className="word">亿析</h1>
            <p className="tagline">使用前请先阅读</p>
          </div>
        </header>
        <section className="glass consent-card">
          <p className="about-dev">开发者：戴亿（DaiYi）</p>
          <p className="about-kicker">联系方式</p>
          <div className="about-links">
            <a href="https://x.com/daiyi_520" target="_blank" rel="noreferrer">
              Twitter（𝕏）：@daiyi_520
            </a>
            <a href="https://t.me/daiyi_520" target="_blank" rel="noreferrer">
              Telegram：@daiyi_520
            </a>
          </div>
          <h2>免责声明</h2>
          <p>
            亿析只解析你主动粘贴的公开链接，不存储视频和音频，不提供会员破解、登录绕过或付费内容。文件来自原平台，是否可播以原平台为准。你需要自行确认有权保存这些内容。因使用本软件产生的版权、账号或法律后果，由使用者自行承担。
          </p>
          <h2>使用条款</h2>
          <ol>
            <li>只用于你有权处理的公开内容，不得盗版传播或批量侵权。</li>
            <li>不得用于攻击或绕过任何平台的访问控制。</li>
            <li>继续使用即表示你已阅读并同意以上内容。</li>
          </ol>
        </section>
        <div className="consent-actions">
          <button type="button" className="btn-quiet" onClick={onDecline}>
            不同意
          </button>
          <button type="button" className="btn-accent" onClick={onAgree}>
            同意
          </button>
        </div>
      </main>
    </div>
  );
}

function LeftScreen() {
  return (
    <div className="app-bg">
      <main className="shell consent">
        <section className="glass consent-card">
          <h2 className="result-title">已退出亿析</h2>
          <p className="note">你选择了不同意。本页不再提供解析。如果浏览器拦下了自动关闭，可以手动关掉这个标签页。</p>
        </section>
      </main>
    </div>
  );
}
function readHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? (JSON.parse(raw) as HistoryItem[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function playable(format: MediaFormat): boolean {
  return format.kind === "video" || format.kind === "audio";
}

function https(url?: string): string | undefined {
  if (!url) return undefined;
  return url.startsWith("//") ? `https:${url}` : url;
}

function ModeSlider({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [drag, setDrag] = useState<number | null>(null);
  const index = Math.max(0, MODES.findIndex(([id]) => id === mode));
  const pos = drag ?? index;

  function at(clientX: number) {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box) return index;
    const pad = 4;
    const inner = Math.max(1, box.width - pad * 2);
    const slot = inner / MODES.length;
    const x = clientX - box.left;
    return Math.min(MODES.length - 1, Math.max(0, (x - pad - slot / 2) / slot));
  }

  function commit(value: number) {
    const next = MODES[Math.round(Math.min(MODES.length - 1, Math.max(0, value)))][0];
    if (next !== mode) onChange(next);
  }

  return (
    <div
      ref={trackRef}
      className={drag === null ? "seg" : "seg dragging"}
      role="slider"
      aria-label="解析类型"
      aria-valuemin={0}
      aria-valuemax={2}
      aria-valuenow={Math.round(pos)}
      aria-valuetext={MODES[Math.round(pos)]?.[1]}
      tabIndex={0}
      style={{ "--i": pos } as React.CSSProperties}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        const value = at(event.clientX);
        setDrag(value);
        commit(value);
      }}
      onPointerMove={(event) => {
        if (!dragging.current) return;
        const value = at(event.clientX);
        setDrag(value);
        commit(value);
      }}
      onPointerUp={(event) => {
        if (!dragging.current) return;
        dragging.current = false;
        commit(at(event.clientX));
        setDrag(null);
      }}
      onPointerCancel={() => {
        dragging.current = false;
        setDrag(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          event.preventDefault();
          onChange(MODES[Math.min(MODES.length - 1, index + 1)][0]);
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          event.preventDefault();
          onChange(MODES[Math.max(0, index - 1)][0]);
        }
      }}
    >
      <span className="seg-thumb" data-lens aria-hidden="true" />
      {MODES.map(([id, label], item) => (
        <span key={id} className={Math.round(pos) === item ? "on" : undefined}>
          {label}
        </span>
      ))}
    </div>
  );
}

export function GlassApp() {
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<Mode>("auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ParseOk | null>(null);
  const [activeId, setActiveId] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [about, setAbout] = useState(false);
  const [consent, setConsent] = useState<"loading" | "ask" | "yes" | "left">("loading");
  const busyRef = useRef(false);

  useEffect(() => {
    setHistory(readHistory());
    setConsent(localStorage.getItem(CONSENT_KEY) === "yes" ? "yes" : "ask");
  }, []);

  useEffect(() => {
    if (!about) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setAbout(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [about]);

  async function parse(nextUrl: string, nextMode: Mode = mode, page?: number) {
    const value = nextUrl.trim();
    if (!value) {
      setError("先贴上一条公开链接。");
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(withAppPrefix("/api/parse"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value, mode: nextMode, page }),
        signal: AbortSignal.timeout(28000),
      });
      const payload = (await response.json()) as ParseResponse;
      if (!payload.ok) {
        setResult(null);
        setError(payload.error || "没有解析到文件。");
        return;
      }
      setResult(payload);
      setActiveId(payload.formats.find(playable)?.id ?? payload.formats[0]?.id ?? "");
      const item: HistoryItem = {
        title: payload.title,
        url: payload.sourceUrl,
        platform: payload.platformLabel,
        at: Date.now(),
      };
      const next = [item, ...readHistory().filter((row) => row.url !== item.url)].slice(0, 8);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      setHistory(next);
    } catch {
      setResult(null);
      setError("解析没有完成。检查链接是不是公开的，然后再试一次。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function pasteClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setUrl(text);
    } catch {
      setError("剪贴板没放开，长按输入框粘贴就行。");
    }
  }

  const active = result?.formats.find((item) => item.id === activeId) ?? result?.formats[0];
  const activeName = result && active ? fileName(result.title, active.ext) : "";
  const activeSrc = active ? (active.needsProxy ? proxyPath(active.url) : active.url) : "";
  const downloadSrc = active ? (active.needsProxy ? proxyPath(active.url, activeName) : active.url) : "";
  const poster = https(result?.thumbnail);

  if (consent !== "yes") {
    if (consent === "left") return <LeftScreen />;
    if (consent === "loading") return <div className="app-bg" />;
    return (
      <ConsentScreen
        onAgree={() => {
          localStorage.setItem(CONSENT_KEY, "yes");
          setConsent("yes");
        }}
        onDecline={() => {
          localStorage.removeItem(CONSENT_KEY);
          setConsent("left");
          declineConsent();
        }}
      />
    );
  }

  return (
    <div className="app-bg">
      <main className="shell">
        <header className="topbar">
          <div className="brand">
            <span className="mark" data-lens aria-hidden="true">
              <svg viewBox="0 0 32 32">
                <g transform="rotate(-14 16 17)">
                  <path d="M3.2 7.4h3.1l3.2 5.2 3.2-5.2h3.1L10.6 15v7.2H7.4V15L3.2 7.4z" />
                  <rect x="16.7" y="12.6" width="2.7" height="9.6" rx="1.3" />
                  <circle cx="18.05" cy="9.5" r="1.65" />
                  <path d="M22.3 13.6h2.15v2.2h2.2v2.15h-2.2v2.2h-2.15v-2.2h-2.2v-2.15h2.2z" />
                </g>
              </svg>
            </span>
            <div>
              <h1 className="word">亿析</h1>
              <p className="tagline">公开视频 · 直链</p>
            </div>
          </div>
          <div className="top-actions">
            <span className="speed glass-thin" data-lens>
              不限速
            </span>
            <button type="button" className="speed about-open glass-thin" data-lens onClick={() => setAbout(true)}>
              关于本站
            </button>
          </div>
        </header>

        <section className="glass" data-lens>
          <div className="hero-copy">
            <h2>贴上链接，拿到文件。</h2>
            <p>贴上公开链接，解析成可以直接保存的文件。按住下面的滑条，可以在自动、视频、音频之间拖。</p>
          </div>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void parse(url);
            }}
          >
            <label className="glass-input" data-lens>
              <span className="sr-only">视频链接</span>
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="粘贴抖音、B站、TikTok、X 的链接"
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="视频链接"
              />
              <button className="icon-btn" type="button" onClick={() => void pasteClipboard()} aria-label="从剪贴板粘贴">
                <ClipboardPaste size={18} strokeWidth={1.75} />
              </button>
            </label>
            <ModeSlider mode={mode} onChange={setMode} />
            <button className="btn-accent" type="submit" disabled={busy}>
              <span className="inline-flex items-center justify-center gap-2">
                {busy ? <LoaderCircle className="spin" size={18} /> : <Download size={18} strokeWidth={1.75} />}
                {busy ? "解析中" : "解析"}
              </span>
            </button>
            <div className="examples">
              {EXAMPLES.map((item) => (
                <button
                  key={item.label}
                  className="chip"
                  type="button"
                  onClick={() => {
                    setUrl(item.url);
                    void parse(item.url);
                  }}
                >
                  试试{item.label}
                </button>
              ))}
            </div>
            {error ? (
              <p className="status" role="alert">
                <TriangleAlert size={16} />
                <span>{error}</span>
              </p>
            ) : null}
          </form>
        </section>

        {result ? (
          <section className="glass" data-lens aria-live="polite">
            <div className="result-head">
              <span className="platform-pill">{result.platformLabel}</span>
              {result.duration ? <span className="meta">{formatDuration(result.duration)}</span> : null}
            </div>
            <h2 className="result-title">{result.title}</h2>
            {result.author ? <p className="meta">{result.author}</p> : null}
            {result.parts && result.parts.length > 1 ? (
              <div className="parts">
                {result.parts.map((part) => (
                  <button
                    key={part.index}
                    className="chip"
                    type="button"
                    aria-pressed={result.partIndex === part.index}
                    onClick={() => void parse(result.sourceUrl, mode, part.index)}
                  >
                    {part.title}
                  </button>
                ))}
              </div>
            ) : null}
            {active && playable(active) && active.kind !== "stream" ? (
              active.kind === "audio" ? (
                <audio className="player" controls src={activeSrc} />
              ) : (
                <video className="player" controls playsInline poster={poster} src={activeSrc} />
              )
            ) : poster ? (
              <img className="cover follow" src={poster} alt="" />
            ) : null}
            <div className="formats">
              {result.formats.length === 0 ? (
                <p className="note">没有可保存的文件。</p>
              ) : (
                result.formats.map((format) => {
                  const href = format.needsProxy ? proxyPath(format.url, fileName(result.title, format.ext)) : format.url;
                  const selected = active?.id === format.id;
                  return (
                    <div className="format" key={format.id}>
                      <button type="button" aria-pressed={selected} onClick={() => setActiveId(format.id)}>
                        <b>{format.label}</b>
                        <small>
                          {format.ext.toUpperCase()}
                          {format.bytes ? ` · ${formatBytes(format.bytes)}` : ""}
                        </small>
                      </button>
                      <a className="btn-quiet" href={href} download={fileName(result.title, format.ext)} rel="noreferrer">
                        {format.kind === "audio" ? <Music size={15} strokeWidth={1.75} /> : <Film size={15} strokeWidth={1.75} />}
                        <span>保存</span>
                      </a>
                    </div>
                  );
                })
              )}
            </div>
            {active && downloadSrc ? (
              <div className="actions">
                <a className="btn-accent block" href={downloadSrc} download={activeName} rel="noreferrer">
                  <span className="inline-flex items-center justify-center gap-2">
                    <Download size={18} strokeWidth={1.75} />
                    下载当前
                  </span>
                </a>
              </div>
            ) : null}
            {result.note ? <p className="note">{result.note}</p> : null}
          </section>
        ) : null}

        <section className="glass-thin" data-lens>
          <p className="section-label">能解析的</p>
          {GROUPS.map((group) => (
            <div key={group.title} className="support-group">
              <p>{group.title}</p>
              <div className="pills">
                {group.names.map((name) => (
                  <span key={name}>{name}</span>
                ))}
              </div>
            </div>
          ))}
          <p className="note">其他公开网页只要标了视频地址，也可以直接贴。私人、会员和加密内容解析不了。</p>
        </section>

        {history.length > 0 ? (
          <section className="glass-thin" data-lens>
            <p className="section-label inline-flex items-center gap-1">
              <History size={13} />
              最近解析
            </p>
            <div className="history">
              {history.map((item) => (
                <button
                  key={item.url}
                  type="button"
                  onClick={() => {
                    setUrl(item.url);
                    void parse(item.url);
                  }}
                >
                  <b>{item.title}</b>
                  <span>{item.platform}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <p className="legal">只解析你有权保存的公开内容。平台规则和版权以原站点为准。</p>
      </main>
      {about ? (
        <div className="about-layer" onClick={() => setAbout(false)}>
          <section
            className="glass about-card"
            data-lens
            role="dialog"
            aria-modal="true"
            aria-labelledby="about-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="about-head">
              <h2 id="about-title">关于本站</h2>
              <button type="button" className="about-close" onClick={() => setAbout(false)} aria-label="关闭">
                关闭
              </button>
            </div>
            <p className="about-dev">开发者：戴亿（DaiYi）</p>
            <p className="about-kicker">联系方式</p>
            <div className="about-links">
              <a href="https://x.com/daiyi_520" target="_blank" rel="noreferrer">
                Twitter（𝕏）：@daiyi_520
              </a>
              <a href="https://t.me/daiyi_520" target="_blank" rel="noreferrer">
                Telegram：@daiyi_520
              </a>
            </div>
            <h3>免责声明</h3>
            <p>
              亿析只根据你主动粘贴的公开链接，尝试解析平台已经公开的文件地址。本站不存储视频和音频，不提供会员破解、登录绕过或付费内容的获取方式。解析结果来自原平台，是否可播、是否限流，以原平台为准。
            </p>
            <p>
              你应自行确认对内容拥有下载、保存或使用的权利。因使用本站而产生的版权、隐私或法律后果，由使用者自行承担。开发者不对解析失败、链接失效、第三方平台变更或间接损失负责。
            </p>
            <h3>使用条款</h3>
            <ol>
              <li>仅将亿析用于你有权处理的公开内容，不得用于盗版传播、批量搬运或侵犯他人权利。</li>
              <li>不得把本站用于攻击、探测或绕过任何平台的访问控制。</li>
              <li>解析记录只留在你自己的浏览器里，清除站点数据即可删除。</li>
              <li>平台接口随时可能变化，本站不保证每一个站点永久可用。</li>
              <li>继续使用即表示你已阅读并同意以上声明与条款。</li>
            </ol>
          </section>
        </div>
      ) : null}
    </div>
  );
}
