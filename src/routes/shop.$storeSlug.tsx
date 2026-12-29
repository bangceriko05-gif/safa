import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const Shop = lazyWithRetry(() => import("@/pages/Shop"));

export const Route = createFileRoute("/shop/$storeSlug")({
  component: Shop,
});
