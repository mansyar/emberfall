# Emberfall Playtest Protocol

Reusable facilitator protocol for a four-player family session on the production
build. Copy the log template for each new session; this file does not change
between sessions.

- Production URL: <https://emberfall.ansyar-world.top>
- Session length: 40–60 minutes, hard stop at 60.
- Players: four total, one is the host.
- No recordings. First names or Discord handles only.

## 1. Setup checklist

Before the session, the host confirms every line:

- [ ] Production URL opens and shows the lobby in a desktop browser.
- [ ] Four players are available; one has agreed to host.
- [ ] Everyone is in the same Discord voice channel.
- [ ] Everyone is on a desktop browser at 1280×720 or larger.
- [ ] The host has a notes tool open (this log or a shared text file) with a clock.
- [ ] The known issues below have been read aloud (or pasted into Discord).
- [ ] The host creates the room and shares the four-character code privately.
- [ ] All four players are listed in the lobby before the host starts.
- [ ] No code, tuning, or deploy changes are made for the rest of the session.

## 2. Session script

| Time | Block | What happens |
| --- | --- | --- |
| 0–5 min | Lobby and controls | Join with the code, confirm all four names, read the controls card and the known issues aloud, start the run. |
| 5–55 min | Play | Run nights 1–10. The host logs each night at dawn and any restart or drop as it happens. |
| 55–60 min | Debrief | Stop play, ask the five questions, record answers in the log. |

Stop early at victory, at defeat, or at the 60 minute cap, whichever comes first.
A run that ends early is data, not a failed session.

## 3. Controls card

- **Move** — `WASD` (arrow keys also work).
- **Aim** — mouse.
- **Fire** — hold the left mouse button.
- **Dash** — `Space`.
- **Revive** — hold `E` within 24 px of a downed ally. The channel is 1.5 s with
  two players and shorter with three or four.
- **Help** — tap `Q` while downed to ping your position.
- **Pause** — `Esc` opens the menu. In co-op the run keeps going; there is no
  team pause.
- **Reload** — automatic when the magazine empties (12 rounds, 1.2 s); there is
  no manual reload.
- **Dawn cards** — pick one of three with `1`, `2`, or `3`; choosing readies you.
- **Downed** — you become a wisp at 40% speed and cannot attack. A teammate must
  hold `E` to revive you before the 20 s bleedout ends.

## 4. Known issues

Read these aloud before the first night:

- No stoke or dawn flare yet: the fire only takes damage during the night and
  heals at dawn.
- One weapon (the pistol) and one arena (the campsite).
- No reconnect: a closed socket ends that player's run for the session.
- Eight upgrade cards only.
- No audio or music.
- Damage is client-reported; the server bounds it but does not simulate it.
- No bosses; nights 5 and 7 use trash placeholders.
- No settings or run history. The end-of-run overlay shows only nights, kills, and revives.

## 5. Restart procedure

Blocker policy, verbatim: **log the defect, restart the room, and change no code
or tuning mid-session.**

When a run-ending defect or a drop occurs:

1. Record the time and the trigger in the log (restarts or drops table).
2. The host creates a fresh room.
3. Share the new four-character code in Discord.
4. Everyone reloads and rejoins with the new code.
5. Restart from night 1 — there is no checkpoint or state to recover.
6. Continue if time remains; otherwise go to the debrief.
7. Do not change code, content, tuning, or the deploy during the session. A
   run-ending defect becomes its own bug track after the session.

## 6. Debrief questions

Ask each participant, in order, right after play:

1. Fun: rate the session 1–5. Why that number?
2. Best moment: what was the high point?
3. Worst or most confusing moment: what frustrated or puzzled you?
4. Revive feel: was the revive too slow, about right, or too fast?
5. Would you play again next week? Why or why not?

Record answers per player. If someone cannot answer, note the reason.

## 7. Log template and rerun notes

Copy [`session-1/log.md`](session-1/log.md) to a new `session-N/log.md` for each
session. Fill the header, the deploy proof, the per-night table, restarts and
drops, and the four debrief slots.

What carries over between sessions:

- This protocol, the controls card, and the known-issues list (edit only when the
  build changes).
- The five debrief questions.
- The severity scale and dispositions used by the findings report.
- The blocker policy.

What is replaced each session:

- The session log and all its tables.
- The findings report (`session-N/findings.md`).
- The deploy proof (re-probe the production URL for the build under test).
