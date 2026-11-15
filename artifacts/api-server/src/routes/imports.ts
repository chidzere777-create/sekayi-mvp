import { Router, type IRouter } from "express";
import { PreviewCatalogueImportBody, PreviewCatalogueImportResponse } from "@workspace/api-zod";
import { CatalogueImportError, previewCatalogueImage, previewCatalogueUrl } from "../lib/catalogueImport";

const router: IRouter = Router();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 12;
const requestsByAddress = new Map<string, { start: number; count: number }>();

const isRateLimited = (key: string, limit: number): boolean => {
  const now = Date.now();
  const current = requestsByAddress.get(key);
  if (current && now - current.start < RATE_WINDOW_MS && current.count >= limit) return true;
  if (!current || now - current.start >= RATE_WINDOW_MS) {
    requestsByAddress.set(key, { start: now, count: 1 });
  } else {
    current.count += 1;
  }
  if (requestsByAddress.size > 1_000) {
    for (const [key, value] of requestsByAddress) {
      if (now - value.start >= RATE_WINDOW_MS) requestsByAddress.delete(key);
    }
    while (requestsByAddress.size > 1_000) {
      const oldest = requestsByAddress.keys().next().value;
      if (oldest === undefined) break;
      requestsByAddress.delete(oldest);
    }
  }
  return false;
};

router.post("/imports/catalogue-preview", async (req, res): Promise<void> => {
  try {
    const address = req.ip || req.socket.remoteAddress || "unknown";
    if (isRateLimited(`links:${address}`, RATE_LIMIT)) {
      res.status(429).json({ error: "Too many catalogue links. Wait a minute and try again." });
      return;
    }
    const input = PreviewCatalogueImportBody.parse(req.body);
    const candidates = await previewCatalogueUrl(input.url);
    if (candidates.length === 0) {
      res.status(422).json({ error: "No product details were found. Try a public product page or paste the details instead." });
      return;
    }
    res.set("Cache-Control", "no-store");
    res.json(PreviewCatalogueImportResponse.parse(candidates));
  } catch (error) {
    if (error instanceof CatalogueImportError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof Error && error.name === "ZodError") {
      const issues = (error as Error & { issues?: { message: string }[] }).issues;
      res.status(400).json({ error: issues?.map((issue) => issue.message).join("; ") || "Enter one valid public catalogue link." });
      return;
    }
    req.log.error({ err: error }, "Unable to preview catalogue import");
    res.status(500).json({ error: "Unable to preview this catalogue link." });
  }
});

router.get("/imports/catalogue-image", async (req, res): Promise<void> => {
  try {
    const address = req.ip || req.socket.remoteAddress || "unknown";
    if (isRateLimited(`images:${address}`, 70)) {
      res.status(429).json({ error: "Too many catalogue images. Wait a minute and try again." });
      return;
    }
    const rawUrl = Array.isArray(req.query.url) ? req.query.url[0] : req.query.url;
    if (typeof rawUrl !== "string" || rawUrl.length > 2048) {
      res.status(400).json({ error: "Provide one valid catalogue image URL." });
      return;
    }
    const image = await previewCatalogueImage(rawUrl);
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    res.type(image.contentType).send(image.bytes);
  } catch (error) {
    if (error instanceof CatalogueImportError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    req.log.error({ err: error }, "Unable to preview catalogue image");
    res.status(500).json({ error: "Unable to preview this catalogue image." });
  }
});

export default router;
