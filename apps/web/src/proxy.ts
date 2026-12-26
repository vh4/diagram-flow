import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isSafeNextPath } from "@/lib/utils";

const clerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() && process.env.CLERK_SECRET_KEY?.trim(),
);

const PROTECTED_PREFIXES = ["/dashboard", "/workspaces", "/prd"];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function nextPathFrom(value: string | null, requestUrl: string): string | null {
  if (!value) return null;
  let candidate = value;
  if (value.startsWith("http://") || value.startsWith("https://")) {
    try {
      const url = new URL(value);
      if (url.origin !== new URL(requestUrl).origin) return null;
      candidate = `${url.pathname}${url.search}${url.hash}`;
    } catch {
      return null;
    }
  }
  return isSafeNextPath(candidate) ? candidate : null;
}

export default clerkConfigured
  ? clerkMiddleware(async (auth, req) => {
      const { userId } = await auth();
      const { pathname, search } = req.nextUrl;
      const isAuthRoute = pathname === "/login" || pathname === "/sign-up";

      if (isAuthRoute && userId) {
        const next = nextPathFrom(
          req.nextUrl.searchParams.get("next") ?? req.nextUrl.searchParams.get("redirect_url"),
          req.url,
        );
        return NextResponse.redirect(new URL(next ?? "/dashboard", req.url));
      }

      if (!userId && isProtectedPath(pathname)) {
        const loginUrl = new URL("/login", req.url);
        loginUrl.searchParams.set("next", `${pathname}${search}`);
        return NextResponse.redirect(loginUrl);
      }

      return NextResponse.next();
    })
  : function proxy() {
      return NextResponse.next();
    };

export const config = {
  matcher: [
    "/((?!api|_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/__clerk/(.*)",
  ],
};
