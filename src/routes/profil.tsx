import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const Housekeeping = lazyWithRetry(() => import("@/pages/Housekeeping"));

export const Route = createFileRoute("/profil")({
  component: Housekeeping,
});
