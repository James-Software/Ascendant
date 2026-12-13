/**
 * Calls the place_call tool once from the command line, using the same code path as the agent.
 *
 *   npx tsx scripts/place-call.ts +19258718300 "casual conversation" "Hey, it's Ascendence. ..."
 *
 * Prints the tool result as JSON. Never retries. Never prints secrets.
 */
import { loadEnv } from "./load-env";

loadEnv();
const { placeCall } = await import("../src/lib/calls/place-call");
const [to_number, purpose, first_message] = process.argv.slice(2);
if (!to_number || !purpose) {
  console.error("usage: tsx scripts/place-call.ts <to_number E.164> <purpose> [first_message]");
  process.exit(2);
}
const result = await placeCall({ to_number, purpose, first_message });
console.log(JSON.stringify(result, null, 2));
process.exit(result.status === "dispatched" ? 0 : 1);
