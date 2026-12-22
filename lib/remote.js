/**
 * Client-callable surface for the Multi-goals board.
 *
 * A plain Cordis service (`multiGoals`) plus a Typert manifest lets the Web
 * client call it through the API gateway. No imports from harness-internal
 * packages: the bundle lives outside the app bundle, where they are not
 * resolvable.
 */

export const PACKAGE_NAME = '@osman3n/dsh-multi-goals';
export const SERVICE_KEY = 'multiGoals';

const identity = (value) => value;
const strictSchema = { parse: identity };
const codec = (typeSymbol) => ({ mode: 'strict', typeSymbol, create: () => strictSchema });

const payloadParameter = (method) => ({
  name: 'payload',
  wire: 'payload',
  source: 'json',
  acceptsUndefined: true,
  codec: codec(`${PACKAGE_NAME}#${SERVICE_KEY}/${method}/payload`)
});

const REMOTE_METHODS = [
  'view',
  'setScope',
  'addGoal',
  'editGoal',
  'setStatus',
  'moveGoal',
  'setMode',
  'setMain',
  'removeGoal',
  'clear',
  'confirmProposal',
  'dismissProposal',
  'startRun',
  'stopRun',
  'pauseRun',
  'resumeRun',
  'pauseMain',
  'resumeMain',
  'clearMain'
];

export const MULTI_GOALS_INVOCATIONS = Object.freeze(REMOTE_METHODS.map((method) => Object.freeze({
  id: `${PACKAGE_NAME}#${SERVICE_KEY}/${method}`,
  service: SERVICE_KEY,
  namespace: SERVICE_KEY,
  method,
  invocation: { kind: 'direct' },
  parameters: [payloadParameter(method)],
  result: codec(`${PACKAGE_NAME}#${SERVICE_KEY}/${method}/result`)
})));

export const MULTI_GOALS_MANIFEST = Object.freeze({
  package: PACKAGE_NAME,
  face: 'host',
  schemas: [],
  invocations: MULTI_GOALS_INVOCATIONS,
  model: { services: [], events: [], objects: [] }
});

/** The descriptor list a client plugin passes to `ctx.remote.$mount(...)`. */
export const MULTI_GOALS_CONTRIBUTION = Object.freeze({
  package: PACKAGE_NAME,
  descriptors: MULTI_GOALS_INVOCATIONS
});

function payloadOf(payload) {
  if (payload === null || typeof payload !== 'object') throw new Error('A payload object is required.');
  const sessionId = payload.sessionId;
  if (typeof sessionId !== 'string' || sessionId === '') throw new Error('sessionId is required.');
  return { sessionId, payload };
}

/**
 * The service behind `multiGoals.*`. Methods receive plain JSON payloads and
 * return plain JSON; validation errors are thrown with a user-readable message.
 */
export function createMultiGoalsRemote(service) {
  const guard = (fn) => (payload = {}) => {
    const { sessionId, payload: rest } = payloadOf(payload);
    return fn(sessionId, rest);
  };
  return {
    /** `{ sessionId }` → the whole board state for that session. */
    view: guard((sessionId) => service.view(sessionId)),
    setScope: guard((sessionId, p) => service.setScope(sessionId, p.scope)),
    addGoal: guard((sessionId, p) => service.addGoal(sessionId, { title: p.title })),
    editGoal: guard((sessionId, p) => service.editGoal(sessionId, { goalId: p.goalId, title: p.title, note: p.note })),
    setStatus: guard((sessionId, p) => service.setStatus(sessionId, { goalId: p.goalId, status: p.status, note: p.note })),
    moveGoal: guard((sessionId, p) => service.moveGoal(sessionId, { goalId: p.goalId, direction: p.direction, toIndex: p.toIndex })),
    setMode: guard((sessionId, p) => service.setMode(sessionId, { mode: p.mode })),
    setMain: guard((sessionId, p) => service.setMain(sessionId, { text: p.text, status: p.status, note: p.note })),
    removeGoal: guard((sessionId, p) => service.removeGoal(sessionId, { goalId: p.goalId })),
    clear: guard((sessionId) => service.clear(sessionId)),
    confirmProposal: guard((sessionId) => service.confirmProposal(sessionId)),
    dismissProposal: guard((sessionId) => service.dismissProposal(sessionId)),
    startRun: guard((sessionId, p) => service.startRun(sessionId, { maxRounds: p.maxRounds })),
    stopRun: guard((sessionId) => service.stopRun(sessionId)),
    pauseRun: guard((sessionId) => service.pauseRun(sessionId)),
    resumeRun: guard((sessionId) => service.resumeRun(sessionId)),
    pauseMain: guard((sessionId) => service.pauseNativeMain(sessionId)),
    resumeMain: guard((sessionId) => service.resumeNativeMain(sessionId)),
    clearMain: guard((sessionId) => service.clearNativeMain(sessionId))
  };
}

/**
 * Provide the service on the plugin context so the Typert gateway can resolve
 * it, then register the manifest once `typert` is available. Both steps are
 * optional: a profile without the client gateway still gets the model tools.
 */
export function installMultiGoalsRemote(ctx, service, { log = () => {} } = {}) {
  const remote = createMultiGoalsRemote(service);
  remote.typertRemote = Object.freeze({ service: remote, serviceKey: SERVICE_KEY, namespace: SERVICE_KEY });
  try {
    ctx.provide(SERVICE_KEY, remote);
  } catch (error) {
    log(`multi-goals: cannot provide the client service: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (typeof ctx.inject !== 'function') return;
  try {
    ctx.inject(['typert'], (typertCtx) => {
      const typert = typertCtx?.typert ?? (typeof typertCtx?.get === 'function' ? typertCtx.get('typert') : undefined);
      if (!typert || typeof typert.register !== 'function') return;
      if (typeof typert.getPackage === 'function' && typert.getPackage(PACKAGE_NAME, 'host')) return;
      typert.register(MULTI_GOALS_MANIFEST);
    });
  } catch (error) {
    log(`multi-goals: cannot register the client manifest: ${error instanceof Error ? error.message : String(error)}`);
  }
}
