/**
 * Client bundle load smoke test.
 *
 * Runs the browser bundle exactly as the loader would deliver it: the file
 * registers itself on window.__ModuleLoader__, its factory receives a
 * `require('react')` implementation, and the returned plugin registers its
 * dock entry with a fake slots service. A tiny hook runtime renders the
 * component and exercises one refresh + the expand toggle, using the real
 * view shape produced by MultiGoalService.view().
 *
 * This is not a browser test: layout, CSS and the real client runtime are
 * out of scope. It proves the bundle loads without harness-internal imports,
 * uses only the documented remote contribution shape, registers the entry,
 * and renders the board from a real `view` snapshot.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8');

function flatten(children) {
  const out = [];
  for (const child of children) {
    if (Array.isArray(child)) out.push(...flatten(child));
    else if (child !== null && child !== undefined && child !== false) out.push(child);
  }
  return out;
}

function createMiniReact() {
  const inst = {
    states: [],
    setters: [],
    refs: [],
    callbacks: [],
    effects: new Map(),
    cursor: 0,
    pendingEffects: [],
    props: null,
    scheduled: false,
    running: false
  };
  let renderFn = null;

  function depsEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!Object.is(a[i], b[i])) return false;
    return true;
  }

  function runRender() {
    inst.cursor = 0;
    inst.pendingEffects = [];
    inst.lastTree = renderFn(inst.props);
    return inst.lastTree;
  }

  function runEffects() {
    for (const effect of inst.pendingEffects) {
      const prev = inst.effects.get(effect.idx);
      if (prev && depsEqual(prev.deps, effect.deps)) continue;
      if (prev && typeof prev.cleanup === 'function') prev.cleanup();
      const cleanup = effect.fn();
      inst.effects.set(effect.idx, { deps: effect.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined });
    }
  }

  function flush() {
    if (inst.running) {
      inst.scheduled = true;
      return;
    }
    inst.running = true;
    try {
      let guard = 0;
      while (inst.scheduled && guard < 40) {
        inst.scheduled = false;
        guard += 1;
        runRender();
        runEffects();
      }
    } finally {
      inst.running = false;
    }
  }

  function schedule() {
    if (inst.scheduled) return;
    inst.scheduled = true;
    if (!inst.running) queueMicrotask(flush);
  }

  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: flatten(children) };
    },
    useState(initial) {
      const idx = inst.cursor++;
      if (!(idx in inst.states)) {
        inst.states[idx] = { value: typeof initial === 'function' ? initial() : initial };
        inst.setters[idx] = (next) => {
          const slot = inst.states[idx];
          const value = typeof next === 'function' ? next(slot.value) : next;
          if (Object.is(value, slot.value)) return;
          slot.value = value;
          schedule();
        };
      }
      return [inst.states[idx].value, inst.setters[idx]];
    },
    useRef(initial) {
      const idx = inst.cursor++;
      if (!(idx in inst.refs)) inst.refs[idx] = { current: initial };
      return inst.refs[idx];
    },
    useCallback(fn, deps) {
      const idx = inst.cursor++;
      const prev = inst.callbacks[idx];
      if (prev && depsEqual(prev.deps, deps)) {
        prev.fn = fn;
        return prev.wrapped;
      }
      const slot = { fn, deps, wrapped: (...args) => slot.fn(...args) };
      inst.callbacks[idx] = slot;
      return slot.wrapped;
    },
    useEffect(fn, deps) {
      const idx = inst.cursor++;
      inst.pendingEffects.push({ idx, fn, deps });
    }
  };

  return {
    React,
    inst,
    mount(component, initialProps) {
      renderFn = component;
      inst.props = initialProps;
      inst.scheduled = true;
      flush();
    },
    update(props) {
      inst.props = props;
      inst.scheduled = true;
      flush();
    },
    unmount() {
      for (const effect of inst.effects.values()) if (typeof effect.cleanup === 'function') effect.cleanup();
      inst.effects.clear();
    }
  };
}

function text(node) {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  if (node.type === Symbol.for('unused')) return '';
  return (node.children || []).map(text).join('');
}

function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  visit(node);
  for (const child of node.children || []) walk(child, visit);
}

function byClass(tree, token) {
  const found = [];
  walk(tree, (node) => {
    const cls = node.props && typeof node.props.className === 'string' ? node.props.className : '';
    if (cls.split(/\s+/).includes(token)) found.push(node);
  });
  return found;
}

const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

const testView = {
  sessionId: 'session-client-test',
  scope: 'session',
  workspace: 'C:/work/demo',
  hasSet: true,
  setId: 'set-1',
  revision: 3,
  mainGoal: {
    text: 'Ship the multi-goal plugin',
    status: 'active',
    note: '',
    createdAt: '2026-12-21T04:00:00.000Z',
    updatedAt: '2026-12-21T04:00:00.000Z',
    completedAt: null
  },
  goals: [
    {
      id: 'g-first', title: 'Verify the dock board renders', status: 'in_progress',
      note: 'Smoke test is running', order: 0,
      createdAt: '2026-12-21T04:00:00.000Z', updatedAt: '2026-12-21T04:00:00.000Z', completedAt: null
    },
    {
      id: 'g-second', title: 'Verify the round driver runs', status: 'pending',
      note: '', order: 1,
      createdAt: '2026-12-21T04:00:00.000Z', updatedAt: '2026-12-21T04:00:00.000Z', completedAt: null
    }
  ],
  priorityMode: 'manual',
  counts: { total: 2, pending: 1, in_progress: 1, done: 0, blocked: 0 },
  complete: false,
  proposal: null,
  run: { active: true, inFlight: true, round: 1, maxRounds: 256, lastMessage: null, currentGoalTitle: 'Verify the dock board renders' },
  error: null,
  options: { scopes: ['session', 'workspace', 'project'], maxRounds: 256 }
};

test('client bundle loads, registers the dock entry, and renders a view snapshot', async () => {
  let definition;
  const win = { __ModuleLoader__: { load(def) { definition = def; } } };
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'setInterval', 'clearInterval', 'console', source)(
    win,
    { visibilityState: 'hidden' },
    setInterval,
    clearInterval,
    console
  );

  assert.equal(definition.id, '@osman3n/dsh-multi-goals');
  assert.equal(typeof definition.factory, 'function');

  const mini = createMiniReact();
  const plugin = definition.factory((name) => {
    if (name === 'react') return mini.React;
    throw new Error(`unexpected module request: ${name}`);
  });
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'remote']);
  assert.equal(typeof plugin.apply, 'function');

  const registrations = [];
  const localeRegistrations = [];
  const mounts = [];
  const viewCalls = [];
  const slots = {
    inject(name, register) {
      assert.equal(name, 'conversation.input.dock');
      const dispose = register();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    register(entry, component) {
      registrations.push({ entry, component });
      return () => {};
    }
  };
  const locale = {
    register(ns, lang, messages) { localeRegistrations.push([ns, lang, messages]); },
    bind() { return (key) => undefined; }
  };
  const remoteCalls = [];
  const remoteApi = {
    async view(payload) {
      viewCalls.push(payload);
      return { ok: true, value: { ...testView, sessionId: payload.sessionId } };
    },
    async moveGoal(payload) {
      remoteCalls.push(['moveGoal', payload]);
      return { ok: true, value: { ...testView, sessionId: payload.sessionId } };
    },
    async pauseRun(payload) {
      remoteCalls.push(['pauseRun', payload]);
      return {
        ok: true,
        value: {
          ...testView,
          sessionId: payload.sessionId,
          run: { ...testView.run, paused: true, lastMessage: 'Run paused by the user.' }
        }
      };
    },
    async resumeRun(payload) {
      remoteCalls.push(['resumeRun', payload]);
      return {
        ok: true,
        value: { ...testView, sessionId: payload.sessionId, run: { ...testView.run, paused: false } }
      };
    }
  };
  const ctx = {
    slots,
    remote: { async $mount(contribution) { mounts.push(contribution); } },
    get(key) {
      if (key === 'slots') return slots;
      if (key === 'locale') return locale;
      if (key === 'remote.multiGoals') return remoteApi;
      return undefined;
    },
    effect(fn) { return fn(); }
  };

  plugin.apply(ctx);

  // One row: our own dock entry, plus empty shadow entries for the built-in
  // goal bar and the timeline strip, which are folded into the row.
  assert.deepEqual(registrations.map((r) => r.entry.id), ['multi-goals', 'goal', 'timeline']);
  assert.equal(registrations[0].entry.name, 'conversation.input.dock');
  assert.equal(registrations[0].entry.order, 20);
  assert.equal(registrations[0].entry.locale, 'multi-goals');
  assert.equal(registrations[1].entry.name, 'conversation.input.dock');
  assert.equal(registrations[1].entry.order, 10);
  assert.equal(registrations[2].entry.name, 'conversation.input.dock');
  assert.equal(registrations[2].entry.order, 20);
  // The shipped goal/timeline dock entries sit at priority 0; a same-id entry
  // only renders instead of them when its priority is lower.
  assert.equal(registrations[0].entry.priority, undefined);
  assert.equal(registrations[1].entry.priority, -1, 'the goal bar shadow wins its cell');
  assert.equal(registrations[2].entry.priority, -1, 'the timeline shadow wins its cell');
  assert.equal(registrations[1].component({}), null, 'the built-in goal bar slot is emptied');
  assert.equal(registrations[2].component({}), null, 'the timeline strip slot is emptied');
  assert.deepEqual(localeRegistrations.map((r) => [r[0], r[1]]), [['multi-goals', 'en'], ['multi-goals', 'zh']]);

  const Dock = registrations.find((r) => r.entry.id === 'multi-goals').component;

  try {
  // No session yet (hero composer): the hook rules still ran, output is null.
  mini.mount(Dock, { sessionId: '', keyboard: { state: {} } });
  assert.equal(mini.inst.states[0].value, false);
  await tick();

  // Active session: first refresh fills the snapshot.
  mini.update({ sessionId: 'session-client-test', keyboard: { state: {} } });
  await tick();
  const tree = mini.inst.lastTree;
  assert.ok(tree, 'the component should have rendered');
  const bar = byClass(tree, 'mg-bar');
  assert.equal(bar.length, 1, 'the closed bar should render');
  const barMain = byClass(tree, 'mg-bar-main')[0];
  assert.ok(barMain, 'the bar has one button that opens the panel');
  // Closed state is one row: goal status, the main goal (or next side goal), count and one round indicator.
  assert.equal(text(barMain), 'Ongoing goalShip the multi-goal plugin');
  assert.match(barMain.props['aria-label'], /Ship the multi-goal plugin/);
  assert.match(barMain.props['aria-label'], /0 of 2 side goals done/);
  assert.match(barMain.props['aria-label'], /Round 2 running/);
  assert.equal(barMain.props['aria-expanded'], 'false');
  assert.match(text(byClass(tree, 'mg-bar-round')[0]), /Round 2\/256/);
  assert.equal(byClass(tree, 'mg-strip').length, 0, 'the old pill layout is gone');
  assert.equal(byClass(tree, 'mg-goal').length, 0, 'side goals stay hidden while the panel is closed');
  assert.ok(viewCalls.length >= 1);
  assert.equal(viewCalls[0].sessionId, 'session-client-test');

  // Lazy remote mount: exactly one contribution with the 19 mirrored descriptors.
  assert.equal(mounts.length, 1);
  assert.equal(mounts[0].package, '@osman3n/dsh-multi-goals');
  assert.equal(mounts[0].descriptors.length, 19);
  for (const descriptor of mounts[0].descriptors) {
    assert.equal(descriptor.service, 'multiGoals');
    assert.equal(descriptor.namespace, 'multiGoals');
    assert.equal(descriptor.id, `@osman3n/dsh-multi-goals#multiGoals/${descriptor.method}`);
    assert.equal(descriptor.parameters[0].name, 'payload');
    assert.equal(descriptor.parameters[0].source, 'json');
  }

  // Expand the board: the panel then lists the main goal and both side goals in list order.
  barMain.props.onClick();
  await tick();
  const panel = byClass(mini.inst.lastTree, 'mg-panel');
  assert.equal(panel.length, 1, 'the expanded panel should render');
  const panelText = text(panel[0]);
  assert.match(panelText, /Main goal/);
  assert.match(panelText, /Ship the multi-goal plugin/);
  assert.match(panelText, /Verify the dock board renders/);
  assert.match(panelText, /Verify the round driver runs/);
  assert.ok(panelText.indexOf('Verify the dock board renders') < panelText.indexOf('Verify the round driver runs'));
  assert.match(panelText, /Auto/);
  assert.match(panelText, /Add side goal/);
  assert.doesNotMatch(panelText, /I set priorities/);
  assert.doesNotMatch(panelText, /High|Medium|Low/, 'side goals carry no priority tags');
  assert.equal(byClass(mini.inst.lastTree, 'mg-run-btn').length, 1, 'running shows Pause instead of Start');
  assert.equal(byClass(mini.inst.lastTree, 'mg-run-btn')[0].props['aria-label'], 'Pause run');
  assert.equal(byClass(mini.inst.lastTree, 'mg-stop-btn').length, 1);
  assert.equal(byClass(mini.inst.lastTree, 'mg-bar-main')[0].props['aria-expanded'], 'true');
  assert.equal(byClass(mini.inst.lastTree, 'mg-next').length, 1, 'only the first open side goal is marked Next');

  // Every side goal row is itself the drag source and always shows a grip hint,
  // the edit and remove buttons and the order arrows.
  const rows = byClass(mini.inst.lastTree, 'mg-goal');
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.props.draggable, true, 'the whole row can be dragged, not only the grip');
    assert.equal(typeof row.props.onDragStart, 'function');
    assert.equal(byClass(row, 'mg-grip').length, 1, 'each row has a drag grip');
    assert.equal(byClass(row, 'mg-extra').length, 1, 'edit and remove are always rendered, not hover-only');
    assert.equal(byClass(row, 'mg-small').length, 4, 'two move arrows plus edit and remove');
    assert.equal(byClass(row, 'mg-icon').length, 4, 'two arrow buttons plus edit and remove buttons');
    assert.equal(byClass(row, 'mg-grip')[0].children.length, 1, 'the grip renders its icon');
    assert.notEqual(byClass(row, 'mg-grip')[0].props.draggable, true, 'the grip is only a visual hint now');
    assert.equal(byClass(row, 'mg-grip')[0].props.onDragStart, undefined);
  }
  assert.doesNotMatch(source, /\.mg-extra\{[^}]*opacity:0/, 'edit/remove must not hide behind hover');
  assert.doesNotMatch(source, /\.mg-goal:hover \.mg-extra/, 'no hover-only reveal rule remains');
  assert.match(source, /\.mg-grip\{/, 'the drag grip has its own style');
  assert.match(source, /\.mg-goal\{[^}]*cursor:grab/, 'the whole row shows a grab cursor');
  assert.match(source, /\[data-drop="before"\]/, 'drop position before is visible');
  assert.match(source, /\[data-drop="after"\]/, 'drop position after is visible');

  // Pause and resume share the same icon button; pause turns it into Resume.
  const pauseBtn = byClass(mini.inst.lastTree, 'mg-run-btn')[0];
  pauseBtn.props.onClick();
  await tick();
  assert.deepEqual(remoteCalls[0], ['pauseRun', { sessionId: 'session-client-test' }]);
  assert.equal(byClass(mini.inst.lastTree, 'mg-run-btn')[0].props['aria-label'], 'Resume run');
  assert.equal(byClass(mini.inst.lastTree, 'mg-bar-round')[0].children.some((c) => c && c.props && c.props.className === 'mg-pulse'), false, 'a paused round has no pulse');
  assert.match(source, /roundPaused/, 'the paused round copy exists');
  const resumeBtn = byClass(mini.inst.lastTree, 'mg-run-btn')[0];
  resumeBtn.props.onClick();
  await tick();
  assert.deepEqual(remoteCalls[1], ['resumeRun', { sessionId: 'session-client-test' }]);
  assert.equal(byClass(mini.inst.lastTree, 'mg-run-btn')[0].props['aria-label'], 'Pause run');

  // Drag the first side goal after the second one: one moveGoal call with the final index.
  const dataTransfer = { data: {}, setData(type, value) { this.data[type] = value; }, getData(type) { return this.data[type] || ''; }, effectAllowed: '', dropEffect: '' };
  const beforeRows = byClass(mini.inst.lastTree, 'mg-goal');
  assert.equal(beforeRows[0].props.draggable, true);
  // A drag that starts on a control (button) must not reorder the goal.
  const controlTarget = { closest: () => ({ tagName: 'BUTTON' }) };
  beforeRows[0].props.onDragStart({ dataTransfer, target: controlTarget, preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(dataTransfer.data, {}, 'no drag starts from a row control');
  const started = { dataTransfer, preventDefault() {}, stopPropagation() {} };
  beforeRows[0].props.onDragStart(started);
  assert.equal(dataTransfer.data['text/plain'], 'g-first');
  await tick();
  const draggingRows = byClass(mini.inst.lastTree, 'mg-goal');
  assert.equal(draggingRows[0].props['data-dragging'], 'true');
  assert.equal(draggingRows[1].props['data-dragging'], undefined);
  const targetRect = { top: 140, bottom: 176, height: 36 };
  const over = { dataTransfer, clientY: 170, preventDefault() {}, stopPropagation() {}, currentTarget: { getBoundingClientRect() { return targetRect; } } };
  draggingRows[1].props.onDragOver(over);
  await tick();
  const overRows = byClass(mini.inst.lastTree, 'mg-goal');
  assert.equal(overRows[1].props['data-drop'], 'after', 'dropping below the midpoint inserts after the row');
  overRows[1].props.onDrop(over);
  await tick();
  assert.deepEqual(remoteCalls[2], ['moveGoal', { sessionId: 'session-client-test', goalId: 'g-first', toIndex: 1 }]);
  const afterRows = byClass(mini.inst.lastTree, 'mg-goal');
  assert.equal(afterRows[0].props['data-dragging'], undefined, 'drag state is cleaned up after drop');
  assert.equal(afterRows[0].props['data-drop'], undefined);

  } finally {
    mini.unmount();
  }
  assert.equal(mounts.length, 1, '$mount is lazy and called once');
});

test('an empty board renders nothing; once a goal exists the board can add a main goal', async () => {
  let definition;
  const win = { __ModuleLoader__: { load(def) { definition = def; } } };
  const timers = [];
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'setInterval', 'clearInterval', 'console', source)(
    win,
    { visibilityState: 'visible' },
    (fn) => { timers.push(fn); return timers.length; },
    () => {},
    console
  );

  const mini = createMiniReact();
  const plugin = definition.factory((name) => {
    if (name === 'react') return mini.React;
    throw new Error(`unexpected module request: ${name}`);
  });

  const registrations = [];
  const editCalls = [];
  const now = '2026-12-21T04:00:00.000Z';
  let current = {
    ...testView,
    sessionId: 'session-empty',
    hasSet: false,
    setId: null,
    revision: 0,
    mainGoal: null,
    goals: [],
    counts: { total: 0, pending: 0, in_progress: 0, done: 0, blocked: 0 },
    complete: false,
    proposal: null,
    run: { active: false, inFlight: false, round: 0, maxRounds: 256, lastMessage: null, currentGoalTitle: null }
  };
  const slots = {
    inject(name, register) {
      assert.equal(name, 'conversation.input.dock');
      const dispose = register();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    register(entry, component) {
      registrations.push({ entry, component });
      return () => {};
    }
  };
  const locale = { register() {}, bind() { return () => undefined; } };
  const remoteApi = {
    async view(payload) {
      return { ok: true, value: { ...current, sessionId: payload.sessionId } };
    },
    async editGoal(payload) {
      editCalls.push(payload);
      current = {
        ...current,
        hasSet: true,
        setId: 'set-new',
        revision: 1,
        mainGoal: { text: payload.title, status: 'active', note: '', createdAt: now, updatedAt: now, completedAt: null }
      };
      return { ok: true, value: { ...current, sessionId: payload.sessionId } };
    }
  };
  const ctx = {
    slots,
    remote: { async $mount() {} },
    get(key) {
      if (key === 'slots') return slots;
      if (key === 'locale') return locale;
      if (key === 'remote.multiGoals') return remoteApi;
      return undefined;
    },
    effect(fn) { return fn(); }
  };

  plugin.apply(ctx);
  const Dock = registrations.find((r) => r.entry.id === 'multi-goals').component;
  const findNode = (tree, type, wantedText) => {
    let found = null;
    walk(tree, (node) => {
      if (!found && node.type === type) {
        if (wantedText === undefined || text(node) === wantedText) found = node;
      }
    });
    return found;
  };

  try {
    mini.mount(Dock, { sessionId: 'session-empty', keyboard: { state: {} } });
    await tick();
    assert.equal(mini.inst.lastTree, null, 'an empty board renders nothing — no bar, no panel');
    assert.equal(byClass(mini.inst.lastTree, 'mg-bar').length, 0);

    // The user adds a side goal (/goal side add ...); the next poll shows the bar.
    current = {
      ...current,
      hasSet: true,
      setId: 'set-side',
      revision: 1,
      goals: [{
        id: 'g-side', title: 'First side goal', status: 'pending', note: '', order: 0,
        createdAt: now, updatedAt: now, completedAt: null
      }],
      counts: { total: 1, pending: 1, in_progress: 0, done: 0, blocked: 0 }
    };
    assert.ok(timers.length > 0, 'the dock polls for view changes');
    timers[timers.length - 1]();
    await tick();
    assert.equal(byClass(mini.inst.lastTree, 'mg-bar').length, 1, 'a goal on the board brings the bar back');
    assert.match(text(mini.inst.lastTree), /First side goal/);

    byClass(mini.inst.lastTree, 'mg-bar-main')[0].props.onClick();
    await tick();

    const setButton = byClass(mini.inst.lastTree, 'mg-main-add')[0];
    assert.ok(setButton, 'an empty board must offer a control to set the main goal');
    assert.match(text(setButton), /Add main goal/);
    setButton.props.onClick();
    await tick();

    let textarea = findNode(mini.inst.lastTree, 'textarea');
    assert.ok(textarea, 'clicking Add main goal should open the editor');
    textarea.props.onChange({ target: { value: 'Ship the QA harness v1' } });
    await tick();

    textarea = findNode(mini.inst.lastTree, 'textarea');
    assert.equal(textarea.props.value, 'Ship the QA harness v1');
    let mainForm = null;
    walk(mini.inst.lastTree, (node) => {
      if (!mainForm && node.type === 'form' && byClass(node, 'mg-textarea').length > 0) mainForm = node;
    });
    assert.ok(mainForm, 'the editor should be wrapped in a submit form');
    mainForm.props.onSubmit({ preventDefault() {} });
    await tick(80);

    assert.equal(editCalls.length, 1);
    assert.equal(editCalls[0].sessionId, 'session-empty');
    assert.equal(editCalls[0].goalId, 'main');
    assert.equal(editCalls[0].title, 'Ship the QA harness v1');
    const mainCard = byClass(mini.inst.lastTree, 'mg-main-text');
    assert.ok(mainCard.length >= 1);
    assert.match(text(mainCard[0]), /Ship the QA harness v1/);
  } finally {
    mini.unmount();
  }
});

test('a pending proposal keeps the bar visible so the user can confirm it', async () => {
  let definition;
  const win = { __ModuleLoader__: { load(def) { definition = def; } } };
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'setInterval', 'clearInterval', 'console', source)(
    win,
    { visibilityState: 'hidden' },
    setInterval,
    clearInterval,
    console
  );

  const mini = createMiniReact();
  const plugin = definition.factory((name) => {
    if (name === 'react') return mini.React;
    throw new Error(`unexpected module request: ${name}`);
  });

  const proposalView = {
    ...testView,
    sessionId: 'session-proposal',
    hasSet: false,
    setId: null,
    revision: 0,
    mainGoal: null,
    goals: [],
    counts: { total: 0, pending: 0, in_progress: 0, done: 0, blocked: 0 },
    proposal: {
      id: 'proposal-1', summary: 'Split the work into side goals', mode: 'append',
      goals: [{ title: 'Proposal from the agent' }], createdAt: '2026-12-21T04:00:00.000Z'
    },
    run: { active: false, inFlight: false, round: 0, maxRounds: 256, lastMessage: null, currentGoalTitle: null }
  };

  const registrations = [];
  const slots = {
    inject(name, register) {
      const dispose = register();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    register(entry, component) {
      registrations.push({ entry, component });
      return () => {};
    }
  };
  const locale = { register() {}, bind() { return () => undefined; } };
  const ctx = {
    slots,
    remote: { async $mount() {} },
    get(key) {
      if (key === 'slots') return slots;
      if (key === 'locale') return locale;
      if (key === 'remote.multiGoals') return { async view() { return { ok: true, value: proposalView }; } };
      return undefined;
    },
    effect(fn) { return fn(); }
  };

  plugin.apply(ctx);
  const Dock = registrations.find((r) => r.entry.id === 'multi-goals').component;
  try {
    mini.mount(Dock, { sessionId: 'session-proposal', keyboard: { state: {} } });
    await tick();
    assert.equal(byClass(mini.inst.lastTree, 'mg-bar').length, 1, 'a pending proposal shows the bar');

    byClass(mini.inst.lastTree, 'mg-bar-main')[0].props.onClick();
    await tick();
    const panel = byClass(mini.inst.lastTree, 'mg-panel')[0];
    assert.ok(panel, 'the board opens on a pending proposal');
    assert.match(text(panel), /Proposal from the agent/);
  } finally {
    mini.unmount();
  }
});

test('with the built-in goal the main row shows its phase and rounds, and the plugin run buttons hide', async () => {
  let definition;
  const win = { __ModuleLoader__: { load(def) { definition = def; } } };
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'setInterval', 'clearInterval', 'console', source)(
    win,
    { visibilityState: 'hidden' },
    setInterval,
    clearInterval,
    console
  );

  const mini = createMiniReact();
  const plugin = definition.factory((name) => {
    if (name === 'react') return mini.React;
    throw new Error(`unexpected module request: ${name}`);
  });

  const registrations = [];
  const builtin = {
    id: 'goal-native-1', revision: 3, objective: 'Ship the built-in goal', phase: 'active',
    activation: 'armed', roundsStarted: 2, maxGoalRounds: 50
  };
  const current = {
    ...testView,
    sessionId: 'session-native',
    hasSet: true,
    mainGoal: { ...testView.mainGoal, text: 'Ship the built-in goal', builtin },
    builtin,
    builtinAvailable: true
  };
  const slots = {
    inject(name, register) {
      assert.equal(name, 'conversation.input.dock');
      const dispose = register();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    register(entry, component) {
      registrations.push({ entry, component });
      return () => {};
    }
  };
  const locale = { register() {}, bind() { return () => undefined; } };
  const remoteApi = {
    async view(payload) {
      return { ok: true, value: { ...current, sessionId: payload.sessionId } };
    }
  };
  const ctx = {
    slots,
    remote: { async $mount() {} },
    get(key) {
      if (key === 'slots') return slots;
      if (key === 'locale') return locale;
      if (key === 'remote.multiGoals') return remoteApi;
      return undefined;
    },
    effect(fn) { return fn(); }
  };

  plugin.apply(ctx);
  const Dock = registrations.find((r) => r.entry.id === 'multi-goals').component;
  try {
    mini.mount(Dock, { sessionId: 'session-native', keyboard: { state: {} } });
    await tick();
    const bar = byClass(mini.inst.lastTree, 'mg-bar')[0];
    assert.ok(bar, 'the closed bar should render for a built-in goal');
    assert.equal(byClass(mini.inst.lastTree, 'mg-run-btn').length, 0, 'DSH drives the rounds, so no plugin run buttons appear');

    byClass(mini.inst.lastTree, 'mg-bar-main')[0].props.onClick();
    await tick();
    const panel = byClass(mini.inst.lastTree, 'mg-panel')[0];
    assert.ok(panel, 'the board opens');
    const panelText = text(panel);
    assert.match(panelText, /Ship the built-in goal/);
    assert.doesNotMatch(panelText, /Built-in goal \(active\) · 2\/50 rounds/, 'round meta stays folded until asked for');
    const details = findButtonText(mini.inst.lastTree, 'Details');
    assert.ok(details, 'the main goal header has a details toggle');
    assert.equal(details.props['aria-expanded'], 'false');
    assert.equal(details.props['aria-controls'], 'multi-goals-main-details');
    details.props.onClick();
    await tick();
    const opened = byClass(mini.inst.lastTree, 'mg-main-details')[0];
    assert.ok(opened, 'clicking Details reveals the details block');
    assert.equal(opened.props.id, 'multi-goals-main-details');
    assert.match(text(opened), /Built-in goal \(active\) · 2\/50 rounds/);
    const hide = findButtonText(mini.inst.lastTree, 'Hide details');
    assert.ok(hide, 'the button now offers to fold the details again');
    assert.equal(hide.props['aria-expanded'], 'true');
    hide.props.onClick();
    await tick();
    assert.equal(byClass(mini.inst.lastTree, 'mg-main-details').length, 0, 'clicking Hide details folds it again');
    assert.equal(byClass(mini.inst.lastTree, 'mg-run-btn').length, 0, 'no run buttons inside the panel either');
  } finally {
    mini.unmount();
  }
});

test('the main goal details fold by default and the toggle is remembered', async () => {
  const store = new Map();
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); }
  };
  const view = makeNativeView('blocked', 'armed');
  view.mainGoal = { ...view.mainGoal, note: 'Waiting on your answer to the budget question.' };

  const openMain = async (dock, instance, session) => {
    instance.mount(dock, { sessionId: session, keyboard: { state: {} } });
    await tick();
    byClass(instance.inst.lastTree, 'mg-bar-main')[0].props.onClick();
    await tick();
    return instance.inst.lastTree;
  };

  const harness = makeDockHarness(() => view, { storage });
  try {
    // Folded at first: neither the round meta nor the blocked note is on screen.
    let tree = await openMain(harness.Dock, harness.mini, 'session-native');
    assert.equal(byClass(tree, 'mg-main-details').length, 0);
    assert.doesNotMatch(text(tree), /Waiting on your answer/);
    assert.doesNotMatch(text(tree), /Built-in goal \(blocked\)/);
    assert.equal(findButtonText(tree, 'Details').props['aria-expanded'], 'false');

    // One click shows both the round meta and the blocked note.
    findButtonText(tree, 'Details').props.onClick();
    await tick();
    tree = harness.mini.inst.lastTree;
    const block = byClass(tree, 'mg-main-details')[0];
    assert.ok(block);
    assert.match(text(block), /Built-in goal \(blocked\) · 2\/50 rounds/);
    assert.match(text(block), /Waiting on your answer to the budget question\./);
    assert.equal(store.get('dsh-multi-goals:main-details'), '1');
    assert.equal(findButtonText(tree, 'Hide details').props['aria-expanded'], 'true');
  } finally {
    harness.mini.unmount();
  }

  // A fresh mount (like a page reload) opens with the remembered choice.
  const reloaded = makeDockHarness(() => view, { storage });
  try {
    const tree = await openMain(reloaded.Dock, reloaded.mini, 'session-native');
    assert.ok(findButtonText(tree, 'Hide details'));
    assert.match(text(byClass(tree, 'mg-main-details')[0]), /Waiting on your answer/);
    findButtonText(tree, 'Hide details').props.onClick();
    await tick();
    assert.equal(store.get('dsh-multi-goals:main-details'), '0');
    assert.equal(byClass(reloaded.mini.inst.lastTree, 'mg-main-details').length, 0);
  } finally {
    reloaded.mini.unmount();
  }

  // Storage that throws (a locked-down browser) only costs the memory; the
  // toggle itself still works for this visit.
  const failing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); }
  };
  const locked = makeDockHarness(() => view, { storage: failing });
  try {
    const tree = await openMain(locked.Dock, locked.mini, 'session-native');
    findButtonText(tree, 'Details').props.onClick();
    await tick();
    assert.ok(byClass(locked.mini.inst.lastTree, 'mg-main-details')[0], 'the toggle still works without storage');
  } finally {
    locked.mini.unmount();
  }
});

// ---------------------------------------------------------------------------
// One composer row: the built-in goal bar and the timeline strip fold in.
// ---------------------------------------------------------------------------

const emptyView = {
  ...testView,
  hasSet: false,
  setId: null,
  revision: 0,
  mainGoal: null,
  goals: [],
  counts: { total: 0, pending: 0, in_progress: 0, done: 0, blocked: 0 },
  complete: false,
  proposal: null,
  run: { active: false, inFlight: false, round: 0, maxRounds: 256, lastMessage: null, currentGoalTitle: null },
  builtin: null,
  builtinAvailable: true
};

function makeNativeView(phase, activation) {
  const builtin = {
    id: 'goal-native-1', revision: 3, objective: 'Ship the built-in goal', phase, activation,
    roundsStarted: 2, maxGoalRounds: 50
  };
  const status = phase === 'complete' ? 'done' : phase === 'paused' ? 'paused' : phase === 'blocked' ? 'blocked' : 'active';
  return {
    ...emptyView,
    hasSet: true,
    setId: 'set-native',
    revision: 3,
    builtin,
    mainGoal: { ...testView.mainGoal, text: 'Ship the built-in goal', status, builtin }
  };
}

function makeDockHarness(getView, options = {}) {
  let definition;
  const win = { __ModuleLoader__: { load(def) { definition = def; } } };
  if (options.storage) win.localStorage = options.storage;
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'setInterval', 'clearInterval', 'console', source)(
    win,
    { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    setInterval,
    clearInterval,
    console
  );
  const mini = createMiniReact();
  const plugin = definition.factory((name) => {
    if (name === 'react') return mini.React;
    throw new Error(`unexpected module request: ${name}`);
  });
  const registrations = [];
  const calls = [];
  const slots = {
    inject(name, register) {
      assert.equal(name, 'conversation.input.dock');
      const dispose = register();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    register(entry, component) {
      registrations.push({ entry, component });
      return () => {};
    }
  };
  const locale = { register() {}, bind() { return () => undefined; } };
  const names = [
    'view', 'setScope', 'addGoal', 'editGoal', 'setStatus', 'moveGoal', 'setMode', 'setMain',
    'removeGoal', 'clear', 'confirmProposal', 'dismissProposal', 'startRun', 'stopRun',
    'pauseRun', 'resumeRun', 'pauseMain', 'resumeMain', 'clearMain'
  ];
  const remoteApi = {};
  for (const method of names) {
    remoteApi[method] = async (payload) => {
      if (method !== 'view') calls.push([method, payload]);
      const next = method === 'view' ? undefined : (options.onCall ? options.onCall(method, payload) : undefined);
      const value = next === undefined ? getView() : next;
      return { ok: true, value: { ...value, sessionId: payload.sessionId } };
    };
  }
  const ctx = {
    slots,
    remote: { async $mount() {} },
    get(key) {
      if (key === 'slots') return slots;
      if (key === 'locale') return locale;
      if (key === 'remote.multiGoals') return remoteApi;
      if (key === 'sidebarRight') return options.sidebar;
      return undefined;
    },
    effect(fn) { return fn(); }
  };
  plugin.apply(ctx);
  return {
    mini,
    win,
    registrations,
    calls,
    Dock: registrations.find((r) => r.entry.id === 'multi-goals').component
  };
}

function findButton(tree, ariaLabel) {
  let found = null;
  walk(tree, (node) => {
    if (!found && node.type === 'button' && node.props && node.props['aria-label'] === ariaLabel) found = node;
  });
  return found || undefined;
}

function findButtonText(tree, wanted) {
  let found = null;
  walk(tree, (node) => {
    if (!found && node.type === 'button' && text(node) === wanted) found = node;
  });
  return found || undefined;
}

test('a timeline tree folds into the row with native progress and opens the timeline panel', async () => {
  const timeline = { activeTreeId: 'tree-1', trees: [{ id: 'tree-1', title: 'EMIRA chat row menu verification', tasks: [] }] };
  const sidebar = { calls: [], openTabIn(sessionId, tab) { this.calls.push([sessionId, tab]); } };
  const harness = makeDockHarness(() => emptyView, { sidebar });
  const { mini } = harness;
  const props = () => ({
    sessionId: 'session-timeline',
    keyboard: { state: {} },
    useProjection: (name) => (name === 'timeline' ? timeline : undefined)
  });

  try {
    mini.mount(harness.Dock, props());
    await tick();
    assert.ok(mini.inst.lastTree, 'a timeline with tasks keeps the row visible without any goals');
    let tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Timeline');
    assert.match(text(tree), /EMIRA chat row menu verification/);
    const strip = byClass(tree, 'mg-tl')[0];
    assert.ok(strip, 'the timeline strip is part of the one row');
    assert.equal(strip.type, 'button');
    assert.match(strip.props['aria-label'], /EMIRA chat row menu verification/);
    assert.match(strip.props['aria-label'], /0\.00% done/);
    assert.equal(strip.props['data-clickable'], 'true');
    assert.equal(byClass(tree, 'mg-tl-fill')[0].props.style.width, '0.00%');
    assert.match(text(strip), /0\.00%/);
    // No goal => none of the goal row controls.
    assert.equal(findButton(tree, 'Clear main goal'), undefined);
    strip.props.onClick();
    assert.deepEqual(harness.registrations.map((r) => r.entry.id), ['multi-goals', 'goal', 'timeline']);
    assert.deepEqual(sidebar.calls, [['session-timeline', 'timeline']], 'the strip opens the timeline tab in the right sidebar');
    assert.deepEqual(harness.calls, [], 'opening the timeline panel is not a goals action');

    // Native measurement: siblings split by timeShare; a parent with children
    // measures its children, not its own `done` field.
    timeline.trees[0].tasks = [
      { id: 'r', parent: null, status: 'active', timeShare: 1 },
      { id: 'a', parent: 'r', status: 'active', timeShare: 3 },
      { id: 'a1', parent: 'a', status: 'done' },
      { id: 'a2', parent: 'a', status: 'active', done: [1, 4] },
      { id: 'a3', parent: 'a', status: 'done' },
      { id: 'b', parent: 'r', status: 'done', timeShare: 1 }
    ];
    mini.update(props());
    await tick();
    tree = mini.inst.lastTree;
    // a = (1 + 0.25 + 1) / 3 = 0.75; r = (3 * 0.75 + 1 * 1) / 4 = 0.8125.
    assert.equal(byClass(tree, 'mg-tl-fill')[0].props.style.width, '81.25%');
    assert.match(byClass(tree, 'mg-tl')[0].props['aria-label'], /81\.25% done/);
    assert.equal(byClass(tree, 'mg-tl')[0].props['data-status'], 'active');

    // Retired tasks do not count.
    timeline.trees[0].tasks.push({ id: 'gone', parent: 'r', status: 'retired', timeShare: 99 });
    mini.update(props());
    await tick();
    assert.equal(byClass(mini.inst.lastTree, 'mg-tl-fill')[0].props.style.width, '81.25%');

    // Status rolls up: blocked / paused / all done.
    timeline.trees[0].tasks.find((task) => task.id === 'a2').status = 'blocked';
    mini.update(props());
    await tick();
    assert.equal(byClass(mini.inst.lastTree, 'mg-tl')[0].props['data-status'], 'blocked');
    timeline.trees[0].tasks.find((task) => task.id === 'a2').status = 'paused';
    mini.update(props());
    await tick();
    assert.equal(byClass(mini.inst.lastTree, 'mg-tl')[0].props['data-status'], 'paused');
    timeline.trees[0].tasks.find((task) => task.id === 'a2').status = 'done';
    timeline.trees[0].tasks.find((task) => task.id === 'a2').done = [4, 4];
    mini.update(props());
    await tick();
    tree = mini.inst.lastTree;
    assert.equal(byClass(tree, 'mg-tl')[0].props['data-status'], 'done');
    assert.equal(byClass(tree, 'mg-tl-fill')[0].props.style.width, '100.00%');

    // No active tree, no goals: the row disappears again.
    timeline.activeTreeId = null;
    mini.update(props());
    await tick();
    assert.equal(mini.inst.lastTree, null);
  } finally {
    mini.unmount();
  }
});

test('a built-in goal and a timeline tree share the row; the strip survives the goal', async () => {
  let current = makeNativeView('active', 'armed');
  const timeline = { activeTreeId: 'tree-1', trees: [{ id: 'tree-1', title: 'Timeline of the build', tasks: [
    { id: 'a', parent: null, status: 'done' },
    { id: 'b', parent: null, status: 'active', done: [2, 4] }
  ] }] };
  const harness = makeDockHarness(() => current, {
    sidebar: { calls: [], openTabIn(sessionId, tab) { this.calls.push([sessionId, tab]); } },
    onCall(method) {
      if (method === 'clearMain') { current = { ...emptyView }; return current; }
      return undefined;
    }
  });
  const { mini } = harness;
  const props = {
    sessionId: 'session-both',
    keyboard: { state: {} },
    useProjection: (name) => (name === 'timeline' ? timeline : undefined)
  };
  try {
    mini.mount(harness.Dock, props);
    await tick();
    let tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Ongoing goal');
    assert.equal(byClass(tree, 'mg-bar').length, 1, 'one row, not three');
    assert.equal(byClass(tree, 'mg-tl').length, 1);
    const barChildren = byClass(tree, 'mg-bar')[0].children;
    assert.equal(barChildren[0].props.className, 'mg-bar-main');
    assert.equal(barChildren[1].props.className, 'mg-tl');
    assert.equal(barChildren[2].props.className, 'mg-bar-meta');
    // a is done, b is 50% => (1 + 0.5) / 2 = 75%.
    assert.equal(byClass(tree, 'mg-tl-fill')[0].props.style.width, '75.00%');
    assert.ok(findButton(tree, 'Pause main goal'), 'goal controls stay in the row');
    assert.ok(findButton(tree, 'Clear main goal'));
    byClass(tree, 'mg-tl')[0].props.onClick();
    assert.deepEqual(harness.calls, [], 'no remote call: the strip opens the timeline panel');
    // Clear the goal: the timeline strip alone keeps the row alive.
    findButton(mini.inst.lastTree, 'Clear main goal').props.onClick();
    await tick();
    findButtonText(mini.inst.lastTree, 'Clear').props.onClick();
    await tick();
    tree = mini.inst.lastTree;
    assert.ok(tree, 'the row stays while the timeline has tasks');
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Timeline');
    assert.equal(byClass(tree, 'mg-tl').length, 1);
    assert.equal(findButton(tree, 'Clear main goal'), undefined);
  } finally {
    mini.unmount();
  }
});

test('the built-in goal row offers edit, pause/resume and a two-step clear', async () => {
  let current = makeNativeView('active', 'armed');
  const harness = makeDockHarness(() => current, {
    onCall(method) {
      if (method === 'pauseMain') { current = makeNativeView('paused', 'paused'); return current; }
      if (method === 'resumeMain') { current = makeNativeView('active', 'armed'); return current; }
      if (method === 'clearMain') { current = { ...emptyView }; return current; }
      return undefined;
    }
  });
  const { mini } = harness;
  try {
    mini.mount(harness.Dock, { sessionId: 'session-native', keyboard: { state: {} } });
    await tick();
    let tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Ongoing goal');
    assert.ok(findButton(tree, 'Edit main goal'));
    assert.ok(findButton(tree, 'Pause main goal'));
    assert.equal(findButton(tree, 'Resume main goal'), undefined);

    // Pause => the row shows the paused state and offers resume.
    findButton(tree, 'Pause main goal').props.onClick();
    await tick();
    assert.deepEqual(harness.calls.map((c) => c[0]), ['pauseMain']);
    tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Paused goal');
    assert.ok(findButton(tree, 'Resume main goal'));
    assert.equal(findButton(tree, 'Pause main goal'), undefined);

    // Resume => back to armed/active.
    findButton(tree, 'Resume main goal').props.onClick();
    await tick();
    assert.deepEqual(harness.calls.map((c) => c[0]), ['pauseMain', 'resumeMain']);
    tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Ongoing goal');
    assert.ok(findButton(tree, 'Pause main goal'));

    // Edit => the panel opens with the main goal editor focused on it.
    findButton(tree, 'Edit main goal').props.onClick();
    await tick();
    tree = mini.inst.lastTree;
    assert.equal(byClass(tree, 'mg-panel').length, 1, 'the pencil opens the existing board panel');
    const editor = byClass(tree, 'mg-textarea')[0];
    assert.ok(editor, 'the main goal editor is open');
    assert.equal(editor.props.value, 'Ship the built-in goal');
    assert.equal(byClass(tree, 'mg-details-toggle').length, 0, 'the details toggle hides while the main goal is being edited');
    findButton(tree, 'Cancel').props.onClick();
    await tick();
    assert.ok(findButtonText(mini.inst.lastTree, 'Details'), 'the details toggle comes back after canceling');
    byClass(mini.inst.lastTree, 'mg-bar-main')[0].props.onClick();
    await tick();
    tree = mini.inst.lastTree;
    assert.equal(byClass(tree, 'mg-panel').length, 0);

    // Clear asks first, in the row; Keep changes nothing.
    findButton(tree, 'Clear main goal').props.onClick();
    await tick();
    tree = mini.inst.lastTree;
    assert.deepEqual(harness.calls.map((c) => c[0]), ['pauseMain', 'resumeMain'], 'asking never calls the host');
    const confirm = byClass(tree, 'mg-bar-confirm')[0];
    assert.ok(confirm, 'a confirmation replaces the row controls');
    assert.match(text(confirm), /Clear the main goal\?/);
    assert.equal(findButton(tree, 'Edit main goal'), undefined);
    findButtonText(tree, 'Keep').props.onClick();
    await tick();
    tree = mini.inst.lastTree;
    assert.equal(byClass(tree, 'mg-bar-confirm').length, 0);
    assert.ok(findButton(tree, 'Edit main goal'));
    assert.deepEqual(harness.calls.map((c) => c[0]), ['pauseMain', 'resumeMain']);

    // Clear again, confirm => one clearMain call and the row is gone.
    findButton(tree, 'Clear main goal').props.onClick();
    await tick();
    findButtonText(mini.inst.lastTree, 'Clear').props.onClick();
    await tick();
    assert.deepEqual(harness.calls.map((c) => c[0]), ['pauseMain', 'resumeMain', 'clearMain']);
    assert.equal(mini.inst.lastTree, null, 'an empty board after clearing hides the row');
  } finally {
    mini.unmount();
  }
});

test('a done built-in goal has no pause/resume control; a disarmed one offers resume', async () => {
  let current = makeNativeView('complete', 'armed');
  const harness = makeDockHarness(() => current, {});
  const { mini } = harness;
  try {
    mini.mount(harness.Dock, { sessionId: 'session-done', keyboard: { state: {} } });
    await tick();
    let tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Goal achieved');
    assert.ok(findButton(tree, 'Edit main goal'));
    assert.ok(findButton(tree, 'Clear main goal'));
    assert.equal(findButton(tree, 'Pause main goal'), undefined);
    assert.equal(findButton(tree, 'Resume main goal'), undefined);

    current = makeNativeView('active', 'disarmed');
    await tick(1300);
    tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Inactive goal');
    assert.ok(findButton(tree, 'Resume main goal'), 'a disarmed goal can be resumed');
    assert.equal(findButton(tree, 'Pause main goal'), undefined);
  } finally {
    mini.unmount();
  }
});

test('the bar reads All goals done once the main goal and every side goal are complete', async () => {
  const base = makeNativeView('complete', 'armed');
  let current = {
    ...base,
    complete: true,
    counts: { total: 1, pending: 0, in_progress: 0, done: 1, blocked: 0 },
    goals: [{ id: 'g-one', title: 'Side one', status: 'done', note: 'verified', order: 0 }]
  };
  const harness = makeDockHarness(() => current, {});
  const { mini } = harness;
  try {
    mini.mount(harness.Dock, { sessionId: 'session-all-done', keyboard: { state: {} } });
    await tick();
    let tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'All goals done');

    // Main goal done but one side goal still open: not all goals are done yet.
    current = {
      ...current,
      complete: false,
      counts: { total: 1, pending: 1, in_progress: 0, done: 0, blocked: 0 },
      goals: [{ ...current.goals[0], status: 'pending' }]
    };
    await tick(1300);
    tree = mini.inst.lastTree;
    assert.equal(text(byClass(tree, 'mg-bar-label')[0]), 'Goal achieved');
  } finally {
    mini.unmount();
  }
});

test('the bar keeps the built-in goal-bar width formula and clean icon styling', () => {
  // Same responsive cap as the built-in GoalBar: the dock width minus side
  // clearance and composer insets, capped to the composer card max width.
  assert.match(source, /\.mg-root\{[^}]*width:calc\(100% - var\(--dsh-composer-side-clearance,0px\)/);
  assert.match(source, /\.mg-root\{[^}]*max-width:calc\(var\(--dsh-composer-card-max-width,760px\)/);
  assert.match(source, /\.mg-bar\{[^}]*max-width:calc\(var\(--dsh-composer-card-max-width,760px\)/);
  // The run control is a plain 28 px round icon button, not a filled pill.
  assert.match(source, /\.mg-run-btn\{color:var\(--dsw-alias-label-tertiary/);
  assert.doesNotMatch(source, /\.mg-run-btn\{background:/);
  // Tooltips carry real copy, not draft notes.
  assert.doesNotMatch(source, /worked earlier|worked later/);
  assert.match(source, /moveUpHint: 'Move up — do it sooner'/);
  assert.match(source, /moveDownHint: 'Move down — do it later'/);
});
