import assert from "node:assert/strict";
import test from "node:test";
import { createPromptDraft } from "../src/app/prompt-draft.ts";

test("hero draft preserves the exact editable request for one matching session", () => {
  const draft = createPromptDraft();
  const request = "  Jain dinner for two under ₹500, by 8 pm  ";
  assert.equal(draft.prepare(request, "a"), true);
  assert.equal(draft.consume("a"), request);
  assert.equal(draft.consume("a"), undefined);
});

test("hero draft rejects a missing session or blank request and ignores duplicate navigation", () => {
  const draft = createPromptDraft();
  assert.equal(draft.prepare("Find dosa", ""), false);
  assert.equal(draft.prepare("  ", "a"), false);
  assert.equal(draft.prepare("Find dosa", "a"), true);
  assert.equal(draft.prepare("Another request", "a"), false);
  assert.equal(draft.consume("a"), "Find dosa");
  assert.equal(draft.prepare("Another request", "a"), true);
  assert.equal(draft.consume("a"), "Another request");
});

test("hero draft is discarded when Genie verifies a different session or a guest", () => {
  for (const session of ["b", undefined]) {
    const draft = createPromptDraft();
    draft.prepare("Find lunch", "a");
    assert.equal(draft.consume(session), undefined);
    assert.equal(draft.consume("a"), undefined);
  }
});

test("hero drafts stay local to their layout and clear on sign-out or expiry", () => {
  const draft = createPromptDraft();
  draft.prepare("Find lunch", "a");
  assert.equal(createPromptDraft().consume("a"), undefined);
  draft.clear();
  assert.equal(draft.consume("a"), undefined);
});
