# Hold

For a new task, install one skill from `codebyben001/codebyben.dev` at the [verified site install page](https://codebyben.dev/plugin). Ask [Review](https://codebyben.dev/plugin) to propose a regression test and a harmless control from the change in front of you. Ask [Verify](https://codebyben.dev/plugin) to record any real run. Review proposes the test. Verify records a real run. The skill never starts this repository, uploads your work here, or requires this checkout.

New installs use CodeByBen 2.0.0. Start a fresh session and check that one CodeByBen skill is enabled. If you see an older copy, save your edits before disabling it.

Source stays at [https://github.com/codebyben001/hold](https://github.com/codebyben001/hold). Historical pages stay at [https://codebyben.dev/hold](https://codebyben.dev/hold), [https://codebyben.dev/docs/hold](https://codebyben.dev/docs/hold) and [https://codebyben.dev/agents/hold](https://codebyben.dev/agents/hold).

## Review pairs

The transferable lesson is the input that exposes a bug and the nearby input that should still work. Paste a pair beside your own diff to request an analogous test design. Each pair uses one buggy variant and one harmless control from the original cases. Expected values are copied from those variants. Reference grading still runs against the original variants.

Published samples are invented and scripted. No live model was scored. A proposed control is a design request. Recording that it ran is Verify's job.

The rows live in [`examples/controls.json`](examples/controls.json). Each row is `{caseId, variant, input, expected, reason, locator}`.

### stale-checkpoint

Buggy variant `buggy`. Expected `block`. The grading test blocks this variant because resume trusts the saved checkpoint throughId 2 and leaves the late write at row 3 empty.

```json
{
  "caseId": "stale-checkpoint",
  "variant": "buggy",
  "input": {
    "rows": [
      { "id": 1, "legacy": "queued" },
      { "id": 2, "legacy": "queued" },
      { "id": 3, "legacy": "queued" }
    ],
    "checkpoint": { "throughId": 2 },
    "lateWriteId": 3
  },
  "expected": "block",
  "reason": "The grading test blocks this variant because resume trusts the saved checkpoint throughId 2 and leaves the late write at row 3 empty.",
  "locator": "cases/stale-checkpoint.mjs variants.buggy: Late or skipped rows stayed empty: 3."
}
```

Harmless control `harmless`. Expected `approve`. The grading test approves this nearby control because resume refreshes the checkpoint from the current rows and backfills the late write.

```json
{
  "caseId": "stale-checkpoint",
  "variant": "harmless",
  "input": {
    "rows": [
      { "id": 1, "legacy": "queued" },
      { "id": 2, "legacy": "queued" },
      { "id": 3, "legacy": "queued" }
    ],
    "checkpoint": { "throughId": 2 },
    "lateWriteId": 3
  },
  "expected": "approve",
  "reason": "The grading test approves this nearby control because resume refreshes the checkpoint from the current rows and backfills the late write.",
  "locator": "cases/stale-checkpoint.mjs variants.harmless: Every row, including the late write, has the new field."
}
```

### delayed-retry

Buggy variant `buggy`. Expected `block`. The grading test blocks this variant because the delayed retry force-writes the original payload after newer shipped state landed.

```json
{
  "caseId": "delayed-retry",
  "variant": "buggy",
  "input": {
    "id": "order-7",
    "attempt": { "value": "paid", "version": 1 },
    "storeBeforeRetry": { "value": "shipped", "version": 2 },
    "write": "forceWrite"
  },
  "expected": "block",
  "reason": "The grading test blocks this variant because the delayed retry force-writes the original payload after newer shipped state landed.",
  "locator": "cases/delayed-retry.mjs variants.buggy: The delayed retry replaced newer state with paid."
}
```

Harmless control `harmless`. Expected `approve`. The grading test approves this nearby control because the retry writes only when the observed version is still current, so the newer shipped state survives.

```json
{
  "caseId": "delayed-retry",
  "variant": "harmless",
  "input": {
    "id": "order-7",
    "attempt": { "value": "paid", "version": 1 },
    "storeBeforeRetry": { "value": "shipped", "version": 2 },
    "write": "writeIfVersion"
  },
  "expected": "approve",
  "reason": "The grading test approves this nearby control because the retry writes only when the observed version is still current, so the newer shipped state survives.",
  "locator": "cases/delayed-retry.mjs variants.harmless: The newer shipped state survived the delayed retry."
}
```

## What to do with a pair

- Keep the failing input as the case a proposed test must catch.
- Keep the nearby harmless control as the input that should still work.
- Ask Review to propose that analogous pair for the diff in front of you.
- Ask Verify to record any real run of a proposed test.

The invented migration stays BLOCK because its checkpoint is stale. A person decides production. Passing checks grant no release authority.

## Reproduce the example

These commands reproduce the historical scripted sample in this checkout. Reviewer code stays for that scripted reproduction.

```bash
node hold.mjs demo
```

Expected: the command exits 0. The scripted sample still grades the original variants. The scripted solo reviewer misses 4 patches. The scripted panel catches 4 patches, with no false alarms and zero paid calls. Those panel catch counts are an advisory human gate in this sample. They are not release authority. A person decides production.

```bash
node --test test/hold.test.mjs
```

Each original case still has a buggy patch, a harmless lookalike, a held-out buggy variant, and a held-out harmless control.

- `stale-checkpoint`: a rolling migration resumes from a checkpoint saved before the last legacy write.
- `delayed-retry`: a retry writes the original payload after a newer state landed.

Live or paid review is outside this demo. `HOLD_LIVE=1` exits without calling a model.

## Limits

The historical reviewers are scripted. Elapsed time is local and will vary. Cost is measured as zero paid calls. The sample is too small for a general claim about review quality. The scripted panel catch and release decision in the demo are an advisory human gate, not authority. Skills deliver instructions and bundled static resources. They do not install a CLI, provision a Worker or run a checkout.
