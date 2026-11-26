import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { createUploadTarget } from "../lib/app-storage";
import { logger } from "../lib/logger";

const router: IRouter = Router();

router.get("/healthz", async (_req, res) => {
  try {
    await db.execute(sql`select 1`);
    await createUploadTarget();
    const data = HealthCheckResponse.parse({ status: "ok" });
    res.json(data);
  } catch (error) {
    const code = typeof error === "object" && error !== null && "status" in error
      ? String((error as { status?: unknown }).status ?? "dependency_unavailable")
      : "dependency_unavailable";
    logger.error({ code }, "Health check dependency failed");
    res.status(503).json(HealthCheckResponse.parse({ status: "unavailable" }));
  }
});

export default router;
