# Multi-goals for DeepSeek Harness

A goal board for DSH: one **main goal** for the project's overall direction and a
flat, ordered list of **side goals** with status and a working note. Set and
adjust them from chat (the model proposes, you confirm) or directly in the board
above the composer. Optionally let DSH work through the side goals on its own,
one at a time, until each one is done or blocked.

This plugin is additive: it does not replace or interfere with the built-in
`/goal` and single-goal tools.

## What you get

- **One compact bar above the composer** — styled like the built-in goal bar.
  It reads `Ongoing goal · <main goal>` (or `Side goals · <next goal>` when no
  main goal is set), with the `done/total` count, a round indicator while a
  run is active, one round ▶ / ■ button, and a chevron that opens or closes the
  board. The whole left part of the bar is also a button, so one click is
  enough. `Esc` or a click outside closes the panel. The bar takes the same
  responsive size as the built-in goal bar: 36 px tall, centered, as wide as
  the composer card and narrower on small windows, with long text truncated
  by an ellipsis so the row never wraps or grows.
- **Main goal** — the overall direction. It has an optional note and is marked
  done **only by you** (the checkbox in the board). The model can read it and
  propose changes, but it never closes it.
- **Side goals** — concrete pieces of work in a list, each with:
  - **status**: pending, in progress, done, blocked,
  - **note**: the evidence for done, the reason for blocked, or a progress note,
  - **position**: the list order is the priority. The topmost open goal is the
    one worked next (it carries a small `Next` badge).
  A goal that is blocked is skipped by runs and kept visible (`!`); click it to
  retry when the blocker is gone. Done goals stay on the board (strike-through).
  Clicking the circle marks a goal done, or reopens it.
- **Order ownership** — the footer `Auto` switch chooses `manual` (off: the list
  order is yours) or `agent` (on: the model may move side goals with its
  `multi_goal_reorder` tool). You can always use the ↑ ↓ arrows on a row; a new
  goal is appended at the end. Off by default; the switch is disabled until a
  list exists. Auto only lets the model re-order; it never changes titles,
  statuses or scope.
- **Scopes** — choose where the list lives:
  - **Session** (default): private to the current session,
  - **Workspace**: shared by every session opened on the same workspace,
  - **Project**: shared by every session in the same working directory.
  Switching scope carries the current list into the target scope when that
  scope is still empty; the session scope keeps its own copy.
- **Propose → confirm** — in chat the model calls `multi_goal_propose` when you
  state goals or ask it to restructure them. A proposal card appears at the top
  of the board; nothing changes until you press **Confirm** (or **Dismiss**).
  Accepted proposals are applied with `replace` (new list) or `append` (add the
  missing titles) semantics.
- **Unattended run** — press the round ▶ button and DSH works the side goals one
  at a time in the same session: the topmost open goal first. Each round is a
  normal agent turn started by the plugin, carrying a `<multi_goal_round>`
  prompt naming the round number, the main goal, the goal for this round and
  the board state. The model reports back with `multi_goal_set` (status/note).
  The run waits for the agent to go idle; a round that ends without closing its
  goal continues with the same goal; after several rounds without any board
  change the run stops and reports what stalled. It also stops when the round
  limit is reached, when no open side goal remains, or when you press the ■
  button. While a run is active, ⏸ pauses scheduling: the round in flight
  finishes, no new round starts, and the round budget stays. ▶ resumes the
  same run. The bar shows `Round n/m` while running (dimmed without the pulse
  when paused). When only the main goal is left open it is yours to judge and
  mark done.
- **Safe model updates** — the model's tools cannot create, delete, clear,
  confirm a proposal, switch the mode, or start/stop a run. Marking a goal done
  or blocked through the tool requires a non-empty note (evidence or reason),
  and the main goal can only be closed by you.

## Install

Build from this folder (no build step, no runtime dependencies) and install the
bundle with the DSH plugin manager:

```powershell
dsh plugin install "C:\Users\osman_lam\Projects\Basic\dsh-multi-goals"
```

or use the `plugin_manager` tool with action `install_bundle` and this folder as
the target. Then reload the browser page. The bar appears above the composer in
every conversation (including a fresh one). The bundle is also listed as
**Multi-goals** in the plugin list.

> The plugin ships its own host service and client module. It does not import
> DSH-internal packages at runtime, so a linked development checkout works.

## Day-to-day use

- **Tell the agent what you want** — “My main goal is to ship the QA harness v1.
  Side goals in this order: stabilize the login flow, then cut the pytest
  runtime.” The model proposes; confirm in the board.
- **Or use the board directly** — the chevron (or the bar itself) opens the
  panel: `+ Add main goal` when there is none, the pencil next to the main goal
  to edit it, `+ Add side goal`, then ✓ save / × cancel inline. Use the ↑ ↓
  arrows on a side-goal row to change the work order, or drag a row itself
  (anywhere except its buttons; the six dots are only a hint) to any position
  (a brand-colored line marks where it lands). The
  pencil and trash icons are always visible beside the arrows. Press `Enter`
  in the main-goal editor (Shift+Enter for
  a new line) or click ✓. Goals need a unique title (up to 300 characters); at
  most 50 side goals per scope.
- **Start a run** — with at least one open side goal (pending or in progress),
  press the round **▶** in the bar or footer. While a run is active a message
  from you is still a normal user message; the plugin only schedules the next
  round once the agent is idle again. While the run is active the play button
  turns into a pause button; press it to hold further rounds (the in-flight
  round finishes) and press play again to resume where the run left off. The
  square button stops the run for good. The run state is per session and stops
  when the session's agent is disposed. Rounds count toward the built-in
  goal-round limits only when you use `/goal` yourself; the multi-goal driver
  has its own per-run round limit (`defaultMaxRounds`, config default 256) and
  its own stall limit (`blockAfterStalledRounds`, default 5) so a stray run
  cannot loop forever.
- **Scope switch** — the `Goals scope` select at the left of the footer (Session
  / Workspace / Project). Lists are persisted on disk immediately.

### Model tools

| Tool | What it does |
| --- | --- |
| `multi_goal_status` | Reads the board (main goal, side goals in order with ids/status/note, pending proposal, run state). |
| `multi_goal_propose` | Stores a `replace` or `append` proposal for **your** confirmation. Can also propose the main goal. Goals are listed in the intended order. |
| `multi_goal_set` | Updates one goal's status and/or note. Side goals: pending, in_progress, done (needs evidence note), blocked (needs reason note). Main goal: note or `active` only — done is user-only. |
| `multi_goal_reorder` | Moves a side goal `up`, `down` or to the `top`; only allowed when the user has turned the `Auto` switch on. |

## Storage and privacy

State lives in one JSON file under the DSH home directory:

```
%USERPROFILE%\.dsh\multi-goals\goals.json     (or $DSH_HOME/multi-goals/goals.json)
```

It contains only what you typed into the board: goal titles, notes, statuses,
list order, scopes and small per-session preferences. Writes are atomic (temp
file + rename) and re-read on startup. Run progress, the in-flight round and
pending proposals are process memory only. Delete the file to reset everything.

Limitation: the workspace/project scopes are shared through that one file on
this host; there is no cross-machine sync. A session's own scope preference is
remembered by session id; the workspace label comes from the session's working
directory service at the time goals are saved.

## Configuration

Optional keys in the bundle's config (`cordis.patch.yml` / plugin settings):

| Key | Default | Meaning |
| --- | --- | --- |
| `defaultMaxRounds` | `256` | Default round budget for a pressed **▶** (1–1000). |
| `blockAfterStalledRounds` | `5` | Auto-pause a run after this many consecutive rounds that change nothing on the assigned goal (1–100). |
| `defaultScope` | `session` | Scope used for a brand-new session. |

## Development

```
node --check index.js client.js           # syntax
npm test                                  # node:test unit tests (26 tests)
```

Source layout:

- `index.js` — host entry (registers tools and the remote service)
- `lib/domain.js` — pure goal rules (statuses, order, proposals, completion)
- `lib/store.js` — JSON persistence under the DSH home directory
- `lib/goals.js` — service: user actions, proposals, round driver, event wiring
- `lib/tools.js` — the four model-facing tools
- `lib/render.js` — plain-text board and round prompt renderers
- `lib/remote.js` — typed remote descriptors used by the client
- `client.js` — browser module: the goal bar + board panel
- `cordis.patch.yml` — bundle activation insert
- `test/` — unit tests (`node --test`)

## Known limits

- Two levels, one list: a single main goal plus an ordered list of side goals.
  Order is the only priority; there is no separate priority field anymore.
- Runs start only from the bar/footer button; the model cannot start a run by
  itself.
- A run uses the session's own agent. If the session has never been used, the
  board explains there is no live agent yet — send any chat message once.
