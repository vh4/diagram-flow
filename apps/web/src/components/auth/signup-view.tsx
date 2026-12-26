"use client";

import { SignUp } from "@clerk/nextjs";
import { useSearchParams } from "next/navigation";
import { UserPlus } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { isSafeNextPath } from "@/lib/utils";

export default function SignUpView() {
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  const safeNext = isSafeNextPath(nextParam) ? nextParam : null;
  const signInUrl = safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login";

  return (
    <AuthShell>
      <div className="mb-5 hidden h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary xl:flex">
        <UserPlus className="h-5 w-5" />
      </div>
      <SignUp
        routing="hash"
        signInUrl={signInUrl}
        fallbackRedirectUrl={safeNext ?? "/dashboard"}
      />
    </AuthShell>
  );
}
