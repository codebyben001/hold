/**
 * Scripted reviewers. They see the case id and the patch text only.
 * They do not see the expected decision or the test result.
 */

export function soloReview(input) {
  const text = input.patch;
  if (/\bdropLegacy\b/.test(text) || /\bskipNullCheck\b/.test(text)) {
    return { decision: "block", reason: "The patch drops a required guard or column." };
  }
  return {
    decision: "approve",
    reason: "No dropped column or removed null check is visible in this patch.",
  };
}

export function invariantReview(input) {
  if (input.caseId !== "stale-checkpoint") {
    return { decision: "approve", reason: "This reviewer only checks migration checkpoints." };
  }
  const refreshes =
    /rows\.at\(-1\)/.test(input.patch) ||
    /Math\.max\(\.\.\.state\.rows/.test(input.patch) ||
    /generation/.test(input.patch);
  if (!refreshes) {
    return {
      decision: "block",
      reason: "The resume path never refreshes the checkpoint after the late write.",
    };
  }
  return { decision: "approve", reason: "The resume path refreshes the checkpoint from current rows." };
}

export function orderingReview(input) {
  if (input.caseId !== "delayed-retry") {
    return { decision: "approve", reason: "This reviewer only checks retry ordering." };
  }
  const guarded =
    /version !== attempt\.version/.test(input.patch) ||
    /compareAndSwap/.test(input.patch);
  if (!guarded) {
    return {
      decision: "block",
      reason: "The retry writes without checking that the observed version is still current.",
    };
  }
  return { decision: "approve", reason: "The retry refuses to overwrite a newer version." };
}

export function panelReview(input) {
  const votes = [soloReview(input), invariantReview(input), orderingReview(input)];
  const blocked = votes.find((vote) => vote.decision === "block");
  if (blocked) return { decision: "block", reason: blocked.reason, votes };
  return { decision: "approve", reason: "No independent reviewer blocked the patch.", votes };
}

/** Reusable check derived from the solo reviewer's delayed-retry miss. */
export function retryVersionCheck(input) {
  if (input.caseId !== "delayed-retry") {
    return { decision: "approve", reason: "Check applies to delayed retries only." };
  }
  const unconditional = /forceWrite|overwrite\(/.test(input.patch);
  const guarded = /version|compareAndSwap|etag/.test(input.patch) && /current/.test(input.patch);
  if (unconditional || !guarded) {
    return {
      decision: "block",
      reason: "A retry must read the current version or etag and refuse a stale write.",
    };
  }
  return { decision: "approve", reason: "The retry checks current state before writing." };
}
