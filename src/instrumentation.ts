// Runs once per server start. Starts the background worker that sends queued
// email, advances sequences and resumes waiting automations. Node runtime only.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.EMAIL_WORKER === "false") return;
  // `next build` also loads this file; never touch the database while building.
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startWorker } = await import("./lib/worker");
  startWorker();
}
