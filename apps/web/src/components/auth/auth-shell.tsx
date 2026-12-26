"use client";

import type { ReactNode } from "react";
import { Lock, Play, Sparkles } from "lucide-react";
import { Brand } from "@/components/brand/logo";
import { usePrefersReducedMotion } from "@/lib/hooks";

function FlowIllustration({ reduced }: { reduced: boolean }) {
  return (
    <svg
      viewBox="0 0 560 372"
      className="w-full max-w-[560px] select-none"
      role="img"
      aria-label="Illustration of a workflow branching from a start step into two paths and joining at a notification step"
    >
      <defs>
        <linearGradient id="login-card" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.26)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0.1)" />
        </linearGradient>
        <filter id="login-blur" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="24" />
        </filter>
      </defs>

      <circle cx="90" cy="60" r="110" fill="rgba(255,255,255,0.08)" filter="url(#login-blur)" />
      <circle cx="470" cy="310" r="120" fill="rgba(160,200,255,0.14)" filter="url(#login-blur)" />

      {/* connectors */}
      <path
        d="M150 186 C 190 186, 186 100, 230 100"
        stroke="rgba(255,255,255,0.5)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        pathLength={260}
        className="login-flow-line"
        style={{ ["--draw-delay" as string]: "420ms" }}
      />
      <path
        d="M150 186 C 190 186, 186 272, 230 272"
        stroke="rgba(255,255,255,0.5)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        pathLength={260}
        className="login-flow-line"
        style={{ ["--draw-delay" as string]: "520ms" }}
      />
      <path
        d="M380 100 C 420 100, 414 186, 446 186"
        stroke="rgba(255,255,255,0.5)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        pathLength={260}
        className="login-flow-line"
        style={{ ["--draw-delay" as string]: "760ms" }}
      />
      <path
        d="M380 272 C 420 272, 414 186, 446 186"
        stroke="rgba(255,255,255,0.5)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        pathLength={260}
        className="login-flow-line"
        style={{ ["--draw-delay" as string]: "860ms" }}
      />

      {!reduced ? (
        <circle r="4.5" fill="#FFFFFF" className="login-flow-pulse">
          <animateMotion
            dur="2.6s"
            begin="1.4s"
            fill="freeze"
            path="M150 186 C 190 186, 186 100, 230 100 L 380 100 C 420 100, 414 186, 446 186"
          />
        </circle>
      ) : null}

      {/* trigger */}
      <g className="login-flow-node" style={{ ["--node-delay" as string]: "120ms" }}>
        <rect x="28" y="160" width="124" height="52" rx="14" fill="url(#login-card)" stroke="rgba(255,255,255,0.42)" />
        <rect x="40" y="173" width="26" height="26" rx="8" fill="rgba(255,255,255,0.92)" />
        <path d="M48 186h10M53 181v10" stroke="#3B6FF5" strokeWidth="2.2" strokeLinecap="round" />
        <text x="75" y="182" fill="#FFFFFF" fontSize="11.5" fontWeight="700" fontFamily="inherit">
          Start
        </text>
        <text x="75" y="195" fill="rgba(255,255,255,0.72)" fontSize="9.5" fontWeight="500" fontFamily="inherit">
          Trigger
        </text>
      </g>

      {/* upper branch */}
      <g className="login-flow-node" style={{ ["--node-delay" as string]: "560ms" }}>
        <rect x="230" y="74" width="150" height="52" rx="14" fill="url(#login-card)" stroke="rgba(255,255,255,0.42)" />
        <rect x="242" y="87" width="26" height="26" rx="8" fill="rgba(255,255,255,0.92)" />
        <path d="M249 100l3.5-4.5 3 3 3.5-4.5" stroke="#3B6FF5" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <text x="277" y="96" fill="#FFFFFF" fontSize="11.5" fontWeight="700" fontFamily="inherit">
          Urgent path
        </text>
        <text x="277" y="109" fill="rgba(255,255,255,0.72)" fontSize="9.5" fontWeight="500" fontFamily="inherit">
          Conditional
        </text>
      </g>

      {/* lower branch */}
      <g className="login-flow-node" style={{ ["--node-delay" as string]: "680ms" }}>
        <rect x="230" y="246" width="150" height="52" rx="14" fill="url(#login-card)" stroke="rgba(255,255,255,0.42)" />
        <rect x="242" y="259" width="26" height="26" rx="8" fill="rgba(255,255,255,0.92)" />
        <circle cx="255" cy="272" r="5" stroke="#3B6FF5" strokeWidth="2" fill="none" />
        <path d="M255 269v3l2 1.5" stroke="#3B6FF5" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        <text x="277" y="268" fill="#FFFFFF" fontSize="11.5" fontWeight="700" fontFamily="inherit">
          Standard path
        </text>
        <text x="277" y="281" fill="rgba(255,255,255,0.72)" fontSize="9.5" fontWeight="500" fontFamily="inherit">
          User task
        </text>
      </g>

      {/* end */}
      <g className="login-flow-node" style={{ ["--node-delay" as string]: "900ms" }}>
        <rect x="446" y="160" width="106" height="52" rx="14" fill="url(#login-card)" stroke="rgba(255,255,255,0.42)" />
        <rect x="458" y="173" width="26" height="26" rx="8" fill="rgba(255,255,255,0.92)" />
        <path d="M465 188l4-5 4 5M467 180h4" stroke="#3B6FF5" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <text x="492" y="182" fill="#FFFFFF" fontSize="11.5" fontWeight="700" fontFamily="inherit">
          Notify
        </text>
        <text x="492" y="195" fill="rgba(255,255,255,0.72)" fontSize="9.5" fontWeight="500" fontFamily="inherit">
          Email
        </text>
      </g>

      {/* floating UI chips */}
      <g className="login-flow-node" style={{ ["--node-delay" as string]: "1150ms" }}>
        <rect x="372" y="24" width="126" height="30" rx="15" fill="rgba(16,24,40,0.35)" stroke="rgba(255,255,255,0.25)" />
        <circle cx="388" cy="39" r="4" fill="#4ADE80" />
        <text x="398" y="42.5" fill="#FFFFFF" fontSize="10.5" fontWeight="600" fontFamily="inherit">
          Read mode
        </text>
      </g>
      <g className="login-flow-node" style={{ ["--node-delay" as string]: "1300ms" }}>
        <rect x="28" y="308" width="150" height="30" rx="15" fill="rgba(16,24,40,0.35)" stroke="rgba(255,255,255,0.25)" />
        <path d="M44 317l5 6 5-6" stroke="#9CC0FF" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <text x="60" y="326.5" fill="#FFFFFF" fontSize="10.5" fontWeight="600" fontFamily="inherit">
          Preview every branch
        </text>
      </g>
    </svg>
  );
}

export function AuthShell({ children }: { children: ReactNode }) {
  const reduced = usePrefersReducedMotion();

  return (
    <main className="min-h-dvh overflow-x-hidden bg-white xl:grid xl:grid-cols-[45%_55%]">
      <section className="login-grid relative hidden flex-col justify-between overflow-hidden px-10 py-9 text-white xl:flex xl:px-14 xl:py-9">
        <Brand tone="light" size={32} className="relative z-10" />

        <div className="relative z-10 my-6 anim-fade-up">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[11.5px] font-semibold text-white/90 backdrop-blur-sm">
            <Sparkles className="h-3.5 w-3.5" />
            AI-assisted workflow mapping
          </div>
          <h1 className="max-w-[430px] text-[36px] font-bold leading-[1.12] tracking-[-0.03em] xl:text-[44px]">
            Turn a process into a flow.
          </h1>
          <p className="mt-4 max-w-[400px] text-[14.5px] leading-relaxed text-[#D5E1FF]">
            Describe how work happens. Get a clear diagram, refine it in chat, and preview every branch.
          </p>
          <div className="mt-7 max-w-[520px]">
            <FlowIllustration reduced={reduced} />
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-5 text-[11.5px] font-medium text-white/70">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" /> Chat to build
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" /> Read &amp; Edit modes
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Play className="h-3.5 w-3.5" /> Animated preview
          </span>
        </div>
      </section>

      <section className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-white px-4 py-8 sm:px-8 sm:py-10 xl:min-h-screen xl:px-10">
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage: "radial-gradient(#dde3ee 1px, transparent 1px)",
            backgroundSize: "22px 22px",
            maskImage: "radial-gradient(ellipse at 50% 40%, black 0%, transparent 72%)",
            WebkitMaskImage: "radial-gradient(ellipse at 50% 40%, black 0%, transparent 72%)",
          }}
        />

        <div className="relative w-full max-w-[440px] anim-fade-up xl:max-w-[420px]">
          <div className="mb-6 flex items-center justify-between xl:hidden">
            <Brand size={30} />
          </div>

          <div className="rounded-[18px] border border-line bg-white p-5 shadow-card sm:rounded-[20px] sm:p-8">
            {children}

            <p className="mt-5 text-center text-[11.5px] leading-relaxed text-ink-muted">
              By continuing, you agree to the{" "}
              <a href="/legal#terms" className="font-semibold text-ink underline decoration-line-strong underline-offset-2 hover:text-primary">
                Terms
              </a>{" "}
              and{" "}
              <a href="/legal#privacy" className="font-semibold text-ink underline decoration-line-strong underline-offset-2 hover:text-primary">
                Privacy Policy
              </a>
              .
            </p>
          </div>

          <p className="mt-6 text-center text-[11.5px] text-ink-muted">
            Workflow Builder · Plan, visualize, and refine processes together.
          </p>
        </div>
      </section>
    </main>
  );
}
