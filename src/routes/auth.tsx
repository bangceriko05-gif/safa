import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const Auth = lazyWithRetry(() => import("@/pages/Auth"));

export const Route = createFileRoute("/auth")({
  component: Auth,
});
