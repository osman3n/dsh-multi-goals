# Multi-goals for DeepSeek Harness

A goal board for DSH that extends the built-in `/goal`. DSH's own goal is the
**main goal**; the board adds a flat, ordered list of **side goals** with status
and a working note underneath it. Set and adjust them from chat (the model
proposes, you confirm), directly in the board above the composer, or with the
extended `/goal` command (`/goal side ...`). While the built-in goal is active,
DSH's own goal rounds keep the session going: on each round the agent reads the
board and works the topmost open side goal under the main goal.

The plugin does not create a second goal or a second round driver while DSH's
goal service is present. On a host without that service the board falls back to
its own stored main goal and its own round button.

## What you get

- **One compact bar above the composer** — styled like the built-in goal bar.
  Like DSH's own goal bar, it is **only there when a goal is in play**: an
  empty board (no DSH goal, no side goals, no pending proposal, no run)
  renders nothing at all — and neither does a session without a timeline. Create a goal with
  `/goal <objective>`, `/goal side add <title>`, the agent's tools, or accept a
  proposal in the bar — from then on the bar is visible. If the last goal,
  proposal and run are cleared, the bar disappears again. It reads
  `Ongoing goal · <main goal>` (DSH's goal objective; or
  `Side goals · <next goal>` when no main goal is set), with the `done/total`
  count, one ▶ / ■ round button only when the plugin's own run driver is in
  use, and a chevron that opens or closes the
  board. The whole left part of the bar is also a button, so one click is
  enough. `Esc` or a click outside closes the panel. The bar takes the same
  responsive size as the built-in goal bar: 36 px tall, centered, as wide as
  the composer card and narrower on small windows, with long text truncated
  by an ellipsis so the row never wraps or grows.
- **One row, not three** — while the plugin is enabled, DSH's own goal row and
  its timeline task row are folded into this one bar (their entries are
  shadowed, so the composer no longer shows separate goal, timeline and
  multi-goal rows). The bar now also carries:
  - the **timeline task strip** when the session has a timeline: a thin
    progress track and percent, measured the way the timeline panel measures
    its tree (non-retired leaves, `timeShare` weights, `100.00%` only when
    done, and the same active / blocked / paused / done colors). Clicking the
    strip opens the timeline panel.
  - the built-in **main-goal controls**: pencil (opens the board at the main
    goal editor), trash (clear — asks `Clear the main goal?` with **Keep** /
    **Clear** right in the row; side goals and the timeline are untouched),
    and pause / resume (pause stops the built-in goal in place; resume re-arms
    a paused, blocked or inactive goal, or starts a fresh built-in goal from a
    done one). A done main goal shows no pause button.
- **Main goal** — DSH's built-in goal. `/goal <objective>` creates it,
  `/goal edit <objective>` changes it, `get_goal` / `update_goal` are the
  model's tools for it. The board is a second window on the same goal: the
  pencil edits its objective, the checkbox marks it done (or reopens it as a
  fresh built-in goal with the same objective), and the row shows its phase,
  activation and built-in round count (`Built-in goal (active) · 2/50 rounds`).
  When DSH's goal is paused or blocked, the board says so; resuming via
  `/goal resume`, the row's pause/resume button, or the board re-arms the same goal.
  The plugin's agent tools cannot complete or rewrite the main goal.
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
- **Rounds come from DSH's goal** — with the built-in goal active, its own
  round driver starts the next turn whenever the agent goes idle. The agent's
  system guidance says: the built-in goal is the main goal, the board holds
  the side goals, work them top-first and report with `multi_goal_set`; mark
  the main goal complete only when its objective is actually achieved and
  every side goal is done. The plugin does not start a second round: its ▶ / ■
  buttons are hidden while the built-in goal service is present, and
  `startRun` refuses (or stops an older run) while the built-in goal is active
  and armed. So one activation of `/goal` is enough to drive both the main goal
  and the side-goal list.
- **Legacy unattended run** (hosts without the goal service) — press the round
  ▶ button and the plugin works the side goals one at a time in the same
  session: the topmost open goal first. Each round is a normal agent turn
  started by the plugin, carrying a `<multi_goal_round>` prompt naming the round
  number, the main goal, the goal for this round and the board state. The
  model reports back with `multi_goal_set` (status/note). The run waits for the
  agent to go idle; a round that ends without closing its goal continues with
  the same goal; after several rounds without any board change the run stops
  and reports what stalled. It also stops when the round limit is reached, when
  no open side goal remains, or when you press the ■ button. While a run is
  active, ⏸ pauses scheduling: the round in flight finishes, no new round
  starts, and the round budget stays. ▶ resumes the same run. The bar shows
  `Round n/m` while running. In this mode the main goal lives in the plugin's
  store and only you can mark it done.
- **Safe model updates** — the model's tools cannot create, delete, clear,
  confirm a proposal, switch the mode, or start/stop a run. Marking a goal done
  or blocked through the tool requires a non-empty note (evidence or reason),
  and the main goal can only be closed by you.

## Install

No build step and no runtime dependencies. Install the bundle straight from
GitHub with DSH's plugin CLI (it forwards to pnpm inside the profile):

```powershell
dsh plugin add github:osman3n/dsh-multi-goals
```

or use the `plugin_manager` tool with action `install_bundle` and
`github:osman3n/dsh-multi-goals` as the target. For a local checkout, install
from that folder instead (as a local link). Then reload the browser page. The
bar stays hidden until the board has a goal, a pending proposal or a run (see
above), and it reappears as soon as there is something on the board. The bundle
is also listed as **Multi-goals** in the plugin list.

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

### The extended `/goal` command

The plugin registers a per-agent `/goal` that keeps every built-in form and
adds side-goal subcommands. It is mounted in each agent's own scope layer, so
the built-in `/goal` definition itself is untouched and the plugin's copy
disappears with the agent or when the plugin unloads.

| Command | Effect |
| --- | --- |
| `/goal` | Show the built-in goal (status, rounds, activation) and the side-goal list. |
| `/goal <objective>` | Create the built-in goal. If one is active/paused/blocked, the command reports that; use `edit` or `clear` first. |
| `/goal edit <objective>` | Change the built-in goal's objective. |
| `/goal pause` · `/goal resume` | Pause or re-arm the built-in goal. |
| `/goal clear` | Clear the built-in goal **and** the side goals of the active scope. |
| `/goal side` · `/goal side list` | List side goals with numbers, status, note and the next one. |
| `/goal side add <title>` | Append a side goal (max 50, unique titles). |
| `/goal side done <n>` · `reopen <n>` | Mark side goal n done (from the command you are the user, so no note is required) or pending again. |
| `/goal side remove <n>` | Delete side goal n. |
| `/goal side top <n>` | Move side goal n to the top (the work order; priorities are not a separate field). |

Indexes `n` are the 1-based positions shown by `/goal side`. Anything that is
not a control word or a side subcommand is still an objective: `/goal side
quest to mars` creates a built-in goal with that text. Side-goal ordering also
works from the board (arrows, drag, `Auto`).

### Model tools

| Tool | What it does |
| --- | --- |
| `multi_goal_status` | Reads the board: DSH's goal as the main goal (with phase/activation/rounds), side goals in order with ids/status/note, pending proposal, run state. |
| `multi_goal_propose` | Stores a `replace` or `append` proposal for **your** confirmation. A proposed `mainGoal` becomes the built-in goal's objective when confirmed (empty clears it); leaving it out on `replace` keeps DSH's current objective. Goals are listed in the intended order. |
| `multi_goal_set` | Updates one goal's status and/or note. Side goals: pending, in_progress, done (needs evidence note), blocked (needs reason note). Main goal: `active` only, no note — its objective, completion and rounds belong to DSH's built-in goal tools (`update_goal`). |
| `multi_goal_reorder` | Moves a side goal `up`, `down` or to the `top`; only allowed when the user has turned the `Auto` switch on. |

## Storage and privacy

State lives in one JSON file under the DSH home directory:

```
%USERPROFILE%\.dsh\multi-goals\goals.json     (or $DSH_HOME/multi-goals/goals.json)
```

It contains only the side-goal board: titles, notes, statuses, list order,
scopes and small per-session preferences. The built-in main goal is stored by
DSH in its own session state, not in this file. Writes are atomic (temp file +
rename) and re-read on startup. Run progress, the in-flight round and pending
proposals are process memory only. Delete the file to reset the side-goal
board.

Limitation: the workspace/project scopes are shared through that one file on
this host; there is no cross-machine sync. A session's own scope preference is
remembered by session id; the workspace label comes from the session's working
directory service at the time goals are saved.

## Configuration

Optional keys in the bundle's config (`cordis.patch.yml` / plugin settings):

| Key | Default | Meaning |
| --- | --- | --- |
| `defaultMaxRounds` | `256` | Legacy mode only: default round budget for a pressed **▶** (1–1000). With DSH's goal the built-in `maxGoalRounds` applies. |
| `blockAfterStalledRounds` | `5` | Legacy mode only: auto-pause a run after this many consecutive rounds that change nothing on the assigned goal (1–100). |
| `defaultScope` | `session` | Scope used for a brand-new session. |

## Development

```
node --check index.js client.js           # syntax
npm test                                  # node:test unit tests (46 tests)
```

Source layout:

- `index.js` — host entry (registers tools and the remote service)
- `lib/domain.js` — pure goal rules (statuses, order, proposals, completion)
- `lib/store.js` — JSON persistence under the DSH home directory
- `lib/goals.js` — service: user actions, proposals, round driver, event wiring
- `lib/tools.js` — the four model-facing tools
- `lib/command.js` — the extended `/goal` command (grammar, executor, per-agent mounting)
- `lib/render.js` — plain-text board and round prompt renderers
- `lib/remote.js` — typed remote descriptors used by the client
- `client.js` — browser module: the goal bar + board panel
- `cordis.patch.yml` — bundle activation insert
- `test/` — unit tests (`node --test`)

## Known limits

- Two levels, one list: DSH's single goal as the main goal plus an ordered list
  of side goals. Order is the only priority; there is no separate priority
  field.
- The extended `/goal` shadows the built-in command inside each live agent's
  scope. If another plugin also shadows `/goal` for the same agent, the later
  registration wins in that layer; removing this plugin restores DSH's own
  `/goal`.
- Built-in goal rounds stop on their own rules (`maxGoalRounds`, blocking,
  pausing). The board only reads that state; it does not raise the round cap.
  Use `/goal edit` / the built-in goal bar or `update_goal` when a bigger cap
  is needed.
- Legacy runs start only from the bar/footer button; the model cannot start a
  run by itself.
- A legacy run uses the session's own agent. If the session has never been
  used, the board explains there is no live agent yet — send any chat message
  once.
