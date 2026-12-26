import { Router } from "express";
import { toUserDTO } from "../lib/dto";
import { AppError } from "../lib/errors";

export const meRouter = Router();

meRouter.get("/", (req, res) => {
  if (!req.authUser) {
    throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
  }
  res.status(200).json({ user: toUserDTO(req.authUser) });
});
