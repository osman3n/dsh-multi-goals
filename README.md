# Multi-goals for DeepSeek Harness

Set one **main goal** and as many **side goals** as you need. Put them in priority order, and the agent works through them top first — one goal per round.

![The multi-goals panel above the composer: a main goal, three ordered side goals and a timeline progress strip in the bar](docs/preview.png)

<sub>Preview with sample data.</sub>

## Install

```powershell
dsh plugin add github:osman3n/dsh-multi-goals
```

Then reload the page. No build step, no dependencies. The bar stays hidden until the board has something on it.

## Use

Click the bar above the composer to open the board.

- **Main goal** is what the session is aiming at. It is DSH's built-in goal, so the board edits that same goal: tick the circle to complete it, use the pencil to change the text.
- **Details** in the main-goal header unfolds the round counter and any note the agent wrote on the goal. It starts folded, and the page remembers whether you opened it.
- **Side goals** are the smaller steps alongside it. Drag a row (or use ↑ ↓) to set the order, top first. The first open goal carries the **Next** badge. Tick a goal to mark it done; a blocked goal stays visible with `!` and can be retried with a click.
- **Scope** keeps the list to this Session, the whole Workspace, or a Project.
- **Auto** on means the agent may reorder side goals; off means only you set the order.
- **Timeline** shows your task-tree progress in the same bar. Click it to open the timeline panel.

The bar also folds in the built-in goal's controls: pause/resume, edit (pencil) and clear (trash, asks first).

### How the work runs

While the built-in goal is active, DSH's own goal rounds keep the session going. On each round the agent reads the board and works the topmost open side goal, then updates it with a short note (evidence for done, the reason for blocked).

When the last open side goal is marked done, the board completes the active main goal too, so DSH's goal rounds stop with the work. A paused or blocked main goal is left as you set it. When every goal is done the bar reads **All goals done**.

The plugin does not start a second round driver. On a host without DSH's goal service, the board falls back to its own stored main goal and shows its own ▶ run button (with pause and stop).

### With the agent

Just say what you want, for example *"My main goal is to ship v1. My side goals: write the release notes, then update the docs."* The agent files a **proposed change** on the board; nothing changes until you press **Confirm**.

The agent reads and updates the board through `multi_goal_status`, `multi_goal_propose`, `multi_goal_set` and `multi_goal_reorder`. It cannot complete the main goal with `multi_goal_set` (the built-in `update_goal` is the way), delete goals, or confirm its own proposals. Marking the last open side goal done completes the active main goal.

### `/goal` shortcuts

`/goal` or `/goal side list` shows the board. The built-in `/goal` forms still work; side goals add:

| Command | Effect |
| --- | --- |
| `/goal side add <title>` | append a side goal |
| `/goal side done <n>` / `reopen <n>` | tick / untick goal *n* |
| `/goal side top <n>` | move goal *n* to the top |
| `/goal side remove <n>` | delete goal *n* |

## Good to know

- Goals live in `~/.dsh/multi-goals/goals.json` (`$DSH_HOME/multi-goals/goals.json`); nothing leaves your machine.
- Order is the priority. Up to 50 side goals per scope.

## Development

```powershell
npm test
node --check index.js client.js
```

MIT
