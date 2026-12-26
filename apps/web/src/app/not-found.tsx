import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { Brand } from "@/components/brand/logo";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-canvas px-5 text-center">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 shadow-card">
        <div className="mb-5 flex justify-center">
          <Brand size={30} />
        </div>
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Compass className="h-5 w-5" />
        </div>
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-ink">Page not found</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-muted">
          The page you were looking for doesn&apos;t exist or has moved.
        </p>
        <Link
          href="/dashboard"
          className="mt-6 inline-flex h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[13px] font-semibold text-white shadow-[0_5px_14px_-4px_rgba(59,111,245,.55)] transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" /> Back to dashboard
        </Link>
      </div>
    </main>
  );
}
