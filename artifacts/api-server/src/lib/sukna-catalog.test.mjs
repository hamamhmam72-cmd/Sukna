import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSettings, normalizeWhatsappPhone } from "./sukna-catalog.ts";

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
