# Browser design QA

Playwright projects use Chromium at **1440 × 900** and a **390 × 844** touch viewport. Run `npx playwright install chromium && npm run test:e2e`. The entry scaffold passed four cases with ten explicit skips. The [W1 shell revision](https://github.com/James-Software/Ascendant/commit/eec480a48494c801407202134847719b072593f1) passed ten cases and skipped four unavailable flows, using isolated local Postgres and no external provider. The suite saves real screenshots to `test-results/`.

| Surface | Coverage |
| --- | --- |
| Entry page | Main landmark, viewport width, no horizontal overflow, and system-dark colors. See [browser tests](../e2e/shell.playwright.ts). |
| Sign-in keyboard and reduced motion | On both widths, verified visible focus and tab order through sign-in, keyboard navigation to sign-up, and removal of the button press transform with reduced motion. This does not cover every shell control. |
| Auth, chat and approvals | Both widths created local synthetic accounts and reloaded the fixture request and its declined approval. The disposable database contained two declines and zero jobs. Hosted auth, live approvals, and execution remain unverified. |
| Dreams and schedule; Tasks, Memory, Settings; Collective | Unverified until their pages render and the flows are exercised. |

### Rendered W1 screens

- [Desktop sign-in, light](../e2e/screenshots/sign-in-desktop-light.png)
- [Mobile sign-in, dark](../e2e/screenshots/sign-in-mobile-dark.png)
- [Mobile chat, declined synthetic fixture](../e2e/screenshots/fixture-declined-mobile.png)

Only attach screenshots of real rendered screens. Capture authenticated screens with synthetic data after checking focus order, escape behavior, both themes, reduced motion, and responsive overflow. Exclude tokens, account identifiers, private target data, and screenshots of placeholder UI from product evidence.
