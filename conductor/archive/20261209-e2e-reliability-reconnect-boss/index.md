# Track: E2E Reliability — Reconnect Regression and Boss Deflake

- **ID:** 20261209-e2e-reliability-reconnect-boss
- **Type / Priority:** chore / medium (roadmap RM-30, GitHub issue #18)
- **Branch:** chore/20261209-e2e-reliability-reconnect-boss (base: main @ c6c642c)
- **Spec:** [spec.md](./spec.md)
- **Plan:** [plan.md](./plan.md)
- **Metadata:** [metadata.json](./metadata.json)

Test-only chore: an e2e regression that a host dropping right after room
creation auto-reconnects to the same seat with no manual code entry
(mutation-sensitive to the `handleWelcome` adoption), plus a root-caused
deflake of the two-browser boss spec. No production changes unless a real
bug is proven.
