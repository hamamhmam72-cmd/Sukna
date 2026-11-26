import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  ADMIN_SESSION_TTL_MS,
  readSessionCookie,
  signSessionCookie,
} from "./admin-session-cookie.ts";

const secret = "test-session-secret-that-is-long-enough-for-signing";

test("admin cookie accepts a valid signed, unexpired session", () => {
  const now = Date.now();
  const sessionId = randomUUID();
  const token = signSessionCookie(sessionId, now + ADMIN_SESSION_TTL_MS, secret);
  assert.equal(readSessionCookie(token, secret, now), sessionId);
});

test("admin cookie rejects tampering, wrong secrets, and expiry", () => {
  const now = Date.now();
  const sessionId = randomUUID();
  const token = signSessionCookie(sessionId, now + ADMIN_SESSION_TTL_MS, secret);
  const [payload, signature] = token.split(".");
  const changedToken = `${payload.slice(0, -1)}${payload.endsWith("a") ? "b" : "a"}.${signature}`;

  assert.equal(readSessionCookie(changedToken, secret, now), null);
  assert.equal(readSessionCookie(token, `${secret}-wrong`, now), null);
  assert.equal(readSessionCookie(token, secret, now + ADMIN_SESSION_TTL_MS + 1), null);
  assert.equal(readSessionCookie(token, "short", now), null);
});

test("admin cookie rejects malformed payloads and excessive session lifetimes", () => {
  const now = Date.now();
  const tooLong = signSessionCookie(randomUUID(), now + ADMIN_SESSION_TTL_MS * 2, secret);
  assert.equal(readSessionCookie(tooLong, secret, now), null);
  assert.equal(readSessionCookie("not-a-session", secret, now), null);
});
