import assert from "node:assert/strict";
import test from "node:test";
import { runDemo } from "../hold.mjs";
import * as checkpoint from "../cases/stale-checkpoint.mjs";
import * as retry from "../cases/delayed-retry.mjs";

test("tests decide the expected release action for every variant", () => {
  for (const example of [checkpoint, retry]) {
    for (const variant of Object.values(example.variants)) {
      const graded = example.grade(variant);
      assert.equal(graded.expected, variant.expected, `${example.id}/${variant.id}`);
    }
  }
});

test("solo reviewer misses bugs that the panel catches, without false alarms", () => {
  const report = runDemo();
  assert.equal(report.solo.tally.misses, 4);
  assert.equal(report.solo.tally.catches, 0);
  assert.equal(report.solo.tally.falseAlarms, 0);
  assert.equal(report.panel.tally.misses, 0);
  assert.equal(report.panel.tally.catches, 4);
  assert.equal(report.panel.tally.falseAlarms, 0);
  assert.equal(report.paidCalls, 0);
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
