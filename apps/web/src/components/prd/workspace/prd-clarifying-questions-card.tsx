"use client";

import { useId, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ListChecks,
} from "lucide-react";
import {
  buildPrdClarificationAnswersMessage,
  detectPrdClarifyingLocale,
  type AskClarifyingQuestionsInput,
  type PrdClarifyingAnswerDraft,
} from "@wb/prd-core";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface AnswerDraft {
  selectedLabel: string | null;
  customAnswer: string;
  skipped: boolean;
}

const COPY = {
  id: {
    ariaCard: "Pertanyaan klarifikasi sebelum PRD dibuat",
    ariaProgress: "Progres pertanyaan klarifikasi",
    ariaOwnInput: (n: number) => `Atau tulis jawabanmu sendiri untuk pertanyaan ${n}`,
    ariaBack: "Pertanyaan sebelumnya",
    intro: "Berikut beberapa pertanyaan singkat untuk mempersiapkan PRD yang tepat:",
    progress: (n: number, total: number) => `Pertanyaan ${n} dari ${total}`,
    recommended: "Rekomendasi",
    customPlaceholder: "Atau tulis jawabanmu sendiri...",
    back: "Kembali",
    skip: "Lewati",
    skipAll: "Lewati semua",
    next: "Lanjut",
    submit: "Buat PRD",
    submittedTitle: "Jawaban sudah dikirim",
    submittedBody: "Pilihanmu sudah dikirim ke asisten dan digunakan untuk menyusun PRD.",
    hint: "Lewati pertanyaan mana pun agar asisten memakai pilihan rekomendasi MVP.",
  },
  en: {
    ariaCard: "Clarifying questions before PRD generation",
    ariaProgress: "Clarifying question progress",
    ariaOwnInput: (n: number) => `Or write your own answer for question ${n}`,
    ariaBack: "Previous question",
    intro: "Here are a few quick questions to tailor the PRD accurately:",
    progress: (n: number, total: number) => `Question ${n} of ${total}`,
    recommended: "Recommended",
    customPlaceholder: "Or write your own answer...",
    back: "Back",
    skip: "Skip",
    skipAll: "Skip all",
    next: "Continue",
    submit: "Create PRD",
    submittedTitle: "Answers submitted",
    submittedBody: "Your choices were sent to the assistant and will guide the PRD.",
    hint: "Skip any question and the assistant will use the recommended MVP default instead.",
  },
} as const;

function emptyAnswer(): AnswerDraft {
  return { selectedLabel: null, customAnswer: "", skipped: false };
}

function hasAnswer(answer: AnswerDraft): boolean {
  return Boolean(answer.selectedLabel || answer.customAnswer.trim());
}

export function PrdClarifyingQuestionsCard({
  input,
  toolCallId,
  answered,
  showIntro = false,
  disabled = false,
  onSubmit,
}: {
  input: AskClarifyingQuestionsInput;
  toolCallId: string;
  answered: boolean;
  showIntro?: boolean;
  disabled?: boolean;
  onSubmit: (message: string) => void;
}) {
  const baseId = useId();
  const questions = input.questions;
  const total = questions.length;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<AnswerDraft[]>(() =>
    questions.map(() => emptyAnswer()),
  );

  const locale = useMemo(() => {
    const sample = questions
      .map((item) => `${item.question} ${item.options.map((option) => option.label).join(" ")}`)
      .join(" ");
    return detectPrdClarifyingLocale(sample);
  }, [questions]);
  const copy = COPY[locale];

  if (answered) {
    return (
      <div className="rounded-xl border border-line bg-muted/55 px-3.5 py-3">
        <p className="flex items-center gap-2 text-[12.5px] font-bold text-ink">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          {copy.submittedTitle}
        </p>
        <p className="mt-1.5 pl-7 text-[11.5px] leading-relaxed text-ink-muted">
          {copy.submittedBody}
        </p>
      </div>
    );
  }

  const current = questions[index];
  if (!current) return null;
  const currentAnswer = answers[index] ?? emptyAnswer();
  const ready = hasAnswer(currentAnswer);
  const isLast = index === total - 1;
  const radioName = `${baseId}-${toolCallId}-${index}`;
  const questionId = `${baseId}-question-${index}`;

  const updateCurrent = (patch: Partial<AnswerDraft>) => {
    setAnswers((previous) =>
      previous.map((answer, answerIndex) =>
        answerIndex === index ? { ...answer, ...patch } : answer,
      ),
    );
  };

  const submit = (submittedAnswers: AnswerDraft[]) => {
    if (disabled) return;
    const message = buildPrdClarificationAnswersMessage(
      questions,
      submittedAnswers.map(
        (answer): PrdClarifyingAnswerDraft => ({
          selectedLabel: answer.selectedLabel,
          customAnswer: answer.customAnswer,
          skipped: answer.skipped,
        }),
      ),
    );
    onSubmit(message);
  };

  const goNext = (skipped = false) => {
    if (disabled) return;
    const nextAnswers = answers.map((answer, answerIndex) =>
      answerIndex === index
        ? skipped
          ? { selectedLabel: null, customAnswer: "", skipped: true }
          : answer
        : answer,
    );
    setAnswers(nextAnswers);
    if (isLast) submit(nextAnswers);
    else setIndex((value) => value + 1);
  };

  const skipAll = () => {
    if (disabled) return;
    const nextAnswers = answers.map((answer) =>
      hasAnswer(answer)
        ? answer
        : { selectedLabel: null, customAnswer: "", skipped: true },
    );
    setAnswers(nextAnswers);
    submit(nextAnswers);
  };

  const goBack = () => {
    if (index > 0) setIndex((value) => value - 1);
  };

  return (
    <div className="space-y-2">
      {showIntro ? (
        <p className="text-[13px] leading-relaxed text-ink">{copy.intro}</p>
      ) : null}
      <div
        className="anim-fade-up rounded-2xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,.04)]"
        aria-label={copy.ariaCard}
      >
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[11.5px] font-semibold text-ink-muted">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span aria-live="polite">{copy.progress(index + 1, total)}</span>
        </p>
        <div
          className="flex items-center gap-1.5"
          role="progressbar"
          aria-label={copy.ariaProgress}
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={index + 1}
        >
          {questions.map((item, step) => {
            const active = step === index;
            const visited = step < index || hasAnswer(answers[step] ?? emptyAnswer());
            return (
              <button
                key={`${item.question}-${step}`}
                type="button"
                disabled={disabled || (!visited && step > index)}
                onClick={() => setIndex(step)}
                aria-label={copy.progress(step + 1, total)}
                className={cn(
                  "h-1.5 rounded-full transition-[width,background-color] duration-200 focus-visible:ring-2 focus-visible:ring-primary/40",
                  active
                    ? "w-5 bg-primary"
                    : visited
                      ? "w-1.5 bg-primary/45 hover:bg-primary/70"
                      : "w-1.5 bg-line-strong/60",
                  !active && visited && !disabled ? "cursor-pointer" : "cursor-default",
                )}
              />
            );
          })}
        </div>
      </div>

      <h3
        id={questionId}
        className="mt-3.5 text-[14px] font-bold leading-snug tracking-[-0.015em] text-ink"
      >
        {current.question}
      </h3>

      <div className="mt-3 space-y-2" role="radiogroup" aria-labelledby={questionId}>
        {current.options.map((option, optionIndex) => {
          const checked = currentAnswer.selectedLabel === option.label;
          return (
            <label
              key={`${option.label}-${optionIndex}`}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 transition-colors",
                checked
                  ? "border-primary/55 bg-primary-soft/55"
                  : "border-line bg-muted/25 hover:border-line-strong hover:bg-muted/65",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                name={radioName}
                value={option.label}
                checked={checked}
                disabled={disabled}
                onChange={() =>
                  updateCurrent({
                    selectedLabel: option.label,
                    customAnswer: "",
                    skipped: false,
                  })
                }
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border bg-white peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40 peer-focus-visible:ring-offset-1",
                  checked ? "border-primary" : "border-line-strong",
                )}
              >
                {checked ? (
                  <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-semibold leading-snug text-ink">
                  {option.label}
                </span>
                {option.description ? (
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">
                    {option.description}
                  </span>
                ) : null}
              </span>
              {option.recommended ? (
                <span className="shrink-0 text-[10.5px] font-semibold text-ink-muted">
                  {copy.recommended}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>

      <label className="mt-2.5 block">
        <span className="sr-only">{copy.ariaOwnInput(index + 1)}</span>
        <input
          type="text"
          value={currentAnswer.customAnswer}
          maxLength={300}
          disabled={disabled}
          onChange={(event) =>
            updateCurrent({
              selectedLabel: null,
              customAnswer: event.target.value,
              skipped: false,
            })
          }
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            if (event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (ready) goNext(false);
          }}
          placeholder={copy.customPlaceholder}
          className="h-10 w-full rounded-xl border border-line bg-white px-3 text-[12.5px] text-ink outline-none transition-colors placeholder:text-ink-muted/65 focus:border-primary/50 focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex min-w-0 items-center gap-1">
          {index > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={goBack}
              disabled={disabled}
              aria-label={copy.ariaBack}
              className="h-8 px-2 text-[11.5px]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {copy.back}
            </Button>
          ) : (
            total > 1 ? (
              <button
                type="button"
                onClick={skipAll}
                disabled={disabled}
                className="inline-flex h-8 items-center rounded-lg px-2 text-[11.5px] font-medium text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40 disabled:pointer-events-none disabled:opacity-45"
              >
                {copy.skipAll}
              </button>
            ) : null
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => goNext(true)}
            disabled={disabled}
            className="inline-flex h-8 items-center rounded-lg px-2.5 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40 disabled:pointer-events-none disabled:opacity-45"
          >
            {copy.skip}
          </button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => goNext(false)}
            disabled={disabled || !ready}
            className="h-8 rounded-full px-3.5"
          >
            {isLast ? copy.submit : copy.next}
            {isLast ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

        <p className="mt-2.5 border-t border-line pt-2 text-[10.5px] leading-relaxed text-ink-muted">
          {copy.hint}
        </p>
      </div>
    </div>
  );
}

export function PrdClarifyingQuestionsSkeleton({
  locale = "en",
}: {
  locale?: "id" | "en";
}) {
  const label =
    locale === "id"
      ? "Menyiapkan pertanyaan singkat untuk PRD…"
      : "Preparing clarifying questions for your PRD…";
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="anim-fade-up rounded-2xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,.04)]"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[11.5px] font-semibold text-ink-muted">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span>{label}</span>
        </p>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-1.5 w-5 rounded-full bg-primary/40" />
          <span className="h-1.5 w-1.5 rounded-full bg-line-strong/60" />
          <span className="h-1.5 w-1.5 rounded-full bg-line-strong/60" />
          <span className="h-1.5 w-1.5 rounded-full bg-line-strong/60" />
        </div>
      </div>

      <div className="wb-skeleton mt-3.5 h-4 w-[78%] rounded-md" aria-hidden="true" />

      <div className="mt-3 space-y-2" aria-hidden="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-2.5 rounded-xl border border-line bg-muted/25 px-3 py-2.5"
          >
            <span className="h-4 w-4 shrink-0 rounded-full border border-line-strong/70 bg-white" />
            <span
              className="wb-skeleton h-3.5 rounded-md"
              style={{ width: `${52 + ((i * 11) % 30)}%` }}
            />
          </div>
        ))}
      </div>

      <div className="wb-skeleton mt-2.5 h-10 w-full rounded-xl" aria-hidden="true" />
      <div className="mt-3.5 flex items-center justify-end gap-2" aria-hidden="true">
        <span className="wb-skeleton h-8 w-14 rounded-lg" />
        <span className="wb-skeleton h-8 w-20 rounded-full" />
      </div>
    </div>
  );
}
