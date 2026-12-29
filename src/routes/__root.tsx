import { Suspense, useEffect, type ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  ClientOnly,
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouter,
} from "@tanstack/react-router";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { StoreProvider } from "@/contexts/StoreContext";
import AnkaLoader from "@/components/AnkaLoader";
import { lazyWithRetry } from "@/utils/lazyWithRetry";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import appCss from "../styles.css?url";

// ported from main.tsx
import { installToastLanguageGuard } from "@/utils/toastLanguageGuard";
installToastLanguageGuard();

const NotFound = lazyWithRetry(() => import("@/pages/NotFound"));

const SITE_TITLE = "ANKA PMS - Sistem Manajemen Properti Modern";
const SITE_DESCRIPTION =
  "ANKA PMS adalah sistem manajemen properti all-in-one untuk hotel, kost, guest house, dan penginapan. Kelola booking, keuangan, dan operasional dari satu platform.";
const SOCIAL_DESCRIPTION =
  "ANKA PMS adalah sistem manajemen properti all-in-one untuk hotel, kost, guest house, dan penginapan.";
const FAVICON =
  "https://storage.googleapis.com/gpt-engineer-file-uploads/X6xlOYJUfDfBTOeebofI01jYveQ2/uploads/1766667311829-ChatGPT Image 25 Des 2025, 01.14.44.png";
const SOCIAL_IMAGE =
  "https://storage.googleapis.com/gpt-engineer-file-uploads/X6xlOYJUfDfBTOeebofI01jYveQ2/social-images/social-1766667378741-ChatGPT Image 25 Des 2025, 01.14.44.png";
const FONTS =
  "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&family=Inter:wght@300;400;500;600;700;800&family=Poppins:wght@300;400;500;600;700;800&family=Roboto:wght@300;400;500;700;900&family=Lato:wght@300;400;700;900&family=Playfair+Display:wght@400;500;600;700;800&family=Montserrat:wght@300;400;500;600;700;800&family=Lora:wght@400;500;600;700&family=Oswald:wght@300;400;500;600;700&family=Raleway:wght@300;400;500;600;700;800&family=Open+Sans:wght@300;400;500;600;700;800&display=swap";

// iOS "Request Desktop Site": the UA says Macintosh but the device has touch.
const IOS_DESKTOP_VIEWPORT = `(function(){var ua=navigator.userAgent;if(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1){var m=document.querySelector('meta[name="viewport"]');if(m)m.setAttribute('content','width=1024');}})();`;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1.0" },
      { title: SITE_TITLE },
      { name: "description", content: SITE_DESCRIPTION },
      { name: "author", content: "ANKA" },
      {
        name: "keywords",
        content:
          "property management system, hotel management, PMS, manajemen properti, booking hotel, sistem reservasi, ANKA PMS",
      },
      { property: "og:type", content: "website" },
      { property: "og:image", content: SOCIAL_IMAGE },
      { property: "og:title", content: SITE_TITLE },
      { property: "og:description", content: SOCIAL_DESCRIPTION },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SOCIAL_IMAGE },
      { name: "twitter:title", content: SITE_TITLE },
      { name: "twitter:description", content: SOCIAL_DESCRIPTION },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/x-icon", href: FAVICON },
      { rel: "canonical", href: "/" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: FONTS },
    ],
    scripts: [{ children: IOS_DESKTOP_VIEWPORT }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFound,
  errorComponent: RootError,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <AnkaLoader />
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        {/* The app is a signed-in dashboard that reads browser storage while rendering,
            so pages render in the browser only, exactly as before the upgrade. */}
        <ClientOnly fallback={<PageLoader />}>
          <StoreProvider>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </StoreProvider>
        </ClientOnly>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function RootError({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    console.error(error);
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-bold">Halaman ini gagal dimuat</h1>
        <p className="mt-2 text-muted-foreground">Terjadi gangguan saat membuka halaman. Silakan coba lagi.</p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Coba lagi
          </button>
          <a href="/" className="rounded-md border border-border px-4 py-2 text-sm font-medium">
            Ke beranda
          </a>
        </div>
      </div>
    </div>
  );
}
