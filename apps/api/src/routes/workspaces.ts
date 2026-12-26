import { Router } from "express";
import { z } from "zod";
import type { FlowDocument } from "@wb/flow-core";
import { AppError } from "../lib/errors";
import { parseBody, uuidSchema, workspaceTitleSchema } from "../lib/validation";
import { streamChat } from "../services/chat-service";
import {
  archiveWorkspace,
  createWorkspace,
  getConversation,
  getWorkspaceDetail,
  listWorkspaces,
  renameWorkspace,
  saveDiagram,
  setWorkspaceMode,
} from "../services/workspace-service";

export const workspacesRouter = Router();

const createWorkspaceSchema = z
  .object({
    creationSource: z.enum(["ai", "manual"]),
    title: z.string().optional(),
  })
  .strict();

const renameWorkspaceSchema = z.object({ title: workspaceTitleSchema }).strict();

const modeSchema = z.object({ mode: z.enum(["read", "edit"]) }).strict();

const documentSchema = z.custom<FlowDocument>(
  (value) => typeof value === "object" && value !== null && !Array.isArray(value),
  { message: "Flow document must be an object." },
);

const saveDiagramSchema = z
  .object({
    document: documentSchema,
    baseRevision: z.number().int().min(0),
    clientMutationId: uuidSchema,
  })
  .strict();

const conversationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

function userIdOf(req: { authUser?: { id: string } }): string {
  if (!req.authUser) throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
  return req.authUser.id;
}

workspacesRouter.get("/", async (req, res) => {
  const workspaces = await listWorkspaces(userIdOf(req));
  res.status(200).json({ workspaces });
});

workspacesRouter.post("/", async (req, res) => {
  const body = parseBody(createWorkspaceSchema, req.body ?? {});
  let title: string | undefined;
  if (body.creationSource === "manual" && body.title !== undefined) {
    const parsedTitle = parseBody(z.object({ title: workspaceTitleSchema }), { title: body.title });
    title = parsedTitle.title;
  }
  const result = await createWorkspace(userIdOf(req), {
    creationSource: body.creationSource,
    title,
  });
  res.status(201).json(result);
});

workspacesRouter.post("/:workspaceId/chat", async (req, res) => {
  await streamChat(req, res, userIdOf(req), req.params.workspaceId ?? "", req.body);
});

workspacesRouter.get("/:workspaceId", async (req, res) => {
  const detail = await getWorkspaceDetail(userIdOf(req), req.params.workspaceId ?? "");
  res.status(200).json(detail);
});

workspacesRouter.patch("/:workspaceId", async (req, res) => {
  const body = parseBody(renameWorkspaceSchema, req.body ?? {});
  const result = await renameWorkspace(userIdOf(req), req.params.workspaceId ?? "", body.title);
  res.status(200).json(result);
});

workspacesRouter.put("/:workspaceId/mode", async (req, res) => {
  const body = parseBody(modeSchema, req.body ?? {});
  const result = await setWorkspaceMode(userIdOf(req), req.params.workspaceId ?? "", body.mode);
  res.status(200).json(result);
});

workspacesRouter.put("/:workspaceId/diagram", async (req, res) => {
  const body = parseBody(saveDiagramSchema, req.body ?? {});
  const result = await saveDiagram(userIdOf(req), req.params.workspaceId ?? "", body);
  res.status(200).json(result);
});

workspacesRouter.delete("/:workspaceId", async (req, res) => {
  await archiveWorkspace(userIdOf(req), req.params.workspaceId ?? "");
  res.status(204).end();
});

workspacesRouter.get("/:workspaceId/conversation", async (req, res) => {
  const queryResult = conversationQuerySchema.safeParse({ limit: req.query.limit });
  if (!queryResult.success) {
    throw new AppError("VALIDATION_ERROR", "limit must be an integer between 1 and 100.", {
      issues: queryResult.error.issues.map((issue) => ({
        path: issue.path.join("."),
        code: issue.code,
        message: issue.message,
      })),
    });
  }
  const limit = queryResult.data.limit ?? 100;
  const result = await getConversation(userIdOf(req), req.params.workspaceId ?? "", limit);
  res.status(200).json(result);
});
