import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runDemo } from "../hold.mjs";
import * as checkpoint from "../cases/stale-checkpoint.mjs";
import * as retry from "../cases/delayed-retry.mjs";

const examples = [checkpoint, retry];
const casesById = Object.fromEntries(examples.map((example) => [example.id, example]));
const controlRows = JSON.parse(readFileSync(new URL("../examples/controls.json", import.meta.url), "utf8"));

function variantById(example, variantId) {
  return Object.values(example.variants).find((variant) => variant.id === variantId);
}

test("tests decide the expected release action for every variant", () => {
  for (const example of examples) {
    for (const variant of Object.values(example.variants)) {
      const graded = example.grade(variant);
      assert.equal(graded.expected, variant.expected, `${example.id}/${variant.id}`);
    }
  }
});

test("scripted solo reviewer misses bugs that the scripted panel catches, without false alarms", () => {
  const report = runDemo();
  assert.equal(report.solo.tally.misses, 4);
  assert.equal(report.solo.tally.catches, 0);
  assert.equal(report.solo.tally.falseAlarms, 0);
  assert.equal(report.panel.tally.misses, 0);
  assert.equal(report.panel.tally.catches, 4);
  assert.equal(report.panel.tally.falseAlarms, 0);
  assert.equal(report.paidCalls, 0);
  assert.equal(report.liveModel, false);
});

test("the reusable check catches held-out retries and leaves harmless controls alone", () => {
  const report = runDemo();
  const retryRows = report.missTurnedIntoCheck.rows.filter((row) => row.caseId === "delayed-retry");
  assert.deepEqual(
    retryRows.map((row) => [row.variant, row.outcome]),
    [
      ["buggy", "catch"],
      ["harmless", "correct-approve"],
      ["held-out-buggy", "catch"],
      ["held-out-harmless", "correct-approve"],
    ],
  );
});

test("control examples stay static JSON with the required fields", () => {
  const raw = readFileSync(new URL("../examples/controls.json", import.meta.url), "utf8");
  assert.equal(raw.includes("function"), false);
  assert.equal(/\b(import|export|require)\b/.test(raw), false);
  assert.ok(Array.isArray(controlRows));
  assert.ok(controlRows.length >= 4);
  for (const row of controlRows) {
    assert.deepEqual(Object.keys(row).sort(), [
      "caseId",
      "expected",
      "input",
      "locator",
      "reason",
      "variant",
    ]);
    assert.equal(typeof row.caseId, "string");
    assert.equal(typeof row.variant, "string");
    assert.equal(typeof row.expected, "string");
    assert.equal(typeof row.reason, "string");
    assert.equal(typeof row.locator, "string");
    assert.ok(row.reason.length > 0);
    assert.ok(row.input !== null && typeof row.input === "object");
  }
});

test("control examples match original grading and include a harmless control for each case", () => {
  const seen = new Set();
  const harmlessByCase = new Map(examples.map((example) => [example.id, 0]));

  for (const row of controlRows) {
    const example = casesById[row.caseId];
    assert.ok(example, `unknown case ${row.caseId}`);
    const variant = variantById(example, row.variant);
    assert.ok(variant, `${row.caseId}/${row.variant} is not an original variant`);
    const key = `${row.caseId}:${row.variant}`;
    assert.equal(seen.has(key), false, `duplicate variant ${key}`);
    seen.add(key);

    const graded = example.grade(variant);
    assert.equal(row.expected, variant.expected, `${key} expected drifted from the original variant`);
    assert.equal(row.expected, graded.expected, `${key} expected drifted from grading`);
    assert.ok(row.locator.includes(row.variant), `${key} locator must cite the actual variant`);
    assert.ok(row.locator.includes(graded.detail), `${key} locator must cite the observed condition`);
    assert.ok(row.locator.includes(`cases/${row.caseId}.mjs`), `${key} locator must cite the case source`);
    if (row.expected === "approve") {
      harmlessByCase.set(row.caseId, (harmlessByCase.get(row.caseId) ?? 0) + 1);
    }
  }

  for (const example of examples) {
    assert.ok(
      controlRows.some((row) => row.caseId === example.id && row.expected === "block"),
      `${example.id} lacks a buggy example`,
    );
    assert.ok((harmlessByCase.get(example.id) ?? 0) >= 1, `${example.id} lacks a harmless control`);
  }
});

test("stale-checkpoint controls share the pre-patch input from the case", () => {
  const rows = controlRows.filter((row) => row.caseId === "stale-checkpoint");
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].input, rows[1].input);

  const state = checkpoint.scenario();
  assert.deepEqual(
    rows[0].input.rows,
    state.rows.map((row) => ({ id: row.id, legacy: row.legacy })),
  );
  assert.equal(rows[0].input.checkpoint.throughId, state.checkpoint.throughId);
  assert.equal(rows[0].input.lateWriteId, state.rows.at(-1).id);
  assert.equal(checkpoint.grade(checkpoint.variants.buggy).expected, "block");
  assert.equal(checkpoint.grade(checkpoint.variants.harmless).expected, "approve");
});
