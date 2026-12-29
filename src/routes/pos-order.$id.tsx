import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const PosOrderDetail = lazyWithRetry(() => import("@/pages/PosOrderDetail"));

export const Route = createFileRoute("/pos-order/$id")({
  component: PosOrderDetail,
});
