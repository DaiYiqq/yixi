import { createFileRoute } from "@tanstack/react-router";
import { streamMedia } from "@/lib/parse/proxy.server";

export const Route = createFileRoute("/api/media")({
  server: {
    handlers: {
      GET: ({ request }) => streamMedia(request),
    },
  },
});
