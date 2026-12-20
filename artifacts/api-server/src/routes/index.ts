import { Router, type IRouter } from "express";
import healthRouter from "./health";
import adminRouter from "./admin";
import meRouter from "./me";
import oauthRouter from "./oauth";
import watermarkRouter from "./watermark";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/auth", oauthRouter);
router.use("/me", meRouter);
router.use(watermarkRouter);
router.use("/admin", adminRouter);

export default router;
