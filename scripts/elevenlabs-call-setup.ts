/**
 * One-time setup for place_call: lets the ElevenLabs agent assigned to the Photon number accept
 * per-call `first_message` and system `prompt` overrides. Without this, ElevenLabs rejects the
 * overrides that place_call sends. Only those two flags are turned on; everything else is kept.
 *
 *   npx tsx scripts/elevenlabs-call-setup.ts          # show current state
 *   npx tsx scripts/elevenlabs-call-setup.ts --apply  # enable the two overrides
 *
 * Never prints secrets.
 */
import { loadEnv } from "./load-env";

loadEnv();
const { ELEVENLABS_API, resolveCaller } = await import("../src/lib/calls/place-call");
const key = process.env.ELEVENLABS_API_KEY?.trim();
if (!key) {
  console.log("unconfigured/blocked: ELEVENLABS_API_KEY not set");
  process.exit(1);
}
const caller = await resolveCaller(key, { env: process.env });
if (!caller.ok) {
  console.log(JSON.stringify(caller.result));
  process.exit(1);
}
const url = `${ELEVENLABS_API}/v1/convai/agents/${caller.agentId}`;
const headers = { "xi-api-key": key, "Content-Type": "application/json" };
type Overrides = { conversation_config_override?: { agent?: { first_message?: boolean; prompt?: { prompt?: boolean } } } } & Record<string, unknown>;
const get = await fetch(url, { headers });
if (!get.ok) {
  console.log(JSON.stringify({ step: "get agent", http_status: get.status }));
  process.exit(1);
}
const overrides = ((await get.json()) as { platform_settings?: { overrides?: Overrides } }).platform_settings?.overrides ?? {};
const agent = overrides.conversation_config_override?.agent ?? {};
const state = { agent_id: caller.agentId, phone_number_id: caller.phoneNumberId, first_message: Boolean(agent.first_message), prompt: Boolean(agent.prompt?.prompt) };
console.log(JSON.stringify(state));
if (!process.argv.includes("--apply") || (state.first_message && state.prompt)) process.exit(0);

const next: Overrides = {
  ...overrides,
  conversation_config_override: {
    ...overrides.conversation_config_override,
    agent: { ...agent, first_message: true, prompt: { ...agent.prompt, prompt: true } },
  },
};
const patch = await fetch(url, { method: "PATCH", headers, body: JSON.stringify({ platform_settings: { overrides: next } }) });
console.log(JSON.stringify({ step: "patch agent", http_status: patch.status }));
process.exit(patch.ok ? 0 : 1);
