import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, children, ...props }, ref) => {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ left: false, right: false });

  React.useEffect(() => {
    const scroller = scrollRef.current;
    const list = listRef.current;
    if (!scroller || !list) return;
    const check = () => {
      const overflow = scroller.scrollWidth > scroller.clientWidth + 2;
      const left = overflow && scroller.scrollLeft > 2;
      const right = overflow && scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2;
      setEdges(previous => previous.left === left && previous.right === right ? previous : { left, right });
    };
    check();
    const frame = requestAnimationFrame(check);
    scroller.addEventListener("scroll", check, { passive: true });
    const observer = new ResizeObserver(check);
    observer.observe(scroller);
    observer.observe(list);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", check);
      observer.disconnect();
    };
  }, [children]);

  const move = (direction: number) => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollBy({ left: direction * Math.max(160, scroller.clientWidth * 0.6), behavior: "smooth" });
  };

  return (
    <div className="dashboard-tabs relative min-w-0 w-full rounded-xl border bg-card p-1.5 shadow-sm">
      <div ref={scrollRef} className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <TabsPrimitive.List
          {...props}
          ref={node => {
            listRef.current = node;
            if (typeof ref === "function") ref(node);
            else if (ref) ref.current = node;
          }}
          className={cn(className, "inline-flex h-auto w-max min-w-full max-w-none flex-nowrap items-center justify-start gap-1 rounded-none border-0 bg-transparent p-0 pr-10 shadow-none text-muted-foreground [&>[role=tab]]:flex-none [&>[role=tab]]:shrink-0 [&>[role=tab]]:whitespace-nowrap [&>[role=tab]]:rounded-lg [&>[role=tab]]:px-3 [&>[role=tab]]:py-2 [&>[role=tab]]:text-xs [&>[role=tab]]:font-medium sm:[&>[role=tab]]:text-sm [&>[role=tab]>span.hidden]:inline")}
        >
          {children}
        </TabsPrimitive.List>
      </div>
      {edges.left && (
        <div className="pointer-events-none absolute inset-y-1.5 left-1.5 flex w-16 items-center justify-start rounded-l-lg bg-gradient-to-r from-card via-card to-transparent">
          <button type="button" aria-label="Geser tab ke kiri" onClick={() => move(-1)} className="pointer-events-auto flex h-7 w-7 animate-pulse items-center justify-center rounded-full border bg-background text-primary shadow-sm transition-transform hover:scale-110">
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>
      )}
      {edges.right && (
        <div className="pointer-events-none absolute inset-y-1.5 right-1.5 flex w-16 items-center justify-end rounded-r-lg bg-gradient-to-l from-card via-card to-transparent">
          <button type="button" aria-label="Geser tab ke kanan" onClick={() => move(1)} className="pointer-events-auto flex h-7 w-7 animate-pulse items-center justify-center rounded-full border bg-background text-primary shadow-sm transition-transform hover:scale-110">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ring-offset-background transition-colors data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
