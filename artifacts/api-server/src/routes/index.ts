import { Router, type IRouter } from "express";
import healthRouter from "./health";
import marketplaceRouter from "./marketplace";
import ridersRouter from "./riders";
import workersRouter from "./workers";
import workersDisputesRouter from "./workersDisputes";
import jobsRouter from "./jobs";
import featuresRouter from "./features";

const router: IRouter = Router();

router.use(healthRouter);
router.use(featuresRouter);
router.use(marketplaceRouter);
router.use(ridersRouter);
router.use(workersRouter);
router.use(workersDisputesRouter);
router.use(jobsRouter);

export default router;
