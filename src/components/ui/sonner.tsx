"use client";
import * as React from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { Spinner } from "@/components/ui/spinner";

// cetus manages its own theme via the `.dark` class on <html> (not
// next-themes), and an in-app theme can differ from the OS one, so Sonner's
// "system" mode would follow the wrong signal. Track the class instead so
// Sonner's own palette (close button, loader, rich colors) flips with ours.
function subscribeHtmlClass(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

function useHtmlTheme(): "light" | "dark" {
  return React.useSyncExternalStore(
    subscribeHtmlClass,
    () => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
    () => "light"
  );
}

// Surfaces map to the popover tokens (Sonner reads these CSS variables), so a
// toast lifts off the page like a menu does, with the toast elevation.
const TOASTER_STYLE = {
  "--normal-bg": "var(--popover)",
  "--normal-text": "var(--popover-foreground)",
  "--normal-border": "var(--edge-floating)",
  "--border-radius": "calc(var(--radius) + 2px)",
  "--width": "360px",
} as React.CSSProperties;

export function Toaster(props: ToasterProps) {
  const theme = useHtmlTheme();
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      position="bottom-right"
      gap={8}
      style={TOASTER_STYLE}
      icons={{
        success: <CircleCheck className="size-4 text-success" />,
        error: <CircleAlert className="size-4 text-destructive" />,
        warning: <TriangleAlert className="size-4 text-warning" />,
        info: <Info className="size-4 text-info" />,
        loading: <Spinner className="size-4 text-muted-foreground" />,
      }}
      toastOptions={{
        classNames: {
          toast: "group toast font-sans !text-md !px-3.5 !py-3 !shadow-[var(--elevation-toast)]",
          description: "!text-xs !text-muted-foreground",
          actionButton:
            "!h-7 !rounded-md !px-2.5 !text-xs !font-medium !bg-primary !text-primary-foreground !shadow-[inset_0_-2px_0_var(--lip-color-strong)] active:!translate-y-px",
          cancelButton:
            "!h-7 !rounded-md !px-2.5 !text-xs !font-medium !bg-muted !text-foreground !shadow-[inset_0_-2px_0_var(--lip-color)] active:!translate-y-px",
        },
      }}
      {...props}
    />
  );
}
