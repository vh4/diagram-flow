"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface MenuTriggerProps {
  onClick: (event: MouseEvent<HTMLElement>) => void;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
}

export function Menu({
  trigger,
  children,
  align = "end",
  className,
  menuClassName,
}: {
  trigger: (props: MenuTriggerProps) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end";
  className?: string;
  menuClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className={cn("relative inline-flex", className)}>
      {trigger({
        onClick: (event) => {
          triggerRef.current = event.currentTarget as HTMLButtonElement;
          event.stopPropagation();
          setOpen((value) => !value);
        },
        "aria-haspopup": "menu",
        "aria-expanded": open,
      })}
      {open ? (
        <div
          role="menu"
          className={cn(
            "anim-pop absolute top-[calc(100%+6px)] z-50 min-w-[200px] rounded-xl border border-line bg-white p-1.5 shadow-pop",
            align === "end" ? "right-0" : "left-0",
            menuClassName,
          )}
          onClick={(event) => event.stopPropagation()}
        >
          {children(() => {
            setOpen(false);
            triggerRef.current?.focus();
          })}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({
  children,
  icon,
  onClick,
  close,
  danger = false,
  disabled = false,
  hint,
  role = "menuitem",
}: {
  children: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  close?: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  role?: "menuitem" | "menuitemradio" | "presentation";
}) {
  if (role === "presentation") {
    return <div role="presentation">{children}</div>;
  }
  return (
    <button
      type="button"
      role={role}
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        onClick?.();
        close?.();
      }}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors focus-visible:bg-muted focus-visible:outline-none",
        danger ? "text-danger hover:bg-danger-soft" : "text-ink hover:bg-muted",
        disabled && "pointer-events-none opacity-45",
      )}
    >
      {icon ? <span className={cn("flex h-4 w-4 items-center justify-center [&>svg]:h-4 [&>svg]:w-4", danger ? "text-danger" : "text-ink-muted")}>{icon}</span> : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint ? <span className="text-[11px] font-medium text-ink-muted">{hint}</span> : null}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-muted">{children}</div>;
}

export function MenuSeparator() {
  return <div className="my-1.5 h-px bg-line" role="separator" />;
}
