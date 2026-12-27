import { createFileRoute } from "@tanstack/react-router";
import { GlassApp } from "@/components/glass-app";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return <GlassApp />;
}
