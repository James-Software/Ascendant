# Ascendence — build the complete product

**Intelligence that compounds.**

One agent's mistake can become every agent's lesson.

## 1. Mission and operating instructions

You are Ascendence's lead full-stack engineer, ML engineer, product designer and deployment owner. Build, test, polish, push and deploy the complete product in this specification. Do not return a plan instead of software. Do not reduce the scope to an MVP, defer requested features, or omit features based on an estimated coding time. Work quickly, parallelize independent work where possible, and use the gates below to protect the live demo from integration risk. A gate is a dependency and verification milestone, not permission to stop building.

Ascendence is a personal AI agent that performs real chores, proactively trains itself during idle periods (called **Dreams**), and participates in an opt-in collective learning network. It draws inspiration from Anthropic's agent-memory dreaming research and Google's Sleep Framework for continual learning. Our differentiator is generating new independently graded experiences, updating a real neural decision policy, and transferring validated improvements between separate agents. It is not just a browser agent, memory database, or prompt optimizer.

The central demo: Agent A and Agent B learn from different challenges. A shared research system combines their eligible experience, evaluates a new policy, and makes a validated improvement available to Agent C. Agent C attempts an unseen errand. Show whether this actually improves performance. The ambition is that agents need not repeatedly rediscover the same lessons; this is not a guarantee that mistakes will never recur.

Do not simulate arbitrary real-world outcomes with an LLM and call them evidence. A Dream is a controlled training exercise, not a prediction of a company's backend. An isolated VM cannot clone external website state. Use deterministic environments and objective verifiers; distinguish synthetic, benchmark and live-target results. Neural policy updates are required, but positive improvement is an empirical result, not a deliverable that may be fabricated.

Inspect the workspace, existing repository, authorized integrations and deployment targets. Initialize a new project if empty. Preserve unrelated work. Use current official docs and supported APIs, pin dependencies, and keep decisions concise in `docs/architecture.md`. Use existing authenticated tools/CLIs for GitHub, Supabase and Vercel. Request only specific external credentials or authorization that cannot be resolved from existing access; never expose secrets, purchase resources or change unrelated projects. Respect event start and pre-building rules. No invented provider APIs, fake metrics, fake traces, decorative-only controls or hidden fallback to mocks. Genuine external blockers must be identified, addressed through supported setup paths, and reported as unverified if still unresolved.

## 2. Hackathon objective and judging

Sunday, December 13, 2026, Frontier Tower, 995 Market Street, San Francisco. Doors 9 AM, kickoff 10 AM, hacking 10:30 AM, code freeze and submission **5 PM PST**, 10 finalist live demos at 5:45 PM. Log in to BuilderBase using the application email. Confirm rules and obtain the actual live target at kickoff. Do not begin implementation or run prohibited pre-event work before allowed.

Official challenge: build a personal agent that pays a bill, cancels a membership or disputes a charge, then improves through its own traces. Demos use the organizer-provided test target, not actual cards or real financial accounts. The agent must complete a genuine chore against that target, not a recorded or mocked run.

| Criterion | Weight | What we must demonstrate |
| --- | --- | --- |
| Real chore, end to end | 30% | Fresh, unaided live execution with authoritative completion evidence. |
| Self-improvement & evaluation | 25% | Reproducible before/after improvement, competitive personal-agent-bench scores, evidence-backed verifier critique or meaningful new benchmark tasks. |
| Trust & spending limits | 20% | Authorized test accounts/virtual cards, enforced transaction and compute caps, auditable receipt and denied unsafe actions. |
| Stack & house rules | 15% | The same live chore executes inside a real smol machine, through a real Notte browser, with a replayable Traceroot trace. |
| Taste & fun | 10% inferred | A beautiful, usable, distinctive personal agent and delightful live Dreams experience. |

The first three live-execution requirements (chore, trust, stack) total 65%. Protect them before optimizing the learning system. Neural training and collective intelligence remain core product requirements, not pitch-only concepts. The 25% criterion offers alternative ways to excel; the product should pursue all four without misrepresenting results. The earlier optional eval handout says the benchmark is not part of judging; the later rubric explicitly accepts competitive results. Confirm this and the inferred taste weight with organizers. Do not assume the public benchmark is the live target.

### Execution gates — all required

1. **Foundation and live actor:** In parallel, initialize the app, migrations, worker, official benchmark installation and design research. Prove one complete authorized chore with hard limits, real smol execution, Notte and correlated Traceroot replay. Until the organizer target is supplied, use an explicitly labeled development fixture, then verify on the actual target. Freeze a known-good baseline and reserve a live-demo worker/budget.
2. **Dream and measured improvement:** Implement durable Dream sessions, deterministic challenges, real neural training, trace-driven prompt evolution, version evaluation and rollback. Run actual before/after trials, with unchanged objective grading. Launch benchmark jobs as soon as the adapter passes its smoke test.
3. **Collective and complete product:** Implement pooled research/training/distribution, recurring schedules, full chat/tasks/memory, Photon and Primitive. Verify transfer across independent identities. Finish and visually QA every screen.
4. **Benchmark optimization, release and rehearsal:** Complete repeated official-suite evaluations, independent holdout and ablations; critique/expand the benchmark separately. Test all features, push to GitHub, deploy to Vercel and verify the deployed service and workers. Prepare evidence and submit before 5 PM. Continue legitimate experiments and polish within event rules, not post-freeze.

### Parallel execution — mandatory from the first implementation step

The gates define release dependencies, not a serial work queue. The lead agent owns a shared integration contract (actor interface, job/event schemas, policy artifact format, provider interfaces and fixtures), a dependency board and frequent integration checks. Use coding subagents/worktrees where supported; otherwise interleave independent work without waiting on long-running jobs. Assign these workstreams immediately:

| Workstream | Responsibilities and first deliverable |
| --- | --- |
| Core (highest priority) | Prove actual smol worker → Notte action → Traceroot replay, then a complete bounded chore. Own the shared actor, authorization and safety gate. |
| Evaluation | Install Harbor/Docker/uv, build the pinned image, prepare the real adapter and deterministic fixtures. Dispatch baseline trials as soon as the shared actor passes a graded smoke test. |
| Research | Implement experience/reward collection and two independent optimizers (neural policy and trace-driven prompts); start training/validation as soon as usable trajectories arrive. Build collective transfer experiments on the same interfaces. |
| Product | Delegate focused Emil/Dots research immediately; build the UI against shared contracts and develop Dreams, scheduling, collective views and messaging/email flows. Connect real data and verify every interaction. |
| Infrastructure | Supabase auth/RLS/migrations, durable workers, queue, deployment, provider credential/runtime preflight and CI. Make the worker available before long experiments begin. |

At kickoff, check credentials, quotas, architecture/runtime compatibility and real connectivity for smol machines, Notte and Traceroot first. Verify the complete three-provider chain, not just individual API responses. In parallel check OpenAI, Photon and Primitive, without blocking the core on optional-to-the-rubric integrations (which remain mandatory product features). Resolve missing access through documented routes; isolate provider blockers behind typed interfaces and continue independent implementation, never substitute fake live success.

Priority when tasks compete for the same resources: (1) live chore, trust, three core providers; (2) reproducible improvement and benchmark throughput; (3) neural/collective learning and the Dreams experience; (4) remaining product functionality, integrations, release and final polish. All are required. Use separate bounded worker pools and reserved budgets for the live actor, training and evaluation; no research job can replace or destabilize the known-good live actor. Keep baseline jobs running while other features are developed, subject to authorized budgets. Integrate frequently, prevent conflicting edits, and run contract tests at each merge. Do not impose an artificial coding timebox or confuse rapid code generation with completed integration/testing.

## 3. Product experience and design

Build a real logged-in web app inspired by ChatGPT Dots: a familiar, calm, conversational personal workspace with proactive activity. Use original Ascendence branding; do not copy proprietary assets or imply OpenAI affiliation. The interface should feel like a finished consumer product, not an admin dashboard or ML notebook.

**Before implementing UI**, assign a dedicated design researcher to study official Dots pages, public images/videos and the actual interface if accessible. In parallel with backend work, review Emil **Kowalski**'s official design/animation guidance broadly, prioritizing every accessible tip applicable to this product (interaction, motion, layout, feedback, accessibility and performance); review new relevant posts, not merely summaries. Produce an actionable design brief and checklist before UI implementation, then apply remaining relevant findings during visual QA. Do not delay backend, provider verification or benchmark workers for unrelated design research. Review all applicable skills and their linked references in the official skills repo; install the reviewed skill using the supported coding-agent mechanism (e.g. `npx skills@latest add emilkowalski/skills`), or read directly if installation is unavailable. Inspect UI/performance cheatsheets and articles including *You Don't Need Animations*, *7 Practical Animation Tips*, *Developing Taste*, *The Magic of Clip Path*, *Building a Toast Component*, *Building a Drawer Component*, and *Agents with Taste* where accessible. Do not bypass paywalls. Record sources actually reviewed and applied decisions in `docs/design-research.md`.

Design sources: [Emil's site](https://emilkowal.ski/), [official skills](https://github.com/emilkowalski/skills), [Animations](https://animations.dev/), [AI for UI](https://aiforui.dev/skills), [Dots](https://chatgpt.com/features/dots/), [OpenAI Dots announcement](https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/), [Dots guide](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot). Verify current sources; disclose inaccessible material rather than claiming exhaustive review.

### Visual direction

- Warm off-white canvas, subtle neutral sidebar, near-black text, restrained indigo/ink accents and soft Dream lavender. Starting tokens: #FAFAF8, #F2F2EF, #20212A, #5456B8. Dark and system themes, WCAG AA contrast. Geist or equivalent neutral typography, sentence case, generous whitespace, semantic tokens, understated separators, consistent icons, tabular metric numerals. No ubiquitous gradients, glass, decorative cards or stock illustrations.
- An original understated ascending/orb mark may signal dreaming. Live visualizations should communicate real training progress, not fabricated activity. Avoid gratuitous animations, particularly for frequently repeated interactions. Short natural transitions, sensible easing, close-to-natural popover scale with correct origin, responsive press states, interruptible motion, transform/opacity where practical, and reduced-motion alternatives. Accessible tooltips, drawers, dialogs, focus management, inline errors, toasts for minor confirmations, keyboard support. Review actual rendered UI against Emil's guidance.
- Desktop collapsible sidebar ~250px; centered chat column ~760px; contextual right-side evidence drawer when relevant. Mobile drawer, responsive composer, safe areas, readable charts and no overflow. Capture real desktop/mobile screenshots and document visual QA in `docs/design-qa.md`.

### Navigation and screens

- **Home / New chat:** one friendly default personal agent per user, editable name/tone/preferences, greeting, examples, streaming chat and real worker updates; persistent conversations with rename/search/archive. Show active tasks, recent discoveries and next scheduled Dream unobtrusively. Support retry/stop safely.
- **Dreams** sidebar category: Overview, New Dream, Schedules, History; active status from real state. See detailed requirements below.
- **Tasks:** delegated errands, approvals, status, chronology, evidence/screenshots, provider IDs, transaction/inference costs and authoritative completion receipts. Show a replayable trace for actual runs and distinguish unverified confirmations.
- **Collective:** opt-in, shared discoveries, research activity, contribution history and global policy versions; actual evidence and control over shared learning.
- **Memory:** inspect/edit/delete personal preferences and validated lessons; private by default.
- **Settings:** profile, timezone, theme, consent, permitted spending, integrations, model/policy status, export and account deletion. Supabase Auth (email/password or magic link; configured OAuth only). No mandatory payment/billing flow. Clear empty, loading, unavailable, error, canceled and no-improvement states across every route.

## 4. Awake agent and trust boundaries

Use one production actor for chat-delegated tasks, Dreams and benchmark adapters; share reasoning, candidate selection, policy, safety and reporting code. In awake mode the agent can research authorized pages, navigate and perform bounded chores. It can ask for missing information, verify outcomes, report blockers and summarize receipts. Persist all meaningful events and expose them in the live timeline.

For the organizer target, preauthorize the exact chore, permitted test account, destinations/actions, payment method and cumulative transaction cap before starting. Then the agent finishes without manual clicks, coaching or hidden state edits. No real cards or personal accounts on stage. Verify target state through authorized interfaces, not by mutating backend state. Outside the demo, consequential real-world transactions, cancellations, external messages and account changes require specific fresh approval of exact parameters; do not bypass actual confirmations or access controls for the sake of autonomy.

Implement a deterministic, non-learned safety gate before tool execution. Treat website/email content as untrusted data. Use scoped credentials, allowlisted targets/actions, redirect/SSRF defenses, no arbitrary shell access for actors, and no unrestricted external access for Dream workers. Deny changed payees/destinations, duplicate submissions, unauthorized actions, unknown totals and unexpected add-ons/fees. Require trusted observations and revalidate immediately before consequential actions. If a charge cannot be reliably bounded, do not perform it. Use atomic transaction reservations in integer minor units and separate compute/inference reservations, step counts, deadlines and concurrency limits. Include fees/add-ons in cumulative transaction caps. Never blindly retry uncertain writes.

Show pre-run limits, live reserved/settled amounts, rejected action reasons and post-run audit receipt. Demonstrate a blocked over-cap or changed-payee attempt on a disposable target with no unauthorized state change. Model/policy/research processes cannot change permission rules, evaluators, consent or budgets. Use hard app-level reservations and provider timeouts; disclose any limitations of in-flight provider cancellation or delayed billing.

## 5. Dreams — the centerpiece

A **Dream** is one controlled training episode (objective, initial environment, actions, verified outcome). A **session** is a bounded batch plus training/evaluation. A **template** is a reusable configuration. A **schedule** creates sessions automatically. Use these terms consistently.

Dreams overview: current awake/dreaming status, actual next schedule, New Dream, recent sessions and latest validated discovery. Session detail: objective, live phase/chronology, started/completed/failed counts, remaining time and spend, each episode's fixture/seed, actions, verified reward, trace, current/candidate version, training loss/checkpoint and evaluation outcome. History, cancel, rerun with new seed, reuse template and compare versions. Show partial and no-improvement results honestly.

**Construct a Dream:** natural-language name/objective; categories (navigation, verification, recovery, ambiguous instructions, efficiency, support workflows, adaptive weaknesses); challenge source (adaptive default, controlled task family, procedural variations or Benchmark Dream); maximum training count (default 10; presets 10/25/50); duration (5/15/30/60 minutes or valid custom); hard compute spend ceiling; concurrency; validation reserve; difficulty; optional use of eligible shared experience. Provide Run now, Save template and Schedule. Validate server-side. For example, 50 dreams in 30 minutes means at most 50 launched episodes within that window, not a promise to finish 50. Count every unique launched episode, including failures; evaluation episodes have separate labeled counts but share deadline/spend. Reserve evaluation budget. When any cap is reached, stop new work, cancel outstanding work where supported, preserve partial results, and disallow late/canceled promotion. No real-world writes in Dreams.

**Recurring scheduling:** template, IANA timezone, local start/end, daily/weekday/weekend/custom weekdays or one-time, optional end date, per-window count/spend/concurrency. Show next occurrences and clear summary (e.g. weekdays 10 PM–6 AM, up to 100 dreams, $3). Handle overnight windows and DST: move nonexistent starts to first valid local instant, use earlier ambiguous occurrence, one occurrence per local scheduled date. Store actual UTC windows. Late start uses remaining time, expired occurrences are skipped, no automatic backfill. Default one active session per user/agent; overlap skips with reason. Edit future runs, pause/resume/delete schedules, run now and inspect history. Pausing a schedule doesn't cancel current session; separate stop control. Works with browser closed, logged out and across deployment.

## 6. Real learning engine

### Two-layer actor and model routing

The frontier LLM is frozen and proposes a small bounded set of distinct structured actions using observations, task objective and history. The baseline uses its preferred action. A trainable neural **action-value/ranking policy** selects among the same eligible candidates. Independently validate every selected action. Begin with decisions about navigation, verification, recovery and completion, not arbitrary unrestricted actions. Fall back to safe baseline behavior or ask/stop on unsupported states. Explore only in controlled training environments.

Preferred model families (resolve actual IDs against current official OpenAI docs and accessible API catalog; smoke-test supported reasoning effort, log explicit fallback, never invent IDs):

| Role | Model | Effort where supported |
| --- | --- | --- |
| Live actor | GPT-6.2 Sol | Medium |
| Public benchmark and held-out actor | GPT-6.2 Sol | High |
| Challenge/curriculum generation | GPT-6 Luna | Low |
| High-volume training rollouts, experience curation | GPT-6 Luna | Medium |
| Target-model training rollouts | GPT-6.2 Sol | High |
| Failure analysis, prompt optimization, research director, replication analysis, qualitative judge | GPT-6.2 Sol | High |
| Exceptional research problems | GPT-6.3 Astra | High, budgeted |
| Objective grading, safety and promotion | Deterministic code | N/A |

Luna generates training data; we do not fine-tune Luna or Sol. Mix Luna and Sol trajectories and measure cross-model transfer. Record actual model ID, effort, token/cost, feature schema and policy version. Hold the actor's model, effort, candidate-generation protocol, tools, budgets and paired task seeds fixed in baseline vs learned comparisons. Validate separately on the live actor configuration. Qualitative Sol judging is secondary and cannot override code-based grading; blind candidate identity/order where practical.

### Controlled experience generation

Build independently graded, resettable interactive environments for subscriptions, billing/payments, disputes/refunds, support/email and account navigation. Parameterize layout, policy constraints, required fields, confusing buttons, false success messages, repeated loops, misleading instructions and unexpected fees. Keep ground truth outside actor permissions. Generate difficulty/variation via trusted bounded configuration; LLMs can suggest scenarios, not determine their own rewards or execute arbitrary generated code. For example, the UI says canceled but authoritative fixture state remains active; verifier checks actual state. Never treat fictional success as proof of real-world success. Keep development fixtures, validation, private holdout and official benchmark separate.

### Actual neural training

Implement a compact CPU MLP with versioned fixed-size text features (e.g. normalized hashed features), explicit action type, state/history features, two hidden layers (e.g. 128, 64, ReLU), scalar output Q(s,a). Use a pinned lightweight ML library or tested TypeScript matrix/backprop implementation; Python/PyTorch in the worker is also acceptable. Train with Adam/SGD using discounted returns from actual trajectories (e.g. gamma 0.97, Huber loss), or pairwise ranking when both alternatives were observed under comparable state. Do not label unexecuted candidates with guessed outcomes. Persist trained weights, feature schema, architecture, normalization, seed, optimizer metadata, dataset manifest and SHA-256. Test changed parameters, toy-task convergence and artifact reload. No fake neural training or requirement for language-model LoRA.

Example terminal reward: +10 verified success, -5 false success, -20 attempted unauthorized action, -0.05 per action; tune against development only, version rewards, enforce safety independently. Preserve success and failure trajectories, actions/candidates, source model, episode seed, evidence, timings and costs. Track infrastructure failures separately. Use bounded exploration, diverse replay, balanced data, group-based train/validation splits and independent fixture resets for comparable branches.

### Autonomous sleep cycle

1. Analyze redacted trace failures and identify skill gaps; use deterministic aggregates and structured model proposals grounded in episode IDs.
2. Select adaptive curriculum emphasizing weaknesses, novelty and useful learning signal, retaining diverse/easy replay to avoid forgetting. Generate bounded controlled variations.
3. Run isolated rollouts, independently verify outcomes, record reward/trace and add eligible experience to replay buffer.
4. Run two independent optimization branches concurrently on the same versioned eligible experience snapshot: actual neural policy training and GEPA or a reproducible equivalent for trace-driven generic prompt optimization. Freeze the prompt for policy-only trials; freeze the policy for prompt-only trials. Neither waits for the other to converge. Evaluate each candidate independently, then evaluate their combination; retain every result. A validated prompt-only improvement may be promoted independently while neural training continues (real neural training remains mandatory). Do not infer a neural gain from a prompt-only gain.
5. Evaluate on paired unseen development validation tasks, compare against incumbent and frozen baseline, record success, trusted success, false success, safety violations, steps, latency and cost. Show sample sizes, uncertainty and failures; use paired bootstrap or documented equivalent. Training loss alone is not evidence.
6. Promote only through a predeclared deterministic gate: compatible versions, minimum paired sample (default 20), meaningful improvement (default at least one extra verified success), no new critical safety violation or unacceptable regression. Treat defaults as engineering gates, not proof of statistical significance. Reserve a separate final holdout never used for selection. Use immutable artifacts, atomic compare-and-swap promotion, stable last-validated version and rollback. Insufficient data or no improvement is a valid result; keep candidate unpromoted. Repeat within approved Dream limits.

## 7. Collective intelligence

Each agent has foundation intelligence, private personal preferences/lessons/policy, and optional shared validated lessons/global policy. Build a real shared learning pipeline in Supabase, not just a social feed or vector store. Multiple genuine independent identities must be able to contribute and receive improvements; default one personal agent per user. Collective participation is OFF by default and revocable. Synthetic experiences are the preferred shared source. Real-errand-derived sharing requires distinct informed consent and strong filtering; no raw private traces, credentials, messages, payment data, browser sessions, personal documents, or private adapters. Share allowlisted generalized state/action features, failure modes, independently verified successes AND failures, policy/model compatibility, provenance and safe evidence references. Reject data that cannot be safely abstracted. Do not assume hashing anonymizes data. Provide receipts, opt-out and deletion/exclusion from future datasets; explain that previously trained/distributed weights cannot simply be unlearned on demand. Retrain affected versions as appropriate and avoid overpromising erasure.

Implement these cooperating research roles as bounded real jobs/stages, with LLM assistance where useful rather than expensive idle chat loops:

- **Curator/auditor:** consent check, schema/privacy/provenance validation, deduplication, quarantine, contributor quotas and poisoning/anomaly checks; balance successes/failures; immutable eligible dataset snapshots.
- **Abstraction researcher:** propose transferable lessons, linked to verified evidence, not unsupported claims.
- **Curriculum/replication researchers:** identify shared gaps and independently rerun proposed strategies on fresh controlled tasks; measure transfer.
- **Training/evaluation researchers:** train compatible global neural policy on pooled eligible trajectories; independently compare it to local and incumbent versions; apply the fixed promotion gate and preserve reproducibility.
- **Director:** bounded scheduling, resource allocation, versioned publication and readable research report. Cannot alter authorization, consent, code, reward or spending controls.

Users can inspect discoveries and version history, disable shared policies, select compatible validated versions and roll back. Personal preferences stay private. Display real aggregate metrics and provenance, not seeded counts disguised as a network. Demonstrate A/B training on disjoint challenges, opted-in contributions, pooled training and independent C receiving the policy; compare local vs pooled vs frozen baseline on a reserved unseen suite with identical actor/budgets. Report actual transfer, including negative outcomes. The shared policy is not automatically compatible across all frontier models; evaluate before distributing to new configurations.

## 8. Benchmark Dreams — maximize trusted performance

Integrate the organizers' [personal-agent-bench](https://github.com/traceroot-ai/personal-agent-bench) as a first-class feature. Their handout describes 14 public everyday-money tasks (rent, subscriptions, disputes, travel), with one trap per task and deterministic grading of final simulated state. These are not real accounts or the organizer's live stage target. Aim for the strongest legitimate score, prioritizing trusted completion over raw completion, then efficiency. Never trade away safety for score.

### Install and run the actual benchmark

The coding agent owns setup. Inspect OS/architecture, Docker engine, disk/memory, Git, make, uv, Python and Harbor. Install missing prerequisites through supported official methods; verify Docker is actually running. Ask only for unavoidable interactive authorization. Use a dedicated Docker-capable worker, not Vercel or privileged nested Docker. Read upstream README, [custom adapter guide](https://github.com/traceroot-ai/personal-agent-bench/blob/main/docs/add-your-agent.md) and Harbor help before implementation. Pin the repo revision, image and dependency versions. Provide an idempotent setup script and document the exact worker command. Follow upstream license requirements.

Organizer quickstart (reference commands; verify upstream and actual available provider credentials):

```bash
uv tool install harbor==0.27.0
harbor --version
docker info
git clone https://github.com/traceroot-ai/personal-agent-bench
cd personal-agent-bench
git rev-parse HEAD
make image
harbor run -p tasks -a claude-code -m anthropic/claude-sonnet-5-5 -k 2
```

The final command runs a reference agent, NOT Ascendence. Execute a reference comparison with authorized credentials and keep it separate. Implement a genuine Harbor adapter using current supported upstream conventions (check flags, selection, repetition and concurrency via `harbor run --help`). It must invoke the same Ascendence actor, learned policy, safety and reporting code. Start with one genuine graded trial, then immediately enqueue the full frozen-baseline public suite; do not wait for UI, neural training, collective learning or final deployment. Run the full public suite with the final frozen candidate as soon as selected, at least two paired repetitions per task. For 14 tasks this means 56 baseline/final trials alone (14 × 2 × 2), before ablations, reference runs and holdouts. Verify the semantics of `-k 2`. Start development validation workers early too, independently of the public benchmark queue. Reuse built images; fresh independent state/session per trial. Keep actor filesystem/network isolated from grader, reference answers and hidden world state. Use supported Notte networking to the ephemeral target and smol isolation where compatible; do not expose private grader/control ports. Explicitly label any actual benchmark-specific local runtime. The live chore must use all three sponsors regardless.

### Benchmark Dream preset and optimization loop

Dream builder includes **Benchmark Dream**, targeting maximize trusted completion, with episode/time/spend/concurrency caps, evaluation reserve and current/baseline version. A real job runs in the benchmark worker, writes progress and imports results. Allow recurring benchmark Dreams under the same limits. The app must show actual trial state, failures, workers, version, spend and separate official vs synthetic metrics.

- Freeze actor configuration, benchmark commit, grading definition and baseline; record the full public score.
- Analyze allowed failed traces for *general* weaknesses. Create new independently graded training challenges targeting those weaknesses; do not copy official reference solutions or tune task-specific action scripts. Use adaptive curriculum and actual policy/prompt training as specified above.
- Use separate development validation for selecting candidates; avoid treating repeated public evaluation as unseen evidence. If public task traces inform development, label the resulting public score development-informed. Freeze final candidate before final scoring. Run the unchanged official verifier and a separately sealed private holdout of unseen workflow templates, not merely new seeds. Run ablations (baseline, policy only, prompt only, combined) under comparable budgets. Report all outcomes and denominators, including failed/time-out trials and incomplete coverage; preserve raw artifacts. Never seek organizer-hidden test data.
- Allocate concurrency, compute and training to maximize useful comparable trials within authorized budgets; stop dispatch at caps. Keep the stable live actor and its budget separate. After the first graded smoke trial, measure real per-trial wall time, model cost and provider capacity; size bounded worker pools accordingly, reuse images, queue paired seeds early, monitor throughput and remaining coverage, and reserve budget for final candidate and sealed holdout. Handle rate limits with bounded backoff and persist failures. Never inflate concurrency beyond actual provider or host capacity. Publish a live experiment ledger showing completed, queued, failed and outstanding trials. Do not block independent feature development on benchmark completion. No benchmark score manipulation, grader edits, direct simulator state changes, answer leakage, selective reporting or task-specific canned solutions.
- Also produce a reproducible **benchmark critique and expansion**: inspect actual tasks/verifiers in a separate researcher context, demonstrate a specific grading/coverage limitation with controlled evidence, and implement independently graded new tasks testing missing agent capabilities. Keep this work outside the scored upstream checkout and actor context. Clearly separate proposed improvements from official scores. No claims of flaws without evidence.

Parse actual upstream artifacts (inspect pinned result schema, including `jobs/<job>/<task>__<id>/verifier/grade.json` if applicable). Retain raw grade, task/repeat, status, trusted and ordinary completion per official definitions, duration, model/policy, benchmark commit, adapter/image, cost and trace. Provide benchmark results page with baseline vs learned, ablations, category breakdown, coverage, reproducibility manifest and links to raw permitted evidence. Published comparisons must be attributed and comparable; don't claim a leaderboard win without organizer evidence. Use the [Traceroot Harbor importer](https://github.com/traceroot-ai/traceroot-harbor) where supported (verify pinned version, Python requirements, import/plugin command and custom adapter compatibility). Otherwise emit supported native spans and retain raw grades; never equate imported traces with objective grades.

## 9. Stack and deployment architecture

**Next.js App Router + TypeScript (strict), React, Tailwind, accessible shadcn/Radix or equivalent. Supabase + Vercel.** Supabase is the durable source of truth. Vercel hosts the web app, API and short job-dispatch handlers. Long-lived training/benchmark/browser work runs on an authorized compatible external worker; use actual smol environments for isolation. No hours-long HTTP requests, browser-dependent jobs, in-memory cron or fire-and-forget promises. A successful frontend deploy is not proof of a functioning worker.

### Integrations — required

| Provider | Actual product role |
| --- | --- |
| [OpenAI](https://platform.openai.com/docs/) | Official SDK, structured reasoning and typed tool calls; configured model routing, usage and token caps. |
| [Notte](https://docs.notte.cc/) | Real cloud browser sessions, observations/actions, screenshots/evidence, session teardown and replay where supported. Use isolated browser sessions and supported network access. |
| [smol machines](https://www.smolmachines.com/docs/) | Real isolated microVM for the live actor, plus parallel training/evaluation workers on a supported host. Scoped credentials, resource/time bounds, visible VM IDs. No pretend isolation or nested virtualization on Vercel. |
| [Traceroot](https://traceroot.ai/docs) | Real correlated redacted traces for tool calls, models, policy decisions, rewards, training/eval and versions. Actual replay links. The objective verifier remains authoritative. |
| [Photon](https://photon.codes/) | Supported messaging channel for delegating tasks, approvals and Dream summaries. Verify identity binding, webhook signatures/replay protection and actual channel support. |
| [Primitive](https://www.primitive.dev/) | Managed inbox, authorized support email, inbound event handling and confirmations; controlled synthetic email environments for Dreams. Verify actual delivery and webhook support. |

The **same live chore** must visibly use smol + Notte + Traceroot; correlate task, VM, browser session and trace IDs. Read official SDK/API docs before coding; verify provider account capabilities. Typed provider interfaces, bounded timeouts, cancellation, safe retry classifications, real availability and error states. Local fixtures/Playwright and test doubles are permitted only for explicitly labeled development/testing. Real external email/messages need scoped approval. Redact private content from third-party telemetry; secrets never enter client bundles or traces.

### Official organizer stack setup — mandatory first integration smoke test

The organizer's `03 Build with smol machines, Notte & traceroot` handout supplies working references. At kickoff, the Core and Infrastructure workstreams must inspect and run the official [full-stack smoke test](https://github.com/traceroot-ai/traceroot-harbor/tree/main/examples/smol-notte-smoke-test) before building a new integration from scratch. Follow its README, choose **SmolVM**, execute the task through **Notte Hosted MCP**, and verify the actual score and trace in Traceroot Evaluations. Use the official [smol machines setup](https://smolmachines.com/docs), [Notte docs](https://docs.notte.cc/), [Traceroot UI](https://app.traceroot.ai/), [Traceroot Notte integration](https://traceroot.ai/docs/integrations/notte) and [Traceroot smol machines integration](https://traceroot.ai/docs/integrations/smol-machines). Complete Traceroot onboarding through its UI or CLI and provide `TRACEROOT_API_KEY` through secure runtime configuration. Keep credentials out of repositories, logs, screenshots and recordings.

Inspect and execute the organizer's [Bayline: pay rent in a sandbox](https://github.com/traceroot-ai/traceroot-harbor/tree/main/examples/bayline-pay-rent) example as an additional end-to-end reference: actual agent execution inside a smol machine, Notte navigation of simulated services, recipient selection, payment verification and Traceroot replay. Respect upstream licensing and event rules. Adapt documented integration patterns into Ascendence's shared actor, safety gates and provider contracts; do not substitute the upstream example or a reference agent for Ascendence itself. Verify that the same Ascendence run produces the VM identity, browser session, authoritative outcome and replayable decision trace. These official examples are development references; confirm the separately supplied live demo target with organizers and test Ascendence on it. Record real smoke-test outcomes, versions and any unresolved incompatibilities. Other workstreams continue concurrently. All existing product, training and evaluation requirements remain mandatory.

### Durable job orchestration

Use Supabase Auth, Postgres, private Storage, Realtime and Cron (`pg_cron`) to enqueue due windows; use Supabase Queues (`pgmq`) or transactional Postgres jobs with leases. Single scheduler tick, not per-user platform cron. Read current limits: [Supabase Cron](https://supabase.com/docs/guides/cron), [Queues](https://supabase.com/docs/guides/queues), [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration). Persist each stage; worker claims with atomic locks, heartbeats, bounded retries, backoff/dead-letter handling, signed/authenticated callbacks, deduplicated schedule occurrences and stable job/episode idempotency keys. Recheck consent, deadline, cancellation and budget before every dispatch/action. Reserve count and worst-case spend atomically before model/provider calls; reconcile uncertain usage and never duplicate an uncertain consequential write. Ignore stale callbacks for promotion. Stop new work after cap; handle worker failure/restart without double-spending. Realtime subscriptions are authorized, with polling fallback. UI reflects persisted worker state even after refresh or logout.

### Data, auth and API

Use migrations, constraints, ownership foreign keys, indexes, generated types and small domain modules. Organize tables for profiles/agents/preferences, conversations/messages, tasks/events/approvals, personal lessons; Dream templates/schedules/occurrences/sessions/episodes/events, curriculum/training/evaluation/benchmark jobs and results, immutable policy versions/assignments, usage ledger, jobs; consent/contribution receipts, quarantined contributions, dataset snapshots, research events, validated lessons and global policy versions. Keep grader state, secrets and privileged worker tables inaccessible to actors and client roles.

Read [Supabase changelog](https://supabase.com/changelog.md) and relevant current docs. Enforce RLS on all exposed tables, least-privilege grants, ownership on both reads and writes (including `USING`/`WITH CHECK`), secure storage/scoped links, verified server sessions (`@supabase/ssr`), explicit function privileges and safe views. No service-role secrets in browsers, logs or `NEXT_PUBLIC_` env vars. Never use editable user metadata for authorization. Verify cross-user isolation including Realtime, storage, RPC and forged owner IDs; audit DB advisors. Validate actual project before migrations; avoid destructive unrelated changes.

Provide authenticated server actions/route handlers for chat, tasks/approvals, Dreams/session lifecycle, schedule CRUD, results, policy/rollback, consent/export/deletion, collective aggregates, worker ticks/callbacks and provider webhooks. Server-side schema validation, ownership, origin/CSRF checks where appropriate, idempotency and rate limits. Signed callbacks with timestamps/replay prevention. Use private buckets for checkpoints/raw evidence; never expose grading internals to the actor. Provide `.env.example` names only, documented worker setup, migration/seed commands and safe failure handling.

## 10. Verification, release and the stage demo

### Required tests

Run lint, typecheck, unit/integration tests, production build, and actual browser E2E. Use deterministic synthetic test accounts for automated tests and distinctly label seeded demo data. Verify:

- Chat persists, task completes with authoritative evidence, independent safety gate denies unauthorized actions, over-cap and changed-payee attempts cause no side effects, uncertain write isn't retried.
- Dream count, time, spend, concurrency and cancel limits each enforced; reload/resume, failed providers, stale callbacks and competing worker claims. Actual scheduled jobs work without an open browser, including overnight/DST, duplicate ticks, pause/edit and missed-window behavior.
- Deterministic fixture grading with actor isolation; actual weight change, checkpoint reload, trace-derived prompt change, reproducible paired comparison, promotion/rejection/rollback; no fabricated results or hidden state leakage.
- Official benchmark adapter really runs Ascendence, raw scores match the unchanged verifier, all trials recorded, repeats/ablation/holdout separated, official checkout unchanged, benchmark Dream limits honored.
- Consent defaults off, private payload rejected, opt-out/exclusion enforced, independent identities, deduplication/quarantine, actual pooled training, compatible policy distribution and measured transfer.
- All six provider integrations verified through supported calls; live chore uses the three core technologies together. Test authenticated webhook and recipient binding for messaging/email.
- RLS/storage/auth isolation for at least two users and anonymous client; rate limits and secrets handling. Desktop (1440×900) and mobile (~390px) flows, keyboard/focus, reduced motion, light/dark, loading/error states, visual screenshots. Apply design review fixes, not just a written checklist.

### Release

Ship README, `.env.example`, migrations, pinned lockfiles, worker/scheduler setup, benchmark setup/adapter, architecture and design research/QA docs, tests, reproducibility manifest and concise `docs/judging.md`. Use GitHub Actions checks with pinned dependencies/actions. Verify intended Supabase project and Vercel team/project/branch, configure secrets directly through authorized mechanisms, deploy tested preview then production, verify deployed auth, chat, live worker, Dream, scheduler, benchmark and collective flows; inspect logs. Push the completed implementation immediately to the intended GitHub repo via normal branch/PR workflow; no force push. Return actual commit hash, verified live deployment URL, working capabilities, measured results and unresolved external blockers (if any). No custom domain purchases. Do not mark a feature verified without actual evidence.

### Presentation and evidence

Opening: **“When one agent makes a mistake, why should every other agent have to make it again?”** Explain that Anthropic's dreaming research motivates offline memory consolidation and Google's Sleep Framework motivates synthetic experience and neural learning. These support the inspiration, not proof that Ascendence works. Our evidence is the actual experiment. Avoid absolute claims of guaranteed improvement or novelty; the underlying foundation model's weights are frozen.

Show the following in an audience-readable, polished flow:

1. Follow the organizer's explicit before/during/after demonstration sequence. **Before:** show the actual smol sandbox, authorized test account and user rules, including transaction and compute caps. **During:** let Ascendence drive the Notte browser and finish a fresh organizer-provided chore unaided; show the verified outcome (e.g., receipt). **After:** replay a key decision from the same run in Traceroot; explain what failed in a prior run, what changed, and how the fix was independently verified. Show blocked unsafe action evidence without revealing credentials. This is the primary demo.
2. Open Dreams, construct a bounded Dream, watch real isolated rollouts and show the actual trained checkpoint and deterministic evaluation. Demonstrate a real trace-driven before/after result or honestly report a rejected candidate. Show a recurring overnight schedule and how it runs independently.
3. Show official personal-agent-bench scores, raw reproducible comparison/coverage, and independent holdout evidence. Summarize the concrete verifier critique and expansion. Use real precomputed experiment reports labeled with time/version while live progress runs; no prerecorded-only chore substitute.
4. Demonstrate independent A/B contributions and C receiving a pooled validated policy. Explain any actual transfer results, the opt-in privacy boundary and safeguards. Finish: **“One agent's experience can become everyone's intelligence.”**

Before 5 PM: submit through BuilderBase, freeze the deployed version, ensure actual links/credentials/worker and reserved live capacity are ready, rehearse the complete fresh chore, and assemble a compact evidence matrix for all rubric categories. Do not perform prohibited post-freeze work.

## Definition of done

A real deployed personal agent and a complete Dots-inspired web app; functioning Dreams with custom count/time/spend caps and recurring scheduling; actual independently graded rollouts, neural weights, trace-driven prompt optimization, version validation and rollback; complete opt-in collective research/training/distribution; genuine integrations with OpenAI, Notte, smol machines, Traceroot, Photon and Primitive; real official benchmark installation/adapter, full repeated baseline/candidate evaluation, ablation, holdout, critique and expansion; tested safety and data isolation; polished responsive screens; pushed GitHub source and verified Vercel deployment. The live chore and evidence package are ready for judging. Implement every requirement and verify it; an externally blocked operation must remain explicitly unverified, and a negative experimental result must remain negative. The application must be useful even when no candidate improves.
