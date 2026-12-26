import { z } from "zod";

export const ASK_CLARIFYING_QUESTIONS_TOOL_NAME = "askClarifyingQuestions";
export const PRD_MAX_CLARIFYING_QUESTIONS = 6;
export const PRD_MAX_CLARIFYING_OPTIONS = 5;

const clarifyingOptionSchema = z.object({
  label: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(240).optional(),
  recommended: z.boolean().optional(),
});

export const askClarifyingQuestionsInputSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(5).max(400),
        options: z.array(clarifyingOptionSchema).min(2).max(PRD_MAX_CLARIFYING_OPTIONS),
      }),
    )
    .min(1)
    .max(PRD_MAX_CLARIFYING_QUESTIONS),
});

export type AskClarifyingQuestionsInput = z.infer<typeof askClarifyingQuestionsInputSchema>;
export type PrdClarifyingQuestionOption = AskClarifyingQuestionsInput["questions"][number]["options"][number];
export type PrdClarifyingQuestion = AskClarifyingQuestionsInput["questions"][number];

export interface PrdClarifyingAnswerDraft {
  selectedLabel?: string | null;
  customAnswer?: string;
  skipped?: boolean;
}

export interface ParsedPrdClarificationAnswer {
  question: string;
  kind: "selected" | "custom" | "skipped";
  answer: string;
}

export function sanitizeAskClarifyingQuestionsInput(input: unknown): AskClarifyingQuestionsInput | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const rawQuestions = (input as { questions?: unknown }).questions;
  if (!Array.isArray(rawQuestions)) return null;

  const cleaned: PrdClarifyingQuestion[] = [];
  for (const rawItem of rawQuestions) {
    if (cleaned.length >= PRD_MAX_CLARIFYING_QUESTIONS) break;
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) continue;
    const itemRecord = rawItem as { question?: unknown; options?: unknown };
    const questionText =
      typeof itemRecord.question === "string" ? itemRecord.question.trim().slice(0, 400).trim() : "";
    if (questionText.length < 5 || !Array.isArray(itemRecord.options)) continue;

    const seenLabels = new Set<string>();
    const options: PrdClarifyingQuestionOption[] = [];
    let recommendedSeen = false;
    for (const rawOption of itemRecord.options) {
      if (options.length >= PRD_MAX_CLARIFYING_OPTIONS) break;
      if (typeof rawOption === "string") {
        const label = rawOption.trim().slice(0, 160).trim();
        const key = label.toLowerCase();
        if (!label || seenLabels.has(key)) continue;
        seenLabels.add(key);
        options.push({ label });
        continue;
      }
      if (!rawOption || typeof rawOption !== "object" || Array.isArray(rawOption)) continue;
      const optRecord = rawOption as {
        label?: unknown;
        description?: unknown;
        recommended?: unknown;
      };
      const label =
        typeof optRecord.label === "string" ? optRecord.label.trim().slice(0, 160).trim() : "";
      const key = label.toLowerCase();
      if (!label || seenLabels.has(key)) continue;
      seenLabels.add(key);
      const base: PrdClarifyingQuestionOption = { label };
      if (typeof optRecord.description === "string") {
        const description = optRecord.description.trim().slice(0, 240).trim();
        if (description) base.description = description;
      }
      if (optRecord.recommended === true && !recommendedSeen) {
        base.recommended = true;
        recommendedSeen = true;
      }
      options.push(base);
    }

    if (options.length < 2) continue;
    if (!recommendedSeen && options[0]) options[0] = { ...options[0], recommended: true };
    cleaned.push({ question: questionText, options });
  }

  if (cleaned.length === 0) return null;
  const parsed = askClarifyingQuestionsInputSchema.safeParse({ questions: cleaned });
  return parsed.success ? parsed.data : null;
}

const INDONESIAN_HINT_RE =
  /\b(apakah|siapa|bagaimana|berapa|yang|untuk|dengan|atau|dan|tidak|belum|sudah|butuh|perlu|ingin|mau|harus|aplikasi|sistem|pengguna|platform|integrasi|tim|aturan|lokal|kesehatan|obat|penjualan|ayam|posyandu|kader|balita|puskesmas|pelanggan|pesanan|pengiriman|pembayaran|laporan|fitur|rilis|utama|pertama|lainnya|ketiganya|keduanya|sendiri|buatkan|bikin)\b/i;

export function detectPrdClarifyingLocale(text: string): "id" | "en" {
  const matches = text.match(new RegExp(INDONESIAN_HINT_RE.source, "gi"));
  return (matches?.length ?? 0) >= 2 ? "id" : "en";
}

/**
 * Build the user message sent back to the assistant after the question card is submitted.
 * Keep the "Clarification answers:" prefix in sync with the PRD assistant prompt and mock.
 */
export function buildPrdClarificationAnswersMessage(
  questions: PrdClarifyingQuestion[],
  answers: PrdClarifyingAnswerDraft[],
): string {
  const lines = ["Clarification answers:"];
  questions.forEach((question, index) => {
    const answer = answers[index];
    const custom = answer?.customAnswer?.trim() ?? "";
    const selected = answer?.selectedLabel?.trim() ?? "";
    let response = "Skipped — use the recommended option or the best MVP default.";
    if (!answer?.skipped) {
      if (custom) response = `Own answer: ${custom}`;
      else if (selected) response = `Selected: ${selected}`;
    }
    lines.push(`${index + 1}. ${question.question}`);
    lines.push(`   ${response}`);
  });
  return lines.join("\n");
}

export function parsePrdClarificationAnswersMessage(
  text: string,
): ParsedPrdClarificationAnswer[] | null {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!/^Clarification answers:/i.test(normalized)) return null;

  const lines = normalized.split("\n").slice(1);
  const items: ParsedPrdClarificationAnswer[] = [];
  let currentQuestion = "";

  for (const line of lines) {
    const questionMatch = /^\s*\d+\.\s+(.+)$/.exec(line);
    if (questionMatch?.[1]) {
      if (currentQuestion) {
        items.push({ question: currentQuestion, kind: "skipped", answer: "" });
      }
      currentQuestion = questionMatch[1].trim();
      continue;
    }
    const answerMatch = /^\s*(Selected:|Own answer:|Skipped\b)(.*)$/i.exec(line);
    if (answerMatch && currentQuestion) {
      const marker = (answerMatch[1] ?? "").toLowerCase();
      const value = (answerMatch[2] ?? "").replace(/^[—-]\s*/, "").trim();
      if (marker.startsWith("own")) {
        items.push({ question: currentQuestion, kind: "custom", answer: value });
      } else if (marker.startsWith("selected")) {
        items.push({ question: currentQuestion, kind: "selected", answer: value });
      } else {
        items.push({ question: currentQuestion, kind: "skipped", answer: value });
      }
      currentQuestion = "";
    }
  }
  if (currentQuestion) {
    items.push({ question: currentQuestion, kind: "skipped", answer: "" });
  }
  return items.length > 0 ? items : null;
}

function cleanQuestionLine(raw: string): string {
  return raw
    .replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function capitalizeOption(value: string): string {
  const cleaned = value.trim().replace(/^[–—-]\s*/, "").replace(/[.;,]+$/, "").trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function optionsFromParenthetical(question: string, indonesian: boolean): PrdClarifyingQuestionOption[] {
  const parenMatch = /\(([^()]{5,180})\)/.exec(question);
  if (!parenMatch?.[1]) return [];
  const raw = parenMatch[1]
    .replace(/\b(?:misalnya|mis\.|contoh(?:nya)?|e\.g\.|for example|such as|seperti)\b[:\s]*/i, "")
    .trim();
  const parts = raw
    .split(/\s*,\s*|\s+\b(?:atau|or)\b\s+|\/|\|/i)
    .map((item) => item.replace(/^\b(?:atau|or)\b\s+/i, "").trim())
    .map(capitalizeOption)
    .filter((item) => item.length >= 2 && item.length <= 120);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(part);
  }
  if (unique.length < 2) return [];
  const limited = unique.slice(0, PRD_MAX_CLARIFYING_OPTIONS - 1);
  const hasCombined = limited.some((item) => /\b(keduanya|semua|both|all)\b/i.test(item));
  if (!hasCombined && limited.length < PRD_MAX_CLARIFYING_OPTIONS) {
    limited.push(indonesian ? "Kombinasi / semuanya" : "Combination / all of these");
  }
  return limited.map((label, idx) => (idx === 0 ? { label, recommended: true } : { label }));
}

function inferOptionsForQuestion(question: string, indonesian: boolean): PrdClarifyingQuestionOption[] {
  const fromParen = optionsFromParenthetical(question, indonesian);
  if (fromParen.length >= 2) return fromParen;

  const q = question.toLowerCase();
  if (/\b(platform|web|mobile|android|ios|pwa|desktop)\b/.test(q)) {
    return indonesian
      ? [
          { label: "Web responsif", recommended: true },
          { label: "Mobile (Android/iOS)" },
          { label: "Web + Mobile (keduanya)" },
          { label: "PWA (bisa offline)" },
        ]
      : [
          { label: "Responsive web app", recommended: true },
          { label: "Mobile app (Android/iOS)" },
          { label: "Both web and mobile" },
          { label: "Offline-first PWA" },
        ];
  }
  if (/\b(integrasi|integration|erp|iot|sensor|api|akuntansi|accounting|marketplace|pembayaran|payment)\b/.test(q)) {
    return indonesian
      ? [
          { label: "Belum ada — mulai mandiri di MVP", recommended: true },
          { label: "Pembayaran / akuntansi" },
          { label: "Marketplace / pengiriman" },
          { label: "IoT sensor / ERP" },
        ]
      : [
          { label: "None yet — standalone MVP", recommended: true },
          { label: "Payments or accounting" },
          { label: "Marketplace or delivery" },
          { label: "IoT sensors or ERP" },
        ];
  }
  if (/\b(tim|team|developer|ukuran|size|pengembang|orang|sdm)\b/.test(q)) {
    return indonesian
      ? [
          { label: "Tim kecil (1–3 developer)", recommended: true },
          { label: "Tim menengah (4–6 developer)" },
          { label: "Solo developer" },
          { label: "Tim besar (7+ developer)" },
        ]
      : [
          { label: "Small team (1–3 developers)", recommended: true },
          { label: "Medium team (4–6 developers)" },
          { label: "Solo developer" },
          { label: "Large team (7+ developers)" },
        ];
  }
  if (/\b(peraturan|regulasi|aturan|kepatuhan|compliance|halal|lokal|beragama|hukum|obat|vaksin|kesehatan|privasi|privacy)\b/.test(q)) {
    return indonesian
      ? [
          { label: "Standar umum & privasi data dasar", recommended: true },
          { label: "Sertifikasi halal / aturan agama" },
          { label: "Regulasi lokal / kesehatan / obat" },
          { label: "Belum ada regulasi khusus tambahan" },
        ]
      : [
          { label: "Standard privacy & security baseline", recommended: true },
          { label: "Halal or religious guidelines" },
          { label: "Local health, medical, or legal rules" },
          { label: "No extra regulatory rules yet" },
        ];
  }
  if (/\b(penjualan|jual|panen|order|cash|pengiriman|delivery|marketplace|pembeli|buyer|pelanggan|customer|distribusi)\b/.test(q)) {
    return indonesian
      ? [
          { label: "Langsung ke pembeli / pencatatan manual", recommended: true },
          { label: "Dengan layanan pengiriman / kurir" },
          { label: "Integrasi marketplace / e-commerce" },
          { label: "Penjualan grosir & invoice" },
        ]
      : [
          { label: "Direct sales / manual tracking", recommended: true },
          { label: "With delivery or courier integration" },
          { label: "Marketplace or e-commerce integration" },
          { label: "Wholesale invoicing and terms" },
        ];
  }
  if (/\b(siapa|pengguna|user|persona|role|peran|aktor|actor|audiens|audience)\b/.test(q)) {
    return indonesian
      ? [
          { label: "Tim operasional / staf utama", recommended: true },
          { label: "Pelanggan / pengguna akhir" },
          { label: "Admin & manajer" },
          { label: "Semua peran sejak MVP" },
        ]
      : [
          { label: "Operations / frontline staff", recommended: true },
          { label: "End customers / beneficiaries" },
          { label: "Admins and managers" },
          { label: "All roles from day one" },
        ];
  }
  if (/\b(fitur|feature|modul|module|prioritas|priority|cakupan|scope|mvp)\b/.test(q)) {
    return indonesian
      ? [
          { label: "Alur inti & pencatatan dasar", recommended: true },
          { label: "Monitoring & laporan ringkas" },
          { label: "Notifikasi & pengingat otomatis" },
          { label: "Semua fitur inti sekaligus" },
        ]
      : [
          { label: "Core workflow and records", recommended: true },
          { label: "Monitoring and summary reports" },
          { label: "Automated alerts and reminders" },
          { label: "All core features together" },
        ];
  }

  return indonesian
    ? [
        { label: "Gunakan standar MVP yang disarankan", recommended: true },
        { label: "Sertakan dengan alur sederhana" },
        { label: "Tunda ke fase berikutnya (v2)" },
      ]
    : [
        { label: "Use the recommended MVP default", recommended: true },
        { label: "Include a lightweight version" },
        { label: "Defer to a later phase (v2)" },
      ];
}

/**
 * Fallback parser that promotes plain-text clarifying questions emitted by a model
 * (e.g. when a free model fails JSON tool calling) into structured interactive questions.
 */
export function extractClarifyingQuestionsFromText(
  text: string,
): AskClarifyingQuestionsInput | null {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized || !normalized.includes("?")) return null;

  const indonesian = detectPrdClarifyingLocale(normalized) === "id";
  const lines = normalized.split("\n");
  const candidates: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const isListItem = /^(?:\d+[.)]|[-*•])\s+/.test(trimmed);
    const cleaned = cleanQuestionLine(trimmed);
    if (!cleaned.endsWith("?") || cleaned.length < 10 || cleaned.length > 360) continue;
    // Skip apology or meta commentary lines.
    if (/\b(json|sintaks|syntax|format yang benar|kirim ulang)\b/i.test(cleaned)) continue;
    if (isListItem || candidates.length > 0 || trimmed.endsWith("?")) {
      candidates.push(cleaned);
    }
  }

  if (candidates.length === 0) return null;
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const q of candidates) {
    const key = q.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(q);
    if (unique.length >= PRD_MAX_CLARIFYING_QUESTIONS) break;
  }

  const questions: PrdClarifyingQuestion[] = unique.map((question) => ({
    question,
    options: inferOptionsForQuestion(question, indonesian),
  }));

  return sanitizeAskClarifyingQuestionsInput({ questions });
}

/**
 * Strip duplicated numbered question lists and internal JSON retry chatter
 * so the chat shows one concise intro sentence above the interactive card.
 */
export function extractIntroBeforeClarifyingQuestions(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (kept.length > 0) break;
      continue;
    }
    if (/^(?:\d+[.)]|[-*•])\s+/.test(trimmed)) break;
    if (/\b(input json|kesalahan sintaks|format yang benar|kirim ulang|json rusak)\b/i.test(trimmed)) {
      continue;
    }
    if (/\b(mohon pilih|silakan pilih|balas dengan memilih|please select|reply with your choices)\b/i.test(trimmed)) {
      break;
    }
    kept.push(trimmed);
  }
  const result = kept.join(" ").replace(/\s+/g, " ").trim();
  // Deduplicate accidental repeated opening sentence.
  const sentences = result.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 1) {
    const unique: string[] = [];
    for (const s of sentences) {
      const normalized = s.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (unique.some((u) => u.toLowerCase().replace(/[^a-z0-9]/g, "") === normalized)) continue;
      unique.push(s);
    }
    return unique[0] ?? result;
  }
  return result;
}
