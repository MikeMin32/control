"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  scrollBody = false,
  panelClassName,
  mobileFullScreen = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  scrollBody?: boolean;
  panelClassName?: string;
  mobileFullScreen?: boolean;
}) {
  React.useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={cn("fixed inset-0 z-50 flex items-center justify-center p-4", mobileFullScreen && "max-sm:p-0", scrollBody && "!m-0")}>
      <button
        type="button"
        aria-label="Close dialog"
        className="absolute inset-0 bg-ink/20"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "relative z-10 w-full max-w-lg rounded-xl border border-line bg-surface shadow-soft",
          panelClassName,
          scrollBody && "flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col overflow-hidden",
        )}
      >
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </header>
        <div className={cn("px-5 py-4", scrollBody && "min-h-0 overflow-y-auto overscroll-contain")}>
          {children}
        </div>
        {footer ? (
          <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}
