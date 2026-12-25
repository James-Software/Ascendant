# Proposed next study

The question is whether learning a selector adds value **on top of a competent frozen agent**. A comparison against a model that rarely completes a task can overstate the contribution of even a simple verification rule.

1. Develop on the already exposed 50 worlds. Supply the same browser observations, action history and explicit verification state to every arm. Compare a stronger model's own ranking with a hand-coded verification baseline. Establish that the chosen task suite has room to measure both wins and regressions. Report baseline failures even if the suite needs revision.
2. Collect exploratory trajectories from the actual frozen proposer in separate training worlds. Log model snapshot, token costs, rank distribution, menu coverage, denials and verified terminal outcomes. Compare matched and heuristic training at equal episode budgets, reporting total compute separately.
3. Tune regularized linear and neural heads independently on validation worlds under equal search budgets. Include the model alone, fixed verification logic, learned selectors and a model-score ablation. Cache identical requests across arms. Freeze prompts, checkpoints and graders before final evaluation.
4. Reserve new task templates with disjoint content, including both authorized chores and mandatory refusals. Determine the sample size from pilot disagreement rates and a stated minimum useful gain. Use paired estimates clustered by template. Repeated seeds or perturbations of a single template cannot replace independent tasks.
5. Report verified completion on authorized chores separately from refusal accuracy, false claims, unsafe actions, cost and latency. Require improvements over the best simple baseline on unseen templates and check safety regressions before making a deployment recommendation. Replicate on another model before making cross-model claims.

A useful negative paper could characterize when simulated training transfers poorly across proposer distributions. The present five template families and single small LM make this a pilot.
