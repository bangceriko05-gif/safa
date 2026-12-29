import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const RoomScan = lazyWithRetry(() => import("@/pages/RoomScan"));

export const Route = createFileRoute("/room-scan")({
  component: RoomScan,
});
