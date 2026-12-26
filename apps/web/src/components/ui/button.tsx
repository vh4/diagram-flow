import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "soft" | "danger" | "dangerSoft";
type Size = "sm" | "md" | "lg" | "icon" | "iconSm";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-primary text-white hover:bg-primary-dark shadow-[0_1px_2px_rgba(16,24,40,.08),0_5px_14px_-4px_rgba(59,111,245,.55)]",
  secondary:
    "bg-white text-ink border border-line hover:border-line-strong hover:bg-muted shadow-[0_1px_2px_rgba(16,24,40,.04)]",
  ghost: "text-ink-muted hover:bg-muted hover:text-ink",
  soft: "bg-primary-soft text-primary hover:bg-[#dde7ff]",
  danger: "bg-danger text-white hover:bg-[#c13338]",
  dangerSoft: "bg-danger-soft text-danger hover:bg-[#fbdcdc]",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 rounded-[8px] px-3 text-[12.5px]",
  md: "h-9 rounded-[10px] px-3.5 text-[13px]",
  lg: "h-11 rounded-[11px] px-5 text-[14px]",
  icon: "h-9 w-9 rounded-[10px]",
  iconSm: "h-8 w-8 rounded-[8px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export function Button({
  className,
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-semibold transition-[background-color,border-color,color,box-shadow,opacity] duration-150",
        "focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-white",
        "disabled:pointer-events-none disabled:opacity-45",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function IconSpinner({ className }: { className?: string }) {
  return <Loader2 className={cn("wb-spinner h-4 w-4", className)} aria-hidden="true" />;
}
