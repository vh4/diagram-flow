import { and, count, desc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import {
  PRD_MODEL_HISTORY_MESSAGES,
  PRD_PROPOSAL_HYDRATION_LIMIT,
  sanitizeAskClarifyingQuestionsInput,
  validatePrdDocument,
  type PrdSectionKey,
} from "@wb/prd-core";
import {
  prdConversations,
  prdDocuments,
  prdMessages,
  prdProjects,
  prdProposals,
} from "@wb/db";
import { db } from "../db";
import { env } from "../env";
import {
  iso,
  toPrdDocumentDTO,
  toPrdMessageDTO,
  toPrdProjectDTO,
  toPrdProposalDTO,
  toPrdProjectSummary,
  type PrdChatMessageDTO,
  type PrdDocumentDTO,
  type PrdProposalDTO,
  type PrdProjectDTO,
  type PrdProjectSummaryDTO,
} from "../lib/prd-dto";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";
import { secondsUntilUtcMidnight, startOfUtcDay } from "../lib/rate-limit";
import { isUuid } from "../lib/validation";

type ProjectRow = typeof prdProjects.$inferSelect;
type DocumentRow = typeof prdDocuments.$inferSelect;
type ConversationRow = typeof prdConversations.$inferSelect;

export const PRD_DEFAULT_TITLE = "Untitled PRD";

export interface OwnedPrdProject {
  project: ProjectRow;
  documentRow: DocumentRow;
  conversation: ConversationRow;
}

export interface PrdPendingProposalSummary {
  summary: string;
  changedSections: PrdSectionKey[];
  baseRevision: number;
}

export interface PrdModelHistoryMessage {
  role: "user" | "assistant";
  content: string;
  askedClarifyingQuestions?: boolean;
}

export async function listPrdProjects(userId: string): Promise<PrdProjectSummaryDTO[]> {
  const rows = await db
    .select({ project: prdProjects, documentRow: prdDocuments })
    .from(prdProjects)
    .leftJoin(prdDocuments, eq(prdDocuments.projectId, prdProjects.id))
    .where(and(eq(prdProjects.ownerId, userId), isNull(prdProjects.archivedAt)))
    .orderBy(desc(prdProjects.updatedAt), desc(prdProjects.id))
    .limit(100);
  return rows.map((row) => toPrdProjectSummary(row.project, row.documentRow));
}

export async function createPrdProject(
  userId: string,
  input: { title?: string },
): Promise<{ project: PrdProjectDTO; document: null; conversation: { id: string } }> {
  const now = new Date();
  const dayStart = startOfUtcDay(now);
  const quotaRows = await db
    .select({ value: count() })
    .from(prdProjects)
    .where(and(eq(prdProjects.ownerId, userId), gte(prdProjects.createdAt, dayStart)));
  const usedToday = Number(quotaRows[0]?.value ?? 0);
  if (usedToday >= env.prdDailyProjectLimit) {
    throw new AppError(
      "RATE_LIMITED",
      "You've reached the daily limit for creating PRD projects. Try again tomorrow.",
      {
        quota: "prd_projects",
        limit: env.prdDailyProjectLimit,
        retryAfterSeconds: secondsUntilUtcMidnight(now),
      },
    );
  }

  const title = input.title ?? PRD_DEFAULT_TITLE;

  return db.transaction(async (tx) => {
    const [project] = await tx
      .insert(prdProjects)
      .values({
        ownerId: userId,
        title,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx.insert(prdDocuments).values({
      projectId: project.id,
      document: null,
      revision: 0,
      updatedBy: null,
      updatedAt: now,
    });

    const [conversation] = await tx
      .insert(prdConversations)
      .values({
        projectId: project.id,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return {
      project: toPrdProjectDTO(project),
      document: null,
      conversation: { id: conversation.id },
    };
  });
}

export async function loadOwnedPrdProject(
  userId: string,
  projectId: string,
): Promise<OwnedPrdProject> {
  if (!isUuid(projectId)) {
    throw new AppError("NOT_FOUND", "PRD project not found.");
  }
  const rows = await db
    .select({
      project: prdProjects,
      documentRow: prdDocuments,
      conversation: prdConversations,
    })
    .from(prdProjects)
    .innerJoin(prdDocuments, eq(prdDocuments.projectId, prdProjects.id))
    .innerJoin(prdConversations, eq(prdConversations.projectId, prdProjects.id))
    .where(
      and(
        eq(prdProjects.id, projectId),
        eq(prdProjects.ownerId, userId),
        isNull(prdProjects.archivedAt),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new AppError("NOT_FOUND", "PRD project not found.");
  }
  return row;
}

export async function getPrdProjectDetail(userId: string, projectId: string): Promise<{
  project: PrdProjectDTO;
  document: PrdDocumentDTO | null;
  conversation: { id: string };
  pendingProposal: PrdProposalDTO | null;
}> {
  const owned = await loadOwnedPrdProject(userId, projectId);

  let document: PrdDocumentDTO | null = null;
  if (owned.documentRow.revision > 0) {
    if (owned.documentRow.document === null) {
      logger.error(
        { projectId: owned.project.id, issueCount: 1, firstIssuePath: "document" },
        "stored prd document missing for revision",
      );
      throw new AppError("INTERNAL_ERROR", "Something went wrong on our side. Try again.");
    }
    const valid = validatePrdDocument(owned.documentRow.document);
    if (!valid.ok) {
      logger.error(
        {
          projectId: owned.project.id,
          issueCount: valid.issues.length,
          firstIssuePath: valid.issues[0]?.path ?? "",
        },
        "stored prd document failed validation",
      );
      throw new AppError("INTERNAL_ERROR", "Something went wrong on our side. Try again.");
    }
    document = toPrdDocumentDTO(valid.document, owned.documentRow.revision, owned.documentRow.updatedAt);
  }

  const proposalRows = await db
    .select()
    .from(prdProposals)
    .where(and(eq(prdProposals.projectId, owned.project.id), eq(prdProposals.status, "pending")))
    .limit(1);
  const pendingProposal = proposalRows[0] ? toPrdProposalDTO(proposalRows[0]) : null;

  return {
    project: toPrdProjectDTO(owned.project),
    document,
    conversation: { id: owned.conversation.id },
    pendingProposal,
  };
}

export async function renamePrdProject(
  userId: string,
  projectId: string,
  title: string,
): Promise<{ project: PrdProjectDTO }> {
  if (!isUuid(projectId)) {
    throw new AppError("NOT_FOUND", "PRD project not found.");
  }
  const [row] = await db
    .update(prdProjects)
    .set({ title, updatedAt: new Date() })
    .where(
      and(
        eq(prdProjects.id, projectId),
        eq(prdProjects.ownerId, userId),
        isNull(prdProjects.archivedAt),
      ),
    )
    .returning();
  if (!row) {
    throw new AppError("NOT_FOUND", "PRD project not found.");
  }
  return { project: toPrdProjectDTO(row) };
}

export async function archivePrdProject(userId: string, projectId: string): Promise<void> {
  if (!isUuid(projectId)) {
    throw new AppError("NOT_FOUND", "PRD project not found.");
  }
  const now = new Date();
  const [row] = await db
    .update(prdProjects)
    .set({ archivedAt: now, updatedAt: now })
    .where(
      and(
        eq(prdProjects.id, projectId),
        eq(prdProjects.ownerId, userId),
        isNull(prdProjects.archivedAt),
      ),
    )
    .returning({ id: prdProjects.id });
  if (!row) {
    throw new AppError("NOT_FOUND", "PRD project not found.");
  }
}

export async function getPrdConversation(
  userId: string,
  projectId: string,
  limit: number,
): Promise<{
  conversation: { id: string; createdAt: string; updatedAt: string };
  messages: PrdChatMessageDTO[];
  proposals: PrdProposalDTO[];
}> {
  const owned = await loadOwnedPrdProject(userId, projectId);

  const visibleCondition = sql`NOT (${prdMessages.role} = 'assistant' AND ${prdMessages.status} = 'complete' AND jsonb_array_length(${prdMessages.parts}) = 0 AND length(btrim(${prdMessages.textContent})) = 0)`;

  const messageRows = await db
    .select()
    .from(prdMessages)
    .where(and(eq(prdMessages.conversationId, owned.conversation.id), visibleCondition))
    .orderBy(desc(prdMessages.createdAt), desc(prdMessages.id))
    .limit(limit);

  const proposalRows = await db
    .select()
    .from(prdProposals)
    .where(eq(prdProposals.projectId, owned.project.id))
    .orderBy(desc(prdProposals.createdAt), desc(prdProposals.id))
    .limit(PRD_PROPOSAL_HYDRATION_LIMIT);

  return {
    conversation: {
      id: owned.conversation.id,
      createdAt: iso(owned.conversation.createdAt),
      updatedAt: iso(owned.conversation.updatedAt),
    },
    messages: messageRows.reverse().map(toPrdMessageDTO),
    proposals: proposalRows.map(toPrdProposalDTO),
  };
}

function clarifyingQuestionsFromParts(parts: unknown): { asked: boolean; text: string } {
  if (!Array.isArray(parts)) return { asked: false, text: "" };
  let asked = false;
  const lines: string[] = [];
  for (const raw of parts) {
    if (!raw || typeof raw !== "object") continue;
    const part = raw as { type?: unknown; input?: unknown };
    if (part.type !== "tool-askClarifyingQuestions") continue;
    asked = true;
    const clean = sanitizeAskClarifyingQuestionsInput(part.input);
    if (!clean) continue;
    clean.questions.forEach((item, index) => {
      const options = item.options
        .map((option) => `${option.label}${option.recommended ? " (recommended)" : ""}`)
        .join("; ");
      lines.push(`${index + 1}. ${item.question} Options: ${options}`);
    });
  }
  return { asked, text: lines.join("\n") };
}

export async function hasClarifyingQuestionsMessage(conversationId: string): Promise<boolean> {
  const rows = await db
    .select({ id: prdMessages.id })
    .from(prdMessages)
    .where(
      and(
        eq(prdMessages.conversationId, conversationId),
        sql`${prdMessages.parts} @> '[{"type":"tool-askClarifyingQuestions"}]'::jsonb`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function loadPrdModelHistory(
  conversationId: string,
  excludeMessageId: string,
): Promise<PrdModelHistoryMessage[]> {
  const rows = await db
    .select({
      role: prdMessages.role,
      textContent: prdMessages.textContent,
      parts: prdMessages.parts,
    })
    .from(prdMessages)
    .where(
      and(
        eq(prdMessages.conversationId, conversationId),
        ne(prdMessages.id, excludeMessageId),
        sql`(length(btrim(${prdMessages.textContent})) > 0 OR ${prdMessages.parts} @> '[{"type":"tool-askClarifyingQuestions"}]'::jsonb)`,
      ),
    )
    .orderBy(desc(prdMessages.createdAt), desc(prdMessages.id))
    .limit(PRD_MODEL_HISTORY_MESSAGES);

  const history: PrdModelHistoryMessage[] = [];
  for (const row of rows.reverse()) {
    const text = row.textContent.trim();
    const ask = clarifyingQuestionsFromParts(row.parts);
    const sections: string[] = [];
    if (text) sections.push(text);
    if (ask.text) sections.push(`Clarifying questions asked:\n${ask.text}`);
    const content = sections.join("\n\n");
    if (!content) continue;
    history.push({
      role: row.role,
      content,
      ...(ask.asked ? { askedClarifyingQuestions: true } : {}),
    });
  }
  return history;
}

export async function loadPendingProposalSummary(
  projectId: string,
): Promise<PrdPendingProposalSummary | null> {
  const rows = await db
    .select({
      summary: prdProposals.summary,
      changedSections: prdProposals.changedSections,
      baseRevision: prdProposals.baseRevision,
    })
    .from(prdProposals)
    .where(and(eq(prdProposals.projectId, projectId), eq(prdProposals.status, "pending")))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const sections = Array.isArray(row.changedSections)
    ? row.changedSections.filter((key): key is PrdSectionKey => typeof key === "string")
    : [];
  return {
    summary: row.summary,
    changedSections: sections,
    baseRevision: row.baseRevision,
  };
}
