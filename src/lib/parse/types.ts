export type MediaKind = "video" | "audio" | "image" | "stream";

export type MediaFormat = {
  id: string;
  label: string;
  ext: string;
  kind: MediaKind;
  url: string;
  bytes?: number;
  width?: number;
  height?: number;
  needsProxy: boolean;
};

export type MediaPart = {
  index: number;
  title: string;
};

export type ParseOk = {
  ok: true;
  platform: string;
  platformLabel: string;
  title: string;
  author?: string;
  thumbnail?: string;
  duration?: number;
  sourceUrl: string;
  formats: MediaFormat[];
  parts?: MediaPart[];
  partIndex?: number;
  note?: string;
};

export type ParseFail = {
  ok: false;
  error: string;
  platform?: string;
  platformLabel?: string;
};

export type ParseResponse = ParseOk | ParseFail;
