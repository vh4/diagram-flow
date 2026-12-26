import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { Brand } from "@/components/brand/logo";

export const metadata: Metadata = {
  title: "Legal",
};

export default function LegalPage() {
  return (
    <main className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5">
          <Link href="/" aria-label="Workflow Builder home">
            <Brand size={28} />
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" /> Back to sign in
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-5 py-12">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">Demo notice</p>
        <h1 className="mt-2 text-[30px] font-bold tracking-[-0.03em] text-ink">Terms &amp; Privacy</h1>
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-ink-muted">
          This is a local demo build of Workflow Builder. No real accounts, emails, or workflow actions are created,
          and demo data stays in this browser&apos;s local storage.
        </p>

        <section id="terms" className="mt-10 rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
          <h2 className="text-[18px] font-bold text-ink">Terms of use</h2>
          <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-ink-muted">
            <p>
              Workflow Builder helps you describe and visualize business processes. Diagrams, proposals, and previews
              are planning aids; they do not execute real actions or connect to third-party services.
            </p>
            <p>
              In this demo, signing in with Google or GitHub uses a shared sample account. Do not enter confidential
              information. The service is provided as-is while the product is in development.
            </p>
          </div>
        </section>

        <section id="privacy" className="mt-5 rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
          <h2 className="text-[18px] font-bold text-ink">Privacy</h2>
          <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-ink-muted">
            <p>
              This demo stores your sample workspaces, conversations, and preferences locally in your browser. Nothing
              is sent to a server, and clearing site data removes everything.
            </p>
            <p>
              The assistant in this build runs with a local mock model, so prompts never leave your device. A future
              release that connects to a hosted model will describe its data handling here before launch.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
