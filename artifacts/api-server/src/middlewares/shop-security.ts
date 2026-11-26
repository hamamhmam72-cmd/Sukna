import { createHash } from "node:crypto";
import type { RequestHandler } from "express";
const buckets = new Map<string, { count: number; reset: number }>();
setInterval(() => { const now = Date.now(); for (const [key, value] of buckets) if (value.reset <= now) buckets.delete(key); }, 60000).unref();

export function rateLimit(scope: string, limit: number, windowMs = 60000): RequestHandler {
  return (req, res, next) => {
    const identifier = createHash("sha256").update(req.ip ?? req.socket.remoteAddress ?? "unknown").digest("hex");
    const key = `${scope}:${identifier}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (bucket && bucket.reset > now && bucket.count >= limit) {
      res.set("Retry-After", String(Math.ceil((bucket.reset - now) / 1000)));
      res.status(429).json({ error: "طلبات كثيرة. يرجى الانتظار قليلاً وإعادة المحاولة." }); return;
    }
    if (!bucket || bucket.reset <= now) {
      if (buckets.size >= 20000) { res.status(503).json({ error: "المتجر مشغول. يرجى المحاولة لاحقاً." }); return; }
      buckets.set(key, { count: 1, reset: now + windowMs });
    } else bucket.count += 1;
    next();
  };
}
export const sameOrigin: RequestHandler = (req, res, next) => {
  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  if (isMutation && req.headers["sec-fetch-site"] === "cross-site") {
    res.status(403).json({ error: "مصدر الطلب غير مسموح." });
    return;
  }
  if (isMutation && req.headers.origin) {
    const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
    const expectedHost = forwardedHost || req.get("host");
    try {
      const originHost = new URL(req.headers.origin).host;
      if (!expectedHost || originHost.toLowerCase() !== expectedHost.toLowerCase()) {
        res.status(403).json({ error: "مصدر الطلب غير مسموح." });
        return;
      }
    } catch {
      res.status(403).json({ error: "مصدر الطلب غير مسموح." });
      return;
    }
  }
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
};
