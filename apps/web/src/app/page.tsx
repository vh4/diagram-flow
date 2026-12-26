"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { Loader2 } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";

export default function HomePage() {
  const router = useRouter();
  const { isLoaded, userId } = useAuth();

  useEffect(() => {
    if (!isLoaded) return;
    router.replace(userId ? "/dashboard" : "/login");
  }, [isLoaded, userId, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-white">
      <div className="flex flex-col items-center gap-3 text-ink-muted">
        <LogoMark size={40} />
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-[12px] font-medium">Opening Workflow Builder…</span>
      </div>
    </div>
  );
}
