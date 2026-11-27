export type AdminAuthConfigIssue = {
  code: "session_secret_missing" | "admin_email_missing" | "admin_password_missing" | "admin_password_too_short";
  message: string;
};

export function adminAuthConfigIssue(
  email: string,
  password: string,
  sessionSecret: string,
): AdminAuthConfigIssue | null {
  if (Buffer.byteLength(sessionSecret) < 32) {
    return {
      code: "session_secret_missing",
      message: "إعداد توقيع جلسة الإدارة غير مكتمل. تحقق من SESSION_SECRET في إعدادات المشروع.",
    };
  }
  if (!email.trim()) {
    return {
      code: "admin_email_missing",
      message: "بريد الإدارة غير مضبوط. تحقق من ADMIN_EMAIL في إعدادات المشروع.",
    };
  }
  if (!password) {
    return {
      code: "admin_password_missing",
      message: "كلمة مرور الإدارة غير موجودة. أضف ADMIN_PASSWORD في Replit Secrets.",
    };
  }
  if (password.length < 14) {
    return {
      code: "admin_password_too_short",
      message: "كلمة مرور الإدارة المحفوظة قصيرة. حدّث ADMIN_PASSWORD في Replit Secrets لتكون 14 حرفاً على الأقل.",
    };
  }
  return null;
}
