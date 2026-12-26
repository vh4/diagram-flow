"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cpu,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import type { AiModelOption, AiProvider } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const MAX_VISIBLE_MODELS = 120;

interface ModelPickerProps {
  provider: AiProvider | null;
  models: AiModelOption[];
  selectedModel: string;
  defaultModel: string;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  disabled?: boolean;
  onSelect: (modelId: string) => void;
  onRetry: () => void;
}

function formatContext(length: number | null): string | null {
  if (!length || length <= 0) return null;
  if (length >= 1_000_000) {
    const millions = length / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M ctx`;
  }
  if (length >= 1_000) return `${Math.round(length / 1_000)}K ctx`;
  return `${length} ctx`;
}

function formatPrice(value: number | null): string | null {
  if (value === null) return null;
  if (value === 0) return "$0";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

function pricingLabel(model: AiModelOption): string | null {
  const pricing = model.pricing;
  if (!pricing) return null;
  const prompt = formatPrice(pricing.promptPerMillion);
  const completion = formatPrice(pricing.completionPerMillion);
  if (prompt === "$0" && completion === "$0") return "Free";
  if (prompt && completion) return `${prompt} / ${completion} per 1M`;
  if (prompt) return `${prompt} in per 1M`;
  if (completion) return `${completion} out per 1M`;
  return null;
}

export function ModelPicker({
  provider,
  models,
  selectedModel,
  defaultModel,
  loading,
  loaded,
  error,
  disabled = false,
  onSelect,
  onRetry,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const selected = models.find((model) => model.id === selectedModel) ?? null;
  const pending = loading || (!loaded && !error && models.length === 0);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return models;
    return models.filter((model) =>
      `${model.name} ${model.id} ${model.provider}`.toLowerCase().includes(needle),
    );
  }, [models, query]);

  const visible = filtered.slice(0, MAX_VISIBLE_MODELS);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setQuery("");
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openPicker = useCallback(() => {
    const selectedIndex = models.findIndex((model) => model.id === selectedModel);
    setQuery("");
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [models, selectedModel]);

  const choose = useCallback(
    (model: AiModelOption) => {
      onSelect(model.id);
      close(true);
    },
    [close, onSelect],
  );

  useEffect(() => {
    if (disabled) close();
  }, [close, disabled]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        close();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [close, open]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-model-index="${activeIndex}"]`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  if (provider === "mock") return null;
  if (!pending && !error && models.length === 0) return null;

  const label =
    pending && models.length === 0
      ? "Loading models…"
      : error && models.length === 0
        ? "Models unavailable"
        : selected?.name || selectedModel || defaultModel || "Choose a model";

  const activeOptionId =
    open && visible[activeIndex] ? `${panelId}-option-${activeIndex}` : undefined;

  function handleRootKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (visible.length > 0) {
        setActiveIndex((index) => Math.min(index + 1, visible.length - 1));
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(visible.length - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      const model = visible[activeIndex];
      if (model) {
        event.preventDefault();
        choose(model);
      }
    }
  }

  const triggerDisabled = disabled || (pending && models.length === 0);
  const hasModels = models.length > 0;

  return (
    <div
      ref={rootRef}
      className="relative min-w-0 max-w-full"
      onKeyDown={handleRootKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open && hasModels ? panelId : undefined}
        disabled={triggerDisabled}
        onClick={() => {
          if (open) close();
          else openPicker();
        }}
        title={
          selected
            ? `${selected.name} (${selected.id})`
            : error && models.length === 0
              ? error
              : "Choose the AI model for this chat"
        }
        className={cn(
          "inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-line bg-muted/50 px-2.5 text-[11px] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35 disabled:cursor-not-allowed disabled:opacity-60",
          open && "border-primary/40 bg-primary-soft text-[#1b3f9e]",
        )}
      >
        {pending && models.length === 0 ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" aria-hidden="true" />
        ) : error && models.length === 0 ? (
          <AlertTriangle className="h-3 w-3 shrink-0 text-warning" aria-hidden="true" />
        ) : (
          <Cpu className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
        )}
        <span className="truncate">{label}</span>
        <ChevronDown
          className={cn(
            "h-3 w-3 shrink-0 text-ink-muted transition-transform",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="anim-pop absolute bottom-full left-0 z-40 mb-2 flex w-[min(330px,calc(100vw_-_2rem))] max-w-[calc(100vw_-_2rem)] flex-col overflow-hidden rounded-[14px] border border-line bg-white shadow-pop">
          <div className="border-b border-line p-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search models or providers…"
                aria-label="Search models"
                role="combobox"
                aria-expanded={open}
                aria-controls={hasModels ? panelId : undefined}
                aria-autocomplete="list"
                aria-activedescendant={activeOptionId}
                autoComplete="off"
                spellCheck={false}
                className="h-9 w-full rounded-[9px] border border-line bg-muted/40 pl-8 pr-2.5 text-[16px] text-ink outline-none placeholder:text-[#98a2b3] focus:border-primary/50 focus:bg-white sm:text-[12px]"
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 px-0.5 text-[10px] font-medium text-ink-muted">
              <span className="truncate">
                {provider === "openrouter"
                  ? "OpenRouter · tool-capable models"
                  : provider === "openai"
                    ? "OpenAI model"
                    : "Models"}
              </span>
              {hasModels ? (
                <span className="shrink-0 tabular-nums">
                  {query.trim()
                    ? `${filtered.length} match${filtered.length === 1 ? "" : "es"}`
                    : `${models.length} available`}
                </span>
              ) : null}
            </div>
          </div>

          {pending && models.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-5 text-[12px] text-ink-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
              Loading models…
            </div>
          ) : error && models.length === 0 ? (
            <div role="alert" className="flex flex-col gap-2 px-3 py-3">
              <p className="flex items-start gap-1.5 text-[11.5px] leading-snug text-ink">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                {error}
              </p>
              <button
                type="button"
                onClick={onRetry}
                disabled={loading}
                className="inline-flex h-8 items-center justify-center gap-1.5 self-start rounded-[9px] border border-line bg-white px-2.5 text-[11.5px] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35 disabled:opacity-50"
              >
                <RefreshCw
                  className={cn("h-3 w-3", loading && "animate-spin")}
                  aria-hidden="true"
                />
                Retry
              </button>
            </div>
          ) : visible.length === 0 ? (
            <div className="px-4 py-5 text-center text-[11.5px] leading-relaxed text-ink-muted">
              No models match “{query.trim()}”. Try a provider name like deepseek, claude, or gemini.
            </div>
          ) : (
            <div
              ref={listRef}
              id={panelId}
              role="listbox"
              aria-label="Available models"
              className="scroll-thin max-h-[min(320px,55vh)] overflow-y-auto p-1.5"
            >
              {visible.map((model, index) => {
                const active = index === activeIndex;
                const isSelected = model.id === selectedModel;
                const meta = [
                  model.provider,
                  formatContext(model.contextLength),
                  pricingLabel(model),
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <button
                    key={model.id}
                    id={`${panelId}-option-${index}`}
                    data-model-index={index}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(model)}
                    title={model.id}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-[9px] px-2.5 py-2 text-left transition-colors focus-visible:outline-none",
                      active ? "bg-primary-soft/70" : "hover:bg-muted/70",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[12px] font-semibold text-ink">
                          {model.name}
                        </span>
                        {model.recommended ? (
                          <span className="shrink-0 rounded-full bg-[#eef4ff] px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.04em] text-[#2b4fae]">
                            Recommended
                          </span>
                        ) : null}
                        {model.id === defaultModel ? (
                          <span className="shrink-0 rounded-full bg-[#ecfdf3] px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.04em] text-[#0f7a50]">
                            Default
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block truncate text-[10.5px] text-ink-muted">
                        {meta}
                      </span>
                    </span>
                    {isSelected ? (
                      <Check
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
              {filtered.length > visible.length ? (
                <p className="px-2.5 py-2 text-center text-[10.5px] text-ink-muted">
                  Showing first {visible.length} of {filtered.length}. Search to narrow it down.
                </p>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
