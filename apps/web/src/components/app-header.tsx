"use client";

import Link from "next/link";
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, LogOut } from "lucide-react";
import { Brand, LogoMark } from "@/components/brand/logo";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import type { User } from "@/lib/api/types";
import { cn, initialsOf } from "@/lib/utils";

export type AppHeaderTab = "workflows" | "prd";

const TABS: Array<{ key: AppHeaderTab; label: string; href: string }> = [
  { key: "workflows", label: "Workflows", href: "/dashboard" },
  { key: "prd", label: "PRD Docs", href: "/prd" },
];

function NavTabs({
  active,
  variant,
}: {
  active: AppHeaderTab;
  variant: "desktop" | "mobile";
}) {
  const linkRefs = useRef<Array<HTMLAnchorElement | null>>([]);

  function onKeyDown(event: KeyboardEvent<HTMLAnchorElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    linkRefs.current[nextIndex]?.focus();
  }

  return (
    <nav
      aria-label="Primary"
      className={
        variant === "desktop"
          ? "hidden h-16 items-center gap-5 sm:flex"
          : "scroll-thin flex h-11 items-center gap-1 overflow-x-auto border-t border-line px-4 sm:hidden"
      }
    >
      {TABS.map((tab, index) => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            ref={(element) => {
              linkRefs.current[index] = element;
            }}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "relative inline-flex shrink-0 items-center font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/40",
              variant === "desktop"
                ? "h-16 px-0.5 text-[13.5px]"
                : "h-11 px-2.5 text-[13px]",
              isActive ? "text-primary" : "text-ink-muted hover:text-ink",
            )}
          >
            {tab.label}
            {isActive ? (
              <span
                className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-primary"
                aria-hidden="true"
              />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function AccountMenu({
  user,
  onSignOut,
}: {
  user: User | null;
  onSignOut: () => void;
}) {
  return (
    <Menu
      align="end"
      menuClassName="min-w-[230px]"
      trigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label="Account menu"
          className="flex items-center gap-2 rounded-full border border-transparent p-0.5 pr-1 transition-colors hover:border-line hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#5B8CFF] to-[#2A54D6] text-[11.5px] font-bold text-white">
            {user ? initialsOf(user.name) : "…"}
          </span>
          <ChevronDown className="hidden h-3.5 w-3.5 text-ink-muted sm:block" />
        </button>
      )}
    >
      {(close) => (
        <>
          {user ? (
            <div className="px-2.5 pb-2 pt-1.5">
              <p className="truncate text-[13px] font-semibold text-ink">{user.name}</p>
              <p className="truncate text-[11.5px] text-ink-muted">{user.email}</p>
            </div>
          ) : null}
          <MenuSeparator />
          <MenuItem icon={<LogOut className="h-4 w-4" />} onClick={onSignOut} close={close} danger>
            Sign out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

export function AppHeader({
  active,
  user,
  onSignOut,
  children,
}: {
  active: AppHeaderTab;
  user: User | null;
  onSignOut: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/90 backdrop-blur-md print:hidden">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2 sm:gap-6">
          <Link
            href={active === "prd" ? "/prd" : "/dashboard"}
            className="shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-primary/40"
            aria-label={active === "prd" ? "PRD Docs home" : "Workflow Builder dashboard"}
          >
            <span className="hidden sm:inline-flex">
              <Brand size={30} />
            </span>
            <span className="inline-flex sm:hidden">
              <LogoMark size={30} />
            </span>
          </Link>
          <NavTabs active={active} variant="desktop" />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {children}
          <AccountMenu user={user} onSignOut={onSignOut} />
        </div>
      </div>
      <NavTabs active={active} variant="mobile" />
    </header>
  );
}
