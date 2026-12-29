import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const Index = lazyWithRetry(() => import("@/pages/Index"));

export const Route = createFileRoute("/dashboard")({
  component: Index,
});
