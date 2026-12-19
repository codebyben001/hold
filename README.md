# Hold

## In the release path

This tool has one job on the [release path](https://codebyben.dev/path): Grade the patches with tests. Hold is the last check on the review stage. Before it: CaseQuay compares the review answers. After it: EvalBench holds a candidate that regresses on hidden tests. The samples are scripted. No live model was scored. The combined command is `node catalog/release-path.mjs` in the codebyben.dev repository.

Hold is an offline scripted reviewer sample. It compares one scripted reviewer with that same reviewer plus two independent reviewers. The inputs are synthetic release patches. Tests decide whether each patch should be blocked or approved. It does not score a live model, and it does not rank reviewers in general.

## Why this is a separate tool

CaseQuay compares frozen review answers and does not run patch tests. EvalBench runs hidden tests and does not compare a solo reviewer with a panel. Hold does both on the same patch. The [release path](https://codebyben.dev/path) is where those jobs meet.

## One command

```bash
node hold.mjs demo
```

Expected: the command exits 0. The solo reviewer misses the buggy patches. The panel catches them and approves the harmless lookalikes. A check derived from the delayed-retry miss then catches the held-out retry and leaves the harmless retry controls approved.

```bash
node --test test/*.test.mjs
```

## Cases

Each case has a buggy patch, a harmless lookalike, a held-out buggy variant, and a held-out harmless control.

- `stale-checkpoint`: a rolling migration resumes from a checkpoint saved before the last legacy write.
- `delayed-retry`: a retry writes the original payload after a newer state landed.

## What to do with the result

- Block a patch when the test fails.
- Approve a harmless lookalike only when the test passes and the panel does not raise a false alarm.
- If one reviewer misses a failing patch, keep the failing case as a check and rerun it on held-out variants and harmless controls.

Live or paid review is not part of this demo. `HOLD_LIVE=1` exits without calling a model.

## Limits

The reviewers are scripted. Elapsed time is local and will vary. Cost is measured as zero paid calls. The sample is too small for a general claim about review quality.
