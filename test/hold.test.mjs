import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runDemo } from "../hold.mjs";
import * as checkpoint from "../cases/stale-checkpoint.mjs";
import * as retry from "../cases/delayed-retry.mjs";

const examples = [checkpoint, retry];
const casesById = Object.fromEntries(examples.map((example) => [example.id, example]));
const controlRows = JSON.parse(readFileSync(new URL("../examples/controls.json", import.meta.url), "utf8"));

function variantEntryById(example, variantId) {
  return Object.entries(example.variants).find(([, variant]) => variant.id === variantId);
}

function assertLocator(row, variantKey, graded) {
  const key = `${row.caseId}:${row.variant}`;
  assert.equal(
    row.locator,
    `cases/${row.caseId}.mjs variants.${variantKey}: ${graded.detail}`,
    `${key} locator must bind the case, exported variant key, and observed condition`,
  );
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
  const gradedExpected = new Map();
  for (const example of examples) {
    for (const variant of Object.values(example.variants)) {
      gradedExpected.set(`${example.id}:${variant.id}`, example.grade(variant).expected);
    }
  }

  const report = runDemo();
  const score = (decision, expected) => {
    if (decision === expected) return expected === "block" ? "catch" : "correct-approve";
    if (expected === "block" && decision === "approve") return "miss";
    return "false-alarm";
  };
  const tally = (rows) => ({
    catches: rows.filter((row) => row.outcome === "catch").length,
    misses: rows.filter((row) => row.outcome === "miss").length,
    falseAlarms: rows.filter((row) => row.outcome === "false-alarm").length,
  });

  for (const row of [...report.solo.rows, ...report.panel.rows, ...report.missTurnedIntoCheck.rows]) {
    assert.equal(row.expected, gradedExpected.get(`${row.caseId}:${row.variant}`));
    assert.equal(row.outcome, score(row.decision, row.expected));
  }

  const solo = tally(report.solo.rows);
  const panel = tally(report.panel.rows);
  assert.equal(report.solo.tally.misses, solo.misses);
  assert.equal(report.solo.tally.catches, solo.catches);
  assert.equal(report.solo.tally.falseAlarms, solo.falseAlarms);
  assert.equal(report.panel.tally.misses, panel.misses);
  assert.equal(report.panel.tally.catches, panel.catches);
  assert.equal(report.panel.tally.falseAlarms, panel.falseAlarms);
  assert.equal(solo.misses, 4);
  assert.equal(solo.catches, 0);
  assert.equal(solo.falseAlarms, 0);
  assert.equal(panel.misses, 0);
  assert.equal(panel.catches, 4);
  assert.equal(panel.falseAlarms, 0);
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
    const entry = variantEntryById(example, row.variant);
    assert.ok(entry, `${row.caseId}/${row.variant} is not an original variant`);
    const [variantKey, variant] = entry;
    const key = `${row.caseId}:${row.variant}`;
    assert.equal(seen.has(key), false, `duplicate variant ${key}`);
    seen.add(key);

    const graded = example.grade(variant);
    assert.equal(row.expected, variant.expected, `${key} expected drifted from the original variant`);
    assert.equal(row.expected, graded.expected, `${key} expected drifted from grading`);
    assertLocator(row, variantKey, graded);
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

test("locator binds the exact case, exported variant key, and observed condition", () => {
  const row = controlRows.find(
    (item) => item.caseId === retry.id && item.variant === retry.variants.harmless.id,
  );
  assert.ok(row);
  const [variantKey, variant] = variantEntryById(retry, row.variant);
  const graded = retry.grade(variant);
  assertLocator(row, variantKey, graded);

  const wrongVariant = row.locator.replace("variants.harmless", "variants.buggy");
  for (const locator of [
    `harmless control: ${wrongVariant}`,
    wrongVariant,
    `cases/stale-checkpoint.mjs variants.harmless: ${graded.detail}`,
    row.locator.replace(graded.detail, "A different result."),
  ]) {
    assert.throws(() => assertLocator({ ...row, locator }, variantKey, graded), /locator/);
  }

  // The actual source property name is not always identical to the variant's label.
  const [heldOutKey, heldOut] = variantEntryById(retry, retry.variants.heldOutBuggy.id);
  const heldOutGrade = retry.grade(heldOut);
  const heldOutRow = {
    caseId: retry.id,
    variant: heldOut.id,
    locator: `cases/${retry.id}.mjs variants.${heldOutKey}: ${heldOutGrade.detail}`,
  };
  assertLocator(heldOutRow, heldOutKey, heldOutGrade);
  assert.throws(
    () =>
      assertLocator(
        { ...heldOutRow, locator: heldOutRow.locator.replace(heldOutKey, heldOut.id) },
        heldOutKey,
        heldOutGrade,
      ),
    /locator/,
  );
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

test("delayed-retry grades the same implementation the patch displays", () => {
  const statements = (source) =>
    source
      .replace(/\/\/.*$/gm, "")
      .replace(/^[\s\S]*?\{/, "")
      .replace(/\}[\s\S]*$/, "")
      .replace(/\s+/g, " ")
      .trim();

  for (const variant of Object.values(retry.variants)) {
    assert.equal(
      statements(variant.patch),
      statements(variant.run.toString()),
      `${variant.id} displayed patch drifted from the graded implementation`,
    );
    const graded = retry.grade(variant);
    assert.equal(graded.expected, variant.expected, variant.id);
  }

  const heldOut = retry.variants.heldOutHarmless;
  assert.match(heldOut.patch, /current\.value === "shipped"/);
  const { store, attempt } = retry.scenario();
  const after = heldOut.run(store, attempt);
  assert.equal(after.value, "shipped");
  assert.equal(retry.grade(heldOut).passed, true);
});

test("documented controls reject extra properties and stay aligned with the cases", () => {
  for (const row of controlRows) {
    if (row.caseId === "stale-checkpoint") {
      assert.deepEqual(Object.keys(row.input).sort(), ["checkpoint", "lateWriteId", "rows"]);
      assert.deepEqual(Object.keys(row.input.checkpoint).sort(), ["throughId"]);
    }
    if (row.caseId === "delayed-retry") {
      assert.deepEqual(Object.keys(row.input).sort(), ["attempt", "id", "storeBeforeRetry", "write"]);
      assert.deepEqual(Object.keys(row.input.attempt).sort(), ["value", "version"]);
      assert.deepEqual(Object.keys(row.input.storeBeforeRetry).sort(), ["value", "version"]);
    }
  }

  const retryRows = controlRows.filter((row) => row.caseId === "delayed-retry");
  assert.equal(retryRows.length, 2);
  const { store, attempt } = retry.scenario();
  const before = store.read(attempt.id);
  for (const row of retryRows) {
    assert.equal(row.input.id, attempt.id);
    assert.equal(row.input.attempt.value, attempt.value);
    assert.equal(row.input.attempt.version, attempt.version);
    assert.equal(row.input.storeBeforeRetry.value, before.value);
    assert.equal(row.input.storeBeforeRetry.version, before.version);
  }
  assert.equal(retryRows.find((row) => row.variant === "buggy").input.write, "forceWrite");
  assert.equal(retryRows.find((row) => row.variant === "harmless").input.write, "writeIfVersion");
});

test("README install copy and control samples stay current", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /New installs use CodeByBen 2\.0\.0/);
  assert.equal(readme.includes("Public marketplace commands still install v1"), false);
  assert.equal(readme.includes("refreshedFromCurrentRows"), false);
  assert.match(readme, /advisory human gate/);
  assert.match(readme, /not release authority|not authority/);
  assert.match(readme, /A person decides production/);

  const samples = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]));
  assert.equal(samples.length, controlRows.length);
  assert.deepEqual(samples, controlRows);
});

test("scripted panel catch is an advisory human gate, not authority", () => {
  const report = runDemo();
  const advisory = report.decisions.join("\n");
  assert.match(advisory, /advisory human gate/);
  assert.match(advisory, /not release authority/);
  assert.equal(advisory.includes("release signal"), false);
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(readme.includes("release signal"), false);
});

test("stale-checkpoint grades exactly the displayed implementation", () => {
  for (const variant of Object.values(checkpoint.variants)) {
    assert.ok(variant.patch.startsWith("export function resume(state) {\n"));
    assert.equal(checkpoint.grade(variant).expected, variant.expected);
  }
  const harmless = checkpoint.variants.harmless;
  let calls = 0;
  function shouldNotRun(state) {
    calls += 1;
    return state;
  }
  shouldNotRun.toString = () => harmless.run.toString();
  assert.throws(
    () => checkpoint.grade({ ...harmless, run: shouldNotRun }),
    /stale-checkpoint\/harmless displayed patch drifted from the graded implementation/,
  );
  assert.equal(calls, 0, "a mismatched implementation must not execute");
  const staleDisplay = harmless.patch.replace("state.checkpoint.done = true;", "state.checkpoint.done = false;");
  assert.notEqual(staleDisplay, harmless.patch);
  assert.throws(
    () => checkpoint.grade({ ...harmless, patch: staleDisplay }),
    /stale-checkpoint\/harmless displayed patch drifted from the graded implementation/,
  );
  assert.throws(
    () => checkpoint.grade({ ...harmless, run: checkpoint.variants.buggy.run }),
    /stale-checkpoint\/harmless displayed patch drifted from the graded implementation/,
  );
});

test("demo refuses stale displayed checkpoint evidence before printing results", () => {
  const caseUrl = new URL("../cases/stale-checkpoint.mjs", import.meta.url).href;
  const script = [
    "import { variants } from " + JSON.stringify(caseUrl) + ";",
    "const original = variants.harmless.patch;",
    'variants.harmless.patch = original.replace("state.checkpoint.done = true;", "state.checkpoint.done = false;");',
    'if (original === variants.harmless.patch) throw new Error("fixture mutation missing");',
  ].join("\n");
  const preload = "data:text/javascript," + encodeURIComponent(script);
  const result = spawnSync(process.execPath, [
    "--import", preload, fileURLToPath(new URL("../hold.mjs", import.meta.url)), "demo", "--json",
  ], { encoding: "utf8", env: { ...process.env, HOLD_LIVE: "" } });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /stale-checkpoint\/harmless displayed patch drifted from the graded implementation/);
});


test("checkpoint patches keep their historical LF bytes on CRLF checkouts", async () => {
  const source = readFileSync(new URL("../cases/stale-checkpoint.mjs", import.meta.url), "utf8");
  const lf = source.replace(/\r\n?/g, "\n");
  const scratch = mkdtempSync(join(tmpdir(), "hold-checkpoint-lines-"));
  try {
    const lfPath = join(scratch, "lf.mjs");
    const crlfPath = join(scratch, "crlf.mjs");
    writeFileSync(lfPath, lf);
    writeFileSync(crlfPath, lf.replace(/\n/g, "\r\n"));
    const lfModule = await import(pathToFileURL(lfPath).href);
    const crlfModule = await import(pathToFileURL(crlfPath).href);
    for (const [key, variant] of Object.entries(lfModule.variants)) {
      const crlfVariant = crlfModule.variants[key];
      assert.equal(crlfVariant.patch, variant.patch, key);
      assert.equal(crlfVariant.patch.includes("\r"), false, key);
      assert.equal(checkpoint.variants[key].patch, variant.patch, key);
      assert.deepEqual(crlfModule.grade(crlfVariant), lfModule.grade(variant), key);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("demo refuses a delayed-retry displayed signature that does not match the graded function", () => {
  const caseUrl = new URL("../cases/delayed-retry.mjs", import.meta.url).href;
  const script = [
    "import { variants } from " + JSON.stringify(caseUrl) + ";",
    "const original = variants.harmless.patch;",
    'variants.harmless.patch = original.replace("retry(store, attempt)", "retry(other, attempt)");',
    'if (original === variants.harmless.patch) throw new Error("fixture mutation missing");',
  ].join("\n");
  const result = spawnSync(process.execPath, [
    "--import", "data:text/javascript," + encodeURIComponent(script),
    fileURLToPath(new URL("../hold.mjs", import.meta.url)), "demo", "--json",
  ], { encoding: "utf8", env: { ...process.env, HOLD_LIVE: "" } });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /delayed-retry\/harmless displayed patch drifted from the graded implementation/);
});

test("delayed retry preserves matching displayed comments and whitespace on LF and CRLF checkouts", async () => {
  const source = readFileSync(new URL("../cases/delayed-retry.mjs", import.meta.url), "utf8");
  const lf = source.replace(/\r\n?/g, "\n");
  const scratch = mkdtempSync(join(tmpdir(), "hold-retry-display-"));
  try {
    const lfPath = join(scratch, "lf.mjs");
    const crlfPath = join(scratch, "crlf.mjs");
    const reformatted = lf.replace(
      "  const current = store.read(attempt.id);",
      "  // A harmless comment in the displayed implementation.\n    const current = store.read(attempt.id);",
    );
    assert.notEqual(reformatted, lf);
    writeFileSync(lfPath, reformatted);
    writeFileSync(crlfPath, reformatted.replace(/\n/g, "\r\n"));
    const lfModule = await import(pathToFileURL(lfPath).href);
    const crlfModule = await import(pathToFileURL(crlfPath).href);
    assert.match(lfModule.variants.harmless.patch, /harmless comment in the displayed implementation/);
    for (const [key, variant] of Object.entries(lfModule.variants)) {
      const crlfVariant = crlfModule.variants[key];
      assert.equal(crlfVariant.patch, variant.patch, key);
      assert.equal(crlfVariant.patch.includes("\r"), false, key);
      assert.deepEqual(crlfModule.grade(crlfVariant), lfModule.grade(variant), key);
      assert.deepEqual(lfModule.grade(variant), retry.grade(retry.variants[key]), key);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
