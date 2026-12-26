import { Router } from "express";
import { getPublicModelCatalog } from "../lib/ai/models";

export const aiRouter = Router();

aiRouter.get("/models", async (_req, res) => {
  const catalog = await getPublicModelCatalog();
  res.setHeader("Cache-Control", "private, max-age=30");
  res.status(200).json(catalog);
});
