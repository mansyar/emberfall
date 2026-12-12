# Track: E2E Speed and Determinism: Smoke Hang, Poll-Only Waits, Budget Caps

**Type:** chore · **Priority:** medium · **Branch:** `chore/20261212-e2e-speed-determinism` · **Base:** `main`

Closes the residual E2E debt left after RM-32/RM-33: diagnose and fix the
local smoke hang, convert all remaining `waitForTimeout` sites to condition
polls, extend harness clock control to full scenarios, replace timeout
budgets with measured evidence, and bring docker CI E2E under 15 minutes —
proven by 3 consecutive green docker jobs. No product code changes.

## Artifacts

- [Specification](./spec.md)
- [Implementation Plan](./plan.md)
- [Metadata](./metadata.json)

## Roadmap

- Promotes RM-34 (`conductor/roadmap.md`).
