import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

/** Compact ANKA mark; no network dependency while the application is starting. */
export default function AnkaLoadingIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 32" width="24" height="24" role="status" aria-label="Memuat ANKA"
      {...props} className={cn("anka-loading-icon shrink-0 text-primary", className?.replace(/\banimate-spin\b/g, ""))}>
      <title>Memuat ANKA</title>
      <path fill="currentColor" d="M3 25 13 3h6l10 22h-7l-2-5h-8l-2 5H3Zm11-10h4l-2-6-2 6Z" />
      <path fill="currentColor" d="M3 28h26v2H3z" />
    </svg>
  );
}