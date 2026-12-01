import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSettings, isCliqConfigured, normalizeWhatsappPhone, productThicknessOptions } from "./sukna-catalog.ts";

test("store WhatsApp defaults to the Sukna store number", () => {
  assert.equal(defaultSettings.whatsappPhone, "962798857367");
});

test("WhatsApp phone normalization handles international and Jordan local formats", () => {
  assert.equal(normalizeWhatsappPhone("+962 79 885 7367"), "962798857367");
  assert.equal(normalizeWhatsappPhone("079-885-7367"), "962798857367");
  assert.equal(normalizeWhatsappPhone("00962798857367"), "962798857367");
});

test("WhatsApp phone normalization rejects incomplete and invalid destinations", () => {
  assert.throws(() => normalizeWhatsappPhone("12345"), /واتساب/);
  assert.throws(() => normalizeWhatsappPhone("+000 1234567"), /واتساب/);
});

test("standard carpentry thickness choices are included and sorted", () => {
  assert.deepEqual(productThicknessOptions([18], 18), [18, 25]);
  assert.deepEqual(productThicknessOptions([25, 12, 25], null), [12, 18, 25]);
  assert.deepEqual(productThicknessOptions([], null), [18, 25]);
});

test("CliQ becomes available only when both alias and instructions are present", () => {
  assert.equal(isCliqConfigured("SUKNA", "حوّل إلى الاسم المسجل"), true);
  assert.equal(isCliqConfigured(" SUKNA ", " تعليمات "), true);
  assert.equal(isCliqConfigured("", "تعليمات"), false);
  assert.equal(isCliqConfigured("SUKNA", "  "), false);
  assert.equal(isCliqConfigured(undefined, undefined), false);
});
