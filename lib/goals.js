/**
 * Multi-goals service: state, user actions, proposals, and the unattended round driver.
 *
 * Rounds run in the same session as the user: each round is a normal agent turn
 * started with agent.followup(message) whose source is `multi-goals` (never a
 * fabricated human message). The driver waits for the agent to go idle and for
 * the goal to be closed (done or blocked) before it assigns the next goal.
 * Side goals are worked in list order, top first. When the user switches Auto
 * on (`priorityMode: 'agent'`), the model may reorder the list with its tool.
 * There is no way for the model to confirm a proposal or change the mode.
 */

import {
  MAX_GOALS,
  SCOPES,
  allSideGoalsDone,
  applyProposal,
  buildProposal,
  cleanText,
  createSet,
  errorText,
  goalCounts,
  isComplete,
  isPriorityMode,
  nextSideGoal,
  moveGoal as moveGoalRule,
  moveGoalTo as moveGoalToRule,
  setGoalStatus,
  setMainText,
  setPriorityMode,
  addGoal as addGoalRule,
  editGoalTitle,
  removeGoal as removeGoalRule,
  requireSet,
  sortedGoals,
  touch
} from './domain.js';
import { GoalStore } from './store.js';
import { renderRoundPrompt } from './render.js';

const MAX_ROUNDS_CEILING = 1000;

function clampInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export class MultiGoalService {
  constructor(ctx, config = {}) {
    this.ctx = ctx;
    this.config = config && typeof config === 'object' ? config : {};
    this.store = new GoalStore();
    this.runtimes = new Map();
    this.agents = new Map();
    this.installed = false;
  }

  defaultMaxRounds() {
    return clampInt(this.config.defaultMaxRounds, 256, 1, MAX_ROUNDS_CEILING);
  }

  stallLimit() {
    return clampInt(this.config.blockAfterStalledRounds, 5, 1, 100);
  }

  install() {
    if (this.installed) return;
    this.installed = true;
    const on = (event, handler) => {
      try {
        this.ctx.on(event, handler);
      } catch (error) {
        console.warn(`[multi-goals] could not listen to ${event}:`, errorText(error));
      }
    };
    // The host emits these events with payload objects: `{ agent }` for
    // created/disposed and `{ agent, status }` for status. Accept a bare agent
    // as well so unit tests and unusual callers keep working.
    const agentOf = (payload) => (payload && typeof payload === 'object' && 'agent' in payload ? payload.agent : payload);
    on('agent/created', (payload) => this.noteAgent(agentOf(payload)));
    on('agent/status', (payload) => {
      const agent = agentOf(payload);
      const status = payload && typeof payload === 'object' && typeof payload.status === 'string' ? payload.status : agent?.status;
      this.noteAgent(agent);
      if (agent && status === 'idle') this.onAgentIdle(agent);
    });
    on('agent/disposed', (payload) => this.onAgentDisposed(agentOf(payload)));
  }

  // ------------------------------------------------------------------ identity

  noteAgent(agent) {
    if (!agent) return null;
    let sid = '';
    try { sid = agent.session?.id ?? ''; } catch { }
    if (!sid) sid = agent.sessionId ?? agent.id ?? '';
    if (!sid) return null;
    this.agents.set(sid, agent);
    // Remember the workspace so the board can still label (and key) it when
    // the agent object is not handy during a plain remote snapshot.
    try {
      const workspace = this.workspaceOf(agent.session);
      if (workspace) {
        const pref = this.store.pref(sid);
        if (pref.workspace !== workspace) this.store.setPref(sid, { workspace });
      }
    } catch (error) {
      // Never let bookkeeping break an agent event.
    }
    return sid;
  }

  sessionIdOf(agent) {
    return agent?.session?.id ?? agent?.sessionId ?? agent?.id ?? '';
  }

  agentFor(sessionId) {
    let found = this.agents.get(sessionId) ?? null;
    try {
      const fresh = this.ctx.agents?.get?.(sessionId);
      if (fresh) found = fresh;
    } catch { }
    if (!found) {
      try {
        const list = this.ctx.agents?.list?.() ?? [];
        for (const candidate of list) {
          if (this.sessionIdOf(candidate) === sessionId) { found = candidate; break; }
        }
      } catch { }
    }
    if (found) this.noteAgent(found);
    return found;
  }

  workspaceOf(session) {
    if (!session) return '';
    try {
      const wd = this.ctx.get?.('workingDirectory') ?? this.ctx.workingDirectory;
      const value = wd?.get?.(session);
      if (typeof value === 'string' && value !== '') return value;
    } catch { }
    const headerCwd = session?.header?.cwd;
    return typeof headerCwd === 'string' ? headerCwd : '';
  }

  workspaceFor(sessionId) {
    const agent = this.agents.get(sessionId);
    if (agent) {
      try {
        const value = this.workspaceOf(agent.session);
        if (value) return value;
      } catch { }
    }
    const stored = this.store.pref(sessionId).workspace;
    return typeof stored === 'string' ? stored : '';
  }

  scopeOf(sessionId) {
    const pref = this.store.pref(sessionId).scope;
    if (SCOPES.includes(pref)) return pref;
    return SCOPES.includes(this.config.defaultScope) ? this.config.defaultScope : 'session';
  }

  keyFor(sessionId, scope = this.scopeOf(sessionId)) {
    if (scope === 'session') return `session:${sessionId}:session`;
    const workspace = this.workspaceFor(sessionId) || 'unknown';
    return `workspace:${workspace}:${scope}`;
  }

  effectiveSet(sessionId) {
    return this.store.get(this.keyFor(sessionId));
  }

  runtime(sessionId) {
    let rt = this.runtimes.get(sessionId);
    if (!rt) {
      rt = {
        proposal: null,
        active: null,
        roundOpen: null,
        pumping: false,
        again: false,
        lastMessage: '',
        stalls: new Map()
      };
      this.runtimes.set(sessionId, rt);
    }
    return rt;
  }

  // ------------------------------------------------------------ native bridge
  // DSH's own goal (ctx.goals) is the board's MAIN goal; the plugin keeps the
  // side goals. Everything here is best-effort: when the goals service is not
  // present (older hosts, plain unit tests) the board falls back to its own
  // stored main goal.

  nativeGoals() {
    let goals = null;
    try { goals = this.ctx.get?.('goals') ?? this.ctx.goals ?? null; } catch { return null; }
    if (!goals || typeof goals !== 'object') return null;
    // Other test doubles and older hosts answer ctx.get() with something that
    // is not the goal service: require the methods the bridge actually calls.
    for (const method of ['get', 'create', 'edit', 'complete', 'resume', 'clear']) {
      if (typeof goals[method] !== 'function') return null;
    }
    return goals;
  }

  /** Serializable snapshot of the built-in goal for a session, or null. */
  builtinFor(sessionId) {
    const goals = this.nativeGoals();
    if (!goals || typeof goals.get !== 'function') return null;
    const agent = this.agentFor(sessionId);
    if (!agent) return null;
    try {
      const view = goals.get(agent);
      if (!view) return null;
      return {
        id: view.id,
        revision: view.revision,
        objective: view.objective,
        phase: view.phase,
        activation: view.activation,
        roundsStarted: view.roundsStarted,
        maxGoalRounds: view.maxGoalRounds,
        proposedNext: view.proposedNext ?? null,
        approved: view.approved === true,
        ...(view.blockedReason ? { blockedReason: { code: view.blockedReason.code, message: view.blockedReason.message } } : {})
      };
    } catch {
      return null;
    }
  }

  /** The built-in goal projected into the board's main-goal shape. */
  builtinMain(sessionId) {
    const builtin = this.builtinFor(sessionId);
    if (!builtin) return null;
    return {
      id: 'main',
      text: builtin.objective,
      status: builtin.phase === 'complete' ? 'done' : builtin.phase,
      note: builtin.blockedReason?.message ?? '',
      updatedAt: null,
      completedAt: null,
      builtin
    };
  }

  /** Live pair for mutating the built-in goal; throws a readable error otherwise. */
  nativeGoalRef(sessionId) {
    const goals = this.nativeGoals();
    if (!goals) throw new Error('The built-in goal service is not available in this session.');
    const agent = this.agentFor(sessionId);
    if (!agent) throw new Error('This session has no live agent yet.');
    let current = null;
    try { current = goals.get(agent) ?? null; } catch { current = null; }
    return { goals, agent, current, ref: current ? { id: current.id, revision: current.revision } : null };
  }

  /** Create or edit the built-in goal from a plain objective text. */
  writeNativeMain(sessionId, text) {
    const objective = cleanText(text, 1000);
    if (objective === '') throw new Error('Write a main goal first.');
    const { goals, agent, current, ref } = this.nativeGoalRef(sessionId);
    if (!current || current.phase === 'complete') {
      // A completed built-in goal may be replaced; the new one starts fresh.
      goals.create(agent, {
        objective,
        ...(current?.phase === 'complete' ? { maxGoalRounds: current.maxGoalRounds } : {})
      });
      return this.view(sessionId);
    }
    if (objective !== current.objective) goals.edit(agent, ref, { objective });
    return this.view(sessionId);
  }

  /** Mark the built-in goal done, or re-arm it (resume / reopen). */
  toggleNativeMain(sessionId, status) {
    const { goals, agent, current, ref } = this.nativeGoalRef(sessionId);
    if (!current) throw new Error('There is no main goal yet. Set one with /goal <objective>.');
    if (status === 'done') {
      if (current.phase !== 'complete') goals.complete(agent, ref);
    } else if (status === 'active') {
      if (current.phase === 'complete') {
        goals.create(agent, { objective: current.objective, maxGoalRounds: current.maxGoalRounds });
      } else if (current.phase !== 'active' || current.activation !== 'armed') {
        goals.resume(agent, ref);
      }
    } else {
      throw new Error('The main goal status can only be "active" or "done".');
    }
    return this.view(sessionId);
  }

  /** Pause the built-in goal: the round in flight finishes, then the driver stops. */
  pauseNativeMain(sessionId) {
    const { goals, agent, current, ref } = this.nativeGoalRef(sessionId);
    if (!current) throw new Error('There is no main goal yet. Set one with /goal <objective>.');
    if (current.phase === 'complete') throw new Error('The main goal is already done.');
    if (typeof goals.pause !== 'function') throw new Error('This host does not support pausing the built-in goal.');
    if (current.phase === 'active' && current.activation === 'armed') goals.pause(agent, ref);
    return this.view(sessionId);
  }

  /** Resume the built-in goal (from paused, blocked, inactive), or reopen a done one. */
  resumeNativeMain(sessionId) {
    const { goals, agent, current } = this.nativeGoalRef(sessionId);
    if (!current) throw new Error('There is no main goal yet. Set one with /goal <objective>.');
    if (current.phase === 'complete') {
      goals.create(agent, { objective: current.objective, maxGoalRounds: current.maxGoalRounds });
    } else if (current.phase !== 'active' || current.activation !== 'armed') {
      goals.resume(agent, { id: current.id, revision: current.revision });
    }
    return this.view(sessionId);
  }

  /** Clear (delete) the built-in goal of the session. Side goals are untouched. */
  clearNativeMain(sessionId) {
    const { goals, agent, current, ref } = this.nativeGoalRef(sessionId);
    if (!current) throw new Error('There is no main goal yet.');
    goals.clear(agent, ref);
    return this.view(sessionId);
  }

  view(sessionId) {
    const rt = this.runtime(sessionId);
    const set = this.effectiveSet(sessionId);
    const goalsService = this.nativeGoals();
    const builtin = goalsService ? this.builtinFor(sessionId) : null;
    const builtinMain = builtin ? this.builtinMain(sessionId) : null;
    // With the built-in goal service present, the MAIN goal is DSH's own goal;
    // a legacy main goal stored by an older board is not shown alongside it.
    const mainGoal = builtinMain ?? (goalsService ? null : (set?.mainGoal ?? null));
    const counts = goalCounts(set);
    const sideDone = counts.total === 0 ? true : counts.done === counts.total;
    const complete = builtin ? (builtin.phase === 'complete' && sideDone) : isComplete(set);
    const active = rt.active;
    const run = active
      ? {
          active: true,
          inFlight: rt.roundOpen !== null,
          paused: !!active.paused,
          round: active.used,
          maxRounds: active.maxRounds,
          lastMessage: rt.lastMessage || null,
          currentGoalTitle: rt.roundOpen?.goalTitle ?? active.lastGoalTitle ?? null
        }
      : {
          active: false,
          inFlight: false,
          paused: false,
          round: 0,
          maxRounds: this.defaultMaxRounds(),
          lastMessage: rt.lastMessage || null,
          currentGoalTitle: null
        };
    return {
      sessionId,
      scope: this.scopeOf(sessionId),
      workspace: this.workspaceFor(sessionId),
      hasSet: set !== null || builtin !== null,
      setId: set?.id ?? null,
      revision: set?.revision ?? 0,
      mainGoal,
      goals: set?.goals ? sortedGoals(set).map((goal) => ({ ...goal })) : [],
      priorityMode: set?.priorityMode ?? 'manual',
      counts,
      complete,
      builtin,
      builtinAvailable: !!goalsService,
      proposal: rt.proposal ? { ...rt.proposal, goals: rt.proposal.goals.map((goal) => ({ ...goal })) } : null,
      run,
      error: this.store.available ? null : this.store.lastError,
      options: { scopes: SCOPES, maxRounds: this.defaultMaxRounds() }
    };
  }

  save(sessionId, set) {
    this.store.set(this.keyFor(sessionId), set);
    return set;
  }

  // --------------------------------------------------------------- user actions

  setScope(sessionId, scope) {
    if (!SCOPES.includes(scope)) throw new Error(`Unknown scope "${String(scope)}".`);
    const previousScope = this.scopeOf(sessionId);
    const previousSet = this.effectiveSet(sessionId);
    this.store.setPref(sessionId, { scope });
    if (previousScope !== scope && previousSet) {
      const target = this.effectiveSet(sessionId);
      // Carrying the work over when the newly chosen scope has no set yet makes
      // switching "Session → Project" feel like choosing where the list lives.
      if (target === null) {
        const copy = JSON.parse(JSON.stringify(previousSet));
        copy.id = `set-${Math.random().toString(16).slice(2, 10)}`;
        copy.scope = scope;
        copy.revision = previousSet.revision + 1;
        copy.updatedAt = new Date().toISOString();
        this.save(sessionId, copy);
      }
    }
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  addGoal(sessionId, { title } = {}) {
    let set = this.effectiveSet(sessionId);
    const now = new Date().toISOString();
    if (!set) set = createSet({ scope: this.scopeOf(sessionId), now });
    addGoalRule(set, { title }, now);
    this.save(sessionId, set);
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  editGoal(sessionId, { goalId, title, note } = {}) {
    if (goalId === 'main' && this.nativeGoals()) {
      if (title === undefined && note === undefined) return this.view(sessionId);
      if (title === undefined) throw new Error('The built-in goal has no editable note. Edit the objective instead.');
      return this.writeNativeMain(sessionId, title);
    }
    let set = this.effectiveSet(sessionId);
    if (!set) {
      // The board lets the user write the main goal before any side goal
      // exists, so writing the first main goal has to create the set.
      if (goalId === 'main' && title !== undefined) {
        set = createSet({ scope: this.scopeOf(sessionId), now: new Date().toISOString() });
      } else {
        requireSet(set);
      }
    }
    const now = new Date().toISOString();
    if (goalId === 'main') {
      let changed = false;
      if (title !== undefined) { setMainText(set, title, now); changed = true; }
      if (note !== undefined && set.mainGoal) { set.mainGoal.note = cleanText(note, 2000); changed = true; }
      if (changed) touch(set, now);
    } else {
      if (title !== undefined) editGoalTitle(set, goalId, title, now);
      if (note !== undefined) {
        const goal = set.goals.find((entry) => entry.id === goalId);
        if (!goal) throw new Error(`No goal with id "${goalId}" exists.`);
        goal.note = cleanText(note, 2000);
        goal.updatedAt = now;
      }
      if (title !== undefined || note !== undefined) touch(set, now);
    }
    this.save(sessionId, set);
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  setStatus(sessionId, { goalId, status, note } = {}) {
    if (goalId === 'main' && this.nativeGoals()) {
      void note;
      return this.toggleNativeMain(sessionId, status);
    }
    const set = requireSet(this.effectiveSet(sessionId));
    const now = new Date().toISOString();
    setGoalStatus(set, goalId, status, { note, now, allowInProgress: true });
    this.save(sessionId, set);
    this.finishIfAllSideDone(sessionId);
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  /**
   * Called after a side goal changed status. When the last open side goal
   * just became done and DSH's own goal for this session is active, mark that
   * main goal complete too: the built-in round driver stops on a complete
   * goal, so the loop ends with the work instead of starting another round
   * against a finished list. Paused, blocked, disarmed or missing main goals
   * are left exactly as they are for the user to act on.
   */
  finishIfAllSideDone(sessionId) {
    const goals = this.nativeGoals();
    if (!goals) return false;
    const set = this.effectiveSet(sessionId);
    if (!set || !allSideGoalsDone(set)) return false;
    let agent;
    let current;
    try {
      ({ agent, current } = this.nativeGoalRef(sessionId));
    } catch { return false; }
    if (!current || current.phase !== 'active') return false;
    try {
      goals.complete(agent, { id: current.id, revision: current.revision });
      return true;
    } catch (error) {
      console.warn('[multi-goals] could not complete the main goal:', errorText(error));
      return false;
    }
  }

  moveGoal(sessionId, { goalId, direction, toIndex } = {}) {
    const set = requireSet(this.effectiveSet(sessionId));
    const now = new Date().toISOString();
    if (Number.isInteger(toIndex)) moveGoalToRule(set, goalId, toIndex, now);
    else moveGoalRule(set, goalId, direction, now);
    this.save(sessionId, set);
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  setMode(sessionId, { mode } = {}) {
    const set = requireSet(this.effectiveSet(sessionId));
    if (!isPriorityMode(mode)) throw new Error('priority mode must be "manual" or "agent".');
    setPriorityMode(set, mode, new Date().toISOString());
    this.save(sessionId, set);
    return this.view(sessionId);
  }

  setMain(sessionId, { text, status, note } = {}) {
    if (this.nativeGoals()) {
      void note;
      if (text !== undefined) return this.writeNativeMain(sessionId, text);
      if (status !== undefined) return this.toggleNativeMain(sessionId, status);
      return this.view(sessionId);
    }
    let set = this.effectiveSet(sessionId);
    const now = new Date().toISOString();
    if (!set) {
      if (cleanText(text, 1000) === '') throw new Error('Write a main goal first.');
      set = createSet({ scope: this.scopeOf(sessionId), now });
    }
    if (text !== undefined) setMainText(set, text, now);
    if (!set.mainGoal) {
      if (status !== undefined || note !== undefined) throw new Error('There is no main goal to update.');
    } else {
      if (status !== undefined && status !== set.mainGoal.status) {
        setGoalStatus(set, 'main', status, { note, now });
      } else if (status !== undefined) {
        if (note !== undefined) { set.mainGoal.note = cleanText(note, 2000); touch(set, now); }
      } else if (note !== undefined) {
        set.mainGoal.note = cleanText(note, 2000);
        set.mainGoal.updatedAt = now;
        touch(set, now);
      }
    }
    this.save(sessionId, set);
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  removeGoal(sessionId, { goalId } = {}) {
    const set = requireSet(this.effectiveSet(sessionId));
    removeGoalRule(set, goalId, new Date().toISOString());
    this.save(sessionId, set);
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  clear(sessionId) {
    const rt = this.runtime(sessionId);
    rt.proposal = null;
    rt.active = null;
    rt.roundOpen = null;
    rt.stalls.clear();
    rt.lastMessage = 'Goals were cleared by the user.';
    this.store.delete(this.keyFor(sessionId));
    return this.view(sessionId);
  }

  // ---------------------------------------------------------------- proposals

  propose(sessionId, input) {
    const now = new Date().toISOString();
    const proposal = buildProposal(input, now);
    const set = this.effectiveSet(sessionId);
    const builtin = this.builtinFor(sessionId);
    if (proposal.mode === 'replace' && proposal.mainGoal === undefined) {
      if (builtin) proposal.mainGoal = builtin.objective;
      else if (set?.mainGoal) proposal.mainGoal = set.mainGoal.text;
    }
    this.runtime(sessionId).proposal = proposal;
    return this.view(sessionId);
  }

  dismissProposal(sessionId) {
    const rt = this.runtime(sessionId);
    if (rt.proposal) rt.proposal = null;
    return this.view(sessionId);
  }

  confirmProposal(sessionId) {
    const rt = this.runtime(sessionId);
    if (!rt.proposal) throw new Error('There is no pending proposal to confirm.');
    const proposal = rt.proposal;
    const now = new Date().toISOString();
    const set = this.effectiveSet(sessionId);
    const next = applyProposal(set, proposal, { scope: this.scopeOf(sessionId), now });
    if (this.nativeGoals() && proposal.mainGoal !== undefined) {
      // The confirmed main-goal change lands on DSH's own goal, never on a
      // second stored "main goal".
      const text = typeof proposal.mainGoal === 'string' ? cleanText(proposal.mainGoal, 1000) : '';
      const builtin = this.builtinFor(sessionId);
      if (text === '') {
        if (builtin) {
          const { goals, agent, current, ref } = this.nativeGoalRef(sessionId);
          if (current) goals.clear(agent, ref);
        }
      } else {
        this.writeNativeMain(sessionId, text);
      }
      next.mainGoal = null;
    }
    rt.proposal = null;
    rt.lastMessage = 'Goals confirmed by the user.';
    this.save(sessionId, next);
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  // ------------------------------------------------------------------ run control

  startRun(sessionId, { maxRounds } = {}) {
    const rt = this.runtime(sessionId);
    if (rt.active) throw new Error('An automatic run is already active. Stop it first.');
    const builtin = this.builtinFor(sessionId);
    if (builtin && builtin.phase === 'active' && builtin.activation === 'armed') {
      throw new Error('The built-in goal is driving this session. Pause or clear it before starting the multi-goals run.');
    }
    const set = this.effectiveSet(sessionId);
    const goal = set ? nextSideGoal(set) : null;
    if (!goal) {
      throw new Error(set
        ? 'No open side goals to work on. Add a side goal, unblock one, or mark one pending first.'
        : 'Set some goals first — propose them from chat or add them in the Multi-goals board.');
    }
    const agent = this.agentFor(sessionId);
    if (!agent) throw new Error('This session has no live agent yet. Send a message in the session once, then start the run.');
    rt.active = {
      used: 0,
      maxRounds: clampInt(maxRounds, this.defaultMaxRounds(), 1, MAX_ROUNDS_CEILING),
      startedAt: new Date().toISOString(),
      paused: false,
      lastGoalTitle: null
    };
    rt.lastMessage = '';
    rt.stalls = new Map();
    rt.roundOpen = null;
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  stopRun(sessionId) {
    const rt = this.runtime(sessionId);
    rt.active = null;
    rt.roundOpen = null;
    rt.lastMessage = 'Run stopped by the user.';
    return this.view(sessionId);
  }

  /**
   * Pause the automatic run. No new round is scheduled while paused; a round
   * already in flight simply finishes, then the run waits for Resume. Goals and
   * the round budget stay exactly as they are, so Resume continues where the
   * run left off (unlike Stop, which discards the run).
   */
  pauseRun(sessionId) {
    const rt = this.runtime(sessionId);
    if (!rt.active) throw new Error('There is no active run to pause.');
    if (rt.active.paused) throw new Error('The run is already paused.');
    rt.active.paused = true;
    rt.lastMessage = rt.roundOpen
      ? 'Paused by the user — the current round finishes, then no new round starts until you resume.'
      : 'Run paused by the user. Press Resume to continue.';
    return this.view(sessionId);
  }

  resumeRun(sessionId) {
    const rt = this.runtime(sessionId);
    if (!rt.active) throw new Error('There is no run to resume.');
    if (!rt.active.paused) throw new Error('The run is not paused.');
    rt.active.paused = false;
    rt.lastMessage = 'Run resumed by the user.';
    this.requestPump(sessionId);
    return this.view(sessionId);
  }

  requestPump(sessionId) {
    const rt = this.runtime(sessionId);
    if (rt.pumping) {
      rt.again = true;
      return;
    }
    rt.pumping = true;
    queueMicrotask(() => {
      this.pump(sessionId).catch((error) => {
        rt.lastMessage = `Run stopped after an internal error: ${errorText(error)}`;
        rt.active = null;
        rt.roundOpen = null;
        console.warn('[multi-goals] pump failed:', error);
      });
    });
  }

  async pump(sessionId) {
    const rt = this.runtime(sessionId);
    try {
      do {
        rt.again = false;
        await this.advance(sessionId);
      } while (rt.again);
    } finally {
      rt.pumping = false;
    }
  }

  async advance(sessionId) {
    const rt = this.runtime(sessionId);
    if (!rt.active || rt.active.paused || rt.roundOpen) return;
    const builtin = this.builtinFor(sessionId);
    if (builtin && builtin.phase === 'active' && builtin.activation === 'armed') {
      // DSH's own /goal round driver owns continuation while it is running.
      rt.active = null;
      rt.lastMessage = 'The built-in goal is driving this session; the multi-goals run stopped.';
      return;
    }
    const agent = this.agentFor(sessionId);
    if (!agent) {
      rt.active = null;
      rt.lastMessage = 'Run stopped: the agent is no longer available.';
      return;
    }
    if (agent.status === 'running') return; // the idle event will call us again
    if (agent.status !== 'idle') return;
    const limit = rt.active.maxRounds;
    if (rt.active.used >= limit) {
      rt.active = null;
      rt.roundOpen = null;
      rt.lastMessage = `Reached the ${limit}-round limit for this run. Press Run to continue.`;
      return;
    }
    const set = this.effectiveSet(sessionId);
    if (!set) {
      rt.active = null;
      rt.lastMessage = 'Run stopped: there are no goals in this scope.';
      return;
    }
    const goal = nextSideGoal(set);
    if (!goal) {
      rt.active = null;
      const blocked = set.goals.filter((entry) => entry.status === 'blocked').length;
      rt.lastMessage = blocked > 0
        ? `No open side goals remain (${blocked} blocked). Unblock one or add a new one, then press Run.`
        : 'All side goals are done. Review the work and mark the main goal done when you are satisfied.';
      return;
    }
    const now = new Date().toISOString();
    if (goal.status === 'pending') {
      setGoalStatus(set, goal.id, 'in_progress', { now, allowInProgress: true });
      this.save(sessionId, set);
    }
    const round = rt.active.used + 1;
    const text = renderRoundPrompt({
      set,
      goal,
      round,
      maxRounds: rt.active.maxRounds,
      priorityMode: set.priorityMode,
      workspace: this.workspaceFor(sessionId)
    });
    const message = {
      id: `mgr-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`,
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'multi-goals', goalId: goal.id, round, run: sessionId }
    };
    rt.roundOpen = {
      round,
      goalId: goal.id,
      goalTitle: goal.title,
      messageId: message.id,
      dispatchedAt: Date.now(),
      signature: this.stallSignature(goal)
    };
    rt.active.lastGoalTitle = goal.title;
    try {
      agent.followup(message);
    } catch (error) {
      rt.roundOpen = null;
      rt.active = null;
      rt.lastMessage = `Could not start the next goal round: ${errorText(error)}`;
      console.warn('[multi-goals] followup failed:', error);
    }
  }

  stallSignature(goal) {
    return `${goal.status}|${goal.note ?? ''}`;
  }

  onAgentIdle(agent) {
    const sessionId = this.sessionIdOf(agent);
    const rt = this.runtimes.get(sessionId);
    if (!rt) return;
    if (rt.roundOpen) {
      const open = rt.roundOpen;
      rt.roundOpen = null;
      if (rt.active) this.settleRound(sessionId, rt, open);
    }
    if (rt.active?.paused) {
      if (!rt.roundOpen) rt.lastMessage = 'Run paused by the user. Press Resume to continue.';
      return;
    }
    if (rt.active) this.requestPump(sessionId);
  }

  settleRound(sessionId, rt, open) {
    rt.active.used += 1;
    const set = this.effectiveSet(sessionId);
    if (!set) {
      rt.active = null;
      rt.lastMessage = 'Run stopped: the goals in this scope were cleared.';
      return;
    }
    const goal = set.goals.find((entry) => entry.id === open.goalId);
    if (!goal) {
      rt.stalls.delete(open.goalId);
      rt.lastMessage = `The round's goal ("${open.goalTitle}") was removed; continuing with the next open goal.`;
      return;
    }
    if (goal.status === 'done' || goal.status === 'blocked') {
      rt.stalls.delete(open.goalId);
      rt.lastMessage = goal.status === 'done'
        ? `Done: ${goal.title}`
        : `Blocked: ${goal.title} — ${goal.note || 'no reason was noted'}`;
      return;
    }
    const stalled = this.stallSignature(goal) === open.signature
      ? (rt.stalls.get(goal.id) ?? 0) + 1
      : 0;
    rt.stalls.set(goal.id, stalled);
    if (stalled >= this.stallLimit()) {
      rt.active = null;
      rt.lastMessage = `Paused after ${stalled} round(s) without progress on "${goal.title}". Read its note, adjust the goal, then press Run to continue.`;
      return;
    }
    rt.lastMessage = stalled > 0
      ? `No board change on "${goal.title}" yet (${stalled} of ${this.stallLimit()} unproductive rounds before auto-pause).`
      : `Left open with a progress note: ${goal.title}`;
  }

  onAgentDisposed(agent) {
    const sessionId = this.sessionIdOf(agent);
    if (!sessionId) return;
    this.agents.delete(sessionId);
    const rt = this.runtimes.get(sessionId);
    if (rt && rt.active) {
      rt.active = null;
      rt.roundOpen = null;
      rt.lastMessage = 'Run stopped: the agent was disposed.';
    }
  }

  // ------------------------------------------------------------------ tool-facing

  noteGoalMutation(sessionId) {
    this.requestPump(sessionId);
  }
}

export { MAX_GOALS, sortedGoals };
