"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  const gradientId = `wb-logo-bg-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="2" y1="1" x2="30" y2="31" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5B8CFF" />
          <stop offset="1" stopColor="#2A54D6" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill={`url(#${gradientId})`} />
      <rect x="1" y="1" width="30" height="30" rx="9" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
      <path
        d="M16 9.5V13.2M16 13.2L10 17.4V19.6M16 13.2L22 17.4V19.6M16 13.2V19.6"
        stroke="rgba(255,255,255,0.85)"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="16" cy="9.2" r="2.6" fill="#FFFFFF" />
      <circle cx="10" cy="17.6" r="2.2" fill="#DCE7FF" />
      <circle cx="22" cy="17.6" r="2.2" fill="#DCE7FF" />
      <circle cx="16" cy="22.8" r="2.6" fill="#FFFFFF" />
    </svg>
  );
}

export function Brand({
  size = 30,
  className,
  tone = "dark",
  showText = true,
}: {
  size?: number;
  className?: string;
  tone?: "dark" | "light";
  showText?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark size={size} />
      {showText ? (
        <span
          className={cn(
            "text-[16px] font-bold tracking-[-0.02em]",
            tone === "light" ? "text-white" : "text-ink",
          )}
        >
          Workflow Builder
        </span>
      ) : null}
    </span>
  );
}
