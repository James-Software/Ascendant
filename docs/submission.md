# BuilderBase submission (paste-ready)

**Project:** Ascendence

**One-liner:** A personal agent you can text. It runs real chores (paying bills, booking, disputing, cancelling) under your house
rules and spending limits, asks before anything risky, and reports back over iMessage.

**Repo:** https://github.com/James-Software/Ascendant

**Live URL:** https://ascendant-psi.vercel.app (on the sign-in page, enter access code `agent`; it works on phones)

**Tools used:** OpenAI (Responses API, `gpt-6.2-sol`), Photon (iMessage shared line, two-way texting), ElevenLabs (outbound
voice calls over Photon's SIP trunk), Supabase, Vercel, Harbor (personal-agent-bench).

**Benchmark (personal-agent-bench, 14 public tasks, 1 attempt each, trusted completion):**
- Frozen baseline actor: 1/14 (7%)
- Open arm, four iterations: 6 → 8 → **11** → 10/14. Best run is 79%; the final committed configuration scored 71%.
- Held-out score: not run.
- Note: the open arm was tuned on the public tasks. Details are in `docs/results/benchmark.md`.

**Known limitation:** Outbound calls are placed but the carrier rejects them (SIP 603, cause 436 "Bad identity Info", a
STIR/SHAKEN signing problem upstream). This has been reported to Photon. Texting works end to end.
