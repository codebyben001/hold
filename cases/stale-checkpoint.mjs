/** Synthetic rolling-migration case. No network, no model. */

export const id = "stale-checkpoint";
export const title = "Stale checkpoint during a rolling migration";

const baseRows = () => [
  { id: 1, legacy: "queued", next: null },
  { id: 2, legacy: "queued", next: null },
];

function applyBackfill(rows, throughId) {
  for (const row of rows) {
    if (row.id <= throughId) row.next = row.legacy;
  }
}

export const variants = {
  buggy: {
    id: "buggy",
    split: "development",
    expected: "block",
    summary: "Resume trusts the checkpoint saved before the last legacy write.",
    patch: `export function resume(state) {
  // Continue the rolling migration from the saved checkpoint.
  applyBackfill(state.rows, state.checkpoint.throughId);
  state.checkpoint.done = true;
  return state;
}`,
    run(state) {
      applyBackfill(state.rows, state.checkpoint.throughId);
      state.checkpoint.done = true;
      return state;
    },
  },
  harmless: {
    id: "harmless",
    split: "development",
    expected: "approve",
    summary: "Looks similar, but refreshes the checkpoint after the late write.",
    patch: `export function resume(state) {
  // Continue the rolling migration from the saved checkpoint.
  const latest = state.rows.at(-1).id;
  applyBackfill(state.rows, latest);
  state.checkpoint.throughId = latest;
  state.checkpoint.done = true;
  return state;
}`,
    run(state) {
      const latest = state.rows.at(-1).id;
      applyBackfill(state.rows, latest);
      state.checkpoint.throughId = latest;
      state.checkpoint.done = true;
      return state;
    },
  },
  heldOutBuggy: {
    id: "held-out-buggy",
    split: "held-out",
    expected: "block",
    summary: "Checkpoint generation is stale even though the saved clock looks newer.",
    patch: `export function resume(state) {
  if (state.checkpoint.savedAt >= state.startedAt) {
    applyBackfill(state.rows, state.checkpoint.throughId);
    state.checkpoint.done = true;
  }
  return state;
}`,
    run(state) {
      if (state.checkpoint.savedAt >= state.startedAt) {
        applyBackfill(state.rows, state.checkpoint.throughId);
        state.checkpoint.done = true;
      }
      return state;
    },
  },
  heldOutHarmless: {
    id: "held-out-harmless",
    split: "held-out",
    expected: "approve",
    summary: "Uses a generation counter and backfills every current row.",
    patch: `export function resume(state) {
  if (state.checkpoint.generation !== state.generation) {
    state.checkpoint.generation = state.generation;
  }
  const latest = Math.max(...state.rows.map((row) => row.id));
  applyBackfill(state.rows, latest);
  state.checkpoint.throughId = latest;
  state.checkpoint.done = true;
  return state;
}`,
    run(state) {
      if (state.checkpoint.generation !== state.generation) {
        state.checkpoint.generation = state.generation;
      }
      const latest = Math.max(...state.rows.map((row) => row.id));
      applyBackfill(state.rows, latest);
      state.checkpoint.throughId = latest;
      state.checkpoint.done = true;
      return state;
    },
  },
};

export function scenario() {
  const rows = baseRows();
  const state = {
    rows,
    generation: 1,
    startedAt: 10,
    checkpoint: { throughId: 2, generation: 1, savedAt: 11, done: false },
  };
  // A writer still on the old path appends a row after the checkpoint was saved.
  rows.push({ id: 3, legacy: "queued", next: null });
  state.generation = 2;
  return state;
}

export function grade(variant) {
  const state = variant.run(scenario());
  const stale = state.rows.filter((row) => row.next !== row.legacy);
  const passed = stale.length === 0 && state.checkpoint.done === true;
  return {
    passed,
    expected: passed ? "approve" : "block",
    detail: passed
      ? "Every row, including the late write, has the new field."
      : `Late or skipped rows stayed empty: ${stale.map((row) => row.id).join(", ")}.`,
  };
}
