import test from "node:test";
import assert from "node:assert/strict";
import { adminAuthConfigIssue } from "./admin-auth-config.ts";

const validSessionSecret = "test-session-secret-that-is-long-enough";

test("admin auth config reports the missing session signing secret", () => {
  assert.deepEqual(adminAuthConfigIssue("admin@example.com", "a-long-password-value", ""), {
    code: "session_secret_missing",
    message: "إعداد توقيع جلسة الإدارة غير مكتمل. تحقق من SESSION_SECRET في إعدادات المشروع.",
  });
});

test("admin auth config reports missing email and password separately", () => {
  assert.equal(adminAuthConfigIssue(" ", "a-long-password-value", validSessionSecret)?.code, "admin_email_missing");
  assert.equal(adminAuthConfigIssue("admin@example.com", "", validSessionSecret)?.code, "admin_password_missing");
});

test("admin auth config requires at least fourteen password characters", () => {
  const issue = adminAuthConfigIssue("admin@example.com", "too-short", validSessionSecret);
  assert.equal(issue?.code, "admin_password_too_short");
  assert.match(issue?.message ?? "", /14/);
  assert.equal(adminAuthConfigIssue("admin@example.com", "long-enough-password", validSessionSecret), null);
});
