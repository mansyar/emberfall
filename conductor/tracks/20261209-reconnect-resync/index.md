# Track: Reconnect — 60s window, token, and 50% HP respawn

- **ID:** 20261209-reconnect-resync
- **Type / Priority:** feature / medium (roadmap RM-6)
- **Branch:** feat/20261209-reconnect-resync (base: main @ b4ff412)
- **Spec:** [spec.md](./spec.md)
- **Plan:** [plan.md](./plan.md)

Server-authoritative reconnect: per-run token (hash-only server-side), 60s
rejoin window with the entity out of play and downed timers frozen, latest
session wins, 50% HP near-fire respawn, full-snapshot resync, seat
forfeited on expiry. Unblocks RM-23 Host migration; independent of the
Gaunt track (no boss-mechanics changes).
