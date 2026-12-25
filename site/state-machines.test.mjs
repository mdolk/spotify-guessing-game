import assert from 'node:assert/strict';
import test from 'node:test';
import { canTransition, createStateMachines, transition } from './state-machines.mjs';

test('initializes explicit UI and playback states', () => {
  assert.deepEqual(createStateMachines(), {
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
  });
});

test('supports the normal playlist, playback, and answer lifecycle', () => {
  const states = createStateMachines();
  transition(states, 'view', 'selection');
  transition(states, 'selection', 'ready');
  transition(states, 'selection', 'building');
  transition(states, 'selection', 'ready');
  transition(states, 'view', 'game');
  transition(states, 'round', 'ready');
  transition(states, 'spotify', 'connecting');
  transition(states, 'spotify', 'ready');
  transition(states, 'round', 'in-progress');
  transition(states, 'track', 'starting');
  transition(states, 'track', 'playing');
  transition(states, 'transport', 'toggling');
  transition(states, 'transport', 'idle');
  transition(states, 'observation', 'seen');
  transition(states, 'answer', 'revealed');
  transition(states, 'track', 'finishing');
  transition(states, 'track', 'ended');
  transition(states, 'round', 'complete');
  transition(states, 'round', 'ready');
  transition(states, 'round', 'in-progress');
  transition(states, 'seek', 'committing');
  transition(states, 'track', 'playing');
  transition(states, 'seek', 'idle');
  transition(states, 'view', 'selection');
  assert.equal(states.view, 'selection');
  assert.equal(states.round, 'in-progress');
  assert.equal(states.track, 'playing');
  assert.equal(states.answer, 'revealed');
});

test('supports failure retry, reconnect after playlist return, and seek-after-end', () => {
  const states = createStateMachines();
  transition(states, 'view', 'selection');
  transition(states, 'selection', 'ready');
  transition(states, 'selection', 'building');
  transition(states, 'selection', 'ready');
  transition(states, 'view', 'game');
  transition(states, 'round', 'ready');
  transition(states, 'track', 'starting');
  transition(states, 'track', 'failed');
  transition(states, 'track', 'starting');
  transition(states, 'round', 'in-progress');
  transition(states, 'track', 'playing');
  transition(states, 'track', 'finishing');
  transition(states, 'track', 'ended');
  transition(states, 'round', 'complete');
  transition(states, 'seek', 'committing');
  transition(states, 'round', 'in-progress');
  transition(states, 'track', 'playing');
  transition(states, 'seek', 'idle');
  transition(states, 'track', 'finishing');
  transition(states, 'track', 'ended');
  transition(states, 'spotify', 'connecting');
  transition(states, 'spotify', 'ready');
  transition(states, 'view', 'selection');
  transition(states, 'round', 'empty');
  transition(states, 'track', 'idle');
  transition(states, 'view', 'connect');
});

test('supports starting the next track before the current track ends', () => {
  const states = createStateMachines();
  transition(states, 'round', 'ready');
  transition(states, 'round', 'in-progress');
  transition(states, 'track', 'starting');
  transition(states, 'track', 'playing');
  transition(states, 'answer', 'revealed');
  transition(states, 'track', 'starting');
  transition(states, 'answer', 'hidden');
  assert.equal(states.track, 'starting');
  assert.equal(states.answer, 'hidden');
});

test('allows recovery from errors and reconnects', () => {
  const states = createStateMachines();
  transition(states, 'selection', 'error');
  transition(states, 'selection', 'loading');
  transition(states, 'selection', 'ready');
  transition(states, 'spotify', 'error');
  transition(states, 'spotify', 'connecting');
  transition(states, 'spotify', 'ready');
  transition(states, 'auth', 'expired');
  transition(states, 'auth', 'refreshing');
  transition(states, 'auth', 'authenticated');
  transition(states, 'round', 'ready');
  transition(states, 'round', 'in-progress');
  transition(states, 'round', 'empty');
});

test('supports manifest reload and invalid playlist recovery', () => {
  const states = createStateMachines();
  transition(states, 'selection', 'ready');
  transition(states, 'selection', 'loading');
  transition(states, 'selection', 'error');
  transition(states, 'selection', 'loading');
  transition(states, 'selection', 'ready');
});

test('supports sign-out cleanup from each active application view', () => {
  const states = createStateMachines({ view: 'game', round: 'in-progress', track: 'playing', selection: 'ready' });
  transition(states, 'spotify', 'disconnected');
  transition(states, 'round', 'empty');
  transition(states, 'track', 'idle');
  transition(states, 'selection', 'idle');
  transition(states, 'selection', 'loading');
  transition(states, 'view', 'connect');
  transition(states, 'auth', 'signed-out');
  assert.equal(states.view, 'connect');
  assert.equal(states.track, 'idle');
  assert.equal(states.round, 'empty');
});

test('supports the PKCE callback and shared token refresh lifecycle', () => {
  const states = createStateMachines();
  transition(states, 'auth', 'authorizing');
  transition(states, 'auth', 'callback');
  transition(states, 'auth', 'exchanging');
  transition(states, 'auth', 'authenticated');
  transition(states, 'auth', 'refreshing');
  transition(states, 'auth', 'authenticated');
});

test('models polling, preview seeking, and dialog focus as explicit states', () => {
  const states = createStateMachines();
  transition(states, 'transport', 'toggling');
  transition(states, 'transport', 'idle');
  transition(states, 'polling', 'running');
  transition(states, 'polling', 'checking');
  transition(states, 'polling', 'running');
  transition(states, 'polling', 'stopped');
  transition(states, 'seek', 'preview');
  transition(states, 'seek', 'committing');
  transition(states, 'seek', 'idle');
  transition(states, 'metadata', 'open');
  transition(states, 'metadataFocus', 'restore-toggle');
  transition(states, 'metadata', 'closed');
  transition(states, 'metadataFocus', 'none');
});

test('rejects impossible transitions instead of silently accepting them', () => {
  const states = createStateMachines();
  assert.equal(canTransition(states, 'track', 'playing'), false);
  assert.throws(() => transition(states, 'track', 'playing'), /Invalid track transition/);
  assert.equal(canTransition(states, 'view', 'selection'), true);
});
