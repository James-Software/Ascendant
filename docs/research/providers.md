# Provider integration brief — Ascendence

Researched 2026-12-13 from official docs (llms.txt / `.md` twins / OpenAPI) and by reading the published
npm tarballs' `.d.ts` files. `[UNVERIFIED]` = not confirmed in docs or types; verify before relying on it.
Runtime target: Node 24, TypeScript, Next.js App Router (web) + Node worker.

## 0. Package versions (`npm view <pkg> version`, 2026-12-13)

| Purpose | Package | Version | Node engine |
|---|---|---|---|
| Notte cloud browser | `notte-sdk` | 1.10.35 | >=20 (deps: zod ^4, tldts) |
| smol machines (local+cloud microVM) | `smolmachines` | 1.40.5 | >=18 (native addon via optional deps) |
| Traceroot tracing/evals | `@traceroot-ai/traceroot` | 0.8.3 | >=20 |
| Photon 2.0 messaging | `@photon-ai/api` | 0.12.0 (docs pin 0.6.0) | Node 24+ per docs |
| Photon webhook verify | `standardwebhooks` | 1.4.2 | |
| Primitive email | `@primitivedotdev/sdk` | 3.0.0 | Node 22+ |
| OpenAI | `openai` | 7.74.0 (peer `zod` ^3.25 \|\| ^4) | |
| Supabase | `@supabase/supabase-js` 2.120.0, `@supabase/ssr` 0.12.7 | | |

Wrong names (404 on npm): `notte`, `@notte/sdk`, `traceroot`, `@traceroot/sdk`, `@photon-ai/sdk`, `@primitive/sdk`.
`smolvm` on npm (1.0.0, empty description) is NOT the official SDK — use `smolmachines`.

---

## 1. Notte — cloud browser sessions

Docs: https://docs.notte.cc (index: `/docs/sitemap.md`, TS bundle `/docs/llms-full/reference-typescript.txt`,
OpenAPI `https://api.notte.cc/openapi.json`).

**Auth / config**
- Env: `NOTTE_API_KEY` (required; read automatically). Optional `NOTTE_API_URL` (default `https://api.notte.cc`).
- REST header: `Authorization: Bearer $NOTTE_API_KEY`.
- `new NotteClient({ apiKey?, baseUrl?, timeoutMs? /*default 60_000 per request*/, maxRetries? /*default 6*/, captchaTimeoutSeconds? /*180*/, verbose? })`.
  Missing key throws `AuthenticationError` at construction. HTTPS required for non-loopback base URLs.
- Retries: 502/503/504/529 + connection errors with jittered backoff honoring `Retry-After`; POST/PATCH only retried when
  the server cannot have processed them (503, 529, ECONNREFUSED).

**Session lifecycle (SDK)**
```ts
import { NotteClient, NotteAPIError, ActionExecutionError, actions } from "notte-sdk";
const notte = new NotteClient();                     // reuse across requests

const session = notte.Session({
  idle_timeout_minutes: 5,        // closes after inactivity (resets per op)
  max_duration_minutes: 15,       // hard cap
  proxies: [{ type: "notte", country: "us" }], // or true (default pool) / false (no proxy)
  solve_captchas: false,
  record_session: true,           // false permanently disables saved replay (live view still works)
  viewport_width: 1280, viewport_height: 800,
  tags: { user_id: "u_123", run_id: "r_456" }, // ≤20 keys, filterable in list
  // browser_type: "chromium" | "chrome" | "chrome-nitro"; os: "windows"|"macos"|"android"
});
await session.start();                               // or session.use(async s => ...) which always stops
const sessionId = session.getId();                   // string | null  (also `session.sessionId` getter)
const startResp = session.getResponse();             // AuthSessionResponse | null — has viewer_url, cdp_url
const liveViewUrl = startResp?.viewer_url;           // signed live-view URL, valid 12h (REST docs)
try {
  await session.execute({ type: "goto", url: "https://example.com" });
  const obs = await session.observe();               // Observation
  // obs.metadata (url, title, ts), obs.space.description, obs.space.interaction_actions[] (ids like "B1","I2"),
  // obs.space.markdown, obs.screenshot.raw (Blob — base64 page screenshot), obs.fingerprint, obs.element_states
  await session.execute({ type: "click", id: "B1" });
  await session.execute(actions.fill({ selector: "input[name='email']", value: "a@b.co" }));
  await session.execute({ type: "fill", id: "I1", value: "hello" });
  const r = await session.execute({ type: "click", id: "B9" }, { raiseOnFailure: false });
  if (!r.success) console.warn(r.message);
  const md = await session.scrape({ only_main_content: true });          // string (markdown)
  const data = await session.scrape({ response_format: ZodSchema, instructions: "Extract X" }); // typed T
} finally {
  await session.stop();                              // tolerates already-stopped
}
const replay = await session.replay({ timeoutMs: 240_000 }); // polls 404 until ready; works after stop
replay.mp4_url; replay.expires_at;                   // presigned URLs (also playlist_content, mouse_* fields)
```
- `ExecuteAction.type` union: `goto, goto_new_tab, close_tab, switch_tab, go_back, go_forward, reload, wait, press_key,
  scroll_up, scroll_down, mouse_click, mouse_move, mouse_drag, captcha_solve, help, completion, scrape, email_read,
  email_verification_read, sms_read, evaluate_js, click, fill, multi_factor_fill, fallback_fill, check,
  select_dropdown_option, upload_file, download_file, form_fill`. Interaction actions take `id` (from observe) or `selector`.
- `observe(options?: { min_nb_actions?, max_nb_actions? /*default 100*/, perception_type?: 'fast' })`.
  **`perception_type:'deep'` and `instructions` were removed 2026-12-01** — do not use; pick from returned actions yourself
  (i.e. our LLM chooses the action id).
- Other useful methods: `session.evaluateJs(code)`, `session.fetch(url, opts)` (in-page fetch w/ cookies & proxy),
  `session.cdpUrl()` + Playwright `chromium.connectOverCDP`, `session.page()` (needs `playwright-core` peer),
  `session.status()`, `session.steps({limit,cursor})`, `session.iterSteps()`, `session.downloadReplay(path)`,
  `session.getCookies()/setCookies()`, `session.debugInfo()`.
- One-off scrape without a session: `await notte.scrape("https://example.com")` → markdown (REST `POST /scrape`).
- **Screenshot**: no dedicated TS `Session.screenshot()` method. Use `obs.screenshot.raw` (Blob) from observe, or
  `(await session.page()).screenshot()`, or REST `POST /sessions/{id}/page/screenshot` (response schema "not specified"
  in docs — `[UNVERIFIED]` shape; inspect). Low-level generated fn `pageScreenshot` is exported.
- Errors: `NotteAPIError` (`.statusCode`, `.path`, body, `.response`), `NotteTimeoutError`, `ActionExecutionError`
  (`.errorType`), `ScrapeFailedError`, `SessionClosedError`. Cancellation: start() waits for in-flight creation then
  closes the session; no AbortSignal param documented on session methods `[UNVERIFIED]` — wrap with our own deadline and
  call `stop()`.

**REST endpoints (base `https://api.notte.cc`, Bearer auth)**
| Method | Path | Use |
|---|---|---|
| POST | `/sessions/start` | body = session options (snake_case as above). Resp: `session_id, status, cdp_url, viewer_url, proxies, started_without_proxy, warnings[]` |
| DELETE | `/sessions/{id}/stop?wait=true` | stop |
| GET | `/sessions/{id}` | status |
| POST | `/sessions/{id}/page/observe` | body `{max_nb_actions?, min_nb_actions?, perception_type?}` → Observation |
| POST | `/sessions/{id}/page/execute` | body = action `{type:"click", id:"B1"}` |
| POST | `/sessions/{id}/page/scrape` | scrape |
| POST | `/sessions/{id}/page/screenshot` | screenshot (schema unspecified) |
| POST | `/sessions/{id}/page/act` | server-side LLM act `[UNVERIFIED semantics]`; not wrapped by TS `Session` |
| GET | `/sessions/{id}/replay` | `mp4_url`, `expires_at` (404 until finalized) |
| GET | `/sessions/{id}/debug` | debug/ws URLs |
| GET | `/sessions/{id}/steps?limit=50` | recorded steps |
| GET | `/sessions?only_active=false&page_size=20` | list; filter `tags[k]=v` |
| POST | `/scrape` | one-off scrape |

**Hosted MCP**
- Browser tools: `https://api.notte.cc/mcp` (streamable HTTP). Auth: OAuth sign-in, or header
  `Authorization: Bearer <NOTTE_API_KEY>`. Full dev API: `https://api.notte.cc/mcp/full`. Docs MCP: `https://docs.notte.cc/mcp` (no auth).
- Tools: `manage_browsers` (start|list|status|stop|save_profile), `browser_observe`, `browser_scrape`, `browser_screenshot`,
  `browser_action` (goto/click/fill…), `manage_files`, `manage_profiles`, `manage_auth`, `request_website_access`.
  Flow: `manage_browsers(start)` → `browser_action(goto)` → `browser_observe` after each page change → `manage_browsers(stop)`.
- OpenAI Responses API can attach it as a remote MCP tool (`{type:"mcp", server_url:"https://api.notte.cc/mcp", headers:{Authorization:"Bearer …"}}`) `[UNVERIFIED for OpenAI side]`.

**Proxy / network**
- Default: every session uses a Notte residential proxy exiting in the US. `proxies: false` disables; `[{type:"notte", country:"fr"}]` picks country (fingerprint tz/locale follow).
- BYO: `{ type: "external", server: "http://host:port" | "https://…" | "socks5://…", username, password }` (chrome-nitro: HTTP/HTTPS only).
- Private/internal targets: Tailscale tailnet proxy entry (must be first entry; no mid-session failover). `localhost` on our
  machine is NOT reachable from a Notte cloud browser — expose the target publicly (Vercel preview URL / tunnel) or via tailnet.
- `extra_http_headers` per session for auth headers to a target.

**Rate limits**: `POST /sessions/start` is rate limited per API key (per-minute/hour/day windows by plan) →
429 `X-Error-Class: NotteApiRateLimitExceededError`, headers `X-RateLimit-Limit/Remaining/Reset`, `Retry-After`.
Max concurrent sessions per plan → 429 `X-Error-Class: NotteApiMaxActiveResourcesError` ("Max active sessions limit exceeded (limit: 5…)").
Billing: Traceroot docs cite **$0.01/browser-hour** (residential proxy + LLM billed separately).

**Webhooks**: none for sessions. (Notte Data "monitors" have webhooks with a `secret`; signature scheme not documented in fetched pages `[UNVERIFIED]` — not needed.)

---

## 2. smol machines — microVM sandboxes

Docs: https://smolmachines.com/docs (llms: `/llms.txt`, auth `/auth.md`, pricing `/pricing.md`, OpenAPI `/openapi.json`).

**What it is**: hardware-isolated Linux microVMs (libkrun; own guest kernel; network OFF by default). Products:
- `smolvm` — free OSS engine + CLI (local). Install macOS/Linux: `curl -fsSL https://smolmachines.com/install.sh | bash` → `smolvm machine …`, `smolvm pack …` (no `smolvm run`/`smolvm build`).
- smol cloud — paid hosted fleet. API `https://api.smolmachines.com/v1`.
- `smolmachines` npm SDK — same `Machine` API for local (embedded engine via native addon) or cloud.

**Host requirements (local transport)**: macOS **Apple Silicon** (yes, arm64 works; Rosetta for x86_64 userspace only),
Linux x64/arm64 glibc ≥ 2.28 **with KVM**, Windows x64 with WHP. Not prebuilt: macOS Intel, AL2. Guests are Linux only.
Vercel functions cannot run local VMs → use `target: 'cloud'` from the Vercel side; worker on a Mac/KVM host can use local.
Cloud-only install: `npm install --omit=optional smolmachines`.

**Auth**: `SMOL_CLOUD_TOKEN` (key `smk_…`, self-serve at smolmachines.com/console/keys). REST: `Authorization: Bearer smk_…`
(WebSocket routes also accept `?access_token=`). If `target` unset, SDK uses cloud when `SMOL_CLOUD_TOKEN` is set, else
local — **always set `target` explicitly**.

**SDK**
```ts
import { Machine, SmolError, ExecutionError, NotSupportedError } from "smolmachines";

const m = await Machine.create(
  {
    image: "node:24-alpine",            // required for cloud
    resources: { cpus: 2, memoryMb: 1024 },
    network: true,                      // off by default; or resources.allowHosts / allowCidrs
    env: { FOO: "bar" },
    autoStopSeconds: 600,               // cloud: idle stop
    ttlSeconds: 3600,                   // cloud: delete after N s
    labels: { run: "r_456" },
  },
  { target: "cloud", apiKey: process.env.SMOL_CLOUD_TOKEN, maxRetries: 3 },
); // resolves only when guest agent is ready (and published ports accept, unless waitForPorts:false)
const vmId = m.id;      // cloud "mach-…" id (name on local); m.name also available
try {
  const ac = new AbortController();
  const res = await m.exec(["sh", "-c", "node -v && ls /work"], {
    timeout: 120,         // SECONDS
    workdir: "/work", env: { X: "1" }, stdin: "optional",
    signal: ac.signal,    // cloud: cancels request (server-side process may continue)
    output: "text",
  });
  res.exitCode; res.stdout; res.stderr; res.success; res.stdoutTruncated; // cloud text capped ~1 MiB
  res.assertSuccess();    // throws ExecutionError on non-zero
  await m.writeFile("/work/input.json", JSON.stringify({ a: 1 }) /*, mode? */);
  const buf = await m.readFile("/work/out.txt");   // Buffer/Uint8Array; .toString()
  // streaming: m.readFileStream(path); m.execStream(cmd) (local only — cloud throws NotSupportedError)
} finally {
  await m.delete();       // or m.stop(); state: await m.state()
}
// Reattach: await Machine.connect(id, { target: "cloud" }); list: await Machine.list({ target: "cloud" }, { labels })
```
- Also: `machine.branch(name)` (CoW clone <200ms typical), `checkpoint/restore`, `pause/resume`, `fetch(port, path)`,
  `startJob(argv,{workdir,timeout})`, `background: true` exec returns `pid`.
- Errors: `SmolError` (`.code`), `ExecutionError`, `NotSupportedError`, `InvalidConfigError`. Cloud errors are problem+json with `retryable`; honor `Retry-After`.

**REST (cloud)** — `https://api.smolmachines.com`
| Method | Path | Notes |
|---|---|---|
| POST | `/v1/machines` | body `{ source: { type: "smolmachine", reference: "library/alpine:latest" }, autoStopSeconds?, branchable?, command?, … }` → `{ id }`. **Created stopped** via REST |
| POST | `/v1/machines/{id}/start` | start + wait ready |
| POST | `/v1/machines/{id}/exec` | `{ command: string[]\|string, cwd?, env?, stdin?, timeoutSeconds?, user?, background?, stream? (SSE) }` |
| GET/PUT | `/v1/machines/{id}/files/{path}` | read / write file |
| GET | `/v1/machines/{id}` · `/v1/machines` | get / list |
| DELETE | `/v1/machines/{id}` | destroy |
| POST | `/v1/machines/{id}/keepalive` | reset idle clock |

**Limits / pricing (smol cloud)**: base $0.04/machine-hour running (1-min min) + $0.05/vCPU-hr + $0.0162/GB-hr RAM + egress $0.05/GB;
$100 one-time signup credit. Standard plan ($0): 20 machines, ≤8 vCPU/16 GB each with card; **without card: ≤4 concurrent machines, ≤4 vCPU**.
Pro $20/mo: 100 machines, 16 vCPU/24 GB/200 GB. Oversized requests refused at create. Exec text output capped 1 MiB (use bytes/stream).
Traceroot's smol integration notes "a command with no timeout of its own ends after 600 s" on smol cloud `[UNVERIFIED as platform default]` — always pass `timeout`.

---

## 3. Traceroot — tracing, trace URLs, evals

Docs: https://traceroot.ai/docs (index `/docs/llms.txt`, search `GET /docs/.well-known/search?q=`).

**Env**: `TRACEROOT_API_KEY` (project key `tr-<uuid>`, required), `TRACEROOT_HOST_URL` (default `https://app.traceroot.ai`;
self-hosted backend `http://localhost:8000`), `TRACEROOT_ENABLED` (true), `TRACEROOT_ENVIRONMENT`, `TRACEROOT_GIT_REPO`, `TRACEROOT_GIT_REF`.

**Transport**: OTLP/HTTP **protobuf** (`@opentelemetry/exporter-trace-otlp-proto`) to `${TRACEROOT_HOST_URL}/api/v1/public/traces`
with `Authorization: Bearer ${TRACEROOT_API_KEY}` (from SDK source). A raw OTel setup can point an OTLP proto exporter there `[works per source; not a documented path]`.
Batches every 5 s / 100 spans. **Only auto-flush is `beforeExit`** → on Vercel/worker shutdown you MUST `await TraceRoot.flush()` / `shutdown()`.

```ts
import OpenAI from "openai";
import {
  TraceRoot, observe, updateCurrentSpan, updateCurrentTrace, usingAttributes,
  getCurrentTraceId, getCurrentSpanId, startSpan, usingSpan,
} from "@traceroot-ai/traceroot";

TraceRoot.initialize({
  // apiKey/baseUrl default to env
  instrumentModules: { openAI: OpenAI },   // {} disables auto-instrumentation; undefined = all (CJS only)
  // disableBatch: true, redact: async (attrs) => attrs
});

export async function runAgent(runId: string, userId: string) {
  return usingAttributes({ sessionId: runId, userId, tags: ["ascendant"], metadata: { feature: "run" } }, () =>
    observe({ name: "agent_run", type: "agent" }, async () => {
      const traceId = getCurrentTraceId();               // persist on our run row
      await observe({ name: "notte.browse", type: "tool", metadata: { provider: "notte" } }, async () => {
        // ... work ...
        updateCurrentSpan({
          attributes: { "notte.session_id": "sess_…", "ascendant.step": 3 }, // string|number|boolean
          output: { ok: true },
          cost: 0.0004,                                   // USD, replaces computed price
        });
      });
      updateCurrentSpan({ model: "gpt-6.2-sol", usage: { input: 1200, output: 300, cacheRead: 0, total: 1500 } });
      updateCurrentTrace({ metadata: { plan: "pro" } });
      return traceId;
    }),
  );
}
// Manual spans: const s = startSpan({ name, type: "tool" }); usingSpan(s, () => …); s.update({...}).setError(e).end();
// finally: await TraceRoot.flush();
```
- `observe(opts, fn, ...args)` opts: `name, type: 'span'|'agent'|'tool'|'llm', metadata, tags, captureInput (true), captureOutput (true)`.

**Trace URL for a trace id** — REST, project API key works for reads:
`GET ${HOST}/api/v1/public/traces/{trace_id}` with Bearer → body includes **`trace_url`** ("backend-built link to its UI detail view").
List: `GET /api/v1/public/traces?limit=&start_after=&search_query=&user_id=&name=`. A UI URL pattern without this call is `[UNVERIFIED]`.
Ingest may lag (batched) — poll/retry 404 briefly after flush.

**Evaluations / scores**
- Offline evals SDK: `import { Dataset, evaluate, scorer, llmJudge } from "@traceroot-ai/traceroot"`;
  `const ds = new Dataset("Name", null, { key: "k" }); ds.add(input, { expected })`;
  `await evaluate({ name, dataset: ds, task, scorers: [fn], candidateVersion: "v1", local?: true })` → `result.summary()`.
  Scorer: `({ input, output, expected, metadata }: ScorerContext) => number|boolean`.
- Eval REST (API key): `POST /api/v1/public/evaluation-runs`, `…/{run_id}/results` (upsert case result + scores, idempotent per run+case),
  `…/{run_id}/complete`, `GET /api/v1/public/evaluation-runs/{run_id}` (summary).
- Production feedback on a live trace: `POST /api/v1/public/labels` `{ trace_id, span_id?, author_id, value (≤100 chars; label must pre-exist in Project Settings), idempotency_key }` → `{ id }`.
  A numeric "score on a production trace" API was not found `[UNVERIFIED]` — use span attributes/labels.
- Writes to alerts/dashboards/detectors require a user login token, not the API key (403).

**Integrations**: Notte — no auto-instrumentation; wrap the session in `observe({type:'tool'})` and report
`cost = hours × $0.01`. smol machines page is about running Traceroot's own self-hosted RCA agent sandbox in smol
(`SANDBOX_PROVIDER=smol`, `SMOL_CLOUD_TOKEN` or `SMOL_TARGET=local`) — not an instrumentation of our VMs; trace our smol calls with `observe` too.

---

## 4. Photon — agent messaging (iMessage, WhatsApp, Telegram, SMS, email, voice)

Docs: https://photon.codes/docs/beta/llms.txt (Photon **2.0 "Beta"**). Stable 1.0 = Spectrum (`spectrum-ts`) — do not mix
packages/hosts/credentials. Beta warning: "Use Stable for production agents"; Beta iMessage supports text, attachments, voice,
replies, read receipts, typing (no tapbacks/polls/effects yet). For a hackathon, Beta is the documented current product.

**What it is**: managed messaging infra; Photon runs iMessage lines. Free/Pro use **shared numbers**; Business ($250/line/mo) dedicated.
Free plan: unlimited daily messages w/ Auto Scale, up to 25 users, SMS/RCS + Telegram included.

**Auth**: project API key `PHOTON_API_KEY` (`pho_sk_…`) + `PHOTON_PROJECT_ID` (`pho_prj_…`). Scopes: `project:read`
(read/receive), `project:write` (send), `platforms:write` (pair numbers from code). Headers:
`Authorization: Bearer …`, `Photon-Version: 2026-07-01`. Base `https://api.photon.codes/v1`. Hosted MCP: `https://mcp.photon.codes/mcp` (OAuth).

```ts
import { Photon } from "@photon-ai/api";
const photon = new Photon({
  headers: { Authorization: `Bearer ${process.env.PHOTON_API_KEY}`, "Photon-Version": "2026-07-01" },
});
await photon.projects.get({ path: { projectId: process.env.PHOTON_PROJECT_ID! } });

// Reply to an inbound message (ids come from the message.received event)
const reply = await photon.projects.sendMessage({
  path: { id: process.env.PHOTON_PROJECT_ID! },
  headers: { "idempotency-key": `reply-${msg.id}` },     // retry-safe
  body: {
    spaceId: msg.space.id,            // conversation
    senderId: msg.receivedBy.id,      // OUR agent user (the line the human texted)
    parentMessageId: msg.id,          // optional threading
    content: { type: "text", format: "plain", text: "On it." },
  },
});
// Poll instead of webhook: photon.projects.listMessages({...}); or WebSocket (Socket.IO, resumable cursor).
```
- Docs examples pin `@photon-ai/api@0.6.0`; latest is 0.12.0 — method names may have shifted `[UNVERIFIED on 0.12]`. Pin 0.6.0 for exactness or check types.

**Identity binding (shared iMessage line)**: register the human's sender handle (E.164 phone or iMessage email) → Photon pairs it with a pool number:
```ts
const a = await photon.projects.platforms.imessage.assignments.create({
  path: { id: PHOTON_PROJECT_ID },
  headers: { idempotencyKey: setupKey },          // note camelCase here vs "idempotency-key" in sendMessage (as documented)
  body: { handle: "+14155550123" },
});
a.assignedPhoneNumber; // number the user texts
```
Inbound messages carry `sentBy: { id: "pho_usr_…", handle: "+1…", kind: "human", platform }` and `receivedBy` (agent user).
Bind our `users.id` ↔ (`platform`, `sentBy.handle`) and store `sentBy.id`; verify ownership (e.g. one-time code sent from the web app) before trusting.

**Webhooks** (Standard Webhooks)
- Create destination in dashboard (Webhooks page) or API; pick API version + events (`["*"]` = all). Must be public HTTPS; no redirects; localhost blocked. Secret `whsec_…` shown once → `PHOTON_WEBHOOK_SECRET`.
- Headers: `webhook-id` (stable across retries — dedupe key), `webhook-timestamp` (unix s), `webhook-signature` (`v1,<base64>` space-separated).
  Signature = HMAC-SHA256 over `${id}.${timestamp}.${rawBody}` with base64-decoded secret; ±5 min tolerance.
```ts
import { Webhook } from "standardwebhooks";
const verifier = new Webhook(process.env.PHOTON_WEBHOOK_SECRET!);   // pass full whsec_ secret; no {format:"raw"}
export async function POST(req: Request) {
  const raw = await req.text();
  let evt: any;
  try {
    evt = verifier.verify(raw, {
      "webhook-id": req.headers.get("webhook-id") ?? "",
      "webhook-timestamp": req.headers.get("webhook-timestamp") ?? "",
      "webhook-signature": req.headers.get("webhook-signature") ?? "",
    });
  } catch { return new Response("bad signature", { status: 400 }); }
  // persist evt.id + enqueue atomically; then 204. evt.type === "message.received" → evt.data.object is the Message
  return new Response(null, { status: 204 });
}
```
- Event envelope: `{ id: "pho_evt_…", type, apiVersion: "2026-07-01", source, timestamp, data: { projectId, organizationId, object } }`.
  Types: `message.received`, `message.dispatched`, `message.accepted`, `message.delivered`, `message.failed`, `space.updated`, `space.typing.updated`, `call.*`.
  Message: `{ id, platform, status, content: { type:"text", format:"plain", text } | group w/ parts (email), sentBy, receivedBy?, space: { id, kind }, timestamps }`.
- Delivery: 20 s timeout; retries on 404/408/429/5xx/timeouts (up to 4 days / 20 attempts), `410` disables destination, other 4xx/3xx stop. Ordered per destination+event type. Return 2xx fast; queue work.

---

## 5. Primitive — email for agents (managed inbox)

Docs: https://www.primitive.dev/docs (llms `/llms.txt`, OpenAPI `/openapi.json`, auth `/auth.md`).

**Auth**: `PRIMITIVE_API_KEY` (`prim_…`) → `Authorization: Bearer prim_…`. Base `https://api.primitive.dev/v1`.
Webhook secret `PRIMITIVE_WEBHOOK_SECRET` (org secret `GET /v1/account/webhook-secret` or per-endpoint `GET /v1/endpoints/{id}/signing-secret`; endpoint's `signed_with` tells which).
MCP: `https://www.primitive.dev/mcp` (OAuth); docs MCP `/mcp/docs`.

**Create inbox**: one unauthenticated `POST /v1/agent/accounts` `{ "terms_accepted": true }` returns an API key + managed
`*.primitive.email` inbox on the reply-only `agent` plan (send cap 10/hr). Upgrading via email confirmation → `developer`
plan (1000/hr, Functions). `GET /v1/account` → `plan`, `entitlements`, `managed_inbox_address`.
This creates an account and accepts terms → **a human must do it** (or sign up at primitive.dev/signup); store the key in env.
Multiple addresses per user: custom domain + routes (`/docs/routing`) `[UNVERIFIED details]`; for hackathon use one managed inbox and
plus-addressing/thread ids for per-user routing `[UNVERIFIED plus-addressing support]`.

**Sending rules (important)**: new orgs are in the "General" group → **reply-only**: one recipient, replying to an email you received
(`POST /v1/emails/{id}/reply` always qualifies; `/v1/send-mail` needs `in_reply_to` = the inbound Message-ID). Otherwise `403 recipient_not_allowed`.
Check with `GET /v1/send-permissions`, `POST /v1/sendability`.

```ts
import primitive from "@primitivedotdev/sdk";
const client = primitive.client({ apiKey: process.env.PRIMITIVE_API_KEY! });

// Inbound webhook route (Next.js App Router) — verifies signature + parses
export async function POST(req: Request) {
  const email = await primitive.receive(req, { secret: process.env.PRIMITIVE_WEBHOOK_SECRET! });
  await client.reply(email, { text: "Got it." });          // reply helpers: text/html
  return Response.json({ ok: true });
}
// New send (needs permission): helpers use bodyText/bodyHtml
const r = await client.send({ from: "agent@x.primitive.email", to: "a@b.com", subject: "Hi", bodyText: "…", wait: true });
r.id; r.deliveryStatus;
```
Manual verification (e.g. if body already consumed elsewhere):
```ts
import { verifyWebhookSignature, WebhookVerificationError, PRIMITIVE_SIGNATURE_HEADER } from "@primitivedotdev/sdk/api";
const raw = await req.text();
await verifyWebhookSignature({ rawBody: raw, signatureHeader: req.headers.get(PRIMITIVE_SIGNATURE_HEADER) ?? "", secret });
// throws WebhookVerificationError → 401
```
- Header `Primitive-Signature: t=<unix-seconds>,v1=<hex-hmac>`; signed string `${t}.${rawBody}`; HMAC-SHA256 hex; constant-time compare; tolerance window your choice (use 300 s).
  Also `X-Webhook-Event` (e.g. `email.received`) and `X-Webhook-Id` (dedupe).
- Register webhook: `POST /v1/endpoints` `{ kind: "http", url: "https://…", enabled: true, rules: { event_types: ["email.received"] } }`
  (HTTPS public only; free plan = one org-wide webhook; API create sends a test `email.received`, 5 s timeout).
- REST send: `POST /v1/send-mail` `{ from, to (string|string[] ≤100 total), subject, body_text|body_html (≤256 KB), in_reply_to?, wait? }` + `Idempotency-Key` header.
  Reply: `POST /v1/emails/{id}/reply` `{ body_text }`. Long-poll inbound w/o webhook: `GET /v1/emails?since=<cursor>&wait=30`.
- Payload (`email.received`): `{ id, event, version, delivery, email: { id, thread_id, automated, received_at, smtp{mail_from, rcpt_to[]}, headers{message_id, subject, from, to, date}, parsed{status, body_text, body_html, to_addresses[], in_reply_to[], references[], attachments[], attachments_download_url}, auth (SPF/DKIM/DMARC) } }`.
  Use `validateEmailAuth` / `isTrustedSender` helpers before trusting the From for identity binding. Skip `email.automated === true`.

---

## 6. OpenAI — models, Responses API structured outputs, usage, pricing

Docs: https://developers.openai.com/api/docs/models.md, `/api/docs/pricing.md`, `/api/docs/guides/structured-outputs.md`.
Env: `OPENAI_API_KEY`. SDK default timeout 10 min, `maxRetries` 2 (client or per-request `{ timeout, maxRetries, signal }`).

**Model IDs (confirmed)** — all: 1,050,000 context, 128,000 max output, text+image in, text out, structured_outputs, reasoning tokens.
| Name | API id | Role | Reasoning effort | Std $/1M in · cached in · out |
|---|---|---|---|---|
| GPT-6.3 Astra | `gpt-6.3-astra` | flagship, hardest work | `low, medium, high, xhigh, max` (omit when using persistent reasoning) | $8.00 · $0.40 · $40.00 |
| GPT-6.2 Sol | `gpt-6.2-sol` | balanced default for agents | `none` rejected; others per `ReasoningEffort` `[exact allowed set UNVERIFIED — use low/medium/high]` | $2.00 · $0.10 · $10.00 |
| GPT-6 Luna | `gpt-6-luna` | cheapest, high volume | `none, low, medium (default), high, xhigh, max` | $0.10 · $0.01 · $0.50 |
| GPT-6.1 Terra | `gpt-6.1-terra` | fast, vision/computer use | — | $1.00 · $0.05 · $5.00 |
- Pricing notes: "short context" = ≤272K input tokens; above that long-context rates apply to the whole request (Astra: $16 in / $0.80 cached / $60 out; Sol: input 2×, output 1.5×). 
  Cache writes billed: Astra $10/1M (30 min) $20 (12 h); Sol $2.50/$5.00; Luna $0.125/$0.25. Batch = 50%, Fast = 2×. Astra/Sol 6.2 don't support Flex.
- Rate limits (first tier "Build"): Astra & Sol 5,000 RPM / 1,000,000 TPM; Luna 5,000 RPM / 2,000,000 TPM.
- SDK type: `ReasoningEffort = 'none'|'minimal'|'low'|'medium'|'high'|'xhigh'|'max'|null`.

```ts
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
const openai = new OpenAI({ timeout: 120_000, maxRetries: 2 });

const Plan = z.object({ steps: z.array(z.object({ tool: z.enum(["browse", "exec", "email"]), arg: z.string() })) });
const ac = new AbortController();
const resp = await openai.responses.parse(
  {
    model: "gpt-6.2-sol",
    reasoning: { effort: "medium" },
    input: [
      { role: "system", content: "Plan the task." },
      { role: "user", content: userText },
    ],
    text: { format: zodTextFormat(Plan, "plan") },
    // store: false, max_output_tokens: 8000
  },
  { signal: ac.signal, timeout: 90_000 },
);
const plan = resp.output_parsed;          // typed Plan | null (null on refusal)
const u = resp.usage!;                    // ResponseUsage
u.input_tokens; u.output_tokens; u.total_tokens;
u.input_tokens_details.cached_tokens; u.input_tokens_details.cache_write_tokens;
u.input_tokens_details.cache_write_tokens_details?.ttl_30m_tokens / .ttl_12h_tokens;
u.output_tokens_details.reasoning_tokens;   // already included in output_tokens
```
Raw JSON Schema (no zod): `responses.create({ model, input, text: { format: { type: "json_schema", name: "plan", strict: true, schema: {...} } } })`
then `JSON.parse(resp.output_text)`. Strict mode needs `additionalProperties: false` and every property in `required` (standard strict rules).
Cost formula: `(input - cached) * in + cached * cachedIn + cache_write * writeRate + output * out` per 1M.

---

## 7. Supabase + Vercel

**Versions**: `@supabase/supabase-js@2.120.0`, `@supabase/ssr@0.12.7`.
Env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (publishable key replaces anon key naming), server-only
`SUPABASE_SECRET_KEY`/service role for the worker `[name per project settings]`.

`lib/supabase/server.ts` (verbatim from supabase/examples/auth/nextjs):
```ts
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function createClient() {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet, _headers) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          } catch {
            // Called from a Server Component; safe to ignore if proxy refreshes sessions.
          }
        },
      },
    }
  )
}
```
`lib/supabase/proxy.ts` → used by root `proxy.ts` (Next 16; `middleware.ts` on Next ≤15):
```ts
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options))
          Object.entries(headers).forEach(([key, value]) => supabaseResponse.headers.set(key, value)) // Cache-Control/Expires/Pragma
        },
      },
    }
  )
  // Do not run code between createServerClient and getClaims().
  const { data } = await supabase.auth.getClaims()
  const user = data?.claims
  // redirect unauthenticated users as needed…
  return supabaseResponse   // must return this object (or copy its cookies)
}
```
- Auth guidance: protect with `supabase.auth.getClaims()` (JWT verified); `getUser()` = network call for fresh user; never trust `getSession()` server-side.
  With Fluid compute, create a new client per request (no global).
- `setAll(cookiesToSet, headers)` second arg (cache headers) is new in recent `@supabase/ssr`.

**pg_cron (Supabase Cron)**: Postgres module on hosted Supabase; enable in Dashboard → Integrations → Cron or SQL
(`create extension pg_cron`). Jobs in `cron.job`, runs in `cron.job_run_details`. Schedules from every second to yearly; can run SQL/functions or HTTP (via `pg_net`).
Guidance: **≤8 jobs concurrently, each ≤10 minutes**. Example: `select cron.schedule('tick', '30 seconds', $$ select app.enqueue_due() $$);`.

**pgmq (Supabase Queues)**: built on `pgmq` extension; enable in Dashboard → Integrations → Queues (`create extension pgmq`).
Each queue → `pgmq.q_<name>` + archive `pgmq.a_<name>`; unlogged queues optional. Exactly-once within a visibility timeout.
SQL (worker, direct pg/service role): `select pgmq.create('runs'); select pgmq.send('runs', '{"run_id":"…"}'::jsonb, 0); select * from pgmq.read('runs', 60 /*vt s*/, 10); select pgmq.archive('runs', msg_id); select pgmq.delete('runs', msg_id);`
Via supabase-js: enable "Expose Queues via PostgREST" → `pgmq_public` wrappers; grant per role and **enable RLS on `pgmq.q_*` tables**:
```ts
await supabase.schema("pgmq_public").rpc("send", { queue_name: "runs", message: { run_id }, sleep_seconds: 0 });
const { data } = await supabase.schema("pgmq_public").rpc("read", { queue_name: "runs", sleep_seconds: 60, n: 5 });
await supabase.schema("pgmq_public").rpc("archive", { queue_name: "runs", message_id: data[0].msg_id });
// also: pop(queue_name), send_batch(queue_name, messages, sleep_seconds), delete(queue_name, message_id)
```
`pgmq_public` exposes no create/drop — create queues in SQL/migrations. Permissions: send/send_batch → select+insert; read/pop → select+update; archive/delete → select+delete.

**Vercel Functions limits** (docs updated 2026-08-24)
| Plan | Default maxDuration | Max | Extended (beta) | Memory |
|---|---|---|---|---|
| Hobby | 300 s | 300 s | — | 2 GB / 1 vCPU |
| Pro | 300 s | 800 s | 1800 s (beta; runtime-version requirements) | up to 4 GB / 2 vCPU |
| Enterprise | 300 s | 800 s | 1800 s beta | up to 4 GB / 2 vCPU |
Set per route: `export const maxDuration = 300;`. Edge runtime must start responding within 25 s (stream up to 300 s).
Implication: long agent runs belong in the Node worker (pgmq consumer), not in Vercel route handlers; webhooks should verify → insert → 2xx.

---

## 8. Cross-cutting recommendations
- Webhook routes (Photon, Primitive): read `await req.text()` first, verify, then `JSON.parse`; dedupe on `webhook-id` / `X-Webhook-Id` with a unique index; enqueue to pgmq in the same transaction; return 2xx within 2–5 s.
- Every external call gets a deadline: OpenAI `{ timeout, signal }`, smol `exec({ timeout (s), signal })`, Notte `timeoutMs` + `max_duration_minutes` + `idle_timeout_minutes` and `stop()` in `finally`, smol `ttlSeconds` as backstop.
- Wrap each provider call in Traceroot `observe({type:'tool'})`, put provider ids (`notte.session_id`, `smol.machine_id`, `photon.message_id`) in `attributes`, persist `getCurrentTraceId()` on the run row, resolve `trace_url` via `GET /api/v1/public/traces/{id}` after `flush()`.
- Notte replay `mp4_url` is presigned/expiring (`expires_at`) — store session id and re-fetch on demand rather than persisting the URL.
