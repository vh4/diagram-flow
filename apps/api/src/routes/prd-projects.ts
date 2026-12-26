import { Router } from "express";
import { z } from "zod";
import { AppError } from "../lib/errors";
import { parseBody, workspaceTitleSchema } from "../lib/validation";
import { streamPrdChat } from "../services/prd-chat-service";
import {
  applyPrdProposal,
  discardPrdProposal,
} from "../services/prd-proposal-service";
import {
  archivePrdProject,
  createPrdProject,
  getPrdConversation,
  getPrdProjectDetail,
  listPrdProjects,
  renamePrdProject,
} from "../services/prd-project-service";

export const prdProjectsRouter = Router();

const createProjectSchema = z
  .object({
    title: workspaceTitleSchema.optional(),
  })
  .strict();

const renameProjectSchema = z.object({ title: workspaceTitleSchema }).strict();

const applyProposalSchema = z
  .object({
    baseRevision: z.number().int().min(0),
  })
  .strict();

const discardProposalSchema = z.object({}).strict();

const conversationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

function userIdOf(req: { authUser?: { id: string } }): string {
  if (!req.authUser) throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
  return req.authUser.id;
}

function attachRetryAfter(res: { setHeader: (name: string, value: string) => void }, error: unknown): void {
  if (error instanceof AppError && error.code === "RATE_LIMITED") {
    const retryAfter = error.details?.retryAfterSeconds;
    if (typeof retryAfter === "number" && Number.isFinite(retryAfter)) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil(retryAfter))));
    }
  }
}

prdProjectsRouter.get("/", async (req, res) => {
  const projects = await listPrdProjects(userIdOf(req));
  res.status(200).json({ projects });
});

prdProjectsRouter.post("/", async (req, res) => {
  const body = parseBody(createProjectSchema, req.body ?? {});
  try {
    const result = await createPrdProject(userIdOf(req), { title: body.title });
    res.status(201).json(result);
  } catch (error) {
    attachRetryAfter(res, error);
    throw error;
  }
});

prdProjectsRouter.get("/:projectId/conversation", async (req, res) => {
  const queryResult = conversationQuerySchema.safeParse({ limit: req.query.limit });
  if (!queryResult.success) {
    throw new AppError("VALIDATION_ERROR", "limit must be an integer between 1 and 200.", {
      issues: queryResult.error.issues.map((issue) => ({
        path: issue.path.join("."),
        code: issue.code,
        message: issue.message,
      })),
    });
  }
  const limit = queryResult.data.limit ?? 100;
  const result = await getPrdConversation(userIdOf(req), req.params.projectId ?? "", limit);
  res.status(200).json(result);
});

prdProjectsRouter.post("/:projectId/chat", async (req, res) => {
  await streamPrdChat(req, res, userIdOf(req), req.params.projectId ?? "", req.body);
});

prdProjectsRouter.post("/:projectId/proposals/:proposalId/apply", async (req, res) => {
  const body = parseBody(applyProposalSchema, req.body ?? {});
  const result = await applyPrdProposal(
    userIdOf(req),
    req.params.projectId ?? "",
    req.params.proposalId ?? "",
    body.baseRevision,
  );
  res.status(200).json(result);
});

prdProjectsRouter.post("/:projectId/proposals/:proposalId/discard", async (req, res) => {
  parseBody(discardProposalSchema, req.body ?? {});
  const result = await discardPrdProposal(
    userIdOf(req),
    req.params.projectId ?? "",
    req.params.proposalId ?? "",
  );
  res.status(200).json(result);
});

prdProjectsRouter.get("/:projectId", async (req, res) => {
  const detail = await getPrdProjectDetail(userIdOf(req), req.params.projectId ?? "");
  res.status(200).json(detail);
});

prdProjectsRouter.patch("/:projectId", async (req, res) => {
  const body = parseBody(renameProjectSchema, req.body ?? {});
  const result = await renamePrdProject(userIdOf(req), req.params.projectId ?? "", body.title);
  res.status(200).json(result);
});

prdProjectsRouter.delete("/:projectId", async (req, res) => {
  await archivePrdProject(userIdOf(req), req.params.projectId ?? "");
  res.status(204).end();
});
