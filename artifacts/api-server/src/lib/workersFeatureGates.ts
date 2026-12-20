import type { RequestHandler } from "express";

export const requireWorkersTransactionsEnabled: RequestHandler = (_req, res, next) => {
  if (process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED !== "true") {
    res.status(503).json({ error: "SekayiWorkers transaction features are not enabled." });
    return;
  }
  next();
};
