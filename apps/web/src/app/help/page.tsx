import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  Layers,
  Pencil,
  Play,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Brand } from "@/components/brand/logo";

export const metadata: Metadata = {
  title: "Help guide",
};

const GUIDES: Array<{ icon: LucideIcon; title: string; body: string[] }> = [
  {
    icon: Sparkles,
    title: "Create a flow with the assistant",
    body: [
      "Describe a process in plain language — what starts it, the steps that follow, and any branches or handoffs. The assistant replies with a short summary and a proposal showing what would change.",
      "Your first draft is applied for you when the diagram is empty. For follow-up changes, review the summary and select Apply to canvas. Nothing changes until you apply, and applying keeps you in Read Mode.",
      "If you edit the diagram after receiving a proposal, the proposal is marked out of date. Ask the assistant to revise it against the current diagram instead of applying an old version.",
    ],
  },
  {
    icon: Layers,
    title: "Read mode and Preview",
    body: [
      "Read mode locks the diagram so you can explore it safely: select a node to see its details, or open the assistant for explanations.",
      "Preview plays an animation through the flow from start to end, showing which branches are taken. If the flow has blocking issues, Preview lists them and lets you jump to the node that needs attention.",
      "Use Replay to watch again, or Stop to end the animation early.",
    ],
  },
  {
    icon: Pencil,
    title: "Edit mode",
    body: [
      "Switch to Edit mode to change the canvas. Drag steps from the Nodes Library, or click one to add it at the center of the view.",
      "Select a node to edit its title, description, and type settings in Details. Branch nodes let you rename, add, or remove branches. Drag from a branch handle to connect it to the next step; use a Merge node when branches rejoin.",
      "Changes save automatically. Undo and Redo cover edits, and Auto-arrange tidies the layout without changing connections. Select Done editing to return to Read mode.",
    ],
  },
  {
    icon: Play,
    title: "Keyboard shortcuts",
    body: [
      "Enter sends a chat message; Shift+Enter adds a new line. Esc stops a response only while focus is in the composer.",
      "In Edit mode: Delete or Backspace removes the selection, Ctrl/⌘+Z undoes, Ctrl/⌘+Shift+Z redoes, and Ctrl/⌘+S saves immediately.",
      "Esc deselects or closes an overlay. With the canvas focused, F fits the flow to the view.",
    ],
  },
];

export default function HelpPage() {
  return (
    <main className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5">
          <Link href="/" aria-label="Workflow Builder home">
            <Brand size={28} />
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to workspaces
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-5 py-12">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">Help &amp; Support</p>
        <h1 className="mt-2 text-[30px] font-bold tracking-[-0.03em] text-ink">Help guide</h1>
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-ink-muted">
          A quick tour of how workspaces, modes, and the assistant fit together. You can also open the shortcut
          reference from any workspace menu.
        </p>

        <div className="mt-10 space-y-5">
          {GUIDES.map((guide) => {
            const Icon = guide.icon;
            return (
              <section key={guide.title} className="rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <h2 className="text-[18px] font-bold tracking-[-0.01em] text-ink">{guide.title}</h2>
                </div>
                <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-ink-muted">
                  {guide.body.map((paragraph) => (
                    <p key={paragraph.slice(0, 32)}>{paragraph}</p>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <div className="mt-8 rounded-2xl border border-[#d6e2ff] bg-primary-soft/60 p-5 text-[13px] leading-relaxed text-[#2b4fae]">
          This demo stores workspaces and conversations in your browser, and the assistant runs locally with a mock
          model. No prompts or diagrams leave your device.
        </div>
      </div>
    </main>
  );
}
