import { and, asc, count, desc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import {
  createFlowNode,
  layoutFlow,
  validateDraft,
  type FlowDocument,
} from "@wb/flow-core";
import {
  EMPTY_DOCUMENT,
  conversations,
  diagramVersions,
  diagrams,
  flowProposals,
  messages,
  workspaces,
} from "@wb/db";
import { db } from "../db";
import { env } from "../env";
import {
  iso,
  toDiagramDTO,
  toMessageDTO,
  toProposalDTO,
  toWorkspaceDTO,
  toWorkspaceSummary,
  type ChatMessageDTO,
  type DiagramDTO,
  type ProposalDTO,
  type WorkspaceDTO,
  type WorkspaceSummaryDTO,
} from "../lib/dto";
import { AppError } from "../lib/errors";
import { secondsUntilUtcMidnight, startOfUtcDay } from "../lib/rate-limit";
import { charLength, isUuid } from "../lib/validation";

type WorkspaceRow = typeof workspaces.$inferSelect;
type DiagramRow = typeof diagrams.$inferSelect;
type ConversationRow = typeof conversations.$inferSelect;

export interface OwnedWorkspace {
  workspace: WorkspaceRow;
  diagram: DiagramRow;
  conversation: ConversationRow;
}

const DEFAULT_TITLE = "Untitled workflow";

export async function listWorkspaces(userId: string): Promise<WorkspaceSummaryDTO[]> {
  const rows = await db
    .select({ workspace: workspaces, diagram: diagrams })
    .from(workspaces)
    .innerJoin(diagrams, eq(diagrams.workspaceId, workspaces.id))
    .where(and(eq(workspaces.ownerId, userId), isNull(workspaces.archivedAt)))
    .orderBy(desc(workspaces.updatedAt), desc(workspaces.id))
    .limit(100);
  return rows.map((row) => toWorkspaceSummary(row.workspace, row.diagram));
}

export async function createWorkspace(
  userId: string,
  input: { creationSource: "ai" | "manual"; title?: string },
): Promise<{ workspace: WorkspaceDTO; diagram: DiagramDTO; conversation: { id: string } }> {
  const now = new Date();
  const dayStart = startOfUtcDay(now);
  const quotaRows = await db
    .select({ value: count() })
    .from(workspaces)
    .where(and(eq(workspaces.ownerId, userId), gte(workspaces.createdAt, dayStart)));
  const usedToday = Number(quotaRows[0]?.value ?? 0);
  if (usedToday >= env.workspaceDailyLimit) {
    throw new AppError(
      "RATE_LIMITED",
      "You've reached the daily limit for creating workflows. Try again tomorrow.",
      {
        quota: "workspace_daily",
        limit: env.workspaceDailyLimit,
        retryAfterSeconds: secondsUntilUtcMidnight(now),
      },
    );
  }

  const isManual = input.creationSource === "manual";
  const title = isManual ? input.title?.trim() || DEFAULT_TITLE : DEFAULT_TITLE;
  if (isManual) {
    const length = charLength(title);
    if (length < 1 || length > 80) {
      throw new AppError("VALIDATION_ERROR", "Title must be between 1 and 80 characters.");
    }
  }

  const starterDocument: FlowDocument = isManual
    ? layoutFlow(
        {
          schemaVersion: 1,
          nodes: [createFlowNode("trigger", { x: 0, y: 0 }, "n_start")],
          edges: [],
        },
        { margin: 40 },
      )
    : EMPTY_DOCUMENT;
  const revision = isManual ? 1 : 0;

  return db.transaction(async (tx) => {
    const [workspace] = await tx
      .insert(workspaces)
      .values({
        ownerId: userId,
        title,
        creationSource: input.creationSource,
        mode: isManual ? "edit" : "read",
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const [diagram] = await tx
      .insert(diagrams)
      .values({
        workspaceId: workspace.id,
        document: starterDocument,
        revision,
        lastMutationId: null,
        updatedBy: isManual ? userId : null,
        updatedAt: now,
      })
      .returning();

    const [conversation] = await tx
      .insert(conversations)
      .values({
        workspaceId: workspace.id,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (isManual) {
      await tx.insert(diagramVersions).values({
        workspaceId: workspace.id,
        revision: 1,
        document: starterDocument,
        source: "initial",
        createdBy: userId,
        createdAt: now,
      });
    }

    return {
      workspace: toWorkspaceDTO(workspace),
      diagram: toDiagramDTO(diagram),
      conversation: { id: conversation.id },
    };
  });
}

export async function loadOwnedWorkspace(
  userId: string,
  workspaceId: string,
): Promise<OwnedWorkspace> {
  if (!isUuid(workspaceId)) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }
  const rows = await db
    .select({ workspace: workspaces, diagram: diagrams, conversation: conversations })
    .from(workspaces)
    .innerJoin(diagrams, eq(diagrams.workspaceId, workspaces.id))
    .innerJoin(conversations, eq(conversations.workspaceId, workspaces.id))
    .where(
      and(
        eq(workspaces.id, workspaceId),
        eq(workspaces.ownerId, userId),
        isNull(workspaces.archivedAt),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }
  return row;
}

export async function getWorkspaceDetail(userId: string, workspaceId: string): Promise<{
  workspace: WorkspaceDTO;
  diagram: DiagramDTO;
  conversation: { id: string };
  pendingProposal: ProposalDTO | null;
  latestVersion: { revision: number; source: string; createdAt: string } | null;
}> {
  const owned = await loadOwnedWorkspace(userId, workspaceId);

  const proposalRows = await db
    .select()
    .from(flowProposals)
    .where(and(eq(flowProposals.workspaceId, owned.workspace.id), eq(flowProposals.status, "pending")))
    .limit(1);
  const pendingProposal = proposalRows[0] ? toProposalDTO(proposalRows[0]) : null;

  const versionRows = await db
    .select({
      revision: diagramVersions.revision,
      source: diagramVersions.source,
      createdAt: diagramVersions.createdAt,
    })
    .from(diagramVersions)
    .where(eq(diagramVersions.workspaceId, owned.workspace.id))
    .orderBy(desc(diagramVersions.revision))
    .limit(1);
  const version = versionRows[0];
  const latestVersion = version
    ? { revision: version.revision, source: version.source, createdAt: iso(version.createdAt) }
    : null;

  return {
    workspace: toWorkspaceDTO(owned.workspace),
    diagram: toDiagramDTO(owned.diagram),
    conversation: { id: owned.conversation.id },
    pendingProposal,
    latestVersion,
  };
}

export async function renameWorkspace(
  userId: string,
  workspaceId: string,
  title: string,
): Promise<{ workspace: WorkspaceDTO }> {
  if (!isUuid(workspaceId)) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }
  const [row] = await db
    .update(workspaces)
    .set({ title, updatedAt: new Date() })
    .where(
      and(
        eq(workspaces.id, workspaceId),
        eq(workspaces.ownerId, userId),
        isNull(workspaces.archivedAt),
      ),
    )
    .returning();
  if (!row) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }
  return { workspace: toWorkspaceDTO(row) };
}

export async function setWorkspaceMode(
  userId: string,
  workspaceId: string,
  mode: "read" | "edit",
): Promise<{ mode: "read" | "edit"; revision: number; snapshotCreated: boolean }> {
  if (!isUuid(workspaceId)) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }

  return db.transaction(async (tx) => {
    const wsRows = await tx
      .select()
      .from(workspaces)
      .where(
        and(
          eq(workspaces.id, workspaceId),
          eq(workspaces.ownerId, userId),
          isNull(workspaces.archivedAt),
        ),
      )
      .for("update")
      .limit(1);
    const workspace = wsRows[0];
    if (!workspace) {
      throw new AppError("NOT_FOUND", "Workflow not found.");
    }

    const diagramRows = await tx
      .select()
      .from(diagrams)
      .where(eq(diagrams.workspaceId, workspace.id))
      .for("update")
      .limit(1);
    const diagram = diagramRows[0];
    if (!diagram) {
      throw new Error("Workspace diagram row is missing.");
    }

    if (workspace.mode === mode) {
      return { mode, revision: diagram.revision, snapshotCreated: false };
    }

    const now = new Date();
    let snapshotCreated = false;

    if (mode === "read" && diagram.revision > 0) {
      const latestRows = await tx
        .select({ revision: diagramVersions.revision })
        .from(diagramVersions)
        .where(eq(diagramVersions.workspaceId, workspace.id))
        .orderBy(desc(diagramVersions.revision))
        .limit(1);
      const latestRevision = latestRows[0]?.revision ?? 0;
      if (latestRevision < diagram.revision) {
        await tx.insert(diagramVersions).values({
          workspaceId: workspace.id,
          revision: diagram.revision,
          document: diagram.document,
          source: "manual_edit",
          createdBy: userId,
          createdAt: now,
        });
        snapshotCreated = true;
      }
    }

    await tx
      .update(workspaces)
      .set({ mode, updatedAt: now })
      .where(eq(workspaces.id, workspace.id));

    return { mode, revision: diagram.revision, snapshotCreated };
  });
}

export async function saveDiagram(
  userId: string,
  workspaceId: string,
  input: { document: FlowDocument; baseRevision: number; clientMutationId: string },
): Promise<{ revision: number; savedAt: string }> {
  if (!isUuid(workspaceId)) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }

  return db.transaction(async (tx) => {
    const wsRows = await tx
      .select()
      .from(workspaces)
      .where(
        and(
          eq(workspaces.id, workspaceId),
          eq(workspaces.ownerId, userId),
          isNull(workspaces.archivedAt),
        ),
      )
      .for("update")
      .limit(1);
    const workspace = wsRows[0];
    if (!workspace) {
      throw new AppError("NOT_FOUND", "Workflow not found.");
    }

    const diagramRows = await tx
      .select()
      .from(diagrams)
      .where(eq(diagrams.workspaceId, workspace.id))
      .for("update")
      .limit(1);
    const diagram = diagramRows[0];
    if (!diagram) {
      throw new Error("Workspace diagram row is missing.");
    }

    if (diagram.lastMutationId === input.clientMutationId) {
      return { revision: diagram.revision, savedAt: iso(diagram.updatedAt) };
    }

    if (workspace.mode !== "edit") {
      throw new AppError("EDIT_MODE_REQUIRED", "This workflow is currently in Read Mode.");
    }

    if (input.baseRevision !== diagram.revision) {
      throw new AppError(
        "REVISION_CONFLICT",
        "This workflow changed in another tab or window. Reload to get the latest version before editing.",
        { currentRevision: diagram.revision },
      );
    }

    const draft = validateDraft(input.document);
    if (!draft.ok) {
      throw new AppError(
        "VALIDATION_ERROR",
        "The flow has structural problems and can't be saved.",
        {
          issues: draft.issues.slice(0, 20).map((issue) => ({
            path: issue.path,
            code: issue.code,
            message: issue.message,
            ...(issue.nodeId ? { nodeId: issue.nodeId } : {}),
            ...(issue.edgeId ? { edgeId: issue.edgeId } : {}),
          })),
        },
      );
    }

    const now = new Date();
    const nextRevision = diagram.revision + 1;
    const [updated] = await tx
      .update(diagrams)
      .set({
        document: input.document,
        revision: nextRevision,
        lastMutationId: input.clientMutationId,
        updatedBy: userId,
        updatedAt: now,
      })
      .where(eq(diagrams.workspaceId, workspace.id))
      .returning();

    await tx.update(workspaces).set({ updatedAt: now }).where(eq(workspaces.id, workspace.id));

    return { revision: updated.revision, savedAt: iso(updated.updatedAt) };
  });
}

export async function archiveWorkspace(userId: string, workspaceId: string): Promise<void> {
  if (!isUuid(workspaceId)) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }
  const now = new Date();
  const [row] = await db
    .update(workspaces)
    .set({ archivedAt: now, updatedAt: now })
    .where(
      and(
        eq(workspaces.id, workspaceId),
        eq(workspaces.ownerId, userId),
        isNull(workspaces.archivedAt),
      ),
    )
    .returning({ id: workspaces.id });
  if (!row) {
    throw new AppError("NOT_FOUND", "Workflow not found.");
  }
}

export async function getConversation(
  userId: string,
  workspaceId: string,
  limit: number,
): Promise<{
  conversation: { id: string; createdAt: string; updatedAt: string };
  messages: ChatMessageDTO[];
  proposals: ProposalDTO[];
}> {
  const owned = await loadOwnedWorkspace(userId, workspaceId);

  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, owned.conversation.id))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(limit);

  const visible = rows
    .filter((row) => {
      if (row.role !== "assistant") return true;
      const parts = Array.isArray(row.parts) ? row.parts : [];
      return !(row.status === "complete" && parts.length === 0 && row.textContent.trim().length === 0);
    })
    .reverse();

  const proposalRows = await db
    .select()
    .from(flowProposals)
    .where(eq(flowProposals.workspaceId, owned.workspace.id))
    .orderBy(asc(flowProposals.createdAt))
    .limit(100);

  return {
    conversation: {
      id: owned.conversation.id,
      createdAt: iso(owned.conversation.createdAt),
      updatedAt: iso(owned.conversation.updatedAt),
    },
    messages: visible.map(toMessageDTO),
    proposals: proposalRows.map(toProposalDTO),
  };
}

export interface ModelHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

const MAX_HISTORY_MESSAGES = 12;
const MAX_HISTORY_CHARS = 32_000;

export async function loadModelHistory(
  conversationId: string,
  excludeMessageId: string,
): Promise<ModelHistoryMessage[]> {
  const rows = await db
    .select({
      id: messages.id,
      role: messages.role,
      textContent: messages.textContent,
      status: messages.status,
    })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        ne(messages.id, excludeMessageId),
        sql`length(btrim(${messages.textContent})) > 0`,
      ),
    )
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(MAX_HISTORY_MESSAGES + 1);

  const history: ModelHistoryMessage[] = [];
  for (const row of rows.reverse()) {
    if (row.role === "assistant" && row.status !== "complete") continue;
    const content = row.textContent.trim();
    if (!content) continue;
    history.push({ role: row.role, content });
  }

  const trimmed = history.slice(-MAX_HISTORY_MESSAGES);
  let totalChars = trimmed.reduce((sum, item) => sum + item.content.length, 0);
  while (trimmed.length > 1 && totalChars > MAX_HISTORY_CHARS) {
    const removed = trimmed.shift();
    if (removed) totalChars -= removed.content.length;
  }
  while (trimmed.length > 0 && trimmed[0].role !== "user") {
    trimmed.shift();
  }
  return trimmed;
}
