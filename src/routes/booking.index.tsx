import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const Booking = lazyWithRetry(() => import("@/pages/Booking"));

export const Route = createFileRoute("/booking/")({
  component: Booking,
});
