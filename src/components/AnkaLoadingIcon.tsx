import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

/** ANKA wordmark from the supplied reference, available without a network request. */
export default function AnkaLoadingIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 80 40" width="24" height="24" role="status" aria-label="Memuat ANKA"
      {...props} className={cn("anka-loading-icon shrink-0 text-primary", className?.replace(/\banimate-spin\b/g, ""))}>
      <title>Memuat ANKA</title>
      <text x="40" y="30" textAnchor="middle" fill="currentColor" fontFamily="Arial, sans-serif" fontSize="29" fontWeight="700" letterSpacing="0">ANKA</text>
    </svg>
  );
}