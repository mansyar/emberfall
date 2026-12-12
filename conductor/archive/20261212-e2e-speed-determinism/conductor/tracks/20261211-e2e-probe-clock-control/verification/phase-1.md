# Phase 1 — Probe Clock Audit

| Field | Value |
| --- | --- |
| Track | 20261211-e2e-probe-clock-control — E2E probe clock control: deterministic sim time for probes |
| Phase | 1 — Probe Clock Audit (P1.T1 inventory/classify, P1.T2 fixture sufficiency) |
| Date | 2026-12-11 |
| Branch | t3/e0a65f04 |
| Base commit | 6bc2c6b (phase base per brief; `git rev-parse HEAD` = 6bc2c6bdcdc6cd753cb62f4ddfbdb1278ecdf6fc) |
| Head commit at audit | 6bc2c6bdcdc6cd753cb62f4ddfbdb1278ecdf6fc (no code changes in this phase) |
| Result | verified — inventory complete; fixture sufficiency GO with the burst-composition condition recorded in §3 |

This phase makes no code changes. Every tests/e2e probe (28 tests across 11 spec files) is classified
must-run-live vs clock-controlled by assertion meaning, with RM-32 run evidence attached, and every
pause/step/invulnerability primitive the plan needs is verified against the implemented server/client
dev surface. The single load-bearing finding: **there is no discrete `step` dev verb, and keyboard
input is suppressed while paused, so "pause held across a live keyboard segment" does not compose —
but pause + timescale + fractional clock + skip/phase/night + teleport + in-process `stepWorld` ticks
compose into stepped deterministic control for every probe, using only existing fixtures.** Section 3
gives the explicit GO / NO-GO.

## Dispositions used

- **CONTROLLED** — assertions read snapshot/DOM/dev-state outcomes while the sim is paused and
  pause-confirmed. No live ticking is needed to prove the outcome.
- **CONTROLLED-BURST** — setup and assertions run pause-confirmed; one or more short segments that
  genuinely need ticking (keyboard steering, channel holds, defeat checks, sim-scheduled events)
  run as unpaused bursts, at timescale 0.25–0.5 where the outcome is a sim-time condition, with the
  long clock (3600 s pin) and fire pin held across the whole sequence. Lifetime consumed inside a
  burst is bounded by burst sim-time, not by cumulative wall-clock driving — this is the direct
  closure of RM-32's phase-4 diagnosis that failure moved earlier each rework because exposure was
  total run lifetime.
- **CONTROLLED (already)** — the sequence already runs pause-held today and passes in RM-32 docker runs.
- **LIVE** — must-run-live: the assertion's meaning is real wall-clock/sim integration (socket
  drop/rejoin inside a wall-clock away window, Esc solo-pause freezing the clock over real elapsed
  time, the 20 Hz loop's real-time throughput), so pausing or slowing changes what is proven.
  Each LIVE row states exactly why.
- **Phase 3** — lifetime-pressure assertions (fire fuel drain, night progression, run-ended, grace
  windows as remainingMs drops) convert under stepped deterministic time in Phase 3 per FR-3; Phase 2
  converts the non-lifetime segments around them.

## 1. Probe inventory (FR-1, AC-1)

Current clock handling is as read in the harness/specs at HEAD 6bc2c6b. Line numbers are the
`test(...)` declarations found by grepping `tests/e2e/*.spec.ts`. RM-32 evidence cites
`conductor/tracks/20261210-e2e-flake-hardening/verification/phase-4.md` run tables unless noted.

| # | Spec file | Probe / test (line) | Current clock handling | Disposition | Rationale (by meaning) | RM-32 evidence |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | arenas.spec.ts | chapel pews + wipe + restart + post-restart pews (305, cap 600 s) | prepareDuo: client invuln + setLongClock(300), run live; stokeFireFull before pews; live `holdKeyUntilStalled`; pause→stoke→unpause only between probes; wipe via debug down; Rework-3 pause handshake around restart; post-restart pews live with no keep-alive | CONTROLLED-BURST | Pew stall is a spatial outcome: teleport-to-pew while paused, then a short burst hold proves stall; pausing during the hold itself would suppress input and false-pass. Wipe→#ended needs ticking (defeat check in stepWorld) = burst. Restart handshake is already pause-held and stays. Post-restart Night1/HP100/arena reads are snapshot outcomes = CONTROLLED. | Direct: 48585543773 run already ended during the live pre-restart pew probe (#ended intercepted the canvas click, 600 s timeout, both attempts); 48516049086/48519492769 identical chapel HP100 fail HP0/50 at arenas:326 (kill-window between reset and re-arm); 48578604062 #ended never hidden on bram (60 s poll at arenas:372). Agree with RM-32 phase-4 diagnosis; disagree with RM-32's retained live pew holds (phase-3 Rework 2) — they are the exposure. |
| 2 | arenas.spec.ts | pond steering rounds + thin-ice hazard (400, cap 410 s) | Between rounds: pause→setLongClock→stoke→unpause; rounds themselves live `holdKeyUntil` w/a with 15/15/20 s rungs; thin-ice telegraph polled live after rounds | CONTROLLED-BURST | Steering endpoints are spatial outcomes (teleport start while paused + burst holds with sim-budget polls). Hazard telegraph schedule advances in stepWorld = burst segment. Between-round re-pin/stoke already works and stays. | Pond passed standalone and in 48578604062/48585543773 (3.1 m); RM-32 phase-1 inventory flagged its 200 s steering code bound vs the 180 s cap and pre-RM-32 combined-load flake. Agree: budget-inverted, wall-driven; burst converts wall exposure to sim budget. |
| 3 | arenas.spec.ts | campsite southern movement (436, cap 150 s) | Single live `holdKeyUntil` s until y > 540 (9 s stall budget); no keep-alive beyond prepareDuo | CONTROLLED-BURST | Spatial endpoint only. Teleport while paused + one burst hold; y-position outcome unchanged. | 48585543773: flaky y 527.5 vs > 540, passed on retry. Agree with RM-32 retries/budgets as mitigation, not cure; classification moves it under pinned clock. |
| 4 | stoke.spec.ts | dynamic stoke: walk-to-fire, E-hold flare, dawn flare resolution (177, cap 240 s) | prepareDuo pause+invuln, setLongClock while paused, then unpause LIVE for walk (`walkToFire`, 10 s throws) + re-pin + E-hold poll #flare-value 100% (20 s); then dev pause→clear→set fire 40→spawn→skip while paused | CONTROLLED-BURST (walk, dawn resolution); LIVE at timescale 1 (E-hold segment) | Walk-to-fire is spatial: teleport near fire while paused + burst steering. Dawn resolution is pure dev-state outcome (clear/set/spawn/skip all work paused; already paused today). The E-hold itself must tick: stoke billing is min(sim, wall) (server/src/sim/stoke.ts:34-52), so the hold segment runs live; with fire + clock pinned 3600 s beforehand its exposure is the hold duration only, and stoking refills fire — self-covering. Slowing to 0.25 would couple the charge to a 4× wall poll and is not needed. | 48585543773 both failures are this test: distanceToFire 80 > 40 at 10 s (attempt 1, walk segment) and #flare-value 43% (attempt 2, hold segment under load). 48578604062: flaky #flare-value 48%, passed on retry. Agree RM-32 diagnosis (stoke-between-probes cannot cover a live segment); teleport+pin removes the walk failure, pin bounds the hold. |
| 5 | stoke.spec.ts | dev-seeded dawn flare resolution (260, cap 240 s) | pause on → clear → spawn brute 1 + swarmling 2 → set fire 40 → charge 20, all dev verbs while paused; skip → dawn; toast/fire/charge polls | CONTROLLED (already) | Fully dev-driven; skip and all reads work pause-held. Model pattern for Phase 2 helpers. | Passed in every RM-32 docker run (stoke was green except test 1 above). No change needed beyond shared-helper adoption. |
| 6 | smoke.spec.ts | main run: roster/enemy parity, fire→light→ammo HUD, movement, enemy kill, downed proof (82, cap 240 s) | create pause+invuln, setLongClock(300) while paused, unpause LIVE; second live setLongClock; stoke fire 100 before the fire-label read (RM-32 Rework 2); movement `d` 400 ms hold then position polls; waitForEnemyNear + debug attackEnemy shots (300 ms spacing, ≤6); re-pin; down() proof | CONTROLLED-BURST | Parity/HUD/down proof are snapshot+DOM outcomes = CONTROLLED reads. Movement segment is a 400 ms keyboard burst. Enemy approach is sim movement = burst (timescale 0.25 makes the poll a sim-time condition). Kills via attackEnemy: conservatively a burst segment (projectile/hit path unproven pause-held; §2 item 10). | 48490484344: smoke fire HP0 failure (pre-Rework-2, unattended equivalence-clip drain); 48494596054: post-restart HP0/50. Agree with RM-32 that the fire-label read needed a pin; classification extends pinning to the whole sequence so no read depends on cumulative wall time. |
| 7 | smoke.spec.ts | preset loadout locks (259, cap 120 s) | No dev fixtures: plain ?dev=1 create/join, unpaused; asserts HUD preset locks | CONTROLLED | Snapshot/HUD outcome; nothing depends on live sim time. Converting needs ?dev=1 + pause-held setup (harness-only change). Short lobby stay today, so low priority. | Green in all RM-32 docker runs. No RM-32 failure attributed; classification is preventive. |
| 8 | smoke.spec.ts | Esc solo-pause freezes clock, resume drops it (295, cap 120 s) | Solo room, no dev fixtures; Escape → overlay; remainingMs frozen across a real 600 ms wall sleep; Escape → remainingMs drops | LIVE | The assertion IS the live Esc solo-pause path freezing the clock over real elapsed time, then resuming the drop. Dev-pause beforehand would mask the path under test (snapshot paused already true, solo gate bypassed). Slowing timescale would change the measured resume rate that is the point. Exposure bounded: solo fresh room, 300 s night, seconds-long test. | Green in all RM-32 runs. RM-32 phase-1 inventory already classed the wall sleep as a retained proof ("paused freeze assertion"). Agree — must-run-live by meaning. |
| 9 | restart.spec.ts | wipe both → #ended → restart click → fresh Night 1/HP 100 (151, cap 360 s) | prepareDuo arms client invuln per page after join, NO pause/longclock — run ticks live from creation; debug down() both; #ended visible 60 s; restart click; freshness polls 60 s parallel | CONTROLLED-BURST | Wipe-to-ended needs ticking (defeat check inside stepWorld) = burst. Down registration via client hook works paused (report handler), unproven pause-held → keep in burst conservatively. Freshness reads (Night 1, HP 100, not downed) are snapshot outcomes = CONTROLLED after a pause-held re-arm handshake identical to arenas (restartRun recreates players unarmed; §2 item 5). Current live-from-creation exposure is removed. | 48494596054 post-restart HP0/50 sustained (re-arm raced restartRun reset) — direct evidence for the handshake ordering. Restart spec itself passed in 48578604062/48585543773 (3/3) by budget luck of a short run; classification removes the unpinned-lifetime precondition rather than disputing the pass. |
| 10 | restart.spec.ts | back-to-lobby after fresh run R-6 grace (182, cap 600 s) | As #9, plus R-6: poll sim remainingMs drop ≥ gap past revive grace (60 s) live, phase-exit guard; second wipe; lobby click; roster shrink | CONTROLLED-BURST; grace-drop assertion → Phase 3 | The remainingMs-drop-over-grace is a lifetime assertion (proves sim time advanced a grace window post-restart). Phase 2 runs it as a timescale burst with a sim-ms budget; Phase 3 converts to stepped deterministic (tiny clock + burst to expiry). Lobby/roster reads are snapshot outcomes = CONTROLLED. | RM-32 phase-3 Rework 1 made R-6 exit when the run ended (phase ≠ 0) — evidence the live version raced unattended end-of-run. Agree; classification eliminates the race by construction. |
| 11 | restart.spec.ts | debug camera mode/zoom (268, cap 120 s) | No pause/longclock; polls client debugState camera mode/zoom (15 s rungs) | CONTROLLED | Presentation state readback; no sim outcome. Pause-held setup suffices. | Green in RM-32 runs. Preventive classification. |
| 12 | boss.spec.ts | Warden: pause setup, boss spawn/warning, timescale march, attack window, phase 2, kill→dawn (139, cap 480 s) | create pause+invuln → setLongClock → unpause briefly → pause on → boss warden → pause on → clock 600 (warning polled paused) → timescale 0.5 march → pause on → boss attack wall → timescale 0.25 → unpause, B-6 sim poll (attackKind wall && shieldUp && sim attackStart ≥ 300, 60 s/250 ms) → pause on, timescale 1 → shots/kill → dawn | CONTROLLED-BURST (already closest to target shape) | Setup/warning/phase/hp verbs already run pause-held. March and attack window are sim-scheduled outcomes already polled on sim conditions — formalize as bursts at 0.5/0.25 between pause-confirmed segments; do not regress to wall polls. Kill shots via attackEnemy = burst segment (§2 item 10). | Boss 7/7 green in 48578604062 and 48585543773; RM-32 phase-1: Warden 480 s CI-proven in run 48458789648, do-not-shrink. Agree — classification keeps budgets and sim polls, only pins lifetime across segments. |
| 13 | boss.spec.ts | Gaunt: night-7 mid-boss join, phase 2, hp-1 kill loop (363, cap 480 s) | create pause → setLongClock(600) → unpause → pause on → night 7 → pause on → clock 600 (warning paused) → bram joins mid-boss → timescale 0.5 → boss phase 2 / hp 1 dev verbs → poll loop re-pinning fire 100 + attackEnemy (120 s) | CONTROLLED-BURST | Dev verbs and join-snapshot block are CONTROLLED reads. The re-pin-each-iteration kill loop already manages lifetime explicitly; keep as burst with per-iteration fire pin, budget in sim polls. | Green in RM-32 docker runs. Classification formalizes the existing pause segments with confirmed-paused reads (§2 item 2). |
| 14 | boss.spec.ts | Gaunt edge cases (504, cap 60 s) | In-process: stepWorld caller ticks (stepTicks, dt 50 ms); death/clock race, enrage stagger | CONTROLLED (already, true stepping) | Sim time comes only from caller ticks; no browser, no wall clock. This is the discrete-step pattern the browser harness composes from. | Node test; unaffected by docker wall stretching. |
| 15 | boss.spec.ts | identical seeds replay (640, cap 60 s) | In-process stepWorld replays; asserts no wall-clock dependence | CONTROLLED (already, true stepping) | Deterministic replay by construction. | Node test. |
| 16 | boss.spec.ts | snapshot < 2 KB (651, cap 60 s) | In-process stepWorld; measures encoded snapshot size | CONTROLLED (already) | Size outcome over ticked sim; no wall dependence. | Node test. |
| 17 | boss.spec.ts | 20 Hz loop elapsed < 1000 ms (728, cap 60 s) | In-process stepTicks under performance.now() wall measure | LIVE | The assertion is real-time throughput of the 20 Hz loop (1000 ticks < 1000 ms wall). Any pause/timescale/stepping changes what is measured. In-process and sub-second; exposure negligible. | Node test. Agree with RM-32 retaining it as a wall-bounded proof. |
| 18 | boss.spec.ts | mid-boss join snapshot (753, cap 120 s) | Browser: gaunt state established, second client joins, asserts boss block in join snapshot | CONTROLLED | Snapshot-readback outcome; setup verbs run pause-held. | Green in RM-32 runs (boss 7/7). |
| 19 | revive.spec.ts | teleport, down, bleedout drain, E-hold revive, movement, wipe→summary (101, cap 240 s) | create pause+invuln → setLongClock paused → unpause LIVE; dev teleport bram→aria; live re-pin; down aria; bleedout drain poll (sim clock); E keyboard hold, #downed-hidden poll 15 s; HP/toast polls; 300 ms movement hold; V-7 remainingMs-drop grace poll 15 s; wipe both, #ended/summary 15 s | CONTROLLED-BURST; V-7 grace → Phase 3 | Teleport/down are dev/report outcomes = CONTROLLED setup. Bleedout drain and wipe→ended need ticking = bursts (bleedout fixed-step in revive.ts:43, timescale-scaled). E-hold needs unpaused input = burst (channel outcome poll, §2 item 11). V-7 remainingMs drop is a lifetime assertion → Phase 3 stepped. Movement proof = burst. | Green in RM-32 docker runs (revive 2/2 in 48578604062/48585543773). RM-32 phase-3 Rework 1 added phase-exit guards to V-7 — same race class as R-6 (#10); classification removes it. |
| 20 | revive.spec.ts | help-ping Q press (296, cap 180 s) | Live re-pin; down; Q keyboard press; toast polls both pages | CONTROLLED-BURST | Ping consume path is input-driven (Q suppressed while paused, input.ts:145) = short burst; toast readbacks CONTROLLED. Down/bleedout setup pause-held. | Green in RM-32 runs. |
| 21 | reconnect.spec.ts | host rejoins same seat after socket drop (8, cap 120 s; REJOIN 20 s polls) | fixtures createRoom ?debug=1 (no dev surface); installRoomSocketControl sever; 20 s polls vs 60 s server away window | LIVE | The away window is server wall clock (Date.now expiry, handlers.ts:265 / server tick expireAwaySeats), not sim time: sim pause does not extend it, and the ?debug surface has no dev verbs. Meaning = real socket drop + prompt rejoin inside a wall window. Solo fresh room; bounded and RM-32-approved under rule R-D. | RM-32 phase-1 rule R-D retained this window (20 s ≤ 60 s away window); passed all six docker runs (reconnect 1/1). Agree — must-run-live by meaning, not convenience. |
| 22 | host.spec.ts | host migration on leave, badge moves (line 90s, cap 240 s) | preparePair create pause+invuln → setLongClock paused → unpause LIVE; leaveRoom() wire; toast/badge polls 60 s | CONTROLLED | Roster/badge/toast are snapshot+DOM outcomes of the leave handler; handler runs regardless of paused. Hold pause across asserts (re-pause after unpause-at-setup). | Green in all RM-32 runs (host 2/2). Preventive. |
| 23 | host.spec.ts | late joiner, never-toast, promotion (cap 360 s) | As #22 plus observer toast-log checks across leave/promotion/join | CONTROLLED | Same snapshot/log readback class; no ticking outcome asserted. | Green in RM-32 runs. |
| 24 | audio.spec.ts | lobby audio: clock/hud sync, Esc dismiss, M mute persistence (56, cap 120 s) | ?dev=1 create; setLongClock solo LIVE (no pause); client invuln; Esc dismisses solo-pause menu; M key → mute poll 15 s; settings persistence reads | CONTROLLED (M/Esc key segments: burst until proven otherwise) | Assertions are client settings/DOM state readbacks. Esc solo-pause menu is the app pause menu (not a sim assertion) — keep that segment a short live burst; M toggle handler reach under paused input is unproven (§2 item 10) — burst conservatively, outcome unchanged. | Green in RM-32 runs (audio 2/2). RM-32 phase-1 retained the 120 s cap; classification only pins the room clock incidentally. |
| 25 | audio.spec.ts | live-match cues: spawn/set/phase/night/restart dev verbs, space dash cue (139, cap 240 s) | createDevRoom invuln solo (no pause); setLongClock LIVE; dev spawn/set fire/phase dawn/night 10/restart all while live; Space keyboard → dash-cue poll; audio telemetry polls 15 s rungs | CONTROLLED-BURST | Cue/mix assertions follow dev-verb state outcomes; verbs work paused and snapshots flow (spawn/set/phase/night proven in dev-console/stoke2). Space dash is input-driven = burst segment. Dev restart resets paused/timescale (world.ts:442-443) → post-restart segment re-pauses + re-pins, then bursts. | Green in RM-32 runs. Classification removes live-during-verbs exposure that RM-32 budgets merely tolerated. |
| 26 | art.spec.ts | art on: canvas/HUD/roster/font/texture requests (cap 90 s) | Plain fixtures (?debug=1 create/join), no dev pause/longclock/invuln; both browsers warm-loaded first; asserts visible canvas, roster count, font load, /art/ paths | CONTROLLED | Every assertion is a DOM/network/snapshot outcome of joining; nothing depends on live sim progression. Conversion = ?dev=1 + pause-at-create (join window frozen), harness-only. Today the join completes in seconds vs a 300 s night, so risk is low either way. | Green in all six RM-32 docker runs (art 2/2). Preventive classification; agree with RM-32 that no budget change was needed. |
| 27 | art.spec.ts | art off: same surface without textures (cap 90 s) | As #26 with art-off query | CONTROLLED | As #26. | As #26. |
| 28 | dev-console.spec.ts | dev console: pause confirm, night/clock/spawn readback, skip→dawn (16, cap 180 s) | createDevRoom pause:true (solo window), join (join clears pause — see §2 item 1), client invuln both, console `pause on` idempotent confirm, night 4 / clock 600 / spawn brute all paused, dev state readback, skip while paused → dawn both pages | CONTROLLED (already — the model pattern) | Every probe is a dev-verb/state outcome executed and read pause-held; skip-while-paused → dawn is proven here. Phase 2 only tightens the post-join window with a dev-state pause-confirm (§2 item 2). | Passed RM-32 docker runs (dev-console 1/1 in 48578604062 and 48585543773) and locally. Adopt as the helper template. |

### Completeness check against RM-32

RM-32's phase-1 inventory (verification/phase-1.md) classified ~40 poll/sleep sites (S/A/R/H/C/V/T/M/B/U/K/W/P
families) and the spec hierarchy, but did not classify probes by live-vs-controlled meaning — it hardened
polls and budgets around live segments. This audit agrees with RM-32's hierarchy/budget evidence and with
its phase-4 root-cause diagnosis (total run lifetime vs stretched wall driving; stoke-between-probes cannot
cover a live segment), and supersedes its retained-live segments (chapel/pond pews and steering, stoke
walk, restart live-from-creation) with the burst classifications above. Every spec file named in the brief
appears: arenas (3), stoke (2), smoke + run-smoke harness (3), restart (3), boss (7), revive (2),
reconnect (1), host (2), audio (2), art (2), dev-console (1) = 28 tests. run-smoke.ts itself is harness,
not a probe: per-spec fresh browser, DEV_TOOLS=1 container, 20 s health wait — clock-neutral, no change.

The only must-run-live rows are #8 (Esc freeze), #17 (20 Hz throughput), and #21 (wall-clock away
window). Each is live because the wall-clock integration is the assertion, and each is short,
solo, or in-process. Everything else converts to pause-held or pause-held-plus-burst under existing
fixtures in Phase 2, with lifetime-pressure assertions (#4 dawn resolution already paused, #10/#19 grace
drops, #1/#9 wipe→ended) completing in Phase 3.

## 2. Fixture sufficiency (FR-2 gate, P1.T2)

Verified against the implemented surface at HEAD 6bc2c6b. Status vocabulary: EXISTS-USED (a passing
test today depends on it), EXISTS-UNPROVEN (present, no passing docker evidence in the exact form),
ABSENT (not present — gap analysis states whether a composition of existing fixtures covers it).

**1. Pause on/off — EXISTS-USED.** `pauseCommand` (server/src/dev.ts:1133-1148) sets `world.paused`
and replies `{paused}`; `timescaleCommand` (1149-1164) sets `world.timeScale` (0.25–4). Harness
`setPaused` (tests/e2e/dev-fixtures.ts:9-13) asserts ok. `stepWorld` early-returns while paused
(server/src/sim/world.ts:508-511) while snapshots keep flowing (session.ts:571 stamps `paused:true`;
client input.setPaused at game.ts:393). Used today by dev-console, stoke test 2, boss setups, arenas
between-probes — all passing in RM-32 docker runs. Two coupling caveats Phase 2 helpers must encode:
(a) a second active player joining clears pause (handlers.ts:222-225; co-op rejoin 291-295), so
`createDevRoom({pause:true})` only holds in the solo window and must be re-paused + confirmed after
the last join; the solo-pause intent path shares the same `world.paused` flag (handlers.ts:742-766,
solo-gated) but the dev verb bypasses the gate. (b) `restartRun` resets `paused=false, timeScale=1`
(world.ts:442-443), so every restart must be followed by re-pause + re-pin before any assert.

**2. Pause-confirm via debug state — EXISTS-USED (server surface), ABSENT on client DebugState.**
Server dev `state` includes `paused: world.paused` and `timeScale` (dev.ts:749-750) and per-player
`invulnerable` (dev.ts:477 via playerSummaries 465-488); the pause verb reply itself carries
`paused` (dev.ts:1146), an immediate confirm. The client `EmberfallDebugState` (client/src/debug.ts:39-64)
exposes NO `paused` or `invulnerable` fields — client-side confirm is only the snapshot `paused` flag
reaching input suppression. RM-32's chapel handshake already polls dev state for
`paused && both invulnerable` (arenas.spec.ts:369-378). Phase 2 helpers must poll the server dev
`state` readback (via `__emberfallDebug.dev('state')`), never client DebugState, for pause/invuln
confirmation. No new surface needed.

**3. Discrete step verb — ABSENT (by enumeration).** The full DEV_COMMANDS set (dev.ts:187-353) is:
help, state, players, enemies, cards, loadout, log, night, skip, phase, clock, pause, timescale,
spawn, spawnAt, clear, boss, set, heal, down, revive, bleedout, hp, teleport, invuln, card, weapon,
clearCards, embers, collision, seed, restart, charge. There is no `step`. Grep for a step handler in
server/src/dev.ts and handlers returns none. `stepWorld(world, players, nowMs, dtMs)` exists only
server-side and is exercised in-process by boss node tests (stepTicks, boss.spec.ts:496-500).

**4. Stepped-clock composition — EXISTS-USED (pieces proven; assembly is Phase 2 work).** Four
existing mechanisms compose into deterministic stepped control with no new server surface:
(a) pause → timescale set while paused → unpause burst, with sim-condition polls (boss.spec.ts:247-291:
timescale 0.25 set paused, then B-6 polls `sim attackStart ≥ 300 ms`; server.ts:245 applies
`dt = TICK_MS * timeScale` to stepWorld only);
(b) fractional/tiny clock sets while paused (`clockCommand` dev.ts:1106-1132 accepts 0–3600 s decimal
via parseNumberToken 560-567, sets nightRemainingMs/dawnRemainingMs; refuses ended/other-phase) +
burst → expiry outcome predetermined in sim-ms;
(c) skip/phase/night jumps while paused (stoke.spec.ts:216-226 & 275-286; dev-console skip→dawn 86-90;
audio phase/night 205-215);
(d) in-process stepWorld caller ticks for sim-only probes (boss.spec.ts rows 14-16).
`setLongClock` (dev-fixtures.ts:88-151) already reads back remainingMs ≥ 90% of pin; at timescale 0.25
a 3600 s pin is a 4-hour wall budget, and per-segment bursts consume only their sim-time.

**5. Invulnerability re-arm — EXISTS-USED.** Client hook `invulnerable()` (debug.ts:129 →
game.ts:498-500) and server verb `invuln on` (dev.ts:1505-1525, sets state.invulnerable, replies
playerEditData + on). Harness `makeInvulnerable` (dev-fixtures.ts:49-54) covers the client side;
arenas `armServerInvulnerable` (arenas.spec.ts:157) covers the server verb. `restartRun` clears and
recreates players (world.ts:428, ensurePlayer), so both flags reset on restart — re-arm must happen
after restart, while paused, on both surfaces, before unpause. That exact ordering is the RM-32
Rework-3 chapel handshake (arenas.spec.ts:343-378) and passed locally in RM-32; its docker failures
(48516049086/48519492769 HP0/50 at arenas:326) occurred before the handshake was reached, in the
pre-restart live window this classification eliminates. One residual docker-unproven edge:
48578604062 failed at bram `#ended` never hidden during the handshake — Phase 2 must keep the
handshake's `#ended`-hidden wait bounded and fail fast with the dev-state readback attached.

**6. Unpause — EXISTS-USED.** `pause off` replies Running (dev.ts:1148); `setPaused(page,false)` is
used by every passing spec. Ordering rule proven in boss.spec.ts:249-251: set timescale while paused
first, then unpause — unpausing before the timescale lands burns 1× sim seconds on a slow runner.
Post-restart, unpause is the last handshake step (arenas:378), after re-arm + confirm.

**7. Re-arm-while-paused ordering — EXISTS-USED (locally proven pattern, docker-unproven end-to-end).**
The required sequence exists today only as the arenas chapel inline code (restartRun via click →
`setPaused true` → await #ended hidden both → `setPaused true` again → client invuln + server
`invuln on` both → poll dev state paused&&both-invuln → unpause). Phase 2 extracts it into a shared
helper (FR-4) and applies it to restart.spec.ts, whose current prepareDuo arms only the client hook
and never re-pauses (§1 row 9). No new primitive; the gap is helper extraction, in scope for Phase 2.

**8. Dev edits while paused (teleport/spawn/set/clear/charge/clock/night/skip/phase) — EXISTS-USED.**
Teleport (revive.spec.ts:119), stoke clear/set/spawn/charge/skip (216-226), boss spawn/night/clock
(203-208, 384-388), audio spawn/set/phase/night/restart (186-226), dev-console night/clock/spawn/skip
(61-90) all execute and read back pause-held in passing tests. `restart` while paused also works but
unpauses by construction (item 1b).

**9. Long-clock pin — EXISTS-USED.** `setLongClock` (dev-fixtures.ts:88-151, default 300 s, readback
via client phase/remainingMs) plus direct `clock 600/3600` sets (boss, dev-console). Max pin 3600 s
(dev.ts:1111) — at timescale 0.25 every burst segment's lifetime budget is effectively unbounded
relative to test duration, and fire pins (`set fire - hp 100`, stoke/arenas/boss) remove fuel drain
between segments.

**10. Damage/kill and down reports while paused — EXISTS-UNPROVEN (conservative: burst).**
Client `down()` (debug.ts:128) and `attackEnemy` (debug.ts:127) report over the wire independent of
stepWorld, but HP application and kill payoff feed world state consumed in stepWorld (defeat check
world.ts:597; enemy removal on tick). No passing test proves kill/wipe outcomes fully pause-held
(smoke kill and restart/revive wipes run live today); boss shoots under pause in one segment but its
payoff polls span unpaused bursts. Classification therefore keeps kill/wipe segments as bursts —
Phase 2 may probe pause-held payoff, but no probe depends on it. Not a gap.

**11. Keyboard movement/channel input while paused — ABSENT-BY-DESIGN (composition covers it).**
While `world.paused`, snapshots carry `paused:true` (session.ts:571) → client `input.setPaused`
(game.ts:393) → `handleBlur` clears held keys (input.ts:97-102) and `handleKeyDown` returns early
(input.ts:145-147). The same flag is shared by dev-pause and solo-pause. Therefore a literal
"pause held across a live keyboard movement/pew/stoke/revive-hold probe" is impossible with existing
fixtures, and attempting it would false-pass (a held key that never registers looks exactly like a
stall). Composition that preserves meaning: teleport/spawn to the segment start while paused,
confirm paused+invuln via dev state, set timescale while paused, unpause for the burst with a
sim-budget poll, re-pause. Teleport exists and is used (revive.spec.ts:119; dev.ts teleport verb).
This is the one place the plan's literal P2.T2.1 wording ("hold pause across live movement/pew
probes") must be read as pause-held-between-segments + burst-through-segment; flagged in §3.

**12. Snapshot/DOM/toast assertions while paused — EXISTS-USED.** Snapshots flow while paused
(world.ts:507-511 comment + session.ts:571); client timers (toasts, overlays) are DOM-side. Proven:
boss warning poll paused (208), dev-console assertions paused (68-84), stoke-2 toast/fire/charge
polls after paused skip (275-286), audio telemetry reads. Host/revive toast readbacks convert
without change of meaning.

**Fixture-gap verdict (P1.T2.2):** no primitive is missing that blocks any probe. The discrete step
verb is absent (item 3) but item 4's composition covers every stepped need; pause-held keyboard
input is absent by design (item 11) but teleport+burst covers every movement/channel segment at
equal or stronger proving power (position/channel outcomes polled on sim conditions, lifetime
pinned). No dev-surface expansion is required, so the Phase 1 hard gate ("gap → stop-and-report
before Phase 2") is not triggered.

## 3. GO / NO-GO for Phase 2

**GO — under the existing-fixtures-only guardrail, with two binding conditions:**

1. **Burst composition, not literal pause-held keyboard segments.** Phase 2 helpers hold
   pause-confirmed state across setup and assertions and run keyboard/channel/kill segments as
   unpaused bursts (timescale set while paused, sim-budget polls, re-pause after). A helper that
   holds pause during a `holdKeyUntil` segment would weaken the probe (item 11) and must not ship.
   If the tower instead requires literal pause-across-movement as written in plan P2.T2.1, that
   sub-goal is NO-GO with existing fixtures — it would need a new server/client surface (input
   accepted while paused), which this track's guardrail forbids without a tower decision. The
   classification in §1 is written so Phase 2 can proceed on the burst reading without any tower
   decision, because probe meaning is preserved.
2. **Shared helpers encode the orderings proven above:** re-pause + dev-state confirm after every
   join/rejoin/restart (items 1, 7); timescale-while-paused before unpause (item 6); client+server
   invuln re-arm while paused before post-restart unpause (items 5, 7); 3600 s clock pin + fire pin
   across each converted sequence (items 4, 9); pause-confirm polled on server dev `state`, not
   client DebugState (item 2).

LIVE rows (#8 Esc, #17 20 Hz, #21 reconnect) stay live in Phase 2 by meaning; Phase 3 adds stepped
lifetime coverage beside them rather than converting them. No skip/quarantine/expected-fail is
introduced by any classification (NFR-2).

## 4. Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| audit | native read/grep/glob over spec.md, plan.md, tech-stack, workflow, typescript styleguide, RM-32 phases 1-4, harness, all tests/e2e specs, server/client dev surface | 0 | Full inventory inputs gathered; see §5 paths |
| audit | `git rev-parse HEAD` | 0 | 6bc2c6bdcdc6cd753cb62f4ddfbdb1278ecdf6fc (matches brief base) |
| verify | `bun run verify` | 0 | typecheck clean (286 files), lint clean, format check clean (313 files), unit 1611/1611 passed, build ok; no code changed this phase (worktree needed a one-time `bun install` first) |

## 5. Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | §1 inventory covers every probe sequence with disposition + rationale; fixture-gap check recorded | This file §1 (28/28 tests, per-row rationale + RM-32 run links), §2 per-primitive sufficiency with file evidence, §3 explicit GO | verified |
| FR-1 | Every probe classified must-run-live vs clock-controlled, reusing RM-32 evidence | §1 dispositions + RM-32 column citing runs 48490484344, 48494596054, 48516049086, 48519492769, 48578604062, 48585543773 and phase 1-4 artifacts; agreement/disagreement stated per row family | verified |
| FR-2 (gate only) | Existing dev fixtures confirmed sufficient for pause/step control before Phase 2 converts anything | §2 items 1-12; step absent-as-verb but composed (item 4); no missing primitive blocks any probe; GO with conditions in §3 | verified |

## 6. Evidence paths

- This report: conductor/tracks/20261211-e2e-probe-clock-control/verification/phase-1.md
- Track contract: conductor/tracks/20261211-e2e-probe-clock-control/spec.md, plan.md (Phase 1)
- RM-32 base: conductor/tracks/20261210-e2e-flake-hardening/verification/phase-1.md (inventory),
  phase-2.md (poll/budget hardening), phase-3.md (Reworks 1-3), phase-4.md (blocked diagnoses, run tables)
- Harness audited: tests/e2e/dev-fixtures.ts, tests/e2e/fixtures.ts, tests/e2e/run-smoke.ts
- Specs audited: tests/e2e/arenas.spec.ts, stoke.spec.ts, smoke.spec.ts, restart.spec.ts, boss.spec.ts,
  revive.spec.ts, reconnect.spec.ts, host.spec.ts, audio.spec.ts, art.spec.ts, dev-console.spec.ts
- Dev surface audited: server/src/dev.ts (DEV_COMMANDS:187, clockCommand:1106, pauseCommand:1133,
  timescaleCommand:1149, invulnCommand:1505, stateData:736), server/src/sim/world.ts (restartRun:404,
  stepWorld:487, paused return:508, defeat:597), server/src/server.ts:245 (timescale dt),
  server/src/handlers.ts:222-225/291-295 (join/rejoin unpause), 742-766 (solo pause),
  server/src/session.ts:571 (snapshot paused), server/src/sim/revive.ts:43, server/src/sim/stoke.ts:34-52,
  client/src/debug.ts:39-133, client/src/game/input.ts:97-147, client/src/game.ts:393/498-500

## 7. Deviations

- None. No files outside Touches were modified; no code changes were made. The §3 burst-composition
  reading of plan P2.T2.1 ("hold pause across live movement/pew probes") is a Phase 2 design
  constraint recorded for the primary/tower, not a deviation executed here: Phase 1 changes nothing,
  and the literal reading is flagged as NO-GO-with-existing-fixtures so the decision is explicit
  before Phase 2 starts.

## 8. Notes

- The load-bearing mechanism is input suppression under shared `world.paused` (session.ts:571 →
  input.ts:145): any Phase 2 helper that asserts movement while paused proves nothing. Helpers must
  treat pause as a between-segments state and bursts as first-class segments with sim-budget polls
  (boss B-6 pattern, boss.spec.ts:253+).
- `restartRun` resets paused/timescale/players (world.ts:428-451): post-restart sequences need the
  full re-pause → re-pin clock/timescale → re-arm both invuln surfaces → dev-state confirm →
  unpause handshake (arenas.spec.ts:343-378), extracted once and shared (FR-4). restart.spec.ts
  currently arms only client invuln and never re-pauses — highest-risk conversion, do first.
- RM-32 run 48578604062's bram `#ended`-never-hidden failure inside the handshake is the one
  docker-unproven edge left; Phase 2's helper should surface dev-state readback on that wait so a
  recurrence is diagnosable in one run.
- The inventory agrees with RM-32 phase-4: the six docker runs failed on lifetime
  exposure (smoke fire HP0 48490484344; post-restart HP0/50 48494596054; chapel HP0/50
  48516049086/48519492769; #ended-hidden 48578604062; pre-restart ended + stoke distance/flare
  48585543773), never on a product timing bug. Every CONTROLLED-BURST row removes cumulative-lifetime
  exposure; the three LIVE rows are short, solo, or in-process.

## Primary verification

- Command: `bun run verify` (run by primary on HEAD `66e3094`)
- Exit code: 0
- Result: pass — typecheck clean (286 files), lint clean, format clean (313 files), unit 1611/1611, build ok.
- Deterministic guard: `phase_guard.py --track 20261211-e2e-probe-clock-control --phase 1 --reported-commits 66e3094` → `ok: true`, working tree clean, no state/secret violations, changed files = evidence file only, `can_squash: true` (single commit `66e3094`, no squash needed).
- Primary note: §3 GO conditions accepted for Phase 2 — burst composition (pause-confirmed setup/asserts, timescale bursts for keyboard segments, 3600 s clock + fire pins held across sequences); literal pause-held keyboard segments are NO-GO with existing fixtures and would false-pass (input suppressed while paused). No dev-surface expansion. This interpretation is carried into the tower report at awaiting-merge.

