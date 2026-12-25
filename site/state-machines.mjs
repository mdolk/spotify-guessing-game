const TRANSITIONS = {
  view: {
    connect: ['selection'],
    selection: ['game', 'connect'],
    game: ['selection', 'connect'],
  },
  auth: {
    'signed-out': ['authorizing', 'callback', 'refreshing', 'authenticated', 'expired', 'signed-out'],
    authorizing: ['callback', 'signed-out', 'authenticated', 'expired'],
    callback: ['exchanging', 'signed-out', 'expired'],
    exchanging: ['authenticated', 'signed-out', 'expired'],
    authenticated: ['authorizing', 'callback', 'refreshing', 'expired', 'signed-out'],
    refreshing: ['authenticated', 'expired', 'signed-out'],
    expired: ['authorizing', 'callback', 'exchanging', 'refreshing', 'authenticated', 'signed-out'],
  },
  selection: {
    idle: ['loading'],
    loading: ['ready', 'error', 'idle'],
    ready: ['loading', 'building', 'idle'],
    building: ['ready', 'error', 'idle'],
    error: ['loading', 'ready', 'building', 'idle'],
  },
  spotify: {
    loading: ['connecting', 'ready', 'reconnecting', 'error', 'disconnected'],
    connecting: ['ready', 'reconnecting', 'error', 'loading', 'disconnected'],
    ready: ['reconnecting', 'error', 'connecting', 'loading', 'disconnected'],
    reconnecting: ['ready', 'error', 'connecting', 'loading', 'disconnected'],
    error: ['connecting', 'ready', 'reconnecting', 'loading', 'disconnected'],
    disconnected: ['loading'],
  },
  track: {
    idle: ['starting'],
    starting: ['playing', 'paused', 'failed', 'idle', 'ended'],
    playing: ['paused', 'starting', 'finishing', 'ended', 'idle', 'failed'],
    paused: ['playing', 'starting', 'finishing', 'idle'],
    finishing: ['ended', 'idle'],
    ended: ['starting', 'playing', 'idle'],
    failed: ['starting', 'idle'],
  },
  transport: {
    idle: ['toggling'],
    toggling: ['idle'],
  },
  round: {
    empty: ['ready'],
    ready: ['in-progress', 'complete', 'empty'],
    'in-progress': ['complete', 'ready', 'empty'],
    complete: ['ready', 'in-progress', 'empty'],
  },
  observation: {
    unseen: ['seen'],
    seen: ['unseen'],
  },
  answer: {
    hidden: ['revealed'],
    revealed: ['hidden'],
  },
  seek: {
    idle: ['preview', 'committing'],
    preview: ['idle', 'committing'],
    committing: ['idle'],
  },
  metadata: {
    closed: ['open'],
    open: ['closed'],
  },
  metadataFocus: {
    none: ['restore-toggle'],
    'restore-toggle': ['none'],
  },
  polling: {
    stopped: ['running'],
    running: ['checking', 'stopped'],
    checking: ['running', 'stopped'],
  },
};

export function createStateMachines(initial = {}) {
  return {
    view: 'connect',
    auth: 'signed-out',
    selection: 'loading',
    spotify: 'loading',
    track: 'idle',
    transport: 'idle',
    round: 'empty',
    observation: 'unseen',
    answer: 'hidden',
    seek: 'idle',
    metadata: 'closed',
    metadataFocus: 'none',
    polling: 'stopped',
    ...initial,
  };
}

export function transition(machines, machine, next) {
  const current = machines[machine];
  const allowed = TRANSITIONS[machine]?.[current];
  if (!allowed) throw new Error(`Unknown ${machine} state: ${current}`);
  if (current !== next && !allowed.includes(next)) {
    throw new Error(`Invalid ${machine} transition: ${current} → ${next}`);
  }
  machines[machine] = next;
  return next;
}

export function canTransition(machines, machine, next) {
  const current = machines[machine];
  return current === next || Boolean(TRANSITIONS[machine]?.[current]?.includes(next));
}
