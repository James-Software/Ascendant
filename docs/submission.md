# BuilderBase submission (paste-ready)

**Project:** Ascendence

**One-liner:** A personal agent that gets better by learning from everyone else's: it practices chores in simulated
"Dreams," keeps only the strategies that beat its current playbook, and shares what it learned with other agents (only with
consent), all while doing your real chores over iMessage under your spending limits.

**Repo:** https://github.com/James-Software/Ascendant

**Live URL:** https://ascendant-psi.vercel.app (on the sign-in page, enter access code `agent`; it works on phones)

**Tools used:** OpenAI (Responses API, `gpt-6.2-sol`), Photon (iMessage shared line, two-way texting), ElevenLabs (outbound
voice calls over Photon's SIP trunk), Supabase, Vercel, Harbor (personal-agent-bench).

**Live Dreams demo:** Dreams > New Dream > Run now. One live session (5 min cap, simulated fixtures, $0 spent) went through
10 practice runs, a playbook search and a paired test on 40 unseen tasks. The candidate scored **+30 pp trusted success
(95% CI +17.5 to +45; 12 wins, 0 losses)**, but it added 2 unsafe outcomes, so the predeclared safety gate **refused to
promote it** and kept the current version. Only changes that are better *and* no less safe can go live.

**Benchmark (personal-agent-bench, 14 public tasks, 1 attempt each, trusted completion):**
- Frozen baseline actor: 1/14 (7%)
- Open arm, four iterations: 6 → 8 → **11** → 10/14. Best run is 79%; the final committed configuration scored 71%.
- Held-out score: not run.
- Note: the open arm was tuned on the public tasks. Details are in `docs/results/benchmark.md`.

**Known limitation:** Outbound calls are placed but the carrier rejects them (SIP 603, cause 436 "Bad identity Info", a
STIR/SHAKEN signing problem upstream). This has been reported to Photon. Texting works end to end.
