import { Router, type IRouter } from "express";
import healthRouter from "./health";
import marketplaceRouter from "./marketplace";
import ridersRouter from "./riders";
import workersRouter from "./workers";
import workersDisputesRouter from "./workersDisputes";
import jobsRouter from "./jobs";
import { createJobsApiGate } from "../lib/jobsApiGate";

const router: IRouter = Router();

router.use(healthRouter);
router.use(marketplaceRouter);
router.use(ridersRouter);
router.use(workersRouter);
router.use(workersDisputesRouter);
router.use(createJobsApiGate());
router.use(jobsRouter);

export default router;
