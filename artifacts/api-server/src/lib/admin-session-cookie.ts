import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_COOKIE = "sukna_admin_session";
export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

type SessionPayload = { sid: string; exp: number };

export function signSessionCookie(sessionId: string, expiresAtMs: number, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ sid: sessionId, exp: expiresAtMs } satisfies SessionPayload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function readSessionCookie(cookie: string | undefined, secret: string, nowMs = Date.now()): string | null {
  if (!cookie || cookie.length > 2048 || !secret || Buffer.byteLength(secret) < 32) return null;
  const [payloadPart, signaturePart, ...extra] = cookie.split(".");
  if (!payloadPart || !signaturePart || extra.length || signaturePart.length > 100) return null;
  const expected = createHmac("sha256", secret).update(payloadPart).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signaturePart, "base64url");
  } catch {
    return null;
  }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (
      typeof payload.sid !== "string"
      || !/^[0-9a-f-]{36}$/i.test(payload.sid)
      || typeof payload.exp !== "number"
      || !Number.isSafeInteger(payload.exp)
      || payload.exp <= nowMs
      || payload.exp > nowMs + ADMIN_SESSION_TTL_MS + 60_000
    ) return null;
    return payload.sid;
  } catch {
    return null;
  }
}
