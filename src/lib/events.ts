import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Db } from "./db";
import { runTriggers } from "./automations";

/**
 * Automation depth for the code currently running. An automation's actions run
 * at depth + 1, so an automation that tags a contact, which triggers another
 * automation, and so on, stops after MAX_DEPTH hops instead of looping forever.
 */
const depthStore = new AsyncLocalStorage<number>();
export const MAX_DEPTH = 3;
export const currentDepth = () => depthStore.getStore() ?? 0;
export const withDepth = <T,>(depth: number, fn: () => Promise<T>) => depthStore.run(depth, fn);

/** Append to the activity log, then fire any automations listening for this event. */
export async function logEvent(db: Db, contactId: number | null, type: string, payload: Record<string, unknown> = {}) {
  await db.query("insert into events (contact_id, type, payload) values ($1,$2,$3)", [contactId, type, JSON.stringify(payload)]);
  if (contactId !== null && currentDepth() < MAX_DEPTH) {
    try {
      await runTriggers(db, contactId, type, payload);
    } catch (e) {
      // An automation problem must never break the action that logged the event.
      console.error("[automations]", e);
    }
  }
}
