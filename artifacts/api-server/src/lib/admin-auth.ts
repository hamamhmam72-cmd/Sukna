import { and, eq, gt } from "drizzle-orm";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { db, suknaAdminSessions } from "@workspace/db";
import { ShopError } from "./errors";
import { logger } from "./logger";
import { adminAuthConfigIssue } from "./admin-auth-config";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_MS,
  readSessionCookie,
  signSessionCookie,
} from "./admin-session-cookie";

export type AdminSession = { id: string; email: string };

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET ?? "";
  if (Buffer.byteLength(secret) < 32) {
    throw new ShopError(503, "إعداد توقيع جلسة الإدارة غير مكتمل. تحقق من SESSION_SECRET في إعدادات المشروع.");
  }
  return secret;
}

function safeEqual(left: string, right: string): boolean {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

export function adminCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/api/admin",
    maxAge: ADMIN_SESSION_TTL_MS,
  };
}

export async function authenticateAdmin(email: string, password: string): Promise<{
  cookie: string;
  session: AdminSession;
  expiresAt: Date;
}> {
  const configuredEmail = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const configuredPassword = process.env.ADMIN_PASSWORD ?? "";
  const secret = process.env.SESSION_SECRET ?? "";
  const configIssue = adminAuthConfigIssue(configuredEmail, configuredPassword, secret);
  if (configIssue) {
    logger.error({
      code: configIssue.code,
      adminEmailConfigured: Boolean(configuredEmail),
      adminPasswordConfigured: Boolean(configuredPassword),
      adminPasswordMeetsMinimum: configuredPassword.length >= 14,
    }, "Admin sign-in configuration is incomplete");
    throw new ShopError(503, configIssue.message);
  }

  const submittedEmail = email.trim().toLowerCase();
  const emailMatches = safeEqual(submittedEmail, configuredEmail);
  const passwordMatches = safeEqual(password, configuredPassword);
  if (!emailMatches || !passwordMatches) {
    throw new ShopError(401, "تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.");
  }

  const now = Date.now();
  const expiresAt = new Date(now + ADMIN_SESSION_TTL_MS);
  const session: AdminSession = { id: randomUUID(), email: configuredEmail };
  await db.insert(suknaAdminSessions).values({
    id: session.id,
    email: session.email,
    expiresAt,
  });

  return {
    cookie: signSessionCookie(session.id, expiresAt.getTime(), secret),
    session,
    expiresAt,
  };
}

export async function getAdminSession(req: Request): Promise<AdminSession> {
  const secret = sessionSecret();
  const sessionId = readSessionCookie(req.cookies?.[ADMIN_SESSION_COOKIE], secret);
  if (!sessionId) throw new ShopError(401, "يرجى تسجيل الدخول بحساب الإدارة.");
  const now = new Date();
  const [session] = await db
    .select({ id: suknaAdminSessions.id, email: suknaAdminSessions.email })
    .from(suknaAdminSessions)
    .where(and(eq(suknaAdminSessions.id, sessionId), gt(suknaAdminSessions.expiresAt, now)))
    .limit(1);
  if (!session) throw new ShopError(401, "انتهت الجلسة. يرجى تسجيل الدخول مجدداً.");
  return session;
}

export async function revokeAdminSession(req: Request): Promise<void> {
  const secret = process.env.SESSION_SECRET ?? "";
  if (Buffer.byteLength(secret) < 32) return;
  const sessionId = readSessionCookie(req.cookies?.[ADMIN_SESSION_COOKIE], secret);
  if (!sessionId) return;
  await db.delete(suknaAdminSessions).where(eq(suknaAdminSessions.id, sessionId));
}

export function setAdminSessionCookie(res: Response, value: string): void {
  res.cookie(ADMIN_SESSION_COOKIE, value, adminCookieOptions());
}

export function clearAdminSessionCookie(res: Response): void {
  const { maxAge: _maxAge, ...options } = adminCookieOptions();
  res.clearCookie(ADMIN_SESSION_COOKIE, options);
}

export const requireAdmin: RequestHandler = (req, _res, next) => {
  void getAdminSession(req).then(() => next()).catch(next);
};
