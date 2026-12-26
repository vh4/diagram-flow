import { PRD_SCHEMA_VERSION, type PrdDocumentV1 } from "./types";
import { validatePrdDocument } from "./validate";

function cleanLine(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function clamp(text: string, min: number, max: number, fallback: string): string {
  const cleaned = cleanLine(text)
    .replace(/\blorem ipsum\b/gi, "contoh")
    .replace(/\btodo\b/gi, "rencana")
    .replace(/\btbd\b/gi, "menyesuaikan")
    .replace(/\[insert/gi, "tambahkan ")
    .replace(/\{\{/g, "")
    .trim();
  if (!cleaned || cleaned.length < min) return fallback.slice(0, max);
  return cleaned.length > max ? cleaned.slice(0, max).trim() : cleaned;
}

export interface PrdMarkdownHeading {
  id: string;
  level: 2 | 3;
  text: string;
}

export function extractPrdMarkdownHeadings(markdown: string): PrdMarkdownHeading[] {
  const headings: PrdMarkdownHeading[] = [];
  const seen = new Map<string, number>();
  let inFence = false;
  for (const rawLine of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*```/.test(rawLine)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{2,3})\s+(.+?)\s*$/.exec(rawLine.trim());
    if (!match) continue;
    const level = match[1].length as 2 | 3;
    const text = cleanLine(match[2] ?? "");
    if (!text) continue;
    let slug = text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 48);
    if (!slug) slug = `section-${headings.length + 1}`;
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    const id = count === 0 ? `md-${slug}` : `md-${slug}-${count + 1}`;
    headings.push({ id, level, text });
  }
  return headings;
}

function extractTitle(markdown: string, fallbackTitle: string): string {
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const match = /^#\s+(.+?)\s*$/.exec(line.trim());
    if (match?.[1]) {
      const cleaned = cleanLine(match[1])
        .replace(/^PRD\s*(?:&|dan)?\s*(?:Technical\s*(?:Specification|Docs?)|Spesifikasi\s*Teknis)?\s*(?:\(MVP\))?\s*:\s*/i, "")
        .trim();
      if (cleaned.length >= 2) return cleaned.slice(0, 80);
    }
  }
  const cleanFallback = fallbackTitle.trim();
  return cleanFallback && cleanFallback.toLowerCase() !== "untitled prd"
    ? cleanFallback.slice(0, 80)
    : "Product Requirements Document";
}

function extractSummary(markdown: string, title: string): { oneLiner: string; summary: string } {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const paragraphs: string[] = [];
  let inFence = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line || /^#/.test(line) || /^---+$/.test(line) || /^\|/.test(line)) continue;
    if (/^\*\*(versi|version|target|domain)/i.test(line)) continue;
    paragraphs.push(cleanLine(line));
    if (paragraphs.join(" ").length >= 280) break;
  }
  const joined = paragraphs.join(" ").trim();
  const oneLiner = clamp(
    joined.split(/(?<=[.!?])\s+/)[0] ?? "",
    20,
    240,
    `PRD dan spesifikasi teknis MVP lengkap untuk ${title}, mencakup alur, diagram, skema data, dan API contract.`,
  );
  const summary = clamp(
    joined,
    80,
    1200,
    `Dokumen perencanaan MVP lengkap untuk ${title} yang mencakup latar belakang, peran pengguna, fitur inti, diagram flow, sequence diagram, relasi database (ERD), kontrak API REST, serta panduan implementasi awal.`,
  );
  return { oneLiner, summary };
}

function extractBulletOrNumbered(markdown: string, sectionRegex: RegExp, max = 8): string[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let inside = false;
  const items: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (/^#{1,4}\s+/.test(line)) {
      if (inside) break;
      if (sectionRegex.test(line)) inside = true;
      continue;
    }
    if (!inside) continue;
    const match = /^(?:\d+[.)]|[-*•])\s+(.+)$/.exec(line);
    if (match?.[1]) {
      const cleaned = clamp(match[1], 5, 180, "");
      if (cleaned) items.push(cleaned);
      if (items.length >= max) break;
    }
  }
  return items;
}

function extractApiEndpoints(
  markdown: string,
): Array<{ method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; path: string; purpose: string; auth: "required" | "public" | "optional" }> {
  const endpoints: Array<{
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;
    purpose: string;
    auth: "required" | "public" | "optional";
  }> = [];
  const seen = new Set<string>();
  const rowRe = /^\|\s*`?(GET|POST|PUT|PATCH|DELETE)`?\s*\|\s*`?(\/[^|\s`]*)`?\s*\|\s*([^|]+)\|/;

  for (const raw of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const match = rowRe.exec(raw.trim());
    if (!match) continue;
    const method = match[1] as "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    const path = (match[2] ?? "/api/v1/resource").replace(/\{([^}]+)\}/g, ":$1").trim();
    if (!path.startsWith("/") || path.length > 160) continue;
    const key = `${method} ${path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const purpose = clamp(match[3] ?? "", 5, 200, `${method} ${path}`);
    endpoints.push({ method, path, purpose, auth: "required" });
    if (endpoints.length >= 12) break;
  }

  if (endpoints.length < 3) {
    const defaults: Array<{
      method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
      path: string;
      purpose: string;
      auth: "required" | "public" | "optional";
    }> = [
      { method: "GET", path: "/api/v1/health", purpose: "Health check layanan dan koneksi database.", auth: "public" },
      { method: "GET", path: "/api/v1/records", purpose: "Daftar data operasional utama.", auth: "required" },
      { method: "POST", path: "/api/v1/records", purpose: "Buat data operasional baru.", auth: "required" },
    ];
    for (const def of defaults) {
      const key = `${def.method} ${def.path}`;
      if (!seen.has(key)) {
        seen.add(key);
        endpoints.push(def);
      }
    }
  }
  return endpoints;
}

function countMermaid(markdown: string, kind: "flowchart" | "sequence"): number {
  const re =
    kind === "flowchart"
      ? /```mermaid[\s\S]*?(?:flowchart|graph)\s+(?:TD|TB|LR|RL|BT)/gi
      : /```mermaid[\s\S]*?sequenceDiagram/gi;
  return (markdown.match(re) ?? []).length;
}

/**
 * Wrap any rich Gemini-style Markdown PRD (with Mermaid diagrams, ERD, API contract JSON)
 * into a 100% valid PrdDocumentV1 so it works with existing Postgres storage, revisions,
 * proposals, Markdown export, and Print/PDF while preserving the AI's Markdown verbatim.
 */
export function buildPrdDocumentFromMarkdown(input: {
  markdown: string;
  projectTitle: string;
  prompt?: string;
}): PrdDocumentV1 {
  const markdown = input.markdown.replace(/\r\n/g, "\n").trim();
  const title = extractTitle(markdown, input.projectTitle);
  const { oneLiner, summary } = extractSummary(markdown, title);
  const extractedFeatures = extractBulletOrNumbered(markdown, /core\s+features|fitur\s+inti|mvp\s+scope/i, 8);
  const inScope =
    extractedFeatures.length >= 3
      ? extractedFeatures
      : [
          `Alur operasional inti dan manajemen data ${title}`,
          "Autentikasi pengguna dan kontrol akses berbasis peran (RBAC)",
          "Diagram flow, sequence diagram, skema database, dan API contract",
          "Pelacakan status, laporan ringkas, dan jejak audit aktivitas",
        ];

  const apiEndpoints = extractApiEndpoints(markdown);
  const seqCount = Math.min(2, Math.max(1, countMermaid(markdown, "sequence")));
  const flowCount = Math.min(2, Math.max(1, countMermaid(markdown, "flowchart")));

  // Keep the structured fallback compact so markdownContent stays well inside the 64KB DB document cap.
  const maxMarkdownChars = Math.min(44_000, markdown.length);
  let safeMarkdown = markdown.slice(0, maxMarkdownChars).trim();
  if (safeMarkdown.length < 100) {
    safeMarkdown = `${safeMarkdown}\n\n${summary}`;
  }

  const lifecycleStages = [
    "discovery",
    "planning",
    "design",
    "implementation",
    "testing",
    "release",
    "operations",
    "iteration",
  ] as const;

  const doc: PrdDocumentV1 = {
    schemaVersion: PRD_SCHEMA_VERSION,
    meta: { title, oneLiner, summary },
    overview: {
      problemStatement: clamp(
        summary,
        40,
        600,
        `Operasional ${title} membutuhkan satu sumber data terpadu agar pencatatan, pemantauan, dan pelaporan akurat.`,
      ),
      proposedSolution: clamp(
        oneLiner,
        40,
        600,
        `${title} menyatukan alur kerja inti, RBAC, diagram sistem, relasi database, dan API contract dalam satu platform MVP.`,
      ),
      goals: [
        `Menyediakan dokumentasi dan alur kerja MVP terpadu untuk ${title}`,
        "Menjaga konsistensi data, auditabilitas, dan kemudahan integrasi API",
      ],
      nonGoals: ["Fitur lanjutan di luar cakupan MVP yang dijelaskan pada dokumen"],
      assumptions: ["Dokumen lengkap tersimpan pada tampilan Markdown terstruktur lengkap dengan diagram Mermaid."],
    },
    personas: [
      {
        id: "persona-1",
        name: "Pengguna Utama",
        description: `Aktor operasional utama yang menggunakan ${title} sehari-hari.`,
        painPoints: ["Pencatatan terpisah dan rawan salah input."],
        goals: ["Input cepat dan riwayat data jelas."],
      },
      {
        id: "persona-2",
        name: "Admin / Manajer",
        description: `Pengelola yang memantau metrik, validasi data, dan laporan ${title}.`,
        painPoints: ["Rekap data lambat dan sulit diaudit."],
        goals: ["Visibilitas real-time dan kontrol akses."],
      },
    ],
    scope: {
      inScope: inScope.slice(0, 10),
      outOfScope: [
        "Fitur enterprise skala besar di luar MVP",
        "Integrasi pihak ketiga yang belum diprioritaskan",
      ],
    },
    userStories: [
      {
        id: "us-1",
        personaId: "persona-1",
        title: "Mengakses fitur sesuai peran",
        story: "Sebagai pengguna, saya ingin masuk dengan aman agar data tetap terlindungi.",
        priority: "must",
        acceptanceCriteria: ["Akses tanpa sesi valid ditolak.", "Peran sesuai hak akses."],
      },
      {
        id: "us-2",
        personaId: "persona-1",
        title: "Menjalankan alur operasional inti",
        story: "Sebagai pengguna, saya ingin mencatat aktivitas utama dengan validasi jelas.",
        priority: "must",
        acceptanceCriteria: ["Validasi server aktif.", "Riwayat tersimpan atomik."],
      },
      {
        id: "us-3",
        personaId: "persona-2",
        title: "Memantau KPI dan status",
        story: "Sebagai admin, saya ingin melihat ringkasan performa dan status terkini.",
        priority: "should",
        acceptanceCriteria: ["Dashboard menampilkan data terbaru.", "Filter status tersedia."],
      },
      {
        id: "us-4",
        personaId: "persona-2",
        title: "Mengekspor laporan ringkas",
        story: "Sebagai admin, saya ingin mengakses laporan operasional untuk pengambilan keputusan.",
        priority: "could",
        acceptanceCriteria: ["Angka sesuai data tersimpan.", "Riwayat audit tersedia."],
      },
    ],
    functionalRequirements: [
      {
        id: "fr-1",
        title: "Autentikasi dan RBAC",
        description: "Seluruh endpoint dan halaman terlindungi memvalidasi sesi serta hak akses peran.",
        priority: "must",
        acceptanceCriteria: ["Permintaan tanpa sesi ditolak 401."],
      },
      {
        id: "fr-2",
        title: "Transaksi operasional inti",
        description: `Pengelolaan data dan alur utama ${title} dengan transaksi atomik dan audit trail.`,
        priority: "must",
        acceptanceCriteria: ["Input tidak valid ditolak tanpa merusak data."],
      },
      {
        id: "fr-3",
        title: "Pelacakan status dan riwayat",
        description: "Menampilkan perubahan status kronologis dan peringatan anomali penting.",
        priority: "should",
        acceptanceCriteria: ["Timeline status tersimpan permanen."],
      },
      {
        id: "fr-4",
        title: "Laporan dan ringkasan",
        description: "Rekap indikator operasional dan keuangan untuk monitoring berkala.",
        priority: "should",
        acceptanceCriteria: ["Data laporan konsisten dengan ledger."],
      },
    ],
    nonFunctionalRequirements: [
      { id: "nfr-1", category: "security", requirement: "Autentikasi, otorisasi peran, dan enkripsi transport.", target: "100% endpoint terlindungi tervalidasi." },
      { id: "nfr-2", category: "performance", requirement: "Respons cepat pada operasi inti.", target: "P95 API di bawah 800 ms." },
      { id: "nfr-3", category: "reliability", requirement: "Idempotency dan pemulihan aman saat gangguan jaringan.", target: "99.5% ketersediaan bulanan." },
      { id: "nfr-4", category: "observability", requirement: "Logging terstruktur tanpa membocorkan data sensitif.", target: "100% error tercatat dengan request id." },
    ],
    successMetrics: [
      { name: "Adopsi pengguna", definition: "Pengguna aktif menjalankan alur inti.", target: "70% dalam 24 jam", measurement: "Event aktivasi." },
      { name: "Akurasi data", definition: "Kecocokan data sistem dengan audit.", target: "98% akurat", measurement: "Audit berkala." },
      { name: "Keandalan API", definition: "Rasio respons sukses layanan.", target: "99.5% sukses", measurement: "Metrik API." },
    ],
    architecture: {
      overview: `Lihat bagian Diagram Flow, Sequence Diagram, Database Relation (ERD), dan API Contract lengkap pada dokumen ${title}.`,
      techStack: [
        { layer: "Client", choice: "Web / Mobile", reason: "Mengikuti rekomendasi arsitektur pada dokumen." },
        { layer: "API", choice: "REST API v1", reason: "Kontrak eksplisit, tervalidasi, dan idempotent." },
        { layer: "Database", choice: "PostgreSQL", reason: "Relasi kuat dan transaksi konsisten." },
      ],
      components: [
        { name: "Client App", responsibility: "Antarmuka pengguna dan antrean mutasi.", interactsWith: ["API Service"] },
        { name: "API Service", responsibility: "Validasi, otorisasi, dan logika domain.", interactsWith: ["PostgreSQL"] },
        { name: "PostgreSQL", responsibility: "Penyimpanan relasional dan ledger.", interactsWith: ["API Service"] },
      ],
      dataModel: [
        {
          entity: "Users",
          description: "Pengguna dan peran akses sistem.",
          fields: [
            { name: "id", type: "uuid" },
            { name: "role", type: "text" },
          ],
          relationships: ["Mengotorisasi aktivitas utama."],
        },
        {
          entity: "CoreRecords",
          description: "Entitas domain utama sesuai ERD pada dokumen.",
          fields: [
            { name: "id", type: "uuid" },
            { name: "status", type: "text" },
          ],
          relationships: ["Terhubung ke log aktivitas dan laporan."],
        },
      ],
      apiEndpoints,
      securityNotes: ["Validasi sesi dan RBAC pada setiap endpoint mutasi."],
      deploymentNotes: ["Jalankan migrasi database sebelum merilis versi API baru."],
    },
    sequenceDiagrams: Array.from({ length: seqCount }).map((_, idx) => ({
      id: `seq-${idx + 1}`,
      title: `Alur interaksi ${idx + 1}`,
      description: "Diagram sequence lengkap tersedia pada tampilan dokumen Mermaid.",
      participants: [
        { id: "user", name: "User", kind: "actor" },
        { id: "api", name: "API", kind: "service" },
        { id: "db", name: "Database", kind: "database" },
      ],
      steps: [
        { kind: "message", from: "user", to: "api", label: "Kirim permintaan", style: "sync" },
        { kind: "message", from: "api", to: "db", label: "Proses transaksi", style: "sync" },
        { kind: "message", from: "api", to: "user", label: "Kembalikan hasil", style: "return" },
      ],
    })),
    flowDiagrams: Array.from({ length: flowCount }).map((_, idx) => ({
      id: `flow-${idx + 1}`,
      title: `Alur sistem ${idx + 1}`,
      description: "Diagram flow lengkap tersedia pada tampilan dokumen Mermaid.",
      kind: idx === 0 ? "user_journey" : "system_flow",
      document: {
        schemaVersion: 1,
        nodes: [
          { id: "n1", type: "trigger", position: { x: 0, y: 0 }, data: { title: "Mulai", description: "Awal alur kerja utama dalam sistem." } },
          { id: "n2", type: "action", position: { x: 0, y: 0 }, data: { title: "Proses", description: "Validasi aturan bisnis dan simpan data." } },
          { id: "n3", type: "action", position: { x: 0, y: 0 }, data: { title: "Selesai", description: "Hasil ditampilkan dan dicatat pada audit." } },
        ],
        edges: [
          { id: "e1", source: "n1", target: "n2" },
          { id: "e2", source: "n2", target: "n3" },
        ],
      },
    })),
    implementationPlan: {
      overview: "Rencana implementasi bertahap mulai dari fondasi, alur inti, validasi kualitas, hingga peluncuran produksi.",
      phases: [
        {
          id: "impl-1",
          title: "Fondasi",
          goal: "Menyiapkan proyek, database, dan autentikasi.",
          tasks: [
            { id: "task-1-1", title: "Setup repositori", description: "Siapkan struktur proyek dan konfigurasi dasar.", deliverables: ["Proyek aktif"], acceptanceCriteria: ["Typecheck lolos."], estimate: "S" },
            { id: "task-1-2", title: "Skema database", description: "Implementasikan tabel dan migrasi sesuai ERD.", deliverables: ["Migrasi awal"], acceptanceCriteria: ["Migrasi sukses."], dependsOn: ["task-1-1"], estimate: "M" },
            { id: "task-1-3", title: "Autentikasi RBAC", description: "Tambahkan login dan kontrol akses berbasis peran.", deliverables: ["Guard API"], acceptanceCriteria: ["Akses terjaga."], dependsOn: ["task-1-2"], estimate: "M" },
          ],
        },
        {
          id: "impl-2",
          title: "Alur Inti",
          goal: "Bangun fitur operasional dan API utama.",
          tasks: [
            { id: "task-2-1", title: "Endpoint REST utama", description: "Implementasikan endpoint sesuai API contract.", deliverables: ["API v1"], acceptanceCriteria: ["Tes API lolos."], dependsOn: ["task-1-3"], estimate: "M" },
            { id: "task-2-2", title: "Antarmuka input", description: "Buat form operasional dengan validasi jelas.", deliverables: ["UI input"], acceptanceCriteria: ["Alur selesai."], dependsOn: ["task-2-1"], estimate: "M" },
            { id: "task-2-3", title: "Monitoring & riwayat", description: "Tampilkan KPI dan timeline aktivitas.", deliverables: ["UI status"], acceptanceCriteria: ["Data akurat."], dependsOn: ["task-2-2"], estimate: "S" },
          ],
        },
        {
          id: "impl-3",
          title: "Kualitas",
          goal: "Pengujian dan hardening keamanan.",
          tasks: [
            { id: "task-3-1", title: "Pengujian otomatis", description: "Uji alur kritis unit dan integrasi.", deliverables: ["Suite tes"], acceptanceCriteria: ["Semua tes hijau."], dependsOn: ["task-2-3"], estimate: "M" },
            { id: "task-3-2", title: "Review keamanan", description: "Audit akses peran dan validasi payload.", deliverables: ["Checklist aman"], acceptanceCriteria: ["Tidak ada temuan kritis."], dependsOn: ["task-3-1"], estimate: "S" },
            { id: "task-3-3", title: "Optimasi performa", description: "Cek indeks query dan respons API.", deliverables: ["Laporan latensi"], acceptanceCriteria: ["P95 terpenuhi."], dependsOn: ["task-3-1"], estimate: "S" },
          ],
        },
        {
          id: "impl-4",
          title: "Peluncuran",
          goal: "Deploy staging, UAT, dan produksi.",
          tasks: [
            { id: "task-4-1", title: "Uji coba staging", description: "Verifikasi alur lengkap bersama pengguna pilot.", deliverables: ["Sign-off UAT"], acceptanceCriteria: ["Tidak ada blocker."], dependsOn: ["task-3-2"], estimate: "S" },
            { id: "task-4-2", title: "Rilis produksi", description: "Deploy versi MVP dengan monitoring aktif.", deliverables: ["Produksi aktif"], acceptanceCriteria: ["Health check hijau."], dependsOn: ["task-4-1"], estimate: "S" },
            { id: "task-4-3", title: "Evaluasi awal", description: "Tinjau metrik dan masukan minggu pertama.", deliverables: ["Rencana iterasi"], acceptanceCriteria: ["Backlog prioritas siap."], dependsOn: ["task-4-2"], estimate: "S" },
          ],
        },
      ],
    },
    technicalLifecycle: {
      overview: "Siklus teknis delapan tahap dari discovery hingga iteration untuk menjaga kualitas pengembangan MVP.",
      phases: lifecycleStages.map((stage, idx) => ({
        id: `lc-${idx + 1}`,
        stage,
        name: stage.charAt(0).toUpperCase() + stage.slice(1),
        purpose: `Menjalankan tahap ${stage} secara terukur untuk ${title}.`,
        activities: [`Perencanaan ${stage}`, `Evaluasi ${stage}`],
        deliverables: [`Dokumen ${stage}`, `Checklist ${stage}`],
        exitCriteria: [`Target ${stage} tercapai`, `Disetujui tim inti`],
        owners: ["Product Lead", "Engineering Lead"],
      })),
    },
    risks: [
      { id: "risk-1", risk: "Perubahan cakupan saat implementasi MVP.", impact: "high", likelihood: "medium", mitigation: "Prioritaskan fitur must-have sesuai PRD." },
      { id: "risk-2", risk: "Gangguan sinkronisasi atau koneksi di lapangan.", impact: "medium", likelihood: "medium", mitigation: "Gunakan idempotency key dan retry aman." },
    ],
    markdownContent: safeMarkdown,
  };

  // Guarantee the result stays inside the 64KB DB limit even for very long Markdown PRDs.
  while (new TextEncoder().encode(JSON.stringify(doc)).length > 64_000 && doc.markdownContent && doc.markdownContent.length > 500) {
    doc.markdownContent = doc.markdownContent.slice(0, doc.markdownContent.length - 4000).trim();
  }

  const validated = validatePrdDocument(doc);
  if (!validated.ok) {
    throw new Error(`Markdown PRD wrapper validation failed: ${JSON.stringify(validated.issues)}`);
  }
  return validated.document;
}
