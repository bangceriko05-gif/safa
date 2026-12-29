import { createFileRoute } from "@tanstack/react-router";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Page stays code-split and renders in the browser only (see ClientOnly in __root.tsx).
const TransactionReceipt = lazyWithRetry(() => import("@/pages/TransactionReceipt"));

export const Route = createFileRoute("/receipt/transaction")({
  component: TransactionReceipt,
});
