import { Router, type IRouter } from "express";
import healthRouter from "./health";
import publicShop from "./sukna-public";
import adminShop from "./sukna-admin";
import storageRouter from "./storage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(publicShop);
router.use(adminShop);
router.use(storageRouter);

export default router;
