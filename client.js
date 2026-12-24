/**
 * Multi-goals — client half (GoalBar-style dock + multi-goal board).
 *
 * The closed state mirrors the built-in GoalBar: one 36 px bar in the composer
 * dock (`conversation.input.dock`) with the goal glyph, a short state label, the
 * objective truncated to one line, and icon buttons on the right (run / stop
 * and expand / collapse). No priority controls: side goals are an ordered
 * list, the topmost open goal is worked next. Every side row has ↑ / ↓ arrows
 * so the user sets the order; the Auto switch lets the agent choose the order
 * instead (and the user can still use the arrows).
 *
 * Opening the bar lifts a panel above it: main goal, proposed changes (when the
 * agent proposed some), the ordered side goals, and a quiet footer with the
 * list scope and the Auto switch. Everything real happens on the host
 * (`lib/remote.js`); no harness-internal imports: the module loader hands us
 * React.
 */

window.__ModuleLoader__.load({
  id: '@osman3n/dsh-multi-goals',
  factory(require) {
    'use strict';

    const React = require('react');
    const h = React.createElement;

    const SERVICE_KEY = 'multiGoals';
    const REMOTE_KEY = `remote.${SERVICE_KEY}`;
    const SLOT = 'conversation.input.dock';
    const ENTRY_ID = 'multi-goals';
    const LOCALE_NS = 'multi-goals';
    const PANEL_ID = 'multi-goals-panel';
    const MAIN_DETAILS_ID = 'multi-goals-main-details';
    const POLL_MS = 1200;
    const SCOPES = ['session', 'workspace', 'project'];

    /** The descriptors are mirrored from `lib/remote.js` (same ids and symbols). */
    const REMOTE_METHODS = [
      'view', 'setScope', 'addGoal', 'editGoal', 'setStatus', 'moveGoal', 'setMode', 'setMain',
      'removeGoal', 'clear', 'confirmProposal', 'dismissProposal', 'startRun', 'stopRun',
      'pauseRun', 'resumeRun', 'pauseMain', 'resumeMain', 'clearMain'
    ];
    const PACKAGE_NAME = '@osman3n/dsh-multi-goals';
    const CONTRIBUTION = {
      package: PACKAGE_NAME,
      descriptors: REMOTE_METHODS.map((method) => ({
        id: `${PACKAGE_NAME}#${SERVICE_KEY}/${method}`,
        service: SERVICE_KEY,
        namespace: SERVICE_KEY,
        method,
        invocation: { kind: 'direct' },
        parameters: [{
          name: 'payload',
          wire: 'payload',
          source: 'json',
          acceptsUndefined: true,
          codec: { mode: 'strict', typeSymbol: `${PACKAGE_NAME}#${SERVICE_KEY}/${method}/payload`, create: () => ({ parse: (value) => value }) }
        }],
        result: { mode: 'strict', typeSymbol: `${PACKAGE_NAME}#${SERVICE_KEY}/${method}/result`, create: () => ({ parse: (value) => value }) }
      }))
    };

    // ---------------------------------------------------------------------
    // Copy (English is also the fallback when no locale service is present).
    // ---------------------------------------------------------------------

    const EN = {
      barTitle: 'Multi-goals',
      barEmpty: 'Set a main goal and side goals',
      barActive: 'Ongoing goal',
      barSide: 'Side goals',
      barDone: 'Goal achieved',
      barAllDone: 'All goals done',
      barPaused: 'Paused goal',
      barBlocked: 'Blocked goal',
      barInactive: 'Inactive goal',
      barTimeline: 'Timeline',
      timelineSummary: 'Timeline: {title} · {percent}% done',
      timelineOpen: 'Open timeline: {title} · {percent}% done',
      timelineOpenHint: 'Open timeline',
      goalClearMain: 'Clear main goal',
      goalClearAsk: 'Clear the main goal?',
      goalKeep: 'Keep',
      goalClear: 'Clear',
      goalPauseMain: 'Pause main goal',
      goalResumeMain: 'Resume main goal',
      builtinMeta: 'Built-in goal ({phase}) · {round}/{max} rounds',
      barToggle: 'Open or close the goals panel',
      barExpand: 'Open goals panel',
      barCollapse: 'Close goals panel',
      barCounts: '{done}/{total}',
      barCountsFull: '{done} of {total} side goals done',
      roundRunning: 'Round {round} running',
      roundText: 'Round {round}/{max}',
      loading: 'Loading…',
      unavailable: 'Multi-goals unavailable',
      retry: 'Retry',
      close: 'Close',
      boardTitle: 'Multi-goals',
      mainLabel: 'Main goal',
      mainAdd: 'Add main goal',
      mainEdit: 'Edit main goal',
      mainPlaceholder: 'Overall goal for this project',
      mainAria: 'Main goal',
      mainMarkDone: 'Mark main goal done',
      mainReopen: 'Reopen the main goal',
      mainDoneHint: 'Mark the main goal done',
      mainReopenHint: 'Reopen the main goal',
      mainDetailsShow: 'Details',
      mainDetailsHide: 'Hide details',
      sideSection: 'Side goals',
      orderHint: 'Top first',
      nextBadge: 'Next',
      goalAdd: 'Add side goal',
      addPlaceholder: 'Next side goal',
      addLabel: 'New side goal title',
      addSave: 'Add',
      goalMarkDone: 'Mark {title} done',
      goalReopen: 'Reopen {title}',
      goalRetry: 'Retry {title}',
      goalRetryHint: 'Blocked — click to retry',
      goalEdit: 'Edit {title}',
      goalRemove: 'Remove {title}',
      goalTitleInput: 'Side goal title',
      goalNoteInput: 'Side goal note',
      goalNotePlaceholder: 'Note',
      goalRemoveAsk: 'Remove this side goal?',
      moveUp: 'Move {title} up',
      moveDown: 'Move {title} down',
      moveUpHint: 'Move up — do it sooner',
      moveDownHint: 'Move down — do it later',
      dragHint: 'Drag to reorder',
      cancel: 'Cancel',
      save: 'Save',
      keep: 'Keep',
      remove: 'Remove',
      proposalTitle: 'Proposed changes',
      proposalReplace: 'Replaces all side goals with these {count}',
      proposalAppend: 'Adds {count} side goals',
      proposalMainChange: 'Main goal:',
      proposalMainCleared: 'cleared',
      autoLabel: 'Auto',
      autoAria: 'Auto: let the agent choose the order',
      autoHint: 'On: the agent may reorder side goals; you can still use the arrows. Off: you set the order with the arrows.',
      modeNeedSet: 'Add a goal first',
      dismiss: 'Dismiss',
      confirm: 'Confirm',
      confirming: 'Confirming…',
      scopeLabel: 'Goals scope',
      scopeSession: 'Session',
      scopeWorkspace: 'Workspace',
      scopeProject: 'Project',
      scopeSessionHint: 'Only this conversation uses this list.',
      scopeWorkspaceHint: 'Shared by conversations in this workspace.',
      scopeProjectHint: 'Shared across conversations of this project.',
      runStart: 'Start run',
      runStop: 'Stop run',
      runPause: 'Pause run',
      runResume: 'Resume run',
      runPausedHint: 'Paused. Press Resume to continue the same run.',
      roundPaused: 'Paused · {round}/{max}',
      runStartHint: 'Let the agent work through the side goals in the background.',
      runDisabledNoGoals: 'Add a side goal to start',
      runDisabledAllDone: 'All side goals are done',
      runDisabledBlockedOnly: 'No open goals — retry a blocked one or add a goal',
      runLast: 'Last update: {message}',
      storeError: 'Saved goals are unavailable: {message}',
      errorUnknown: 'Request failed.'
    };

    const ZH = {
      barTitle: '多目标',
      barEmpty: '设置主目标和支线目标',
      barActive: '进行中的目标',
      barSide: '支线目标',
      barDone: '目标已达成',
      barAllDone: '全部目标已完成',
      barPaused: '已暂停的目标',
      barBlocked: '受阻的目标',
      barInactive: '待继续的目标',
      barTimeline: '时间线',
      timelineSummary: '时间线：{title} · 已完成 {percent}%',
      timelineOpen: '打开时间线：{title} · 已完成 {percent}%',
      timelineOpenHint: '打开时间线',
      goalClearMain: '清除主目标',
      goalClearAsk: '清除主目标？',
      goalKeep: '保留',
      goalClear: '清除',
      goalPauseMain: '暂停主目标',
      goalResumeMain: '继续主目标',
      builtinMeta: '内置目标（{phase}） · 已进行 {round}/{max} 轮',
      barToggle: '打开或关闭目标面板',
      barExpand: '打开目标面板',
      barCollapse: '关闭目标面板',
      barCounts: '{done}/{total}',
      barCountsFull: '已完成 {done}/{total} 个支线目标',
      roundRunning: '第 {round} 轮进行中',
      roundText: '第 {round}/{max} 轮',
      loading: '加载中…',
      unavailable: '多目标不可用',
      retry: '重试',
      close: '关闭',
      boardTitle: '多目标',
      mainLabel: '主目标',
      mainAdd: '添加主目标',
      mainEdit: '编辑主目标',
      mainPlaceholder: '这个项目的整体目标',
      mainAria: '主目标',
      mainMarkDone: '将主目标标记为完成',
      mainReopen: '重新打开主目标',
      mainDoneHint: '将主目标标记为完成',
      mainReopenHint: '重新打开主目标',
      mainDetailsShow: '详情',
      mainDetailsHide: '收起详情',
      sideSection: '支线目标',
      orderHint: '越上越先',
      nextBadge: '下一个',
      goalAdd: '添加支线目标',
      addPlaceholder: '下一个支线目标',
      addLabel: '新支线目标标题',
      addSave: '添加',
      goalMarkDone: '将 {title} 标记为完成',
      goalReopen: '重新打开 {title}',
      goalRetry: '重试 {title}',
      goalRetryHint: '受阻——点击重试',
      goalEdit: '编辑 {title}',
      goalRemove: '删除 {title}',
      goalTitleInput: '支线目标标题',
      goalNoteInput: '支线目标备注',
      goalNotePlaceholder: '备注',
      goalRemoveAsk: '删除这个支线目标？',
      moveUp: '将 {title} 上移',
      moveDown: '将 {title} 下移',
      moveUpHint: '上移——先做',
      moveDownHint: '下移——后做',
      dragHint: '拖动以调整顺序',
      cancel: '取消',
      save: '保存',
      keep: '保留',
      remove: '删除',
      proposalTitle: '建议的更改',
      proposalReplace: '用以下 {count} 个目标替换全部支线目标',
      proposalAppend: '新增 {count} 个支线目标',
      proposalMainChange: '主目标：',
      proposalMainCleared: '清空',
      autoLabel: '自动',
      autoAria: '自动：让 Agent 决定支线顺序',
      autoHint: '开启：Agent 可以调整支线顺序，你仍可用箭头调整。关闭：由你用箭头决定顺序。',
      modeNeedSet: '先添加一个目标',
      dismiss: '忽略',
      confirm: '确认',
      confirming: '确认中…',
      scopeLabel: '目标范围',
      scopeSession: '会话',
      scopeWorkspace: '工作区',
      scopeProject: '项目',
      scopeSessionHint: '只有当前对话使用这份列表。',
      scopeWorkspaceHint: '在此工作区的对话之间共享。',
      scopeProjectHint: '在此项目的对话之间共享。',
      runStart: '开始运行',
      runStop: '停止运行',
      runPause: '暂停运行',
      runResume: '继续运行',
      runPausedHint: '已暂停。点击继续运行，从当前轮次接着做。',
      roundPaused: '已暂停 · {round}/{max}',
      runStartHint: '让 Agent 在后台逐个处理支线目标。',
      runDisabledNoGoals: '添加支线目标后即可开始',
      runDisabledAllDone: '所有支线目标都已完成',
      runDisabledBlockedOnly: '没有可进行的支线目标——重试受阻目标或添加新目标',
      runLast: '最近消息：{message}',
      storeError: '无法读取已保存的目标：{message}',
      errorUnknown: '请求失败。'
    };

    const MESSAGES = { en: EN, zh: ZH };

    function substitute(text, vars) {
      if (!vars) return text;
      let out = text;
      for (const [name, value] of Object.entries(vars)) out = out.split(`{${name}}`).join(String(value));
      return out;
    }

    function translate(translator, key, vars) {
      let out;
      if (typeof translator === 'function') {
        try {
          const value = translator(key, vars);
          if (typeof value === 'string' && value !== '' && value !== key) out = substitute(value, vars);
        } catch { /* fall through to the built-in English table */ }
      }
      if (out === undefined) out = substitute(EN[key] !== undefined ? EN[key] : key, vars);
      return out;
    }

    function getService(ctx, key) {
      try {
        return typeof ctx.get === 'function' ? ctx.get(key) : undefined;
      } catch {
        return undefined;
      }
    }

    function errorMessage(error) {
      if (error instanceof Error && typeof error.message === 'string' && error.message !== '') return error.message;
      if (error && typeof error.message === 'string' && error.message !== '') return error.message;
      if (typeof error === 'string' && error !== '') return error;
      return EN.errorUnknown;
    }

    function unwrap(reply) {
      if (reply !== null && typeof reply === 'object' && 'ok' in reply) {
        if (reply.ok === true) return reply.value;
        const message = reply.error && reply.error.message ? reply.error.message : EN.errorUnknown;
        throw new Error(message);
      }
      return reply;
    }

    /**
     * One mount per page, lazily on the first call, so a profile without the
     * client gateway simply degrades to a hidden bar.
     */
    function createAdapter(ctx) {
      let mounting = null;

      const mount = () => {
        if (mounting === null) {
          mounting = Promise.resolve()
            .then(() => (ctx.remote && typeof ctx.remote.$mount === 'function' ? ctx.remote.$mount(CONTRIBUTION) : undefined))
            .catch(() => undefined);
        }
        return mounting;
      };

      return {
        async call(method, payload) {
          await mount();
          const api = getService(ctx, REMOTE_KEY);
          if (!api || typeof api[method] !== 'function') throw new Error('Multi-goals service is unavailable.');
          return unwrap(await api[method](payload));
        }
      };
    }

    // ---------------------------------------------------------------------
    // Theme-aware stylesheet (host tokens only, no hard-coded palette).
    // The closed bar follows the built-in GoalBar: 36 px, menu surface, one
    // line objective with ellipsis, 28 px round icon buttons.
    // ---------------------------------------------------------------------

    const CSS = `
.mg-root{position:relative;container-type:inline-size;width:calc(100% - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px));max-width:calc(var(--dsh-composer-card-max-width,760px) - 4 * var(--dsh-composer-dock-inset,0px));margin:0 auto 2px;font-size:var(--dsh-content-font-size,13px);line-height:1.45;color:var(--dsw-alias-label-primary,#1f2328);}
.mg-root *{box-sizing:border-box;}
.mg-bar{display:flex;align-items:center;gap:10px;width:100%;max-width:calc(var(--dsh-composer-card-max-width,760px) - 4 * var(--dsh-composer-dock-inset,0px));height:36px;margin:0 auto;padding:4px 5px 4px 12px;border-radius:var(--dsw-radius-md,10px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1,#fff));box-shadow:0 0 0 var(--dsh-hairline-width,1px) var(--dsw-alias-border-l1,#d8dee4),var(--dsw-elevation-panel,0 2px 8px rgba(15,23,42,.08));-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,none);backdrop-filter:var(--dsw-menu-backdrop-filter,none);}
.mg-root[data-open="true"] .mg-bar{border-radius:0 0 var(--dsw-radius-md,10px) var(--dsw-radius-md,10px);}
.mg-bar-main{display:flex;align-items:center;gap:10px;flex:1 1 auto;min-width:0;height:28px;margin:0;padding:0 2px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}
.mg-bar-main:focus-visible,.mg-panel button:focus-visible,.mg-panel textarea:focus-visible,.mg-panel input:focus-visible,.mg-panel select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:2px;}
.mg-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none;width:16px;height:16px;color:var(--dsw-alias-label-tertiary,#8b949e);}
.mg-bar-label{flex:none;font-size:13px;font-weight:500;line-height:24px;color:var(--dsw-alias-label-primary,#1f2328);white-space:nowrap;}
.mg-bar-objective{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary-dimmed,var(--dsw-alias-label-secondary,#59636e));}
.mg-bar-main:hover .mg-bar-objective{color:var(--dsw-alias-label-primary,#1f2328);}
.mg-bar-meta{display:flex;align-items:center;gap:4px;flex:none;}
.mg-bar-count{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#6e7781);white-space:nowrap;padding-right:3px;}
.mg-bar-round{display:inline-flex;align-items:center;gap:5px;padding-right:3px;font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#6e7781);white-space:nowrap;}
.mg-pulse{display:inline-block;flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-brand-primary,#2563eb);animation:mg-pulse 1.5s ease-in-out infinite;}
.mg-icon{display:inline-grid;place-items:center;flex:none;width:24px;height:24px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-tertiary,#8b949e);font:inherit;cursor:pointer;transition:background .15s ease,color .15s ease,opacity .15s ease;}
.mg-icon:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1)));color:var(--dsw-alias-label-primary,#1f2328);}
.mg-icon:disabled{opacity:.38;cursor:default;}
.mg-icon[data-save="true"]{color:var(--dsw-alias-brand-primary,#2563eb);}
.mg-icon[data-danger="true"]{color:var(--dsw-alias-state-error-primary,#cf222e);}
.mg-icon[data-danger="true"]:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#cf222e) 10%,transparent);color:var(--dsw-alias-state-error-primary,#cf222e);}
.mg-bar-btn{width:28px;height:28px;border-radius:999px;}
.mg-small{width:22px;height:22px;border-radius:6px;}
.mg-run-btn{color:var(--dsw-alias-label-tertiary,#8b949e);}
.mg-run-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1)));color:var(--dsw-alias-label-primary,#1f2328);}
.mg-run-btn:disabled{opacity:.32;}
.mg-stop-btn{width:28px;height:28px;border-radius:999px;}
.mg-panel{position:absolute;left:0;right:0;bottom:100%;z-index:60;max-height:min(68vh,600px);overflow:auto;padding:8px 12px 8px;border-radius:var(--dsw-radius-lg,14px) var(--dsw-radius-lg,14px) 0 0;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1,#fff));box-shadow:0 0 0 var(--dsh-hairline-width,1px) var(--dsw-alias-border-l1,#d8dee4),0 -8px 28px rgba(15,23,42,.10);-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,none);backdrop-filter:var(--dsw-menu-backdrop-filter,none);animation:mg-in .14s ease-out;}
.mg-status{display:flex;align-items:center;gap:8px;padding:10px 0 8px;font-size:12px;color:var(--dsw-alias-label-secondary,#6e7781);}
.mg-sec-head{display:flex;align-items:center;gap:6px;min-height:24px;margin:0 0 3px;}
.mg-eyebrow{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#6e7781);}
.mg-hint{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b949e);white-space:nowrap;}
.mg-main{padding:2px 0 8px;}
.mg-main-row{display:flex;align-items:flex-start;gap:8px;}
.mg-main-row .mg-check{margin-top:3px;}
.mg-main-text{flex:1;min-width:0;margin:0;font-size:15px;font-weight:600;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere;}
.mg-main-text[data-done="true"]{color:var(--dsw-alias-label-secondary,#6e7781);text-decoration:line-through;font-weight:500;}
.mg-link{display:inline-flex;align-items:center;gap:4px;padding:4px 6px;margin:0 0 0 -6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-brand-primary,#2563eb);font:inherit;font-size:12px;font-weight:500;line-height:1.25;cursor:pointer;white-space:nowrap;transition:background .15s ease;}
.mg-link:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2563eb) 9%,transparent);}
.mg-link:disabled{opacity:.45;cursor:default;}
.mg-add-link{align-self:flex-start;margin-top:2px;padding:5px 6px;}
.mg-textarea{display:block;width:100%;min-height:52px;max-height:180px;resize:vertical;padding:7px 9px;border:var(--dsh-hairline-width,1px) solid var(--dsw-alias-border-l2,#c4cdd5);border-radius:9px;background:var(--dsw-alias-bg-base,transparent);color:inherit;font:inherit;line-height:1.4;}
.mg-textarea:focus,.mg-input:focus{border-color:var(--dsw-alias-brand-primary,#2563eb);}
.mg-input{width:100%;height:30px;padding:0 9px;border:var(--dsh-hairline-width,1px) solid var(--dsw-alias-border-l2,#c4cdd5);border-radius:9px;background:var(--dsw-alias-bg-base,transparent);color:inherit;font:inherit;}
.mg-form{display:flex;flex-direction:column;gap:6px;padding:8px;margin:2px 0 6px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06));}
.mg-form-actions{display:flex;align-items:center;gap:4px;}
.mg-grow{flex:1;min-width:0;}
.mg-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:26px;padding:0 10px;border:var(--dsh-hairline-width,1px) solid var(--dsw-alias-border-l2,#c4cdd5);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer;transition:background .15s ease,opacity .15s ease;}
.mg-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));}
.mg-btn:disabled{opacity:.45;cursor:default;}
.mg-btn[data-primary="true"]{border-color:transparent;background:var(--dsw-alias-brand-primary,#2563eb);color:#fff;}
.mg-btn[data-primary="true"]:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2563eb) 88%,#000);}
.mg-btn[data-ghost="true"]{border-color:transparent;color:var(--dsw-alias-label-secondary,#6e7781);}
.mg-btn[data-ghost="true"]:hover:not(:disabled){color:var(--dsw-alias-label-primary,#1f2328);}
.mg-btn[data-danger="true"]{border-color:transparent;background:var(--dsw-alias-state-error-primary,#cf222e);color:#fff;}
.mg-btn[data-danger="true"]:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#cf222e) 88%,#000);}
.mg-side{padding:8px 0 2px;border-top:var(--dsh-hairline-width,1px) solid var(--dsw-alias-border-l1,#e6e9ee);}
.mg-goals{display:flex;flex-direction:column;margin:0 -6px;padding:0 0 2px;}
.mg-goal{display:flex;align-items:flex-start;gap:8px;padding:5px 6px;border-radius:9px;cursor:grab;transition:background .12s ease,box-shadow .12s ease,opacity .12s ease;}
.mg-goal button{cursor:pointer;}
.mg-goal:hover,.mg-goal:focus-within,.mg-goal[data-editing="true"]{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06));}
.mg-grip{display:inline-grid;place-items:center;flex:none;width:14px;height:22px;margin:1px 0 0 -2px;border-radius:4px;color:var(--dsw-alias-label-tertiary,#8b949e);cursor:grab;opacity:.65;}
.mg-grip:hover{opacity:1;color:var(--dsw-alias-label-primary,#1f2328);}
.mg-grip:active{cursor:grabbing;}
.mg-goal[data-dragging="true"]{opacity:.5;cursor:grabbing;}
.mg-goal[data-drop="before"]{box-shadow:inset 0 2px 0 var(--dsw-alias-brand-primary,#2563eb);}
.mg-goal[data-drop="after"]{box-shadow:inset 0 -2px 0 var(--dsw-alias-brand-primary,#2563eb);}
.mg-check{display:inline-grid;place-items:center;flex:none;width:17px;height:17px;margin:2px 0 0;padding:0;border:1.5px solid var(--dsw-alias-border-l2,#b6c0c9);border-radius:50%;background:transparent;color:#fff;font:inherit;cursor:pointer;transition:background .12s ease,border-color .12s ease;}
.mg-check:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary,#2563eb);}
.mg-check[aria-checked="true"]{border-color:var(--dsw-alias-brand-primary,#2563eb);background:var(--dsw-alias-brand-primary,#2563eb);}
.mg-check:disabled{opacity:.45;cursor:default;}
.mg-check[data-status="in_progress"]{border-color:var(--dsw-alias-brand-primary,#2563eb);}
.mg-check[data-status="blocked"]{border-color:var(--dsw-alias-state-warn-primary,#9a6700);color:var(--dsw-alias-state-warn-primary,#9a6700);font-size:11px;font-weight:700;line-height:1;}
.mg-check .mg-pulse{width:7px;height:7px;}
.mg-goal-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;}
.mg-goal-line{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-width:0;}
.mg-goal-title{min-width:0;overflow-wrap:anywhere;font-size:13px;font-weight:500;line-height:1.45;color:var(--dsw-alias-label-primary,#1f2328);}
.mg-goal-title[data-done="true"]{color:var(--dsw-alias-label-secondary,#6e7781);text-decoration:line-through;font-weight:400;}
.mg-next{display:inline-flex;align-items:center;height:16px;padding:0 5px;border-radius:5px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2563eb) 10%,transparent);color:var(--dsw-alias-brand-primary,#2563eb);font-size:10px;font-weight:600;letter-spacing:.02em;line-height:1;white-space:nowrap;}
.mg-note{margin:0;font-size:11.5px;line-height:1.4;color:var(--dsw-alias-label-secondary,#6e7781);white-space:pre-wrap;overflow-wrap:anywhere;}
.mg-details-toggle{display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#6e7781);font:inherit;font-size:11.5px;line-height:1;cursor:pointer;white-space:nowrap;}
.mg-details-toggle:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1)));color:var(--dsw-alias-label-primary,#1f2328);}
.mg-details-toggle:disabled{opacity:.38;cursor:default;}
.mg-main-details{display:flex;flex-direction:column;gap:3px;margin:6px 0 0 25px;padding-left:9px;border-left:2px solid var(--dsw-alias-border-l2,#c4cdd5);}
.mg-goal-actions{display:flex;align-items:flex-start;flex:none;gap:0;}
.mg-order{display:inline-flex;align-items:center;gap:0;flex:none;}
.mg-extra{display:inline-flex;align-items:center;gap:0;flex:none;margin-left:2px;}
.mg-proposal{padding:8px 10px;margin:2px 0 8px;border-radius:11px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2563eb) 6%,transparent);border:var(--dsh-hairline-width,1px) solid color-mix(in srgb,var(--dsw-alias-brand-primary,#2563eb) 22%,transparent);}
.mg-proposal-title{display:block;margin-bottom:2px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-brand-primary,#2563eb);}
.mg-proposal-summary{font-size:13px;font-weight:500;line-height:1.4;overflow-wrap:anywhere;}
.mg-proposal-list{display:flex;flex-direction:column;gap:2px;padding:4px 0 3px;}
.mg-proposal-goal{display:flex;align-items:flex-start;gap:6px;font-size:12px;line-height:1.4;}
.mg-proposal-goal-title{flex:1;min-width:0;overflow-wrap:anywhere;}
.mg-proposal-actions{display:flex;justify-content:flex-end;gap:6px;margin-top:6px;}
.mg-alert{padding:6px 9px;margin:4px 0;border-radius:8px;font-size:12px;line-height:1.4;overflow-wrap:anywhere;color:var(--dsw-alias-state-error-primary,#cf222e);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#cf222e) 7%,transparent);}
.mg-footer{display:flex;align-items:center;gap:8px;padding:8px 0 2px;border-top:var(--dsh-hairline-width,1px) solid var(--dsw-alias-border-l1,#e6e9ee);}
.mg-select-wrap{position:relative;display:inline-flex;align-items:center;flex:none;}
.mg-select{appearance:none;-webkit-appearance:none;height:24px;margin:0;padding:0 20px 0 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#6e7781);font:inherit;font-size:12px;line-height:1;cursor:pointer;}
.mg-select:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));color:var(--dsw-alias-label-primary,#1f2328);}
.mg-select:disabled{opacity:.45;cursor:default;}
.mg-select-caret{position:absolute;right:5px;display:inline-grid;place-items:center;color:var(--dsw-alias-label-tertiary,#8b949e);pointer-events:none;}
.mg-switch{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#6e7781);font:inherit;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;}
.mg-switch:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));color:var(--dsw-alias-label-primary,#1f2328);}
.mg-switch:disabled{opacity:.45;cursor:default;}
.mg-switch-track{position:relative;display:inline-block;flex:none;width:24px;height:14px;border-radius:999px;background:var(--dsw-alias-border-l2,#c4cdd5);transition:background .15s ease;}
.mg-switch-knob{position:absolute;top:2px;left:2px;width:10px;height:10px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s ease;}
.mg-switch[aria-checked="true"] .mg-switch-track{background:var(--dsw-alias-brand-primary,#2563eb);}
.mg-switch[aria-checked="true"] .mg-switch-knob{transform:translateX(10px);}
.mg-tl{display:inline-flex;align-items:center;gap:6px;flex:0 0 150px;max-width:180px;padding:0;margin:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#6e7781);font:inherit;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right;}
.mg-tl[data-clickable="true"]{cursor:pointer;padding:3px 4px;margin:-3px -2px;}
.mg-tl[data-clickable="true"]:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1)));color:var(--dsw-alias-label-primary,#1f2328);}
.mg-tl[data-clickable="true"]:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:2px;}
.mg-tl-track{position:relative;flex:1 1 auto;min-width:26px;height:8px;border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:inset 0 0 0 var(--dsh-hairline-width,1px) var(--dsw-alias-border-l1,#d8dee4);}
.mg-tl-fill{display:block;height:100%;border-radius:inherit;background:var(--mg-tl-color,var(--dsw-alias-label-secondary,#6e7781));transition:width .32s cubic-bezier(.2,.8,.2,1),background-color .18s ease;}
.mg-tl[data-status="done"]{--mg-tl-color:var(--dsw-alias-state-success-primary,#1a7f37);}
.mg-tl[data-status="active"]{--mg-tl-color:var(--dsw-alias-state-business-primary,var(--dsw-alias-link,#2563eb));}
.mg-tl[data-status="blocked"]{--mg-tl-color:var(--dsw-alias-state-warn-primary,#9a6700);}
.mg-tl-percent{flex:none;font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary,#6e7781);}
.mg-bar-confirm{display:inline-flex;align-items:center;gap:4px;padding-right:2px;}
.mg-bar-confirm-ask{font-size:12px;line-height:20px;color:var(--dsw-alias-label-primary,#1f2328);white-space:nowrap;}
.mg-bar-confirm .mg-btn{height:24px;padding:0 8px;}
.mg-tl[data-clickable="true"]:hover .mg-tl-percent,.mg-tl[data-clickable="true"]:hover{color:var(--dsw-alias-label-primary,#1f2328);}
@keyframes mg-pulse{0%,100%{opacity:.35}50%{opacity:1}}
@keyframes mg-in{from{opacity:0;transform:translateY(4px) scale(.99)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.mg-pulse,.mg-panel{animation:none}.mg-icon,.mg-link,.mg-btn,.mg-goal,.mg-check,.mg-switch-track,.mg-switch-knob,.mg-extra,.mg-bar,.mg-tl-fill{transition:none}}
/* The bar lives in a dock that is only as wide as the composer column, which
   shrinks when a side panel is open - viewport media queries do not see that.
   Size against the bar's own inline size instead. */
@container (max-width:560px){.mg-bar-label{display:none}.mg-tl{flex-basis:112px}.mg-bar-confirm-ask{display:none}}
@container (max-width:420px){.mg-bar-count{display:none}.mg-tl{flex-basis:96px}}
`;

    // ---------------------------------------------------------------------
    // Tiny inline icons (currentColor, 16 px grid).
    // ---------------------------------------------------------------------

    const ICON_PATHS = {
      goal: [
        { d: 'M8 2.4a5.6 5.6 0 1 0 0 11.2a5.6 5.6 0 0 0 0-11.2z' },
        { d: 'M8 6.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 0 0 0-3z', fill: true }
      ],
      chevron: [{ d: 'M4 6.2l4 4 4-4' }],
      chevronUp: [{ d: 'M4 9.8l4-4 4 4' }],
      plus: [{ d: 'M8 3v10' }, { d: 'M3 8h10' }],
      check: [{ d: 'M3.2 8.6l3 3 6.6-7.2' }],
      x: [{ d: 'M4 4l8 8' }, { d: 'M12 4l-8 8' }],
      pencil: [{ d: 'M11.4 2.4l2.2 2.2-7.6 7.6-2.8.6.6-2.8z' }, { d: 'M9.8 4l2.2 2.2' }],
      trash: [{ d: 'M3.2 4.5h9.6' }, { d: 'M6.2 4.5V3.2h3.6v1.3' }, { d: 'M4.6 4.5l.5 8.2h5.8l.5-8.2' }, { d: 'M6.6 7v3.4' }, { d: 'M9.4 7v3.4' }],
      play: [{ d: 'M5.2 3.4l7.4 4.6-7.4 4.6z', fill: true }],
      stop: [{ d: 'M4.6 4.6h6.8v6.8H4.6z', fill: true }],
      pause: [{ d: 'M4.4 3.4h2.6v9.2H4.4z', fill: true }, { d: 'M9 3.4h2.6v9.2H9z', fill: true }],
      grip: [
        { d: 'M6 4.4v.01' }, { d: 'M10 4.4v.01' },
        { d: 'M6 8v.01' }, { d: 'M10 8v.01' },
        { d: 'M6 11.6v.01' }, { d: 'M10 11.6v.01' }
      ]
    };

    function icon(name, options = {}) {
      const size = options.size ?? 14;
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false',
        style: { display: 'block', flex: 'none' }
      }, (ICON_PATHS[name] || []).map((path, index) => h('path', {
        key: index, d: path.d, fill: path.fill ? 'currentColor' : 'none',
        stroke: path.fill ? 'none' : 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round'
      })));
    }

    function actionButton(label, onClick, options = {}) {
      return h('button', {
        type: 'button',
        className: 'mg-btn',
        disabled: !!options.disabled,
        title: options.title,
        'aria-label': options.ariaLabel,
        'data-primary': options.primary ? 'true' : undefined,
        'data-ghost': options.ghost ? 'true' : undefined,
        'data-danger': options.danger ? 'true' : undefined,
        onClick
      }, label);
    }

    // The timeline row shows its tree's progress, measured the same way the
    // timeline panel measures it (see dsh-timeline's tasks.ts): only non
    // retired leaves carry progress, siblings share a group by timeShare, and
    // a group's status is done when every child is done.
    function measureTimeline(tasks) {
      if (!Array.isArray(tasks) || tasks.length === 0) return null;
      const children = new Map();
      for (const task of tasks) {
        if (!task || task.status === 'retired') continue;
        const list = children.get(task.parent);
        if (list === undefined) children.set(task.parent, [task]);
        else list.push(task);
      }
      const visit = (id) => {
        const rows = children.get(id);
        if (rows === undefined || rows.length === 0) return undefined;
        const share = (task) => (Number.isFinite(task.timeShare) && task.timeShare > 0 ? task.timeShare : 1);
        const largest = Math.max(...rows.map(share));
        const values = rows.map((task) => {
          const child = visit(task.id);
          let progress = 0;
          if (task.status === 'done') progress = 1;
          else if (Array.isArray(task.done) && task.done[1] > 0) progress = task.done[0] / task.done[1];
          return {
            weight: share(task) / largest,
            progress: child ? child.progress : progress,
            status: child ? child.status : task.status
          };
        });
        const states = values.map((item) => item.status);
        const status = states.every((state) => state === 'done') ? 'done'
          : states.includes('active') ? 'active'
          : states.includes('blocked') ? 'blocked'
          : states.includes('paused') ? 'paused'
          : 'pending';
        const total = values.reduce((sum, item) => sum + item.weight, 0);
        const progress = status === 'done' ? 1
          : Math.min(0.9999, total > 0 ? values.reduce((sum, item) => sum + item.weight * item.progress, 0) / total : 0);
        return { progress, status };
      };
      return visit(null) || null;
    }

    function formatProgress(value, decimals = 2) {
      const ratio = Math.max(0, Math.min(1, Number(value) || 0));
      const percent = ratio * 100;
      return Math.min(percent, ratio < 1 ? 100 - 10 ** -decimals : 100).toFixed(decimals);
    }

    // The main goal's details (round meta and the built-in goal's blocked
    // note) stay folded unless the user asks for them. The choice is a view
    // preference, so the browser's own storage remembers it across reloads.
    const MAIN_DETAILS_KEY = 'dsh-multi-goals:main-details';
    function readMainDetails() {
      try {
        return typeof window !== 'undefined' && window.localStorage
          ? window.localStorage.getItem(MAIN_DETAILS_KEY) === '1'
          : false;
      } catch { return false; }
    }
    function writeMainDetails(value) {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(MAIN_DETAILS_KEY, value ? '1' : '0');
        }
      } catch { /* storage is unavailable; the toggle still works for this visit */ }
    }

    const SCOPE_KEY = { session: 'scopeSession', workspace: 'scopeWorkspace', project: 'scopeProject' };
    const SCOPE_HINT_KEY = { session: 'scopeSessionHint', workspace: 'scopeWorkspaceHint', project: 'scopeProjectHint' };

    // ---------------------------------------------------------------------
    // The dock component.
    // ---------------------------------------------------------------------

    function createDock({ api, t, openTimeline }) {
      return function MultiGoalsDock(props) {
        const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
        const active = sessionId !== '';
        // The built-in timeline task strip is folded into this row, so read
        // its projection here. Hosts without the timeline slot pass no
        // useProjection and simply get the goal-only row.
        const timelineView = typeof props.useProjection === 'function' ? props.useProjection('timeline') : undefined;
        const timelineTree = timelineView && Array.isArray(timelineView.trees)
          ? (timelineView.trees.find((item) => item && item.id === timelineView.activeTreeId) || null)
          : null;

        const [open, setOpen] = React.useState(false);
        const [snap, setSnap] = React.useState({ view: null, error: null, loading: true });
        const [busy, setBusy] = React.useState(null);
        const [actionError, setActionError] = React.useState(null);

        const [mainEditing, setMainEditing] = React.useState(false);
        const [mainDraft, setMainDraft] = React.useState('');
        const [addOpen, setAddOpen] = React.useState(false);
        const [addTitle, setAddTitle] = React.useState('');
        const [editId, setEditId] = React.useState(null);
        const [editTitle, setEditTitle] = React.useState('');
        const [editNote, setEditNote] = React.useState('');
        const [deleteId, setDeleteId] = React.useState(null);
        const [drag, setDrag] = React.useState(null);
        const [clearAsk, setClearAsk] = React.useState(false);
        const [detailsOpen, setDetailsOpen] = React.useState(readMainDetails);

        const alive = React.useRef(true);
        const seq = React.useRef(0);
        const busyRef = React.useRef(false);
        const sessionRef = React.useRef(sessionId);
        const rootRef = React.useRef(null);
        const triggerRef = React.useRef(null);
        sessionRef.current = sessionId;

        React.useEffect(() => {
          alive.current = true;
          return () => { alive.current = false; };
        }, []);

        const refresh = React.useCallback(async () => {
          if (!sessionId) return;
          const sid = sessionId;
          const ticket = ++seq.current;
          try {
            const view = await api.call('view', { sessionId: sid });
            if (alive.current && ticket === seq.current && sessionRef.current === sid) {
              setSnap({ view, error: null, loading: false });
            }
          } catch (error) {
            if (alive.current && ticket === seq.current && sessionRef.current === sid) {
              setSnap((prev) => ({ view: prev.view, error: errorMessage(error), loading: false }));
            }
          }
        }, [sessionId]);

        // A new session starts with a clean, closed panel and a fresh poll loop.
        React.useEffect(() => {
          setOpen(false);
          setSnap({ view: null, error: null, loading: sessionId !== '' });
          setActionError(null);
          setBusy(null);
          busyRef.current = false;
          setMainEditing(false);
          setAddOpen(false);
          setAddTitle('');
          setEditId(null);
          setDeleteId(null);
          setDrag(null);
          setClearAsk(false);
          seq.current += 1;
          if (!sessionId) return undefined;
          refresh();
          const timer = setInterval(() => {
            if (typeof document === 'undefined' || document.visibilityState !== 'hidden') refresh();
          }, POLL_MS);
          return () => clearInterval(timer);
        }, [sessionId, refresh]);

        // Light dismiss: click outside or press Escape to collapse the panel.
        React.useEffect(() => {
          if (!open) return undefined;
          const doc = typeof document !== 'undefined' ? document : null;
          if (!doc || typeof doc.addEventListener !== 'function') return undefined;
          const onPointer = (event) => {
            const root = rootRef.current;
            if (root && event && event.target && typeof root.contains === 'function' && !root.contains(event.target)) setOpen(false);
          };
          const onKey = (event) => {
            if (event && event.key === 'Escape') setOpen(false);
          };
          doc.addEventListener('pointerdown', onPointer, true);
          doc.addEventListener('keydown', onKey);
          return () => {
            doc.removeEventListener('pointerdown', onPointer, true);
            doc.removeEventListener('keydown', onKey);
          };
        }, [open]);

        /** Run one host action; true when the host accepted it. */
        const act = React.useCallback(async (method, payload) => {
          if (!sessionId || busyRef.current) return false;
          busyRef.current = true;
          setBusy(method);
          setActionError(null);
          const sid = sessionId;
          try {
            const view = await api.call(method, { sessionId: sid, ...payload });
            if (alive.current && sessionRef.current === sid) {
              seq.current += 1;
              if (view && typeof view === 'object' && Array.isArray(view.goals)) {
                setSnap({ view, error: null, loading: false });
              }
            }
            return true;
          } catch (error) {
            if (alive.current && sessionRef.current === sid) setActionError(errorMessage(error));
            return false;
          } finally {
            busyRef.current = false;
            if (alive.current && sessionRef.current === sid) setBusy(null);
          }
        }, [sessionId]);

        const view = snap.view;
        const main = view ? view.mainGoal : null;
        const goals = view && Array.isArray(view.goals) ? view.goals.slice() : [];
        const nextGoal = goals.find((goal) => goal.status === 'pending' || goal.status === 'in_progress') || null;
        const total = view ? view.counts.total : 0;
        const doneCount = view ? view.counts.done : 0;
        const openCount = view ? view.counts.pending + view.counts.in_progress : 0;
        const run = view ? view.run : null;
        const running = !!(run && run.active);
        // With DSH's own goal service present, that goal is the MAIN goal and
        // its round driver owns continuation; the plugin's own play controls
        // are not offered.
        const ownDriver = !!view && !view.builtinAvailable;
        const builtin = view && view.builtin ? view.builtin : null;
        const agentMode = !!view && view.priorityMode === 'agent';
        const hasSet = !!view && view.hasSet;
        const busyNow = busy !== null;
        const timelineMeasure = timelineTree ? measureTimeline(timelineTree.tasks) : null;
        const timelinePercent = timelineTree ? formatProgress(timelineMeasure ? timelineMeasure.progress : 0) : '';
        const timelineStatus = timelineMeasure ? timelineMeasure.status : 'pending';
        const timelineTitle = timelineTree ? (timelineTree.title || t('barTimeline')) : '';
        // Stay out of the composer until the board actually has something on
        // it — a built-in goal, side goals, a pending proposal or a live run —
        // the same way DSH's own goal bar only appears once a goal exists.
        const hasContent = !!main || total > 0
          || !!(view && (view.proposal || (view.run && view.run.active) || view.builtin))
          || !!timelineTree;

        React.useEffect(() => {
          if (!hasContent) {
            if (open) setOpen(false);
            if (clearAsk) setClearAsk(false);
          }
        }, [hasContent, open, clearAsk]);

        if (!active || !hasContent) return null;

        // ----------------------------------------------------------- actions

        const focusTrigger = () => {
          const node = triggerRef.current;
          if (node && typeof node.focus === 'function') {
            try { node.focus(); } catch { /* ignore */ }
          }
        };

        const toggle = () => {
          const next = !open;
          setOpen(next);
          setActionError(null);
          if (next) refresh();
        };

        const chooseScope = (scope) => { act('setScope', { scope }); };

        const toggleMode = () => {
          if (!view || !view.hasSet) return;
          act('setMode', { mode: agentMode ? 'manual' : 'agent' });
        };

        const beginMainEdit = () => {
          setMainDraft(main ? main.text : '');
          setMainEditing(true);
          setActionError(null);
        };

        const saveMain = async () => {
          if (busyRef.current) return;
          const ok = await act('editGoal', { goalId: 'main', title: mainDraft });
          if (ok) setMainEditing(false);
        };

        const toggleMainDone = () => {
          if (!main) return;
          act('setStatus', { goalId: 'main', status: main.status === 'done' ? 'active' : 'done' });
        };

        const pauseMain = () => { act('pauseMain', {}); };
        const resumeMain = () => { act('resumeMain', {}); };

        // The main goal's details stay folded until asked for; remember the
        // choice so a reload does not bring the long blocked note back.
        const toggleDetails = () => {
          setDetailsOpen((prev) => {
            const next = !prev;
            writeMainDetails(next);
            return next;
          });
        };

        const askClearMain = () => {
          setClearAsk(true);
          setActionError(null);
        };

        const clearMainNow = async () => {
          if (busyRef.current) return;
          const ok = await act('clearMain', {});
          if (alive.current) setClearAsk(false);
          return ok;
        };

        const submitAdd = async (event) => {
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          const title = addTitle.trim();
          if (title === '' || busyRef.current) return;
          const ok = await act('addGoal', { title });
          if (ok) {
            setAddOpen(false);
            setAddTitle('');
          }
        };

        const beginEdit = (goal) => {
          setEditId(goal.id);
          setEditTitle(goal.title);
          setEditNote(goal.note || '');
          setDeleteId(null);
          setActionError(null);
        };

        const saveEdit = async (goal) => {
          if (busyRef.current) return;
          const ok = await act('editGoal', { goalId: goal.id, title: editTitle, note: editNote });
          if (ok) setEditId(null);
        };

        const toggleDone = (goal) => {
          if (goal.status === 'blocked') {
            act('setStatus', { goalId: goal.id, status: 'pending' });
            return;
          }
          act('setStatus', { goalId: goal.id, status: goal.status === 'done' ? 'pending' : 'done' });
        };

        const moveGoal = (goal, direction) => {
          act('moveGoal', { goalId: goal.id, direction });
        };

        // Drag & drop reorder. The arrows stay the accessible/keyboard path;
        // the whole row is the pointer drag handle (its buttons excepted) and
        // the six dots are just a visual hint. One drop posts one absolute toIndex.
        const startDrag = (goal, event) => {
          if (busyRef.current) {
            if (event && typeof event.preventDefault === 'function') event.preventDefault();
            return;
          }
          const origin = event && event.target;
          if (origin && typeof origin.closest === 'function' && origin.closest('button, a, input, textarea, select')) {
            if (typeof event.preventDefault === 'function') event.preventDefault();
            return;
          }
          const dt = event && event.dataTransfer;
          if (dt) {
            dt.effectAllowed = 'move';
            try { dt.setData('text/plain', goal.id); } catch { /* ignore */ }
          }
          setDrag({ id: goal.id, overId: null, pos: null });
        };

        const dragOver = (goal, event) => {
          if (!drag || busyRef.current) return;
          if (drag.id === goal.id) {
            if (drag.overId !== null) setDrag({ ...drag, overId: null, pos: null });
            return;
          }
          const dt = event && event.dataTransfer;
          if (!dt) return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          dt.dropEffect = 'move';
          const rect = event.currentTarget && typeof event.currentTarget.getBoundingClientRect === 'function'
            ? event.currentTarget.getBoundingClientRect() : null;
          const pos = rect && event.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
          if (drag.overId !== goal.id || drag.pos !== pos) setDrag({ ...drag, overId: goal.id, pos });
        };

        const dropOn = (goal, event) => {
          if (!drag || busyRef.current) return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          const state = drag;
          setDrag(null);
          if (state.id === goal.id) return;
          const fromIndex = goals.findIndex((entry) => entry.id === state.id);
          const overIndex = goals.findIndex((entry) => entry.id === goal.id);
          if (fromIndex < 0 || overIndex < 0) return;
          const rect = event.currentTarget && typeof event.currentTarget.getBoundingClientRect === 'function'
            ? event.currentTarget.getBoundingClientRect() : null;
          const pos = state.overId === goal.id && state.pos
            ? state.pos
            : (rect && event.clientY >= rect.top + rect.height / 2 ? 'after' : 'before');
          let target = pos === 'after' ? overIndex + 1 : overIndex;
          if (fromIndex < target) target -= 1;
          target = Math.max(0, Math.min(goals.length - 1, target));
          if (target === fromIndex) return;
          act('moveGoal', { goalId: state.id, toIndex: target });
        };

        const endDrag = () => setDrag(null);

        const leaveGoals = (event) => {
          if (!drag) return;
          const container = event.currentTarget;
          const next = event.relatedTarget;
          if (container && typeof container.contains === 'function' && next && container.contains(next)) return;
          if (drag.overId !== null) setDrag({ ...drag, overId: null, pos: null });
        };

        const removeGoal = async (goalId) => {
          const ok = await act('removeGoal', { goalId });
          if (ok) setDeleteId(null);
        };

        // ----------------------------------------------------------- render: bar

        let barLabel = t('barTitle');
        if (view) {
          if (view.complete) barLabel = t('barAllDone');
          else if (main && main.status === 'done') barLabel = t('barDone');
          else if (main) {
            barLabel = main.status === 'paused' ? t('barPaused')
              : main.status === 'blocked' ? t('barBlocked')
              : (builtin && builtin.activation === 'disarmed') ? t('barInactive')
              : t('barActive');
          }
          else if (total > 0) barLabel = t('barSide');
          else if (timelineTree) barLabel = t('barTimeline');
        }
        const stateLine = view
          ? (main ? main.text : nextGoal ? nextGoal.title : timelineTree ? timelineTitle : t('barEmpty'))
          : (snap.error ? t('unavailable') : t('loading'));

        const ariaParts = [t('barTitle'), barLabel];
        if (stateLine && stateLine !== barLabel) ariaParts.push(stateLine);
        if (view && view.hasSet && total > 0) ariaParts.push(t('barCountsFull', { done: doneCount, total }));
        if (running) ariaParts.push(run.paused ? t('roundPaused', { round: run.round + 1, max: run.maxRounds }) : t('roundRunning', { round: run.round + 1 }));
        if (timelineTree) ariaParts.push(t('timelineSummary', { title: timelineTitle, percent: timelinePercent }));
        const ariaLabel = Array.from(new Set(ariaParts)).join(' · ');

        // Run controls: the same icon-only play / stop button shown in the bar.
        const allSideDone = hasSet && total > 0 && doneCount === total;
        const canStart = hasSet && openCount > 0;
        const disabledReason = !hasSet || total === 0
          ? t('runDisabledNoGoals')
          : openCount === 0
            ? (allSideDone ? t('runDisabledAllDone') : t('runDisabledBlockedOnly'))
            : '';
        const runHint = running
          ? (run.paused ? (run.lastMessage || t('runPausedHint')) : (run.currentGoalTitle || t('runStartHint')))
          : (run && run.lastMessage ? t('runLast', { message: run.lastMessage }) : t('runStartHint'));
        const runButtons = running
          ? h(React.Fragment, null,
              h('button', {
                type: 'button', className: 'mg-icon mg-bar-btn mg-run-btn', disabled: busyNow,
                'aria-label': run.paused ? t('runResume') : t('runPause'),
                title: run.paused ? t('runResume') : t('runPause'),
                onClick: () => { act(run.paused ? 'resumeRun' : 'pauseRun', {}); }
              }, icon(run.paused ? 'play' : 'pause', { size: 11 })),
              h('button', {
                type: 'button', className: 'mg-icon mg-bar-btn mg-stop-btn', disabled: busyNow,
                'aria-label': t('runStop'), title: t('runStop'),
                onClick: () => { act('stopRun', {}); }
              }, icon('stop', { size: 10 }))
            )
          : h('button', {
              type: 'button', className: 'mg-icon mg-bar-btn mg-run-btn',
              'aria-label': t('runStart'), title: canStart ? t('runStartHint') : disabledReason,
              disabled: !canStart || busyNow,
              onClick: () => { act('startRun', {}); }
            }, icon('play', { size: 11 }));

        // The timeline strip: the one thing the timeline row showed, folded
        // into this row. Its click target opens the timeline panel, which is
        // where the full tree and its details live.
        const timelineOpenTarget = openTimeline && sessionId ? () => {
          try { openTimeline(sessionId); } catch { /* the panel stays as it is */ }
        } : null;
        const timelineBar = timelineTree ? h(timelineOpenTarget ? 'button' : 'span', {
          ...(timelineOpenTarget ? { type: 'button', onClick: timelineOpenTarget } : {}),
          className: 'mg-tl',
          'data-status': timelineStatus,
          'data-clickable': timelineOpenTarget ? 'true' : undefined,
          title: timelineTitle,
          'aria-label': timelineOpenTarget ? t('timelineOpen', { title: timelineTitle, percent: timelinePercent }) : undefined,
          'aria-hidden': timelineOpenTarget ? undefined : 'true'
        },
          h('span', { className: 'mg-tl-track', 'aria-hidden': 'true' },
            h('span', { className: 'mg-tl-fill', style: { width: timelinePercent + '%' } })
          ),
          h('span', { className: 'mg-tl-percent', 'aria-hidden': 'true' }, timelinePercent + '%')
        ) : null;

        // The built-in goal's own row controls: edit, clear and pause/resume.
        // Clear asks first, inside the row, because it discards the goal.
        const canPauseMain = !!(builtin && main && main.status === 'active' && builtin.activation === 'armed');
        const mainControls = view && builtin && main
          ? (clearAsk
              ? h('span', { className: 'mg-bar-confirm', role: 'group', 'aria-label': t('goalClearAsk') },
                  h('span', { className: 'mg-bar-confirm-ask' }, t('goalClearAsk')),
                  actionButton(t('goalKeep'), () => { setClearAsk(false); }, { ghost: true, disabled: busyNow }),
                  actionButton(t('goalClear'), () => { clearMainNow(); }, { danger: true, disabled: busyNow })
                )
              : h(React.Fragment, null,
                  h('button', {
                    type: 'button', className: 'mg-icon mg-bar-btn', disabled: busyNow,
                    'aria-label': t('mainEdit'), title: t('mainEdit'),
                    onClick: () => { setOpen(true); beginMainEdit(); refresh(); }
                  }, icon('pencil', { size: 14 })),
                  h('button', {
                    type: 'button', className: 'mg-icon mg-bar-btn', 'data-danger': 'true', disabled: busyNow,
                    'aria-label': t('goalClearMain'), title: t('goalClearMain'),
                    onClick: askClearMain
                  }, icon('trash', { size: 13 })),
                  main.status === 'done' ? null : h('button', {
                    type: 'button', className: 'mg-icon mg-bar-btn', disabled: busyNow,
                    'aria-label': canPauseMain ? t('goalPauseMain') : t('goalResumeMain'),
                    title: canPauseMain ? t('goalPauseMain') : t('goalResumeMain'),
                    onClick: canPauseMain ? pauseMain : resumeMain
                  }, icon(canPauseMain ? 'pause' : 'play', { size: 12 }))
                )
            )
          : null;

        const bar = h('div', { className: 'mg-bar' },
          h('button', {
            type: 'button',
            ref: triggerRef,
            className: 'mg-bar-main',
            'aria-expanded': open ? 'true' : 'false',
            'aria-haspopup': 'dialog',
            'aria-controls': PANEL_ID,
            'aria-label': ariaLabel,
            title: actionError || t('barToggle'),
            onClick: toggle
          },
            h('span', { className: 'mg-glyph', 'aria-hidden': 'true' }, icon('goal', { size: 14 })),
            h('span', { className: 'mg-bar-label' }, barLabel),
            h('span', { className: 'mg-bar-objective' }, stateLine)
          ),
          timelineBar,
          h('div', { className: 'mg-bar-meta', title: ownDriver ? runHint : undefined },
            running
              ? h('span', { className: 'mg-bar-round', role: 'status', 'aria-live': 'polite' },
                  run.paused ? null : h('span', { className: 'mg-pulse', 'aria-hidden': 'true' }),
                  run.paused
                    ? t('roundPaused', { round: run.round + 1, max: run.maxRounds })
                    : t('roundText', { round: run.round + 1, max: run.maxRounds })
                )
              : (view && total > 0 ? h('span', {
                  className: 'mg-bar-count',
                  title: t('barCountsFull', { done: doneCount, total })
                }, t('barCounts', { done: doneCount, total })) : null),
            view ? (ownDriver ? runButtons : null) : null,
            mainControls,
            h('button', {
              type: 'button', className: 'mg-icon mg-bar-btn',
              'aria-label': open ? t('barCollapse') : t('barExpand'),
              'aria-expanded': open ? 'true' : 'false',
              'aria-controls': PANEL_ID,
              title: open ? t('barCollapse') : t('barExpand'),
              onClick: toggle
            }, icon(open ? 'chevronUp' : 'chevron', { size: 12 }))
          )
        );

        // ----------------------------------------------------------- render: panel helpers

        const renderLoading = () => h('div', { className: 'mg-panel', id: PANEL_ID, role: 'status' },
          h('div', { className: 'mg-status' },
            h('span', { className: 'mg-grow' }, t(snap.error ? 'unavailable' : 'loading')),
            actionButton(t('retry'), () => { refresh(); }, {})
          ),
          snap.error ? h('div', { className: 'mg-alert', role: 'alert' }, snap.error) : null
        );

        const renderMain = () => {
          const mainDone = !!main && main.status === 'done';
          const hasDetails = !!(builtin || (main && main.note));
          let body;
          if (mainEditing) {
            body = h('form', {
              onSubmit: (event) => { event.preventDefault(); saveMain(); }
            },
              h('textarea', {
                className: 'mg-textarea', rows: 2, maxLength: 1000, value: mainDraft,
                placeholder: t('mainPlaceholder'), 'aria-label': t('mainAria'), autoFocus: true,
                onChange: (event) => setMainDraft(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Escape') { event.preventDefault(); setMainEditing(false); }
                  else if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); saveMain(); }
                }
              }),
              h('div', { className: 'mg-form-actions', style: { marginTop: 6 } },
                h('span', { className: 'mg-grow' }),
                h('button', {
                  type: 'button', className: 'mg-icon mg-small', disabled: busyNow,
                  title: t('cancel'), 'aria-label': t('cancel'), onClick: () => setMainEditing(false)
                }, icon('x', { size: 13 })),
                h('button', {
                  type: 'submit', className: 'mg-icon mg-small', 'data-save': 'true',
                  disabled: busyNow || mainDraft.trim() === '',
                  title: t('save'), 'aria-label': t('save')
                }, icon('check', { size: 14 }))
              )
            );
          } else if (main) {
            body = h('div', { className: 'mg-main-row' },
              h('button', {
                type: 'button',
                className: 'mg-check mg-main-check',
                role: 'checkbox',
                'aria-checked': mainDone ? 'true' : 'false',
                'aria-label': mainDone ? t('mainReopen') : t('mainMarkDone'),
                title: mainDone ? t('mainReopenHint') : t('mainDoneHint'),
                disabled: busyNow,
                onClick: toggleMainDone
              }, mainDone ? icon('check', { size: 10 }) : null),
              h('div', { className: 'mg-main-text', 'data-done': mainDone ? 'true' : 'false' }, main.text)
            );
          } else {
            body = h('button', {
              type: 'button', className: 'mg-link mg-main-add', disabled: busyNow,
              onClick: beginMainEdit
            }, icon('plus', { size: 11 }), t('mainAdd'));
          }
          return h('section', { className: 'mg-main', 'aria-label': t('mainLabel') },
            h('div', { className: 'mg-sec-head' },
              h('span', { className: 'mg-eyebrow' }, t('mainLabel')),
              h('span', { className: 'mg-grow' }),
              view && !mainEditing && hasDetails ? h('button', {
                type: 'button', className: 'mg-details-toggle',
                'aria-expanded': detailsOpen ? 'true' : 'false',
                'aria-controls': MAIN_DETAILS_ID,
                title: detailsOpen ? t('mainDetailsHide') : t('mainDetailsShow'),
                onClick: toggleDetails
              }, t(detailsOpen ? 'mainDetailsHide' : 'mainDetailsShow'), icon(detailsOpen ? 'chevronUp' : 'chevron', { size: 11 })) : null,
              view && main && !mainEditing ? h('button', {
                type: 'button', className: 'mg-icon mg-small', disabled: busyNow,
                title: t('mainEdit'), 'aria-label': t('mainEdit'), onClick: beginMainEdit
              }, icon('pencil', { size: 13 })) : null
            ),
            body,
            hasDetails && detailsOpen && !mainEditing ? h('div', { className: 'mg-main-details', id: MAIN_DETAILS_ID },
              builtin ? h('div', { className: 'mg-note' },
                t('builtinMeta', { phase: builtin.phase, round: builtin.roundsStarted, max: builtin.maxGoalRounds })) : null,
              main && main.note ? h('div', { className: 'mg-note' }, main.note) : null
            ) : null
          );
        };

        const renderProposal = () => {
          const proposal = view.proposal;
          if (!proposal) return null;
          return h('section', { className: 'mg-proposal', 'aria-label': t('proposalTitle') },
            h('span', { className: 'mg-proposal-title' }, t('proposalTitle')),
            h('div', { className: 'mg-proposal-summary' }, proposal.summary),
            h('div', { className: 'mg-note' }, proposal.mode === 'replace'
              ? t('proposalReplace', { count: proposal.goals.length })
              : t('proposalAppend', { count: proposal.goals.length })),
            proposal.goals.length > 0 ? h('div', { className: 'mg-proposal-list' },
              proposal.goals.map((goal, index) => h('div', { key: index, className: 'mg-proposal-goal' },
                h('span', { className: 'mg-grow mg-proposal-goal-title' }, goal.title)
              ))
            ) : null,
            proposal.mainGoal !== undefined ? h('div', { className: 'mg-note' },
              h('span', { style: { fontWeight: 600 } }, t('proposalMainChange')), ' ',
              proposal.mainGoal === null
                ? t('proposalMainCleared')
                : h('span', { style: { color: 'var(--dsw-alias-label-primary)' } }, proposal.mainGoal)
            ) : null,
            h('div', { className: 'mg-proposal-actions' },
              actionButton(t('dismiss'), () => { act('dismissProposal', {}); }, { ghost: true, disabled: busyNow }),
              h('button', {
                type: 'button', className: 'mg-btn', 'data-primary': 'true', disabled: busyNow,
                onClick: () => { act('confirmProposal', {}); }
              }, t(busy === 'confirmProposal' ? 'confirming' : 'confirm'))
            )
          );
        };

        const goalRow = (goal, index) => {
          const isEditing = editId === goal.id;
          const isDeleting = deleteId === goal.id;

          if (isEditing) {
            return h('div', { key: goal.id, className: 'mg-goal', 'data-editing': 'true' },
              h('form', {
                className: 'mg-goal-body',
                onSubmit: (event) => { event.preventDefault(); saveEdit(goal); }
              },
                h('input', {
                  className: 'mg-input', value: editTitle, maxLength: 300, 'aria-label': t('goalTitleInput'), autoFocus: true,
                  onChange: (event) => setEditTitle(event.target.value),
                  onKeyDown: (event) => { if (event.key === 'Escape') { event.preventDefault(); setEditId(null); } }
                }),
                h('textarea', {
                  className: 'mg-textarea', rows: 2, value: editNote, maxLength: 2000,
                  placeholder: t('goalNotePlaceholder'), 'aria-label': t('goalNoteInput'),
                  onChange: (event) => setEditNote(event.target.value)
                }),
                h('div', { className: 'mg-form-actions' },
                  h('span', { className: 'mg-grow' }),
                  h('button', {
                    type: 'button', className: 'mg-icon mg-small', disabled: busyNow,
                    title: t('cancel'), 'aria-label': t('cancel'), onClick: () => setEditId(null)
                  }, icon('x', { size: 13 })),
                  h('button', {
                    type: 'submit', className: 'mg-icon mg-small', 'data-save': 'true',
                    disabled: busyNow || editTitle.trim() === '',
                    title: t('save'), 'aria-label': t('save')
                  }, icon('check', { size: 14 }))
                )
              )
            );
          }

          if (isDeleting) {
            return h('div', { key: goal.id, className: 'mg-goal', 'data-editing': 'true' },
              h('div', { className: 'mg-goal-body' },
                h('div', { className: 'mg-goal-title' }, t('goalRemoveAsk')),
                h('div', { className: 'mg-form-actions' },
                  h('span', { className: 'mg-grow' }),
                  h('button', {
                    type: 'button', className: 'mg-icon mg-small', disabled: busyNow,
                    title: t('keep'), 'aria-label': t('keep'), onClick: () => setDeleteId(null)
                  }, icon('x', { size: 13 })),
                  h('button', {
                    type: 'button', className: 'mg-icon mg-small', 'data-danger': 'true', disabled: busyNow,
                    title: t('remove'), 'aria-label': t('remove'), onClick: () => { removeGoal(goal.id); }
                  }, icon('trash', { size: 13 }))
                )
              )
            );
          }

          const isDone = goal.status === 'done';
          const isBlocked = goal.status === 'blocked';
          const isWorking = goal.status === 'in_progress';
          const isNext = !!nextGoal && nextGoal.id === goal.id;
          const checkLabel = isDone
            ? t('goalReopen', { title: goal.title })
            : isBlocked
              ? t('goalRetry', { title: goal.title })
              : t('goalMarkDone', { title: goal.title });
          const check = h('button', {
            type: 'button',
            className: 'mg-check',
            role: isBlocked ? undefined : 'checkbox',
            'aria-checked': isBlocked ? undefined : (isDone ? 'true' : 'false'),
            'aria-label': checkLabel,
            'data-status': goal.status === 'pending' ? undefined : goal.status,
            title: isBlocked ? t('goalRetryHint') : checkLabel,
            disabled: busyNow,
            onClick: () => toggleDone(goal)
          },
            isDone ? icon('check', { size: 10 }) : isBlocked ? '!' : isWorking ? h('span', { className: 'mg-pulse', 'aria-hidden': 'true' }) : null
          );

          return h('div', {
            key: goal.id, className: 'mg-goal', 'data-status': goal.status,
            draggable: true,
            'data-dragging': drag && drag.id === goal.id ? 'true' : undefined,
            'data-drop': drag && drag.overId === goal.id ? drag.pos : undefined,
            onDragStart: (event) => startDrag(goal, event),
            onDragOver: (event) => dragOver(goal, event),
            onDrop: (event) => dropOn(goal, event),
            onDragEnd: endDrag
          },
            h('span', {
              className: 'mg-grip', 'aria-hidden': 'true', title: t('dragHint')
            }, icon('grip', { size: 12 })),
            check,
            h('div', { className: 'mg-goal-body' },
              h('div', { className: 'mg-goal-line' },
                h('span', { className: 'mg-goal-title', 'data-done': isDone ? 'true' : 'false' }, goal.title),
                isNext ? h('span', { className: 'mg-next' }, t('nextBadge')) : null
              ),
              goal.note ? h('div', { className: 'mg-note' }, goal.note) : null
            ),
            h('div', { className: 'mg-goal-actions' },
              h('div', { className: 'mg-order' },
                h('button', {
                  type: 'button', className: 'mg-icon mg-small', disabled: busyNow || index === 0,
                  title: t('moveUpHint'), 'aria-label': t('moveUp', { title: goal.title }),
                  onClick: () => moveGoal(goal, 'up')
                }, icon('chevronUp', { size: 12 })),
                h('button', {
                  type: 'button', className: 'mg-icon mg-small', disabled: busyNow || index === goals.length - 1,
                  title: t('moveDownHint'), 'aria-label': t('moveDown', { title: goal.title }),
                  onClick: () => moveGoal(goal, 'down')
                }, icon('chevron', { size: 12 }))
              ),
              h('div', { className: 'mg-extra' },
                h('button', {
                  type: 'button', className: 'mg-icon mg-small', disabled: busyNow,
                  title: t('goalEdit', { title: goal.title }), 'aria-label': t('goalEdit', { title: goal.title }),
                  onClick: () => beginEdit(goal)
                }, icon('pencil', { size: 13 })),
                h('button', {
                  type: 'button', className: 'mg-icon mg-small', disabled: busyNow,
                  title: t('goalRemove', { title: goal.title }), 'aria-label': t('goalRemove', { title: goal.title }),
                  onClick: () => { setDeleteId(goal.id); setEditId(null); }
                }, icon('trash', { size: 13 }))
              )
            )
          );
        };

        const renderGoals = () => h('section', { className: 'mg-side', 'aria-label': t('sideSection') },
          h('div', { className: 'mg-sec-head' },
            h('span', { className: 'mg-eyebrow' }, t('sideSection')),
            h('span', { className: 'mg-grow' }),
            goals.length > 0 ? h('span', { className: 'mg-hint' }, t('orderHint')) : null
          ),
          goals.length > 0 ? h('div', { className: 'mg-goals', onDragLeave: leaveGoals }, goals.map(goalRow)) : null,
          addOpen ? h('form', { className: 'mg-form', onSubmit: submitAdd },
            h('input', {
              className: 'mg-input', autoFocus: true, maxLength: 300, value: addTitle,
              placeholder: t('addPlaceholder'), 'aria-label': t('addLabel'),
              onChange: (event) => setAddTitle(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setAddOpen(false);
                  setAddTitle('');
                }
              }
            }),
            h('div', { className: 'mg-form-actions' },
              h('span', { className: 'mg-grow' }),
              h('button', {
                type: 'button', className: 'mg-icon mg-small', disabled: busyNow,
                title: t('cancel'), 'aria-label': t('cancel'),
                onClick: () => { setAddOpen(false); setAddTitle(''); }
              }, icon('x', { size: 13 })),
              h('button', {
                type: 'submit', className: 'mg-icon mg-small', 'data-save': 'true',
                disabled: busyNow || addTitle.trim() === '',
                title: t('addSave'), 'aria-label': t('addSave')
              }, icon('check', { size: 14 }))
            )
          ) : h('button', {
            type: 'button', className: 'mg-link mg-add-link', disabled: busyNow || total >= 50,
            onClick: () => { setAddOpen(true); setEditId(null); setDeleteId(null); setActionError(null); }
          }, icon('plus', { size: 11 }), t('goalAdd'))
        );

        const renderFooter = () => h('div', { className: 'mg-footer' },
          h('span', { className: 'mg-select-wrap' },
            h('select', {
              className: 'mg-select', 'aria-label': t('scopeLabel'),
              title: t(SCOPE_HINT_KEY[view.scope]), value: view.scope, disabled: busyNow,
              onChange: (event) => chooseScope(event.target.value)
            }, SCOPES.map((scope) => h('option', { key: scope, value: scope }, t(SCOPE_KEY[scope])))),
            h('span', { className: 'mg-select-caret', 'aria-hidden': 'true' }, icon('chevron', { size: 10 }))
          ),
          h('span', { className: 'mg-grow' }),
          h('button', {
            type: 'button', className: 'mg-switch', role: 'switch', 'aria-checked': agentMode ? 'true' : 'false',
            'aria-label': t('autoAria'), title: hasSet ? t('autoHint') : t('modeNeedSet'),
            disabled: busyNow || !hasSet, onClick: toggleMode
          },
            h('span', { className: 'mg-switch-track', 'aria-hidden': 'true' }, h('span', { className: 'mg-switch-knob' })),
            t('autoLabel')
          )
        );

        const renderPanel = () => h('div', {
          className: 'mg-panel', id: PANEL_ID, role: 'dialog', 'aria-label': t('boardTitle'),
          'aria-busy': busy ? 'true' : undefined
        },
          view.error ? h('div', { className: 'mg-alert', role: 'alert' }, t('storeError', { message: view.error })) : null,
          snap.error ? h('div', { className: 'mg-alert', role: 'alert' }, snap.error) : null,
          actionError ? h('div', { className: 'mg-alert', role: 'alert' }, actionError) : null,

          renderMain(),
          renderProposal(),
          renderGoals(),
          renderFooter()
        );

        return h(React.Fragment, null,
          h('style', { key: 'style' }, CSS),
          h('div', { key: 'root', className: 'mg-root', ref: rootRef, 'data-open': open ? 'true' : 'false' },
            open ? (view ? renderPanel() : renderLoading()) : null,
            bar
          )
        );
      };
    }

    // ---------------------------------------------------------------------
    // Plugin registration.
    // ---------------------------------------------------------------------

    function registerMessages(ctx) {
      const locale = getService(ctx, 'locale');
      if (!locale || typeof locale.register !== 'function') return undefined;
      try {
        locale.register(LOCALE_NS, 'en', MESSAGES.en);
        locale.register(LOCALE_NS, 'zh', MESSAGES.zh);
      } catch { /* keep the built-in English table */ }
      if (typeof locale.bind !== 'function') return undefined;
      try {
        return locale.bind(LOCALE_NS);
      } catch {
        return undefined;
      }
    }

    return {
      inject: ['slots', 'locale', 'remote'],
      apply(ctx) {
        const slots = getService(ctx, 'slots');
        if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return;
        const translator = registerMessages(ctx);
        const t = (key, vars) => translate(translator, key, vars);
        const api = createAdapter(ctx);
        const sidebar = getService(ctx, 'sidebarRight');
        const openTimeline = (sessionId) => {
          if (!sidebar || typeof sidebar.openTabIn !== 'function') return;
          sidebar.openTabIn(sessionId, 'timeline');
        };
        const Dock = createDock({ api, t, openTimeline });
        // One composer row, not three: this entry renders the side-goal bar
        // and folds the built-in goal bar and the timeline task strip into it.
        // A list slot keeps entries of the same id in one cell, and the cell's
        // lowest priority renders (default 0 for both shipped and ours). So
        // the two shadow entries pass priority -1 to win their cells (registering
        // at 0 would throw "already has an entry with id ..."), and they
        // render nothing; their content is in Dock.
        const Hidden = () => null;
        const entries = [
          { id: ENTRY_ID, order: 20, component: Dock },
          { id: 'goal', order: 10, priority: -1, component: Hidden },
          { id: 'timeline', order: 20, priority: -1, component: Hidden }
        ];
        for (const entry of entries) {
          try {
            const options = { name: SLOT, id: entry.id, order: entry.order, locale: LOCALE_NS };
            if (entry.priority !== undefined) options.priority = entry.priority;
            const dispose = slots.inject(SLOT, () => slots.register(options, entry.component));
            if (typeof dispose === 'function' && typeof ctx.effect === 'function') {
              ctx.effect(() => dispose);
            }
          } catch (error) {
            try { console.warn('[multi-goals] could not register the dock entry "' + entry.id + '":', error); } catch { /* ignore */ }
          }
        }
      }
    };
  }
});
