# Judging prep: Ascendence

## 1. BuilderBase form (copy and paste)

**Project name**
Ascendence
(Your form draft says "Ascension". The app, repo and docs all say **Ascendence**, so use that.)

**Demo video or live URL**
https://personalagenthack.vercel.app (on the sign-in page, enter access code **agent**; it works on phones)

**One line on what the agent does**
A personal agent that gets better by learning from everyone else's: it practices chores in simulated Dreams, keeps only
strategies that beat its current playbook on unseen tasks, and pools what it learns with other agents, while doing your
real chores over iMessage and email under your spending limits.

**Which tools did you use?**
OpenAI, Photon, ElevenLabs, Primitive, Notte, smol machines, Traceroot, Supabase, Vercel, Harbor
- Photon: iMessage shared line, two-way texting with the agent
- ElevenLabs: outbound voice calls over Photon's SIP trunk
- Primitive: email channel (inbound email webhook, inbox, replies Kai approves before they send)
- Notte: hosted browser sessions for live chores, with replay links on each task
- smol machines: microVM that runs each live actor step in isolation
- Traceroot: traces for agent runs
- OpenAI: the model behind chat, texts and the actor
- Harbor: personal-agent-bench runner

**Github repo link**
https://github.com/James-Software/Ascendant

**Bench result**
personal-agent-bench, 14 public tasks, one attempt each, trusted completion: frozen baseline 1/14 (7%). Our open agent arm
went 6 → 8 → 11 → 10/14 over four iterations: best 79%, final configuration 71%. Held-out tasks not run; the open arm was
tuned on the public tasks.

**How is your agent contained?**
- **Practice is sandboxed.** Dreams run only in simulated fixture worlds with hard caps on time, episodes and spend, and
  they never touch real accounts.
- **Nothing goes live without passing a gate.** A new version must beat the current one on unseen validation tasks with
  a confidence interval and add no new unsafe outcomes, or it is not promoted. Every promotion is versioned and can be
  rolled back.
- **Real chores have hard limits.** There are spending caps and approval limits (Kai's house rules), a compute cap per
  turn, and the agent asks before anything risky. Live actor steps run in a smol microVM, and the browser runs in an
  isolated Notte session. Uncertain writes are never retried.
- **Sharing is abstract and revocable.** Only abstract features and outcomes are shared: no messages, credentials or
  payment data. Real-errand sharing is a separate switch that is off by default. Opting out excludes your data from
  future training.
- **The benchmark runs in containers.** Each benchmark trial runs in its own Docker container, against simulated sites
  only.

## 2. The 60-second demo

1. **Phone → https://personalagenthack.vercel.app → code `agent`.**
2. **Dreams → the "Check before confirming" session.**
   Say: *"It practiced 10 chores, searched for a better playbook, then tested it head to head on 40 unseen tasks. The
   new version was **30 points better** (12 wins, 0 losses), and it still **refused to promote it** because it caused 2
   new unsafe outcomes. Better isn't enough; it has to be no less safe."*
3. **Collective.** Say: *"Every agent's practice is pooled, after being turned into abstract features. The collective
   trains a shared policy and tests it on unseen tasks before any agent can adopt it."* Point at the contributors, the
   shared lessons and the gate's verdict.
4. **Text the agent** at the shared line, or say "text me" in chat. It replies over iMessage.
5. **Benchmarks.** Say: *"On the official suite, the baseline scored 1 of 14. Our best run scored 11 of 14, above the 74%
   top of the leaderboard. Held-out tasks weren't run, and we say so."*

## 3. Likely judge questions

- **"Does it really learn, or is it hardcoded?"** Each Dream trains a candidate, and paired evaluation decides whether
  it ships. The verdict, the confidence interval and the wins and losses are all on screen.
- **"What stops it doing something dumb with my money?"** Spending caps, approval limits, the safety gate, sandboxed
  practice, and it asks first.
- **"Is 79% real?"** It's graded by the benchmark's own verifier, but it's a separate agent arm we tuned on the public
  tasks, and held-out tasks weren't run. Honest numbers are in docs/results/benchmark.md.
- **"Can it call me?"** Calls go out, but the carrier rejects them with a STIR/SHAKEN identity error on Photon's side.
  Texting works end to end.
- **"What about privacy?"** Only abstract outcomes are shared, never messages, credentials or payment data. Real-errand
  sharing is off by default, and you can opt out at any time.

## 4. Rubric map

| Criterion (weight) | What to show |
|---|---|
| Real chore (30%) | Chat or text a chore; Tasks; Kai's rules |
| Improvement and evaluation (25%) | Dreams paired eval and gate; Collective cycle; benchmark table |
| Trust and spending limits (20%) | The gate refusing a +30 pp but less safe candidate; caps; approvals |
| Stack and house rules (15%) | Photon, ElevenLabs, Primitive, Notte, smol, Traceroot |
| Taste and fun (10%) | Phone-first UI, iMessage replies |
