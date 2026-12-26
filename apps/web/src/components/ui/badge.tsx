import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Variant = "neutral" | "primary" | "amber" | "success" | "danger" | "muted" | "outline";

const VARIANTS: Record<Variant, string> = {
  neutral: "border-line bg-muted text-ink-muted",
  primary: "border-primary/25 bg-primary-soft text-primary",
  amber: "border-[#f3d9a4] bg-warning-soft text-[#b45309]",
  success: "border-[#b7e6d0] bg-success-soft text-[#0f7a50]",
  danger: "border-[#f5c2c4] bg-danger-soft text-danger",
  muted: "border-line bg-white text-ink-muted",
  outline: "border-line-strong bg-white text-ink",
};

export function Badge({
  children,
  variant = "neutral",
  className,
  icon,
}: {
  children: ReactNode;
  variant?: Variant;
  className?: string;
  icon?: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-[3px] text-[11px] font-semibold leading-none",
        VARIANTS[variant],
        className,
      )}
    >
      {icon ? <span className="flex h-3 w-3 items-center justify-center [&>svg]:h-3 [&>svg]:w-3">{icon}</span> : null}
      {children}
    </span>
  );
}

export function Dot({ className }: { className?: string }) {
  return <span className={cn("inline-block h-1.5 w-1.5 rounded-full bg-current", className)} aria-hidden="true" />;
}
