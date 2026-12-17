"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";

const ACTIONS = [
  { href: "/machines?new=1", label: "Create VM" },
  { href: "/proxies?new=1", label: "Add proxy" },
  { href: "/subscriptions?new=1", label: "Add subscription" },
  { href: "/dolphin?new=1", label: "Add Dolphin profile" },
  { href: "/subscriptions?new=1&category=SERVER", label: "Add server subscription" },
] as const;

export function QuickActions() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const items = useRef<Array<HTMLAnchorElement | null>>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    }
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  useEffect(() => {
    if (open) items.current[active]?.focus();
  }, [open, active]);

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }

  function onButtonKey(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setActive(0);
      setOpen(true);
    }
  }

  function onMenuKey(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (index + 1) % ACTIONS.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index - 1 + ACTIONS.length) % ACTIONS.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(ACTIONS.length - 1);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          setActive(0);
          setOpen((value) => !value);
        }}
        onKeyDown={onButtonKey}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-mint px-3 text-sm font-medium text-mint-text"
      >
        <Plus className="h-4 w-4" />
        Add new
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Add new"
          onKeyDown={onMenuKey}
          className="absolute right-0 z-20 mt-2 w-60 rounded-xl border border-line bg-surface p-1 shadow-soft"
        >
          {ACTIONS.map((action, index) => (
            <Link
              key={action.href + action.label}
              href={action.href}
              role="menuitem"
              ref={(node) => { items.current[index] = node; }}
              tabIndex={index === active ? 0 : -1}
              className="block rounded-lg px-3 py-2 text-sm hover:bg-sidebar focus:bg-sidebar focus:outline-none"
              onClick={() => setOpen(false)}
              onMouseEnter={() => setActive(index)}
            >
              {action.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
