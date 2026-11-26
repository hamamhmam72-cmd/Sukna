import express, { type Express, type ErrorRequestHandler } from "express";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { ShopError } from "./lib/sukna-service";
import { sameOrigin } from "./middlewares/shop-security";

const app: Express = express();

app.set("trust proxy", 1);
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.disable("x-powered-by");
app.use(sameOrigin);
app.use(cookieParser());
app.use(express.json({ limit: "128kb" }));

app.use("/api", router);
const errors: ErrorRequestHandler = (error, req, res, _next) => {
  if (res.headersSent) return;
  const status = error instanceof ShopError ? error.status : (error?.type === "entity.too.large" ? 413 : error instanceof SyntaxError ? 400 : 500);
  if (status >= 500) req.log.error({ code: error instanceof ShopError ? "SHOP_UNAVAILABLE" : "INTERNAL_ERROR" }, "Request failed");
  res.status(status).json({ error: error instanceof ShopError ? error.message : "تعذر تنفيذ العملية. يرجى المحاولة لاحقاً." });
};
app.use(errors);

export default app;
