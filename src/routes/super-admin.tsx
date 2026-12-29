import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const SuperAdmin = lazyWithRetry(() => import("@/pages/SuperAdmin"));

export const Route = createFileRoute("/super-admin")({
  component: SuperAdmin,
});
