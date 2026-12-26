import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "sonner";
import { clerkAppearance } from "@/components/auth/clerk-appearance";
import "@xyflow/react/style.css";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-jakarta",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "Workflow Builder — Turn a process into a flow",
    template: "%s · Workflow Builder",
  },
  description:
    "Describe how work happens. Get a clear diagram, refine it in chat, and preview every branch.",
};

const clerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() && process.env.CLERK_SECRET_KEY?.trim(),
);

function ClerkSetupNotice() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-6 py-12">
      <div className="w-full max-w-[460px] rounded-[20px] border border-line bg-white p-8 shadow-card">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#d6e2ff] bg-primary-soft/70 px-3 py-1.5 text-[11.5px] font-semibold text-primary">
          Auth setup required
        </div>
        <h1 className="text-[23px] font-bold tracking-[-0.02em] text-ink">Connect Clerk to enable sign-in</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-muted">
          Set <code className="rounded bg-muted px-1.5 py-0.5 text-[12px] text-ink">NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> and{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 text-[12px] text-ink">CLERK_SECRET_KEY</code> in{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 text-[12px] text-ink">apps/web/.env.local</code>, then restart
          the dev server.
        </p>
      </div>
    </main>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${jakarta.variable} font-sans antialiased`}>
        {clerkConfigured ? (
          <ClerkProvider
            appearance={clerkAppearance}
            signInUrl="/login"
            signUpUrl="/sign-up"
            afterSignOutUrl="/login"
          >
            {children}
          </ClerkProvider>
        ) : (
          <ClerkSetupNotice />
        )}
        <Toaster
          position="top-center"
          offset={18}
          toastOptions={{
            style: {
              borderRadius: "12px",
              border: "1px solid #E4E8F0",
              boxShadow: "0 18px 45px -14px rgba(16,24,40,.24), 0 2px 6px rgba(16,24,40,.06)",
              fontFamily: "var(--font-jakarta), system-ui, sans-serif",
              fontSize: "13px",
              fontWeight: 500,
              color: "#101828",
            },
          }}
        />
      </body>
    </html>
  );
}
