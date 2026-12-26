"use client";

import { SignIn } from "@clerk/nextjs";
import { useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { isSafeNextPath } from "@/lib/utils";

export default function LoginView() {
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  const safeNext = isSafeNextPath(nextParam) ? nextParam : null;
  const signUpUrl = safeNext ? `/sign-up?next=${encodeURIComponent(safeNext)}` : "/sign-up";

  return (
    <AuthShell>
      <div className="mb-5 hidden h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary xl:flex">
        <ArrowRight className="h-5 w-5" />
      </div>
      <SignIn
        routing="hash"
        signUpUrl={signUpUrl}
        fallbackRedirectUrl={safeNext ?? "/dashboard"}
        signUpFallbackRedirectUrl={safeNext ?? "/dashboard"}
      />
    </AuthShell>
  );
}
