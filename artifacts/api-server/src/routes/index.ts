import { Router, type IRouter } from "express";
import healthRouter    from "./health";
import authRouter      from "./auth";
import adminRouter     from "./admin";
import aiRouter        from "./ai";
import inventoryRouter from "./inventory";
import projectsRouter  from "./projects";
import wavespeedRouter from "./wavespeed";
import geosimRouter    from "./geosim";
import learningRouter  from "./learning";
import downloadRouter  from "./download";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/auth",         authRouter);
router.use("/admin",        adminRouter);
router.use("/ai",           aiRouter);
router.use("/ai/wavespeed", wavespeedRouter);
router.use("/inventory",    inventoryRouter);
router.use("/projects",     projectsRouter);
router.use("/geosim",       geosimRouter);
router.use("/learning",     learningRouter);
router.use("/download",     downloadRouter);

export default router;
