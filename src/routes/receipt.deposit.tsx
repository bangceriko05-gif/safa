import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const DepositReceipt = lazyWithRetry(() => import("@/pages/DepositReceipt"));

export const Route = createFileRoute("/receipt/deposit")({
  component: DepositReceipt,
});
