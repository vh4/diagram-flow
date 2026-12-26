import { Router } from "express";
import { z } from "zod";
import { AppError } from "../lib/errors";
import { parseBody, isUuid } from "../lib/validation";
import { applyProposal, discardProposal } from "../services/proposal-service";

export const proposalsRouter = Router();

const applySchema = z.object({ baseRevision: z.number().int().min(0) }).strict();

function requireProposalId(raw: string | undefined): string {
  if (!isUuid(raw)) {
    throw new AppError("NOT_FOUND", "Proposal not found.");
  }
  return raw;
}

proposalsRouter.post("/:proposalId/apply", async (req, res) => {
  const proposalId = requireProposalId(req.params.proposalId);
  if (!req.authUser) throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
  const body = parseBody(applySchema, req.body ?? {});
  const result = await applyProposal(req.authUser.id, proposalId, body.baseRevision);
  res.status(200).json(result);
});

proposalsRouter.post("/:proposalId/discard", async (req, res) => {
  const proposalId = requireProposalId(req.params.proposalId);
  if (!req.authUser) throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
  const result = await discardProposal(req.authUser.id, proposalId);
  res.status(200).json(result);
});
