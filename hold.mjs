#!/usr/bin/env node
import { performance } from "node:perf_hooks";
import * as checkpoint from "./cases/stale-checkpoint.mjs";
import * as retry from "./cases/delayed-retry.mjs";
import {
  invariantReview,
  orderingReview,
  panelReview,
  retryVersionCheck,
  soloReview,
} from "./reviewers.mjs";

const cases = [checkpoint, retry];

function inputsFor(example, variant) {
  return { caseId: example.id, patch: variant.patch, summary: variant.summary };
}

function score(decision, expected) {
  if (decision === expected) return expected === "block" ? "catch" : "correct-approve";
  if (expected === "block" && decision === "approve") return "miss";
  return "false-alarm";
}

function reviewAll(reviewer) {
  const rows = [];
  for (const example of cases) {
    for (const variant of Object.values(example.variants)) {
      const graded = example.grade(variant);
      if (graded.expected !== variant.expected) {
        throw new Error(`${example.id}/${variant.id} test expectation drifted`);
      }
      const verdict = reviewer(inputsFor(example, variant));
      rows.push({
        caseId: example.id,
        variant: variant.id,
        split: variant.split,
        expected: graded.expected,
        decision: verdict.decision,
        outcome: score(verdict.decision, graded.expected),
        test: graded.detail,
        reason: verdict.reason,
      });
    }
  }
  return rows;
}

function tally(rows) {
  const count = (outcome) => rows.filter((row) => row.outcome === outcome).length;
  return {
    catches: count("catch"),
    misses: count("miss"),
    falseAlarms: count("false-alarm"),
    correctApprovals: count("correct-approve"),
    measured: rows.length,
  };
}

export function runDemo() {
  const started = performance.now();
  const solo = reviewAll(soloReview);
  const panel = reviewAll(panelReview);
  const migrationMiss = solo.find(
    (row) => row.caseId === "stale-checkpoint" && row.variant === "buggy" && row.outcome === "miss",
  );
  const retryMiss = solo.find(
    (row) => row.caseId === "delayed-retry" && row.variant === "buggy" && row.outcome === "miss",
  );
  if (!retryMiss) throw new Error("Expected the solo reviewer to miss the delayed retry.");

  const checkRows = [];
  for (const variant of Object.values(retry.variants)) {
    const graded = retry.grade(variant);
    const verdict = retryVersionCheck(inputsFor(retry, variant));
    checkRows.push({
      caseId: retry.id,
      variant: variant.id,
      split: variant.split,
      expected: graded.expected,
      decision: verdict.decision,
      outcome: score(verdict.decision, graded.expected),
      reason: verdict.reason,
    });
  }

  const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
  const report = {
    sample: "scripted synthetic examples, not a general reviewer score",
    liveModel: false,
    paidCalls: 0,
    cost: {
      measuredUsd: 0,
      estimatedUsd: 0,
      note: "Offline scripted reviewers. No model or paid API was called.",
    },
    elapsedMs,
    validationEffort: {
      patchesGradedByTests: 8,
      reviewerDecisions: solo.length + panel.length,
      checkDecisions: checkRows.length,
    },
    solo: { rows: solo, tally: tally(solo) },
    panel: { rows: panel, tally: tally(panel) },
    missTurnedIntoCheck: {
      miss: retryMiss,
      unusedMigrationMiss: migrationMiss ?? null,
      check: "retry-version",
      rows: checkRows,
      tally: tally(checkRows),
    },
    decisions: [
      "Block the stale-checkpoint buggy patch and its held-out variant. A late write stays empty.",
      "Approve the harmless checkpoint patches. The tests pass and the checkpoint is refreshed.",
      "Block the delayed-retry buggy patch and its held-out variant. Newer state is overwritten.",
      "Approve the harmless retry patches. The newer shipped state survives.",
      "The scripted panel catch is an advisory human gate in this sample. It is not release authority. A person decides production.",
    ],
  };
  return report;
}

function printReport(report) {
  const lines = [];
  lines.push("Hold · offline release review");
  lines.push(report.sample);
  lines.push(`live model: ${report.liveModel}`);
  lines.push(`paid calls: ${report.paidCalls}`);
  lines.push(`elapsed ms: ${report.elapsedMs}`);
  lines.push(`cost usd: measured ${report.cost.measuredUsd}, estimated ${report.cost.estimatedUsd}`);
  lines.push("");
  lines.push("Solo reviewer");
  lines.push(
    `catches ${report.solo.tally.catches} · misses ${report.solo.tally.misses} · false alarms ${report.solo.tally.falseAlarms}`,
  );
  for (const row of report.solo.rows) {
    lines.push(`${row.caseId} · ${row.variant} · expected ${row.expected} · solo ${row.decision} · ${row.outcome}`);
  }
  lines.push("");
  lines.push("Solo reviewer plus independent reviewers");
  lines.push(
    `catches ${report.panel.tally.catches} · misses ${report.panel.tally.misses} · false alarms ${report.panel.tally.falseAlarms}`,
  );
  for (const row of report.panel.rows) {
    lines.push(`${row.caseId} · ${row.variant} · expected ${row.expected} · panel ${row.decision} · ${row.outcome}`);
  }
  lines.push("");
  lines.push("Reusable check from the delayed-retry miss");
  lines.push(
    `catches ${report.missTurnedIntoCheck.tally.catches} · misses ${report.missTurnedIntoCheck.tally.misses} · false alarms ${report.missTurnedIntoCheck.tally.falseAlarms}`,
  );
  for (const row of report.missTurnedIntoCheck.rows.filter((item) => item.caseId === "delayed-retry")) {
    lines.push(`${row.variant} · check ${row.decision} · ${row.outcome}`);
  }
  lines.push("");
  lines.push("Advisory sample decision");
  for (const decision of report.decisions) lines.push(`- ${decision}`);
  lines.push("");
  lines.push("These counts are one small scripted sample. They do not rank reviewers in general.");
  process.stdout.write(lines.join("\n") + "\n");
}

const command = process.argv[2] ?? "demo";
if (command !== "demo") {
  console.error("Usage: node hold.mjs demo");
  process.exit(2);
}
if (process.env.HOLD_LIVE === "1") {
  console.error("Live review is opt-in and is not implemented in this offline demo.");
  process.exit(2);
}

const report = runDemo();
if (process.argv.includes("--json")) {
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} else {
  printReport(report);
}
