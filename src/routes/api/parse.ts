import { createFileRoute } from "@tanstack/react-router";
import { ParseError } from "@/lib/parse/net.server";
import { resolveMedia } from "@/lib/parse/resolve.server";

export const Route = createFileRoute("/api/parse")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: { url?: unknown; mode?: unknown; page?: unknown };
        try {
          body = (await request.json()) as { url?: unknown; mode?: unknown; page?: unknown };
        } catch {
          return Response.json({ ok: false, error: "请求格式不对。" }, { status: 400 });
        }
        if (typeof body.url !== "string") {
          return Response.json({ ok: false, error: "先贴上链接。" }, { status: 400 });
        }
        const mode = typeof body.mode === "string" ? body.mode : "auto";
        const page = typeof body.page === "number" ? body.page : undefined;
        try {
          const result = await resolveMedia(body.url, mode, page);
          return Response.json(result);
        } catch (error) {
          const message = error instanceof ParseError ? error.message : "解析失败了，换一条公开链接试试。";
          return Response.json({ ok: false, error: message }, { status: 200 });
        }
      },
    },
  },
});
