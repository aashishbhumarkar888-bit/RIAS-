export type MissionOutcomeId =
  | "authenticated"
  | "problem_fetched"
  | "cpp17_compiled"
  | "code_injected_or_confirmation_queued"
  | "google_doc_created"
  | "gmail_confirmation_queued_or_sent"
  | "inbox_checked"
  | "stats_pulled"
  | "browser_interacted";

export interface ExecutedToolEvidence {
  tool: string;
  ok: boolean;
  data?: unknown;
}

/**
 * Extracts structured required outcomes for multi-step directives so RIAS
 * cannot terminate early or output fake completion strings.
 */
export function extractRequiredOutcomes(goal: string): MissionOutcomeId[] {
  const g = goal.toLowerCase();
  const outcomes: MissionOutcomeId[] = [];

  const isCodingPlatform =
    /\b(leetcode|gfg|geeksforgeeks|codechef|hackerrank|potd|daily\s+challenge|daily\s+question|problem\s+of\s+the\s+day)\b/i.test(
      g
    );
  const wantsCodingSolveOrSubmit =
    isCodingPlatform &&
    /\b(submit|solve|complete|maintain|streak|potd|daily|challenge|problem)\b/i.test(
      g
    ) &&
    !/\b(stat|stats|profile|rating|rank)\b/i.test(g);

  if (wantsCodingSolveOrSubmit) {
    outcomes.push(
      "authenticated",
      "problem_fetched",
      "cpp17_compiled",
      "code_injected_or_confirmation_queued"
    );
  } else if (isCodingPlatform && /\b(stat|stats|profile|rating|rank)\b/i.test(g)) {
    outcomes.push("stats_pulled");
  }

  if (/\b(create|make|write)\s+(?:a\s+)?(?:new\s+)?google\s+doc\b/i.test(g)) {
    outcomes.push("google_doc_created");
  }

  if (/\b(send|compose|draft|reply)\s+(?:an?\s+)?(?:gmail|email|mail)\b/i.test(g)) {
    outcomes.push("gmail_confirmation_queued_or_sent");
  } else if (
    /\b(check|read|scan|summarize|unread|missed)\b.*\b(gmail|email|mail|inbox)\b/i.test(
      g
    )
  ) {
    outcomes.push("inbox_checked");
  }

  if (
    !wantsCodingSolveOrSubmit &&
    outcomes.length === 0 &&
    /\b(open\s+chrome|navigate|browser|click|type\s+into|website|screen)\b/i.test(g)
  ) {
    outcomes.push("browser_interacted");
  }

  return Array.from(new Set(outcomes));
}

function asObj(val: unknown): Record<string, unknown> {
  return val && typeof val === "object" ? (val as Record<string, unknown>) : {};
}

export interface GoalVerificationResult {
  complete: boolean;
  verified: MissionOutcomeId[];
  missing: MissionOutcomeId[];
  hallucinationBlocked: boolean;
  reason?: string;
}

/**
 * Verifies tool-result evidence against required outcomes before permitting
 * the agent loop to return a final answer.
 */
export function verifyGoalCompletion(params: {
  requiredOutcomes: MissionOutcomeId[];
  traceRecords: ExecutedToolEvidence[];
  replyText: string;
  pendingConfirmationQueued: boolean;
  humanCheckpointTriggered: boolean;
}): GoalVerificationResult {
  const {
    requiredOutcomes,
    traceRecords,
    replyText,
    pendingConfirmationQueued,
    humanCheckpointTriggered,
  } = params;

  const verifiedSet = new Set<MissionOutcomeId>();

  for (const rec of traceRecords) {
    if (!rec.ok) continue;
    const data = asObj(rec.data);

    if (rec.tool === "login_coding_platform" || rec.tool === "ensure_platform_session") {
      if (data.authenticated === true) verifiedSet.add("authenticated");
    }

    if (rec.tool === "fetch_coding_problem" || rec.tool === "fetch_gfg_problem") {
      verifiedSet.add("problem_fetched");
    }

    if (rec.tool === "run_and_verify_solution") {
      if (data.exitCode === 0 || data.passed === true) {
        verifiedSet.add("cpp17_compiled");
      }
    }

    if (
      rec.tool === "request_coding_submit_confirmation" ||
      rec.tool === "request_leetcode_submit_confirmation"
    ) {
      if (
        data.status === "awaiting_user_confirmation" ||
        data.verified === true
      ) {
        verifiedSet.add("code_injected_or_confirmation_queued");
      }
    }

    if (rec.tool === "solve_and_submit_potd") {
      if (data.authenticated === true) verifiedSet.add("authenticated");
      if (data.problemFetched === true) verifiedSet.add("problem_fetched");
      if (data.compiledLocally === true) verifiedSet.add("cpp17_compiled");
      if (data.verified === true) {
        verifiedSet.add("code_injected_or_confirmation_queued");
      }
    }

    if (rec.tool === "create_google_doc" && (data.docUrl || data.ok === true)) {
      verifiedSet.add("google_doc_created");
    }

    if (
      rec.tool === "request_send_gmail_confirmation" &&
      (data.status === "awaiting_user_confirmation" || data.confirmation)
    ) {
      verifiedSet.add("gmail_confirmation_queued_or_sent");
    }

    if (rec.tool === "check_inbox_emails" || rec.tool === "read_gmail") {
      verifiedSet.add("inbox_checked");
    }

    if (rec.tool === "pull_coding_stats") {
      verifiedSet.add("stats_pulled");
    }

    if (
      rec.tool === "open_chrome" ||
      rec.tool === "browser_navigate" ||
      rec.tool === "browser_click" ||
      rec.tool === "browser_type" ||
      rec.tool === "mouse_click" ||
      rec.tool === "computer_use_step" ||
      rec.tool === "browser_visual_step" ||
      rec.tool === "screen_vision_inspect"
    ) {
      verifiedSet.add("browser_interacted");
    }
  }

  // If paused explicitly on a human CAPTCHA checkpoint, don't loop forever
  if (humanCheckpointTriggered) {
    return {
      complete: true,
      verified: Array.from(verifiedSet),
      missing: [],
      hallucinationBlocked: false,
    };
  }

  const missing = requiredOutcomes.filter((o) => !verifiedSet.has(o));

  // Strict Anti-Hallucination Guard: reject replies falsely claiming submission without tool proof
  const claimsSubmitted =
    /\b(submitted|successfully\s+submitted|submission\s+accepted|solution\s+accepted)\b/i.test(
      replyText
    );
  const hasRealSubmitOrConfirmProof =
    verifiedSet.has("code_injected_or_confirmation_queued") ||
    pendingConfirmationQueued;

  if (claimsSubmitted && !hasRealSubmitOrConfirmProof) {
    return {
      complete: false,
      verified: Array.from(verifiedSet),
      missing: missing.length ? missing : ["code_injected_or_confirmation_queued"],
      hallucinationBlocked: true,
      reason:
        "Blocked false claim of submission without verified editor injection or submission tool evidence.",
    };
  }

  // Pending Tier 3 confirmation pauses cleanly only when upstream prerequisites are satisfied
  if (pendingConfirmationQueued && missing.length === 0) {
    return {
      complete: true,
      verified: Array.from(verifiedSet),
      missing: [],
      hallucinationBlocked: false,
    };
  }

  return {
    complete: missing.length === 0,
    verified: Array.from(verifiedSet),
    missing,
    hallucinationBlocked: false,
  };
}
