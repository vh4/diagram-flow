"use client";

import Link from "next/link";
import { BookOpen, LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

const SHORTCUT_GROUPS: Array<{
  title: string;
  rows: Array<{ action: string; keys: string[][]; note?: string }>;
}> = [
  {
    title: "Chat & assistant",
    rows: [
      { action: "Send chat message", keys: [["Enter"]] },
      { action: "New line in a message", keys: [["Shift", "Enter"]] },
      {
        action: "Stop assistant response",
        keys: [["Esc"]],
        note: "When focus is in the composer. The Stop button also works.",
      },
    ],
  },
  {
    title: "Editing (Edit Mode)",
    rows: [
      { action: "Delete selection", keys: [["Delete"], ["Backspace"]] },
      { action: "Undo", keys: [["Ctrl/⌘", "Z"]] },
      { action: "Redo", keys: [["Ctrl/⌘", "Shift", "Z"]] },
      { action: "Save now", keys: [["Ctrl/⌘", "S"]] },
      { action: "Add a node without dragging", keys: [["Enter"]], note: "Focus a library item and press Enter, or click it to add at the center of the canvas." },
    ],
  },
  {
    title: "Canvas & panel",
    rows: [
      { action: "Deselect or close an overlay", keys: [["Esc"]] },
      { action: "Fit flow to view", keys: [["F"]], note: "When the canvas is focused, or use the fit control." },
      { action: "Pan", keys: [], note: "Drag an empty area of the canvas." },
      { action: "Zoom", keys: [], note: "Scroll or pinch on the canvas, or use the zoom controls." },
      { action: "Switch panel tabs", keys: [["←", "→"]] },
    ],
  },
];

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-line bg-white px-1.5 font-sans text-[11px] font-semibold text-ink shadow-[0_1px_0_#e4e8f0]">
      {children}
    </kbd>
  );
}

function ShortcutKeys({ keys }: { keys: string[][] }) {
  if (keys.length === 0) return null;
  return (
    <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      {keys.map((combo, comboIndex) => (
        <span key={comboIndex} className="flex items-center gap-1">
          {comboIndex > 0 ? (
            <span className="px-0.5 text-[10.5px] font-medium text-ink-muted">or</span>
          ) : null}
          {combo.map((key, keyIndex) => (
            <span key={key} className="flex items-center gap-1">
              {keyIndex > 0 ? <span className="text-[10.5px] text-ink-muted">+</span> : null}
              <Kbd>{key}</Kbd>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

export function HelpSheet() {
  const helpOpen = useWorkspaceStore((state) => state.helpOpen);
  const setHelpOpen = useWorkspaceStore((state) => state.setHelpOpen);

  return (
    <Modal
      open={helpOpen}
      onClose={() => setHelpOpen(false)}
      title="Help & shortcuts"
      description="Quick reference for moving around the workspace."
      size="lg"
      footer={
        <div className="flex w-full flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href="/help"
            onClick={() => setHelpOpen(false)}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] px-3 text-[13px] font-semibold text-primary transition-colors hover:bg-primary-soft focus-visible:ring-2 focus-visible:ring-primary/35"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            Open help guide
          </Link>
          <Button variant="primary" size="md" onClick={() => setHelpOpen(false)}>
            Got it
          </Button>
        </div>
      }
    >
      <div className="scroll-thin max-h-[min(62vh,520px)] space-y-4 overflow-y-auto pr-1">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-1.5 px-1 text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#98a2b3]">
              {group.title}
            </h3>
            <div className="overflow-hidden rounded-[12px] border border-line">
              {group.rows.map((row, index) => (
                <div
                  key={row.action}
                  className={
                    index > 0 ? "border-t border-line px-3 py-2.5" : "px-3 py-2.5"
                  }
                >
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-[12.5px] font-medium text-ink">{row.action}</span>
                    <ShortcutKeys keys={row.keys} />
                  </div>
                  {row.note ? (
                    <p className="mt-0.5 text-[11.5px] leading-snug text-ink-muted">{row.note}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ))}

        <section className="flex items-start gap-2.5 rounded-[12px] border border-[#d6e2ff] bg-primary-soft/60 px-3 py-2.5">
          <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-[12px] leading-relaxed text-[#2b4fae]">
            <span className="font-semibold">Read mode vs. Preview:</span> Read mode locks the
            diagram while you view it. Preview plays the animation through each branch. Press{" "}
            <span className="font-semibold">Edit</span> in the top bar to change the canvas, and{" "}
            <span className="font-semibold">Done editing</span> to return to Read mode.
          </p>
        </section>
      </div>
    </Modal>
  );
}
