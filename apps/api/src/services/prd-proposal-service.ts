import { and, eq, isNull, ne } from "drizzle-orm";
import {
  PRD_MAX_REPAIR_ISSUES,
  PRD_SECTION_KEYS,
  PRD_SUMMARY_MAX,
  diffPrdSections,
  validatePrdDocument,
  type PrdDocumentV1,
  type PrdSectionKey,
  type ProposePrdDocumentInput,
} from "@wb/prd-core";
import {
  prdDocumentVersions,
  prdDocuments,
  prdProjects,
  prdProposals,
} from "@wb/db";
import { db } from "../db";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";
import {
  toPrdDocumentDTO,
  toPrdProposalDTO,
  type PrdDocumentDTO,
  type PrdProposalDTO,
  type PrdProposalResolvedPayload,
  type PrdProposalToolOutput,
} from "../lib/prd-dto";
import { isUuid } from "../lib/validation";
import { PRD_DEFAULT_TITLE } from "./prd-project-service";

export type { PrdProposalToolOutput, PrdProposalResolvedPayload };

export interface PrdProposalTurnContext {
  userId: string;
  projectId: string;
  conversationId: string;
  assistantMessageId: string;
  accepted: { value: boolean };
}

export type EmitPrdProposal = (payload: PrdProposalResolvedPayload) => void | Promise<void>;

const ALREADY_SUBMITTED = {
  path: "summary",
  message:
    "A valid document proposal was already accepted for this turn. Do not call proposePrdDocument again.",
};

function invalidOutput(errors: Array<{ path: string; message: string }>): PrdProposalToolOutput {
  return { status: "invalid", errors: errors.slice(0, PRD_MAX_REPAIR_ISSUES) };
}

type HandleOutcome =
  | { kind: "invalid"; output: PrdProposalToolOutput }
  | { kind: "unchanged"; output: PrdProposalToolOutput }
  | { kind: "accepted"; output: PrdProposalToolOutput; payload: PrdProposalResolvedPayload };

export async function handlePrdProposal(
  input: ProposePrdDocumentInput,
  ctx: PrdProposalTurnContext,
  emit: EmitPrdProposal,
): Promise<PrdProposalToolOutput> {
  if (ctx.accepted.value) {
    return invalidOutput([ALREADY_SUBMITTED]);
  }

  const summary = typeof input.summary === "string" ? input.summary.trim() : "";
  if (summary.length < 1 || summary.length > PRD_SUMMARY_MAX) {
    return invalidOutput([
      { path: "summary", message: `summary must be between 1 and ${PRD_SUMMARY_MAX} characters.` },
    ]);
  }

  const validation = validatePrdDocument(input.document);
  if (!validation.ok) {
    logger.info(
      {
        projectId: ctx.projectId,
        issueCount: validation.issues.length,
        firstIssuePath: validation.issues[0]?.path ?? "",
      },
      "prd proposal candidate rejected by validation",
    );
    return invalidOutput(
      validation.issues.map((issue) => ({ path: issue.path, message: issue.message })),
    );
  }
  const candidate: PrdDocumentV1 = validation.document;

  const outcome = await db.transaction(async (tx): Promise<HandleOutcome> => {
    const projectRows = await tx
      .select()
      .from(prdProjects)
      .where(
        and(
          eq(prdProjects.id, ctx.projectId),
          eq(prdProjects.ownerId, ctx.userId),
          isNull(prdProjects.archivedAt),
        ),
      )
      .for("update")
      .limit(1);
    const project = projectRows[0];
    if (!project) {
      throw new AppError("NOT_FOUND", "PRD project not found.");
    }

    const documentRows = await tx
      .select()
      .from(prdDocuments)
      .where(eq(prdDocuments.projectId, project.id))
      .for("update")
      .limit(1);
    const documentRow = documentRows[0];
    if (!documentRow) {
      throw new Error("PRD document row is missing.");
    }

    const currentRevision = documentRow.revision;
    const now = new Date();

    if (currentRevision === 0 && documentRow.document === null) {
      const changedSections: PrdSectionKey[] = [...PRD_SECTION_KEYS];
      const [updatedDocument] = await tx
        .update(prdDocuments)
        .set({
          document: candidate,
          revision: 1,
          updatedBy: ctx.userId,
          updatedAt: now,
        })
        .where(and(eq(prdDocuments.projectId, project.id), eq(prdDocuments.revision, 0)))
        .returning();
      if (!updatedDocument) {
        throw new Error("PRD document revision changed unexpectedly.");
      }

      await tx.insert(prdDocumentVersions).values({
        projectId: project.id,
        revision: 1,
        document: candidate,
        source: "ai_create",
        createdBy: ctx.userId,
        createdAt: now,
      });

      await tx
        .update(prdProposals)
        .set({ status: "superseded", resolvedAt: now, resolvedBy: null })
        .where(and(eq(prdProposals.projectId, project.id), eq(prdProposals.status, "pending")));

      const [proposal] = await tx
        .insert(prdProposals)
        .values({
          projectId: project.id,
          conversationId: ctx.conversationId,
          assistantMessageId: ctx.assistantMessageId,
          baseRevision: 0,
          document: candidate,
          summary,
          changedSections,
          status: "applied",
          appliedRevision: 1,
          createdAt: now,
          resolvedAt: now,
          resolvedBy: ctx.userId,
        })
        .returning();

      const generatedTitle = Array.from(candidate.meta.title.trim()).slice(0, 80).join("");
      const nextTitle =
        project.title === PRD_DEFAULT_TITLE && generatedTitle.length > 0
          ? generatedTitle
          : project.title;
      await tx
        .update(prdProjects)
        .set({ title: nextTitle, updatedAt: now })
        .where(eq(prdProjects.id, project.id));

      const payload: PrdProposalResolvedPayload = {
        proposal: toPrdProposalDTO(proposal),
        applied: true,
        document: toPrdDocumentDTO(candidate, 1, updatedDocument.updatedAt),
        ...(nextTitle !== project.title ? { title: nextTitle } : {}),
      };

      return {
        kind: "accepted",
        output: {
          status: "applied",
          proposalId: proposal.id,
          appliedRevision: 1,
          summary,
          changedSections,
        },
        payload,
      };
    }

    if (!documentRow.document) {
      throw new Error("PRD document content is missing for a non-zero revision.");
    }

    const currentDocument = documentRow.document;
    const changedSections = diffPrdSections(currentDocument, candidate);
    if (changedSections.length === 0) {
      return {
        kind: "unchanged",
        output: { status: "unchanged", summary },
      };
    }

    await tx
      .update(prdProposals)
      .set({ status: "superseded", resolvedAt: now, resolvedBy: null })
      .where(and(eq(prdProposals.projectId, project.id), eq(prdProposals.status, "pending")));

    const [proposal] = await tx
      .insert(prdProposals)
      .values({
        projectId: project.id,
        conversationId: ctx.conversationId,
        assistantMessageId: ctx.assistantMessageId,
        baseRevision: currentRevision,
        document: candidate,
        summary,
        changedSections,
        status: "pending",
        appliedRevision: null,
        createdAt: now,
        resolvedAt: null,
        resolvedBy: null,
      })
      .returning();

    await tx.update(prdProjects).set({ updatedAt: now }).where(eq(prdProjects.id, project.id));

    return {
      kind: "accepted",
      output: {
        status: "pending",
        proposalId: proposal.id,
        summary,
        changedSections,
      },
      payload: {
        proposal: toPrdProposalDTO(proposal),
        applied: false,
      },
    };
  });

  if (outcome.kind === "invalid") {
    return outcome.output;
  }

  ctx.accepted.value = true;
  if (outcome.kind === "accepted") {
    await emit(outcome.payload);
  }
  return outcome.output;
}

function notPendingError(proposal: typeof prdProposals.$inferSelect): AppError {
  return new AppError("PROPOSAL_NOT_PENDING", "This proposal is no longer pending.", {
    status: proposal.status,
    appliedRevision: proposal.appliedRevision,
  });
}

export async function applyPrdProposal(
  userId: string,
  projectId: string,
  proposalId: string,
  requestBaseRevision: number,
): Promise<{ document: PrdDocumentDTO; proposal: PrdProposalDTO }> {
  if (!isUuid(projectId) || !isUuid(proposalId)) {
    throw new AppError("NOT_FOUND", "Proposal not found.");
  }

  return db.transaction(async (tx) => {
    const projectRows = await tx
      .select()
      .from(prdProjects)
      .where(
        and(
          eq(prdProjects.id, projectId),
          eq(prdProjects.ownerId, userId),
          isNull(prdProjects.archivedAt),
        ),
      )
      .for("update")
      .limit(1);
    const project = projectRows[0];
    if (!project) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
    }

    const documentRows = await tx
      .select()
      .from(prdDocuments)
      .where(eq(prdDocuments.projectId, project.id))
      .for("update")
      .limit(1);
    const documentRow = documentRows[0];
    if (!documentRow) {
      throw new Error("PRD document row is missing.");
    }

    const proposalRows = await tx
      .select()
      .from(prdProposals)
      .where(and(eq(prdProposals.id, proposalId), eq(prdProposals.projectId, project.id)))
      .for("update")
      .limit(1);
    const proposal = proposalRows[0];
    if (!proposal) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
    }

    if (proposal.status !== "pending") {
      throw notPendingError(proposal);
    }
    if (requestBaseRevision !== proposal.baseRevision || proposal.baseRevision !== documentRow.revision) {
      throw new AppError(
        "PROPOSAL_STALE",
        "This document changed after the proposal was created. Ask the assistant for an updated version.",
        { currentRevision: documentRow.revision },
      );
    }

    const validation = validatePrdDocument(proposal.document);
    if (!validation.ok) {
      logger.warn(
        {
          projectId: project.id,
          proposalId: proposal.id,
          issueCount: validation.issues.length,
          firstIssuePath: validation.issues[0]?.path ?? "",
        },
        "prd proposal failed validation at apply",
      );
      throw new AppError(
        "PROPOSAL_INVALID",
        "This proposal could not be validated. Ask the assistant to try again.",
        {
          issues: validation.issues.slice(0, 10).map((issue) => ({
            path: issue.path,
            message: issue.message,
          })),
        },
      );
    }

    const now = new Date();
    const newRevision = documentRow.revision + 1;
    const [updatedDocument] = await tx
      .update(prdDocuments)
      .set({
        document: validation.document,
        revision: newRevision,
        updatedBy: userId,
        updatedAt: now,
      })
      .where(
        and(
          eq(prdDocuments.projectId, project.id),
          eq(prdDocuments.revision, documentRow.revision),
        ),
      )
      .returning();
    if (!updatedDocument) {
      throw new Error("PRD document revision changed unexpectedly.");
    }

    await tx.insert(prdDocumentVersions).values({
      projectId: project.id,
      revision: newRevision,
      document: validation.document,
      source: "ai_apply",
      createdBy: userId,
      createdAt: now,
    });

    const [updatedProposal] = await tx
      .update(prdProposals)
      .set({
        status: "applied",
        appliedRevision: newRevision,
        resolvedAt: now,
        resolvedBy: userId,
      })
      .where(eq(prdProposals.id, proposal.id))
      .returning();

    await tx
      .update(prdProposals)
      .set({ status: "superseded", resolvedAt: now, resolvedBy: null })
      .where(
        and(
          eq(prdProposals.projectId, project.id),
          eq(prdProposals.status, "pending"),
          ne(prdProposals.id, proposal.id),
        ),
      );

    await tx.update(prdProjects).set({ updatedAt: now }).where(eq(prdProjects.id, project.id));

    return {
      document: toPrdDocumentDTO(validation.document, newRevision, updatedDocument.updatedAt),
      proposal: toPrdProposalDTO(updatedProposal),
    };
  });
}

export async function discardPrdProposal(
  userId: string,
  projectId: string,
  proposalId: string,
): Promise<{ proposal: PrdProposalDTO }> {
  if (!isUuid(projectId) || !isUuid(proposalId)) {
    throw new AppError("NOT_FOUND", "Proposal not found.");
  }

  return db.transaction(async (tx) => {
    const projectRows = await tx
      .select()
      .from(prdProjects)
      .where(
        and(
          eq(prdProjects.id, projectId),
          eq(prdProjects.ownerId, userId),
          isNull(prdProjects.archivedAt),
        ),
      )
      .for("update")
      .limit(1);
    const project = projectRows[0];
    if (!project) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
    }

    const proposalRows = await tx
      .select()
      .from(prdProposals)
      .where(and(eq(prdProposals.id, proposalId), eq(prdProposals.projectId, project.id)))
      .for("update")
      .limit(1);
    const proposal = proposalRows[0];
    if (!proposal) {
      throw new AppError("NOT_FOUND", "Proposal not found.");
    }

    if (proposal.status === "discarded") {
      return { proposal: toPrdProposalDTO(proposal) };
    }
    if (proposal.status !== "pending") {
      throw notPendingError(proposal);
    }

    const now = new Date();
    const [updated] = await tx
      .update(prdProposals)
      .set({ status: "discarded", resolvedAt: now, resolvedBy: userId })
      .where(eq(prdProposals.id, proposal.id))
      .returning();

    await tx.update(prdProjects).set({ updatedAt: now }).where(eq(prdProjects.id, project.id));

    return { proposal: toPrdProposalDTO(updated) };
  });
}
