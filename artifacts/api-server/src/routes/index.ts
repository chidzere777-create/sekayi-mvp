import { Router, type IRouter } from "express";
import healthRouter from "./health";
import marketplaceRouter from "./marketplace";
import ridersRouter from "./riders";

const router: IRouter = Router();

router.use(healthRouter);
router.use(marketplaceRouter);
router.use(ridersRouter);

export default router;
