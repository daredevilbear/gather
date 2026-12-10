const stages = {
  maintenance: "maintenance checks",
  maintenance_plan: "maintenance planning",
  maintenance_recovery: "maintenance recovery",
  backup: "backup",
  inspect: "backup inspection",
  restore: "restore",
  heartbeat: "updating controller status",
  read_state: "reading configuration state",
  readiness: "checking service health",
  confirm: "confirming configuration",
  apply_request: "applying queued settings",
  activate_restart: "restarting services",
  activate_state: "recording activation",
  rollback_state: "restoring settings",
  rollback_restart: "restarting recovered services",
};
const categories = ["database", "timeout", "io", "invalid_data", "operation_failed", "unexpected"];

export function controllerSummary(heartbeat, { phase, stage, lastFailure } = {}) {
  return {
    heartbeat: Number.isSafeInteger(heartbeat) ? heartbeat : null,
    phase: ["working", "blocked", "manual_recovery"].includes(phase) ? phase : "idle",
    stage: Object.hasOwn(stages, stage) ? stage : null,
    lastFailure:
      Object.hasOwn(stages, lastFailure?.stage) &&
      categories.includes(lastFailure?.category) &&
      Number.isSafeInteger(lastFailure?.at)
        ? { stage: lastFailure.stage, category: lastFailure.category, at: lastFailure.at }
        : null,
  };
}

export function controllerOnline(controller, now = Date.now()) {
  return Boolean(controller?.heartbeat && now - controller.heartbeat <= 20000 && controller.heartbeat <= now + 5000);
}

export function controllerBlocked(controller) {
  return ["blocked", "manual_recovery"].includes(controller?.phase);
}

export function controllerWarning(controller, now = Date.now()) {
  const online = controllerOnline(controller, now);
  const step = stages[controller?.stage] || "a controller operation";
  if (controller?.phase === "manual_recovery")
    return "Manual maintenance recovery is required. Gather preserved the recovery files. See Troubleshooting.";
  if (controller?.phase === "blocked")
    return online
      ? `The recovery controller is running but blocked at the ${step} step.`
      : `The recovery controller last reported a block at the ${step} step and has no recent heartbeat.`;
  if (controller?.phase === "working" && !online)
    return `The recovery controller last reported work at the ${step} step and has no recent heartbeat.`;
  return online ? null : "The recovery controller is unavailable or out of date.";
}

export function controllerFailure(controller) {
  const failure = controller?.lastFailure;
  if (!failure || !Object.hasOwn(stages, failure.stage)) return null;
  return `Last controller failure during ${stages[failure.stage]} (${failure.category.replaceAll("_", " ")}).`;
}
