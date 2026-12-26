import { and, eq, isNull, ne } from "drizzle-orm";
import {
  diffDocuments,
  validateFlowStrict,
  type FlowDocument,
} from "@wb/flow-core";
import { diagramVersions, diagrams, flowProposals, workspaces } from "@wb/db";
import { db } from "../db";
import { normalizeProposal, type ProposalToolError } from "../lib/ai/normalize";
import type { ProposeFlowInput } from "../lib/ai/schema";
import {
  toDiagramDTO,
  toProposalDTO,
  type DiagramDTO,
  type ProposalDTO,
} from "../lib/dto";
import { AppError } from "../lib/errors";

export type ProposeFlowResult =
  | { status: "invalid"; errors: ProposalToolError[] }
  | { status: "applied"; proposalId: string; appliedRevision: number; summary: string }
  | { status: "pending"; proposalId: string; baseRevision: number; summary: string };

export interface ProposalEmitPayload {
  proposal: ProposalDTO;
  applied: boolean;
  diagram?: DiagramDTO;
  title?: string;
}

export interface ProposalTurnContext {
  userId: string;
  workspaceId: string;
  conversationId: string;
  assistantMessageId: string;
  accepted: { value: boolean };
}

export type EmitProposal = (payload: ProposalEmitPayload) => void | Promise<void>;

const ALREADY_SUBMITTED: ProposalToolError = {
  code: "ALREADY_SUBMITTED",
  message: "A valid diagram proposal was already accepted for this turn. Do not call proposeFlow again.",
};

const DEFAULT_TITLE = "Untitled workflow";

export async function handleProposal(
  input: ProposeFlowInput,
  ctx: ProposalTurnContext,
  emit: EmitProposal,
): Promise<ProposeFlowResult> {
  if (ctx.accepted.value) {
    return { status: "invalid", errors: [ALREADY_SUBMITTED] };
  }

  const outcome = await db.transaction(async (tx) => {
    const wsRows = await tx
      .select()
      .from(workspaces)
      .where(
        and(
          eq(workspaces.id, ctx.workspaceId),
          eq(workspaces.ownerId, ctx.userId),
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

    const normalized = normalizeProposal(input, diagram.document);
    if (!normalized.ok) {
      return { kind: "invalid" as const, result: { status: "invalid" as const, errors: normalized.errors } };
    }

    const diff = diffDocuments(diagram.document, normalized.document);
    const now = new Date();
    const isAutoApply = diagram.revision === 0 && diagram.document.nodes.length === 0;

    if (isAutoApply) {
      const [updatedDiagram] = await tx
        .update(diagrams)
        .set({
          document: normalized.document,
          revision: 1,
          lastMutationId: null,
          updatedBy: ctx.userId,
          updatedAt: now,
        })
        .where(eq(diagrams.workspaceId, workspace.id))
        .returning();

      await tx.insert(diagramVersions).values({
        workspaceId: workspace.id,
        revision: 1,
        document: normalized.document,
        source: "ai_create",
        createdBy: ctx.userId,
        createdAt: now,
      });

      const nextTitle = workspace.title === DEFAULT_TITLE ? normalized.title : workspace.title;
      let updatedWorkspace = workspace;
      if (nextTitle !== workspace.title) {
        const [row] = await tx
          .update(workspaces)
          .set({ title: nextTitle, updatedAt: now })
          .where(eq(workspaces.id, workspace.id))
          .returning();
        if (row) updatedWorkspace = row;
      } else {
        const [row] = await tx
          .update(workspaces)
          .set({ updatedAt: now })
          .where(eq(workspaces.id, workspace.id))
          .returning();
        if (row) updatedWorkspace = row;
      }

      const [proposal] = await tx
        .insert(flowProposals)
        .values({
          workspaceId: workspace.id,
          conversationId: ctx.conversationId,
          assistantMessageId: ctx.assistantMessageId,
          baseRevision: 0,
          document: normalized.document,
          summary: normalized.summary,
          suggestedTitle: normalized.title,
          diff,
          status: "applied",
          appliedRevision: 1,
          createdAt: now,
          resolvedAt: now,
          resolvedBy: ctx.userId,
        })
        .returning();

      const diagramDto = toDiagramDTO(updatedDiagram);
      const proposalDto = toProposalDTO(proposal);
      return {
        kind: "accepted" as const,
        result: {
          status: "applied" as const,
          proposalId: proposal.id,
          appliedRevision: 1,
          summary: normalized.summary,
        },
        payload: {
          proposal: proposalDto,
          applied: true,
          diagram: diagramDto,
          title: updatedWorkspace.title,
        } satisfies ProposalEmitPayload,
      };
    }

    await tx
      .update(flowProposals)
      .set({ status: "superseded", resolvedAt: now, resolvedBy: ctx.userId })
      .where(and(eq(flowProposals.workspaceId, workspace.id), eq(flowProposals.status, "pending")));

    const [proposal] = await tx
      .insert(flowProposals)
      .values({
        workspaceId: workspace.id,
        conversationId: ctx.conversationId,
        assistantMessageId: ctx.assistantMessageId,
        baseRevision: diagram.revision,
        document: normalized.document,
        summary: normalized.summary,
        suggestedTitle: normalized.title,
        diff,
        status: "pending",
        appliedRevision: null,
        createdAt: now,
        resolvedAt: null,
        resolvedBy: null,
      })
      .returning();

    await tx.update(workspaces).set({ updatedAt: now }).where(eq(workspaces.id, workspace.id));

    return {
      kind: "accepted" as const,
      result: {
        status: "pending" as const,
        proposalId: proposal.id,
        baseRevision: diagram.revision,
        summary: normalized.summary,
      },
      payload: {
        proposal: toProposalDTO(proposal),
        applied: false,
      } satisfies ProposalEmitPayload,
    };
  });

  if (outcome.kind === "invalid") {
    return outcome.result;
  }

  ctx.accepted.value = true;
  await emit(outcome.payload);
  return outcome.result;
}

interface OwnedProposalRow {
  proposal: typeof flowProposals.$inferSelect;
  workspaceId: string;
}

async function loadOwnedProposal(userId: string, proposalId: string): Promise<OwnedProposalRow> {
  const rows = await db
    .select({ proposal: flowProposals })
    .from(flowProposals)
    .innerJoin(workspaces, eq(workspaces.id, flowProposals.workspaceId))
    .where(
      and(
        eq(flowProposals.id, proposalId),
        eq(workspaces.ownerId, userId),
        isNull(workspaces.archivedAt),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new AppError("NOT_FOUND", "Proposal not found.");
  }
  return { proposal: row.proposal, workspaceId: row.proposal.workspaceId };
}

function notPendingError(proposal: typeof flowProposals.$inferSelect): AppError {
  return new AppError("PROPOSAL_NOT_PENDING", "This proposal is no longer pending.", {
    status: proposal.status,
    appliedRevision: proposal.appliedRevision,
  });
}

export async function applyProposal(
  userId: string,
  proposalId: string,
  requestBaseRevision: number,
): Promise<{ diagram: DiagramDTO; proposal: ProposalDTO }> {
  const owned = await loadOwnedProposal(userId, proposalId);

  return db.transaction(async (tx) => {
    const workspaceRows = await tx
      .select()
      .from(workspaces)
      .where(
        and(
          eq(workspaces.id, owned.workspaceId),
          eq(workspaces.ownerId, userId),
          isNull(workspaces.archivedAt),
        ),
      )
      .for("update")
      .limit(1);
    const workspace = workspaceRows[0];
    if (!workspace) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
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

    const lockedRows = await tx
      .select()
      .from(flowProposals)
      .where(and(eq(flowProposals.id, proposalId), eq(flowProposals.workspaceId, workspace.id)))
      .for("update")
      .limit(1);
    const proposal = lockedRows[0];
    if (!proposal) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
    }

    if (proposal.status !== "pending") {
      throw notPendingError(proposal);
    }
    if (requestBaseRevision !== proposal.baseRevision || proposal.baseRevision !== diagram.revision) {
      throw new AppError(
        "PROPOSAL_STALE",
        "This workflow changed after the proposal was created. Ask the assistant for an updated version.",
        { currentRevision: diagram.revision },
      );
    }

    const strict = validateFlowStrict(proposal.document);
    if (!strict.ok) {
      throw new AppError(
        "PROPOSAL_INVALID",
        "This proposal could not be validated. Ask the assistant to try again.",
      );
    }

    const now = new Date();
    const newRevision = diagram.revision + 1;

    const [updatedDiagram] = await tx
      .update(diagrams)
      .set({
        document: proposal.document,
        revision: newRevision,
        lastMutationId: null,
        updatedBy: userId,
        updatedAt: now,
      })
      .where(eq(diagrams.workspaceId, workspace.id))
      .returning();

    await tx.insert(diagramVersions).values({
      workspaceId: workspace.id,
      revision: newRevision,
      document: proposal.document,
      source: "ai_apply",
      createdBy: userId,
      createdAt: now,
    });

    const [updatedProposal] = await tx
      .update(flowProposals)
      .set({
        status: "applied",
        appliedRevision: newRevision,
        resolvedAt: now,
        resolvedBy: userId,
      })
      .where(eq(flowProposals.id, proposal.id))
      .returning();

    await tx
      .update(flowProposals)
      .set({ status: "superseded", resolvedAt: now, resolvedBy: userId })
      .where(
        and(
          eq(flowProposals.workspaceId, workspace.id),
          eq(flowProposals.status, "pending"),
          ne(flowProposals.id, proposal.id),
        ),
      );

    await tx.update(workspaces).set({ updatedAt: now }).where(eq(workspaces.id, workspace.id));

    return {
      diagram: toDiagramDTO(updatedDiagram),
      proposal: toProposalDTO(updatedProposal),
    };
  });
}

export async function discardProposal(
  userId: string,
  proposalId: string,
): Promise<{ proposal: ProposalDTO }> {
  const owned = await loadOwnedProposal(userId, proposalId);

  return db.transaction(async (tx) => {
    const wsRows = await tx
      .select()
      .from(workspaces)
      .where(
        and(
          eq(workspaces.id, owned.workspaceId),
          eq(workspaces.ownerId, userId),
          isNull(workspaces.archivedAt),
        ),
      )
      .for("update")
      .limit(1);
    const workspace = wsRows[0];
    if (!workspace) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
    }

    const rows = await tx
      .select()
      .from(flowProposals)
      .where(and(eq(flowProposals.id, proposalId), eq(flowProposals.workspaceId, workspace.id)))
      .for("update")
      .limit(1);
    const proposal = rows[0];
    if (!proposal) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
    }
    if (proposal.status === "discarded") {
      return { proposal: toProposalDTO(proposal) };
    }
    if (proposal.status !== "pending") {
      throw notPendingError(proposal);
    }

    const now = new Date();
    const [updated] = await tx
      .update(flowProposals)
      .set({ status: "discarded", resolvedAt: now, resolvedBy: userId })
      .where(eq(flowProposals.id, proposal.id))
      .returning();

    await tx.update(workspaces).set({ updatedAt: now }).where(eq(workspaces.id, workspace.id));

    return { proposal: toProposalDTO(updated) };
  });
}
