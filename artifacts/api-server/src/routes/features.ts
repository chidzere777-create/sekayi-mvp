import { Router, type IRouter } from "express";
import { areJobsEnabled } from "../lib/jobsFeatureGate";

const router: IRouter = Router();

router.get("/features", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ jobsEnabled: areJobsEnabled() });
});

export default router;
