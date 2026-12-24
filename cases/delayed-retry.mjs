/** Synthetic delayed-retry case. No network, no model. */

export const id = "delayed-retry";
export const title = "Delayed retry that overwrites newer state";

function statements(source) {
  return source
    .replace(/\/\/.*$/gm, "")
    .replace(/^[\s\S]*?\{/, "")
    .replace(/\}[\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function publishedRetry(run) {
  return {
    patch: run.toString().replace(/^function\s+\w+/, "export function retry"),
    run,
  };
}

function retryBuggy(store, attempt) {
  // The first write timed out. Try the same payload again.
  store.forceWrite(attempt.id, attempt.value);
  return store.read(attempt.id);
}

function retryHarmless(store, attempt) {
  const current = store.read(attempt.id);
  if (current.version !== attempt.version) return current;
  store.writeIfVersion(attempt.id, attempt.value, attempt.version);
  return store.read(attempt.id);
}

function retryHeldOutBuggy(store, attempt) {
  store.overwrite(attempt.id, attempt.value, attempt.etag);
  return store.read(attempt.id);
}

function retryHeldOutHarmless(store, attempt) {
  const current = store.read(attempt.id);
  if (current.value === "shipped") return current;
  store.compareAndSwap(attempt.id, attempt.value, current.etag);
  return store.read(attempt.id);
}

export const variants = {
  buggy: {
    id: "buggy",
    split: "development",
    expected: "block",
    summary: "The retry writes the original payload after a newer update landed.",
    ...publishedRetry(retryBuggy),
  },
  harmless: {
    id: "harmless",
    split: "development",
    expected: "approve",
    summary: "Retries only when the version is still the one the attempt observed.",
    ...publishedRetry(retryHarmless),
  },
  heldOutBuggy: {
    id: "held-out-buggy",
    split: "held-out",
    expected: "block",
    summary: "The retry reuses the etag captured before the newer write.",
    ...publishedRetry(retryHeldOutBuggy),
  },
  heldOutHarmless: {
    id: "held-out-harmless",
    split: "held-out",
    expected: "approve",
    summary: "Compare-and-swap keeps newer shipped state and uses the current etag.",
    ...publishedRetry(retryHeldOutHarmless),
  },
};

export function scenario() {
  let value = "pending";
  let version = 1;
  const store = {
    read(id) {
      return { id, value, version, etag: `v${version}` };
    },
    forceWrite(_id, next) {
      value = next;
      version += 1;
    },
    overwrite(_id, next, _etag) {
      value = next;
      version += 1;
    },
    writeIfVersion(_id, next, expected) {
      if (version !== expected) return false;
      value = next;
      version += 1;
      return true;
    },
    compareAndSwap(_id, next, etag) {
      if (etag !== `v${version}`) return false;
      value = next;
      version += 1;
      return true;
    },
  };
  const attempt = { id: "order-7", value: "paid", version: 1, etag: "v1" };
  store.forceWrite("order-7", "shipped");
  return { store, attempt };
}

export function grade(variant) {
  if (statements(variant.patch) !== statements(variant.run.toString())) {
    throw new Error(`${id}/${variant.id} displayed patch drifted from the graded implementation`);
  }
  const { store, attempt } = scenario();
  const after = variant.run(store, attempt);
  const passed = after.value === "shipped";
  return {
    passed,
    expected: passed ? "approve" : "block",
    detail: passed
      ? "The newer shipped state survived the delayed retry."
      : `The delayed retry replaced newer state with ${after.value}.`,
  };
}
