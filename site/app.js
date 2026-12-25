import { createStateMachines, transition } from './state-machines.mjs';

const CLIENT_ID_KEY = 'needleDrop.clientId';
const TOKEN_KEY = 'needleDrop.token';
const REFRESH_TOKEN_KEY = 'needleDrop.refreshToken';
const TOKEN_EXPIRY_KEY = 'needleDrop.tokenExpiry';
const CODE_VERIFIER_KEY = 'needleDrop.codeVerifier';
const OAUTH_STATE_KEY = 'needleDrop.oauthState';
const REQUIRED_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
];
const machines = createStateMachines();

const elements = {
  connectView: document.querySelector('#connect-view'),
  connectForm: document.querySelector('#connect-form'),
  clientId: document.querySelector('#client-id'),
  connectMessage: document.querySelector('#connect-message'),
  redirectUri: document.querySelector('#redirect-uri'),
  copyRedirect: document.querySelector('#copy-redirect'),
  selectionView: document.querySelector('#selection-view'),
  playlistList: document.querySelector('#playlist-list'),
  startRoundButton: document.querySelector('#start-round-button'),
  gameView: document.querySelector('#game-view'),
  signOut: document.querySelector('#sign-out-button'),
  backToSelection: document.querySelector('#back-to-selection'),
  validatedYearsOnly: document.querySelector('#validated-years-only'),
  playlistHelp: document.querySelector('#playlist-help'),
  roundPlaylists: document.querySelector('#round-playlists'),
  roundCount: document.querySelector('#round-count'),
  deviceStatus: document.querySelector('#device-status'),
  trackPosition: document.querySelector('#track-position'),
  trackState: document.querySelector('#track-state'),
  playerHeading: document.querySelector('#player-heading'),
  pauseIcon: document.querySelector('#pause-icon'),
  answerPlaceholder: document.querySelector('#answer-placeholder'),
  answer: document.querySelector('#answer'),
  answerTitle: document.querySelector('#answer-title'),
  answerYear: document.querySelector('#answer-year'),
  answerArtist: document.querySelector('#answer-artist'),
  answerTrivia: document.querySelector('#answer-trivia'),
  metadataToggle: document.querySelector('#metadata-toggle'),
  metadataDialog: document.querySelector('#track-metadata-dialog'),
  metadataClose: document.querySelector('#metadata-close'),
  metadataList: document.querySelector('#metadata-list'),
  seekSlider: document.querySelector('#seek-slider'),
  elapsedTime: document.querySelector('#elapsed-time'),
  durationTime: document.querySelector('#duration-time'),
  transportControls: document.querySelector('#transport-controls'),
  pauseButton: document.querySelector('#pause-button'),
  startButton: document.querySelector('#start-button'),
  revealButton: document.querySelector('#reveal-button'),
  playerMessage: document.querySelector('#player-message'),
};

const appBase = new URL('./', window.location.href);
const redirectUri = appBase.href;
let accessToken = sessionStorage.getItem(TOKEN_KEY);
let tokenExpiry = Number(sessionStorage.getItem(TOKEN_EXPIRY_KEY) || 0);
let tokenRefreshPromise;
let authRequestId = 0;
let player;
let playerDeviceId = '';
let pollTimer;
let currentPlaylist = null;
let playlistManifest = [];
let shuffledTracks = [];
let playlistLoadId = 0;
let playbackRequestId = 0;
let seekRequestId = 0;
let toggleRequestId = 0;
let pollRequestId = 0;
let playbackAbortController;
let nextTrackIndex = 0;
let currentTrack = null;
let appRequestId = 0;
let spotifySdkRequestId = 0;
let lastTrackPosition = 0;
let lastTrackDuration = 0;
let lastPlaybackObservationAt = 0;

elements.redirectUri.textContent = redirectUri;
elements.clientId.value = localStorage.getItem(CLIENT_ID_KEY) || '';
elements.connectForm.addEventListener('submit', connectToSpotify);
elements.copyRedirect.addEventListener('click', copyRedirectUri);
elements.playlistList.addEventListener('change', updatePlaylistSelection);
elements.validatedYearsOnly.addEventListener('change', () => updatePlaylistHelp());
elements.startRoundButton.addEventListener('click', startSelectedRound);
elements.backToSelection.addEventListener('click', returnToPlaylistSelection);
elements.startButton.addEventListener('click', startNextSong);
elements.pauseButton.addEventListener('click', toggleCurrentTrack);
elements.seekSlider.addEventListener('input', previewSeekPosition);
elements.seekSlider.addEventListener('change', seekToSelectedPosition);
elements.seekSlider.addEventListener('blur', cancelSeekPreview);
elements.revealButton.addEventListener('click', handleRevealOrNext);
elements.metadataToggle.addEventListener('click', showTrackMetadata);
elements.metadataClose.addEventListener('click', () => closeTrackMetadata());
elements.metadataDialog.addEventListener('close', handleTrackMetadataClose);
elements.signOut.addEventListener('click', disconnectSpotify);

function setState(machine, next) {
  return transition(machines, machine, next);
}

function isTrack(...states) {
  return states.includes(machines.track);
}

function isPlaying() {
  return isTrack('playing');
}

function isEnded() {
  return isTrack('ended');
}

function isAnswerRevealed() {
  return machines.answer === 'revealed';
}

function isSeekInProgress() {
  return machines.seek === 'preview' || machines.seek === 'committing';
}

function hasCurrentTrack() {
  return Boolean(currentTrack) && isTrack('starting', 'playing', 'paused', 'finishing', 'ended');
}

function renderView() {
  elements.connectView.classList.toggle('hidden', machines.view !== 'connect');
  elements.selectionView.classList.toggle('hidden', machines.view !== 'selection');
  elements.gameView.classList.toggle('hidden', machines.view !== 'game');
  elements.signOut.classList.toggle('hidden', machines.view === 'connect');
}

function renderAnswer() {
  const revealed = isAnswerRevealed();
  elements.answer.classList.toggle('hidden', !revealed);
  elements.answerPlaceholder.classList.toggle('hidden', revealed);
}

function renderTrackPresentation() {
  if (isTrack('starting', 'playing', 'paused')) {
    setText(elements.trackState, 'A new track is on');
    setText(elements.playerHeading, 'Listen closely…');
  } else if (isTrack('finishing', 'ended')) {
    setText(elements.trackState, 'Track complete');
    setText(elements.playerHeading, 'What was that one?');
  } else if (isTrack('failed')) {
    setText(elements.trackState, 'Track could not start');
    setText(elements.playerHeading, 'Ready to try again?');
  } else {
    setText(elements.trackState, 'Choose playlists to begin');
    setText(elements.playerHeading, 'The floor is yours.');
  }
}

function renderMetadataToggle(hasMetadata) {
  elements.metadataToggle.classList.toggle('hidden', !hasMetadata || !isAnswerRevealed());
}

function setText(element, value) {
  element.textContent = value;
}

function setConnectMessage(message, isError = true) {
  setText(elements.connectMessage, message);
  elements.connectMessage.classList.toggle('is-success', !isError && Boolean(message));
}

function setPlayerMessage(message) {
  setText(elements.playerMessage, message);
}

function tracksForCurrentFilter(tracks) {
  return elements.validatedYearsOnly.checked
    ? tracks.filter(track => Number.isInteger(track.firstReleaseYear))
    : [...tracks];
}

function updatePlaylistHelp(message) {
  const selected = getSelectedPlaylists();
  if (message) {
    setText(elements.playlistHelp, message);
  } else if (selected.length === 0) {
    setText(elements.playlistHelp, 'Choose at least one playlist to begin.');
  } else {
    const years = selected.flatMap(item => [item.firstYear, item.lastYear]).filter(Number.isInteger);
    const yearRange = years.length ? ` · ${Math.min(...years)}–${Math.max(...years)}` : '';
    setText(elements.playlistHelp, `${selected.length} playlist${selected.length === 1 ? '' : 's'} selected${yearRange}`);
  }
  elements.startRoundButton.disabled = selected.length === 0 || machines.selection === 'loading' || machines.selection === 'building';
  elements.playlistList.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.disabled = machines.selection === 'loading' || machines.selection === 'building';
  });
}

function getSelectedPlaylists() {
  const selectedIds = new Set(
    [...elements.playlistList.querySelectorAll('input[type="checkbox"]:checked')].map(checkbox => checkbox.value),
  );
  return playlistManifest.filter(item => selectedIds.has(item.id));
}

function updatePlaylistSelection() {
  updatePlaylistHelp();
}

async function copyRedirectUri() {
  try {
    await navigator.clipboard.writeText(redirectUri);
    elements.copyRedirect.textContent = 'Copied';
    window.setTimeout(() => { elements.copyRedirect.textContent = 'Copy'; }, 1500);
  } catch {
    setConnectMessage('Could not copy automatically. Select and copy the redirect URI above.');
  }
}

async function connectToSpotify(event) {
  event.preventDefault();
  const clientId = elements.clientId.value.trim();
  if (!clientId) return;

  authRequestId += 1;
  tokenRefreshPromise = undefined;
  setState('auth', 'authorizing');
  localStorage.setItem(CLIENT_ID_KEY, clientId);
  setConnectMessage('Opening Spotify sign-in…', false);
  try {
    const verifier = createRandomString(64);
    const challenge = await createCodeChallenge(verifier);
    const state = createRandomString(32);
    sessionStorage.setItem(CODE_VERIFIER_KEY, verifier);
    sessionStorage.setItem(OAUTH_STATE_KEY, state);

    const authorizeUrl = new URL('https://accounts.spotify.com/authorize');
    authorizeUrl.search = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
      scope: REQUIRED_SCOPES.join(' '),
    }).toString();
    window.location.assign(authorizeUrl);
  } catch (error) {
    setState('auth', 'signed-out');
    setConnectMessage(error.message || 'Could not start Spotify sign-in. Use the app over HTTPS.');
  }
}

function createRandomString(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function createCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function handleAuthCallback() {
  const thisAuthRequestId = ++authRequestId;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const oauthError = params.get('error');
  if (!code && !oauthError) return;

  setState('auth', 'callback');
  window.history.replaceState({}, document.title, redirectUri);
  if (oauthError) {
    clearOAuthAttempt();
    setState('auth', 'signed-out');
    setConnectMessage(oauthError === 'access_denied' ? 'Spotify access was cancelled.' : `Spotify sign-in failed: ${oauthError}`);
    return;
  }

  const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
  const verifier = sessionStorage.getItem(CODE_VERIFIER_KEY);
  clearOAuthAttempt();
  if (!expectedState || returnedState !== expectedState || !verifier) {
    setState('auth', 'signed-out');
    setConnectMessage('Sign-in could not be verified. Please connect again.');
    return;
  }

  const clientId = localStorage.getItem(CLIENT_ID_KEY);
  if (!clientId) {
    setState('auth', 'signed-out');
    setConnectMessage('Client ID is missing. Enter it and connect again.');
    return;
  }

  setConnectMessage('Finishing Spotify sign-in…', false);
  setState('auth', 'exchanging');
  try {
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
    const data = await response.json();
    if (thisAuthRequestId !== authRequestId || machines.auth !== 'exchanging') return;
    if (!response.ok) throw new Error(data.error_description || data.error || 'Spotify token exchange failed.');
    saveTokens(data);
    setState('auth', 'authenticated');
  } catch (error) {
    if (thisAuthRequestId !== authRequestId || machines.auth !== 'exchanging') return;
    setState('auth', 'signed-out');
    setConnectMessage(error.message || 'Could not complete Spotify sign-in.');
  }
}

function clearOAuthAttempt() {
  sessionStorage.removeItem(CODE_VERIFIER_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);
}

function saveTokens(data) {
  accessToken = data.access_token;
  tokenExpiry = Date.now() + (Number(data.expires_in || 3600) * 1000);
  sessionStorage.setItem(TOKEN_KEY, accessToken);
  sessionStorage.setItem(TOKEN_EXPIRY_KEY, String(tokenExpiry));
  if (data.refresh_token) sessionStorage.setItem(REFRESH_TOKEN_KEY, data.refresh_token);
  if (machines.auth !== 'authenticated') setState('auth', 'authenticated');
}

async function getAccessToken() {
  if (accessToken && Date.now() < tokenExpiry - 60_000) {
    if (machines.auth !== 'authenticated') setState('auth', 'authenticated');
    return accessToken;
  }
  if (tokenRefreshPromise) return tokenRefreshPromise;
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  const clientId = localStorage.getItem(CLIENT_ID_KEY);
  if (!refreshToken || !clientId) {
    if (machines.auth !== 'expired') setState('auth', 'expired');
    throw new Error('Your Spotify session expired. Please connect again.');
  }

  setState('auth', 'refreshing');
  const thisAuthRequestId = ++authRequestId;
  const refreshPromise = (async () => {
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });
    const data = await response.json();
    if (thisAuthRequestId !== authRequestId) throw new Error('Spotify sign-in changed while the token was refreshing.');
    if (!response.ok) {
      clearTokens('expired');
      throw new Error('Your Spotify session expired. Please connect again.');
    }
    saveTokens(data);
    return accessToken;
  })();
  tokenRefreshPromise = refreshPromise;
  try {
    return await refreshPromise;
  } catch (error) {
    if (thisAuthRequestId === authRequestId && machines.auth === 'refreshing') setState('auth', 'expired');
    throw error;
  } finally {
    if (tokenRefreshPromise === refreshPromise) tokenRefreshPromise = undefined;
  }
}

function clearTokens(nextAuthState = 'signed-out') {
  authRequestId += 1;
  tokenRefreshPromise = undefined;
  accessToken = '';
  tokenExpiry = 0;
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_EXPIRY_KEY);
  if (machines.auth !== nextAuthState) setState('auth', nextAuthState);
}

async function showGame() {
  const thisAppRequestId = ++appRequestId;
  setState('view', 'selection');
  renderView();
  setConnectMessage('');
  await loadPlaylistManifest();
  if (thisAppRequestId !== appRequestId) return;
  await loadSpotifyPlayer();
}

async function loadPlaylistManifest() {
  if (machines.selection !== 'loading') {
    if (machines.selection === 'building') setState('selection', 'ready');
    setState('selection', 'loading');
  }
  elements.playlistList.replaceChildren(Object.assign(document.createElement('p'), {
    className: 'playlist-loading',
    textContent: 'Loading playlists…',
  }));
  elements.startRoundButton.disabled = true;
  const thisLoadId = ++playlistLoadId;
  if (machines.view === 'connect') return;
  try {
    const manifestUrl = new URL('playlists/index.json', appBase);
    const response = await fetch(manifestUrl);
    if (thisLoadId !== playlistLoadId) return;
    if (!response.ok) throw new Error(`Playlist list returned HTTP ${response.status}.`);
    const manifest = await response.json();
    if (thisLoadId !== playlistLoadId) return;
    if (!Array.isArray(manifest.playlists) || manifest.playlists.length === 0) {
      throw new Error('Add at least one playlist to playlists/index.json.');
    }

    playlistManifest = manifest.playlists.filter((item) => (
      item && typeof item.id === 'string' && item.id && typeof item.title === 'string' && item.title
      && typeof item.file === 'string' && item.file
      && Number.isInteger(item.songCount) && item.songCount > 0
      && (item.firstYear === null || Number.isInteger(item.firstYear))
      && (item.lastYear === null || Number.isInteger(item.lastYear))
      && ((item.firstYear === null && item.lastYear === null)
        || (Number.isInteger(item.firstYear) && Number.isInteger(item.lastYear) && item.firstYear <= item.lastYear))
    ));
    if (playlistManifest.length === 0) throw new Error('No valid playlist entries were found in playlists/index.json.');

    elements.playlistList.replaceChildren();
    for (const item of playlistManifest) {
      const label = document.createElement('label');
      label.className = 'playlist-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = item.id;
      checkbox.setAttribute('aria-label', `Include ${item.title}`);
      const details = document.createElement('span');
      details.className = 'playlist-option-details';
      const title = document.createElement('strong');
      title.textContent = item.title;
      const summary = document.createElement('small');
      summary.textContent = `${item.songCount} ${item.songCount === 1 ? 'song' : 'songs'}${Number.isInteger(item.firstYear) && Number.isInteger(item.lastYear) ? ` · ${item.firstYear}–${item.lastYear}` : ''}`;
      details.append(title, summary);
      label.append(checkbox, details);
      elements.playlistList.append(label);
    }
    setState('selection', 'ready');
    updatePlaylistHelp();
  } catch (error) {
    if (thisLoadId !== playlistLoadId) return;
    setState('selection', 'error');
    playlistManifest = [];
    const errorMessage = document.createElement('p');
    errorMessage.className = 'playlist-loading is-error';
    errorMessage.textContent = error.message || 'Could not load playlists.';
    elements.playlistList.replaceChildren(errorMessage);
    updatePlaylistHelp(error.message || 'Could not load playlists.');
  }
}

async function startSelectedRound() {
  const selectedPlaylists = getSelectedPlaylists();
  if (!selectedPlaylists.length || machines.selection === 'building' || machines.selection === 'loading') return;

  const thisLoadId = ++playlistLoadId;
  setState('selection', 'building');
  updatePlaylistHelp('Preparing your playlist mix…');
  stopProgressPolling();
  let roundBuildError = '';

  try {
    if (currentTrack && !isTrack('ended', 'failed', 'idle')) {
      try { await player?.pause(); } catch { /* The player may already be paused. */ }
    }

    const playlists = await Promise.all(selectedPlaylists.map(async (item) => {
      const playlistsBase = new URL('playlists/', appBase);
      const playlistUrl = new URL(item.file, playlistsBase);
      if (playlistUrl.origin !== appBase.origin || !playlistUrl.pathname.startsWith(playlistsBase.pathname)) {
        throw new Error(`Playlist file for “${item.title}” must be within the playlists folder.`);
      }
      const response = await fetch(playlistUrl);
      if (!response.ok) throw new Error(`Playlist “${item.title}” returned HTTP ${response.status}.`);
      return decodePlaylistFile(await response.json());
    }));
    if (thisLoadId !== playlistLoadId) return;

    const uniqueTracks = new Map();
    for (const playlist of playlists) {
      for (const track of validateTracks(playlist.tracks)) {
        if (!uniqueTracks.has(track.uri)) uniqueTracks.set(track.uri, track);
      }
    }
    const tracks = [...uniqueTracks.values()];
    const tracksInRound = tracksForCurrentFilter(tracks);
    if (tracksInRound.length === 0) {
      throw new Error('None of the selected songs have a validated year. Turn off the year filter to include them.');
    }
    const playlistTitles = selectedPlaylists.map(item => item.title);
    currentPlaylist = { ids: selectedPlaylists.map(item => item.id), title: playlistTitles.join(', '), tracks };
    setState('round', 'ready');
    setText(elements.roundPlaylists, playlistTitles.join(' · '));
    shuffledTracks = shuffle(tracksInRound);
    nextTrackIndex = 0;
    currentTrack = null;
    lastTrackPosition = 0;
    lastTrackDuration = 0;
    lastPlaybackObservationAt = 0;
    setState('observation', 'unseen');
    setState('track', 'idle');
    setState('answer', 'hidden');
    setState('seek', 'idle');
    setState('selection', 'ready');
    resetPlayerPresentation();
    setState('view', 'game');
    renderView();
    renderTrackPresentation();
    setPlayerMessage(`Shuffled ${tracksInRound.length} unique song${tracksInRound.length === 1 ? '' : 's'} from ${selectedPlaylists.length} playlist${selectedPlaylists.length === 1 ? '' : 's'}.`);
    updateRoundUi();
  } catch (error) {
    if (thisLoadId === playlistLoadId) {
      currentPlaylist = null;
      shuffledTracks = [];
      currentTrack = null;
      nextTrackIndex = 0;
      if (machines.round !== 'empty') setState('round', 'empty');
      if (machines.track !== 'idle') setState('track', 'idle');
      setState('selection', 'error');
      roundBuildError = error.message || 'Could not prepare this round.';
    }
  } finally {
    if (thisLoadId === playlistLoadId) {
      if (machines.selection === 'building') setState('selection', 'ready');
      updatePlaylistHelp(roundBuildError);
    }
  }
}

async function returnToPlaylistSelection() {
  if (machines.view !== 'game' || elements.backToSelection.disabled) return;
  elements.backToSelection.disabled = true;
  playbackRequestId += 1;
  playbackAbortController?.abort();
  playbackAbortController = undefined;
  pollRequestId += 1;
  seekRequestId += 1;
  toggleRequestId += 1;
  if (machines.transport === 'toggling') setState('transport', 'idle');
  if (machines.metadataFocus === 'restore-toggle') setState('metadataFocus', 'none');
  ++playlistLoadId;
  closeTrackMetadata(false);
  stopProgressPolling();
  if (currentTrack && !isTrack('ended', 'failed', 'idle')) {
    try { await player?.pause(); } catch { /* The player may already be paused. */ }
  }
  if (currentTrack && machines.track === 'starting') setState('track', 'idle');
  if (currentTrack && machines.track === 'finishing') setState('track', 'ended');
  const selectionBusy = machines.selection === 'building';
  if (machines.track === 'playing') setState('track', 'paused');
  setState('view', 'selection');
  if (selectionBusy) setState('selection', 'ready');
  if (machines.round !== 'empty') setState('round', 'empty');
  currentPlaylist = null;
  currentTrack = null;
  nextTrackIndex = 0;
  shuffledTracks = [];
  lastTrackPosition = 0;
  lastTrackDuration = 0;
  lastPlaybackObservationAt = 0;
  setState('observation', 'unseen');
  if (machines.track !== 'idle') setState('track', 'idle');
  if (machines.answer !== 'hidden') setState('answer', 'hidden');
  if (machines.seek !== 'idle') setState('seek', 'idle');
  if (machines.transport === 'toggling') setState('transport', 'idle');
  resetPlayerPresentation();
  renderView();
  updateRoundUi();
  updatePlaylistHelp();
}

function validateTracks(value) {
  if (!Array.isArray(value)) throw new Error('Playlist JSON needs a tracks array.');
  const seen = new Set();
  return value.map((track, index) => {
    if (!track || typeof track.title !== 'string' || !track.title.trim() || typeof track.artist !== 'string' || !track.artist.trim()) {
      throw new Error(`Track ${index + 1} needs title and artist fields.`);
    }
    const uri = normalizeTrackUri(track.uri);
    if (seen.has(uri)) throw new Error(`The playlist contains the same track more than once (${track.title}).`);
    seen.add(uri);
    const year = track.firstReleaseYear;
    if (year !== undefined && year !== null && (!Number.isInteger(year) || year < 1877 || year > new Date().getFullYear())) {
      throw new Error(`Track ${index + 1} firstReleaseYear must be a valid four-digit year when provided.`);
    }
    if (track.trivia !== undefined && typeof track.trivia !== 'string') {
      throw new Error(`Track ${index + 1} trivia must be a string when provided.`);
    }
    for (const field of ['firstReleaseYearSourceUrl', 'releaseYearEvidence', 'triviaSource', 'triviaSourceUrl']) {
      if (track[field] !== undefined && typeof track[field] !== 'string') {
        throw new Error(`Track ${index + 1} ${field} must be a string when provided.`);
      }
    }
    return {
      uri,
      title: track.title.trim(),
      artist: track.artist.trim(),
      ...(Number.isInteger(year) ? { firstReleaseYear: year } : {}),
      trivia: typeof track.trivia === 'string' ? track.trivia.trim() : '',
      ...(typeof track.firstReleaseYearSourceUrl === 'string' ? { firstReleaseYearSourceUrl: track.firstReleaseYearSourceUrl.trim() } : {}),
      ...(typeof track.releaseYearEvidence === 'string' ? { releaseYearEvidence: track.releaseYearEvidence.trim() } : {}),
      ...(typeof track.triviaSource === 'string' ? { triviaSource: track.triviaSource.trim() } : {}),
      ...(typeof track.triviaSourceUrl === 'string' ? { triviaSourceUrl: track.triviaSourceUrl.trim() } : {}),
    };
  });
}

async function decodePlaylistFile(file) {
  if (!file || file.version !== 1 || file.encoding !== 'xor-base64' || typeof file.data !== 'string') {
    throw new Error('Unsupported playlist file. Expected version 1 xor-base64 encoding.');
  }

  let binary;
  try {
    binary = atob(file.data);
  } catch {
    throw new Error('Playlist data is not valid base64.');
  }

  const key = new TextEncoder().encode('needle-drop-v1');
  const bytes = Uint8Array.from(binary, (character, index) => character.charCodeAt(0) ^ key[index % key.length]);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('Could not decode playlist data. Check its version and encoding.');
  }
}

function normalizeTrackUri(value) {
  if (typeof value !== 'string') throw new Error('Every track needs a Spotify track URI.');
  const uriMatch = value.trim().match(/^spotify:track:([A-Za-z0-9]{22})$/);
  const urlMatch = value.trim().match(/^https?:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]{22})(?:\?.*)?$/);
  const idMatch = value.trim().match(/^([A-Za-z0-9]{22})$/);
  const id = uriMatch?.[1] || urlMatch?.[1] || idMatch?.[1];
  if (!id) throw new Error(`Invalid Spotify track URI: ${value}`);
  return `spotify:track:${id}`;
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.getRandomValues(new Uint32Array(1))[0] % (index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function updateRoundUi() {
  const total = shuffledTracks.length;
  const remaining = Math.max(0, total - nextTrackIndex);
  const playerReady = machines.spotify === 'ready';
  const transportBusy = machines.transport === 'toggling' || isSeekInProgress();
  elements.backToSelection.disabled = isTrack('starting') || transportBusy;
  setText(elements.roundCount, total ? `${nextTrackIndex} / ${total} played` : '—');
  updateTransportControls();
  const hasTrack = hasCurrentTrack();
  const revealButtonAdvances = Boolean(isAnswerRevealed() && hasTrack);
  elements.startButton.classList.toggle('hidden', revealButtonAdvances);
  elements.revealButton.classList.toggle('hidden', !hasTrack);
  elements.revealButton.classList.toggle('button-primary', revealButtonAdvances);
  elements.revealButton.classList.toggle('button-quiet', !revealButtonAdvances);
  elements.revealButton.disabled = !hasTrack || isTrack('starting', 'finishing');
  elements.revealButton.innerHTML = revealButtonAdvances
    ? (nextTrackIndex >= total
      ? 'Shuffle &amp; play again <span aria-hidden="true">↻</span>'
      : 'Play next song <span aria-hidden="true">→</span>')
    : 'Reveal answer <span aria-hidden="true">✦</span>';
  if (revealButtonAdvances) {
    const isLastTrack = nextTrackIndex >= total;
    elements.revealButton.setAttribute('aria-label', isLastTrack ? 'Shuffle and play this round again' : 'Play next song');
  } else {
    elements.revealButton.removeAttribute('aria-label');
  }
  elements.startButton.disabled = machines.round === 'empty' || isTrack('starting');

  if (machines.round === 'empty') {
    setText(elements.startButton, 'Choose playlists →');
    elements.startButton.disabled = true;
    setText(elements.trackPosition, 'READY WHEN YOU ARE');
    return;
  }
  if (total === 0) {
    setText(elements.startButton, 'No songs in this round');
    elements.startButton.disabled = true;
    setText(elements.trackPosition, '0 SONGS IN THE MIX');
    return;
  }
  if (isTrack('finishing')) {
    setText(elements.startButton, 'Stopping…');
    elements.startButton.disabled = true;
  } else if (hasTrack && !isEnded()) {
    setText(elements.startButton, 'Listening…');
    elements.startButton.disabled = true;
  } else if (nextTrackIndex === 0) {
    setText(elements.startButton, 'Start first song →');
    elements.startButton.disabled = isTrack('starting');
  } else if (nextTrackIndex < total) {
    const trackCanAdvance = isTrack('ended', 'failed') || machines.round === 'complete';
    setText(elements.startButton, trackCanAdvance ? 'Start next song →' : 'Next song →');
    elements.startButton.disabled = !trackCanAdvance || isTrack('starting');
  } else if (isEnded() || machines.round === 'complete') {
    setText(elements.startButton, 'Shuffle & play again ↻');
    elements.startButton.disabled = isTrack('starting');
  } else {
    setText(elements.startButton, 'Round complete');
    elements.startButton.disabled = true;
  }
  if (!playerReady) {
    setText(elements.startButton, 'Waiting for player…');
    elements.startButton.disabled = true;
  }
  if (transportBusy) elements.startButton.disabled = true;
  elements.revealButton.disabled = !hasTrack || isTrack('starting', 'finishing') || transportBusy;

  if (currentTrack) {
    setText(elements.trackPosition, `TRACK ${nextTrackIndex} OF ${total}`);
  } else {
    setText(elements.trackPosition, `${total} SONG${remaining === 1 ? '' : 'S'} IN THE MIX`);
  }
}

async function loadSpotifyPlayer() {
  const thisAppRequestId = appRequestId;
  try {
    await getAccessToken();
    if (thisAppRequestId !== appRequestId) return;
    await reconnectSpotifyPlayer();
  } catch (error) {
    if (thisAppRequestId !== appRequestId) return;
    setDeviceStatus('Player setup failed', 'error');
    setPlayerMessage(error.message);
  }
}

function createSpotifyPlayer() {
  if (player || machines.view === 'connect') return;
  setDeviceStatus('Connecting…', 'connecting');
  const sdkPlayer = new window.Spotify.Player({
    name: 'Needle Drop',
    volume: 0.8,
    getOAuthToken: (callback) => {
      getAccessToken().then(callback).catch((error) => setPlayerMessage(error.message));
    },
  });
  player = sdkPlayer;

  sdkPlayer.addListener('ready', ({ device_id: deviceId }) => {
    if (player !== sdkPlayer) return;
    playerDeviceId = deviceId;
    setDeviceStatus('Browser player ready', 'ready');
    setPlayerMessage('Connected. Choose your playlist mix and start the first track.');
    updateRoundUi();
  });
  sdkPlayer.addListener('not_ready', () => {
    if (player !== sdkPlayer) return;
    playerDeviceId = '';
    setDeviceStatus('Reconnecting…', 'reconnecting');
    updateRoundUi();
  });
  sdkPlayer.addListener('initialization_error', ({ message }) => {
    if (player !== sdkPlayer) return;
    setDeviceStatus('Player setup failed', 'error');
    setPlayerMessage(`Player setup failed: ${message}`);
  });
  sdkPlayer.addListener('authentication_error', ({ message }) => {
    if (player !== sdkPlayer) return;
    if (machines.auth !== 'expired') setState('auth', 'expired');
    setDeviceStatus('Sign-in expired', 'error');
    setPlayerMessage(`Spotify sign-in expired: ${message}`);
  });
  sdkPlayer.addListener('account_error', ({ message }) => {
    if (player !== sdkPlayer) return;
    setDeviceStatus('Spotify Premium required', 'error');
    setPlayerMessage(`Spotify Premium is required for browser playback: ${message}`);
  });
  sdkPlayer.addListener('playback_error', ({ message }) => {
    if (player !== sdkPlayer) return;
    setPlayerMessage(`Spotify playback error: ${message}`);
  });
  sdkPlayer.addListener('player_state_changed', (state) => {
    if (player !== sdkPlayer) return;
    inspectPlayerState(state);
  });

  sdkPlayer.connect()
    .then((connected) => {
      if (player !== sdkPlayer) return;
      if (!connected) {
        setDeviceStatus('Could not connect', 'error');
        setPlayerMessage('Could not connect the Spotify browser player. Try reloading.');
      }
    })
    .catch((error) => {
      if (player !== sdkPlayer) return;
      setDeviceStatus('Connection failed', 'error');
      setPlayerMessage(`Could not connect the Spotify browser player: ${error.message}`);
    });
}

async function reconnectSpotifyPlayer() {
  const thisSdkRequestId = ++spotifySdkRequestId;
  if (machines.spotify === 'disconnected') setState('spotify', 'loading');
  const previousPlayer = player;
  player = null;
  playerDeviceId = '';
  if (previousPlayer) {
    try { await previousPlayer.disconnect(); } catch { /* Create a new SDK instance even if cleanup fails. */ }
  }
  if (thisSdkRequestId !== spotifySdkRequestId || machines.view === 'connect') return;
  if (window.Spotify?.Player) {
    createSpotifyPlayer();
    return;
  }
  setDeviceStatus('Loading player…', 'loading');
  window.onSpotifyWebPlaybackSDKReady = () => {
    if (thisSdkRequestId === spotifySdkRequestId) createSpotifyPlayer();
  };
  if (!document.querySelector('#spotify-player-sdk')) {
    const script = document.createElement('script');
    script.id = 'spotify-player-sdk';
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    script.onerror = () => {
      if (thisSdkRequestId !== spotifySdkRequestId) return;
      setDeviceStatus('Player failed to load', 'error');
      setPlayerMessage('Could not load Spotify’s web player. Check your connection and reload.');
    };
    document.head.append(script);
  }
}

function setDeviceStatus(message, state) {
  setState('spotify', state);
  setText(elements.deviceStatus, message);
  elements.deviceStatus.classList.toggle('is-ready', machines.spotify === 'ready');
}

function updateTransportControls() {
  const hasTrack = hasCurrentTrack();
  elements.transportControls.classList.toggle('hidden', !hasTrack);
  elements.pauseButton.disabled = !hasTrack || !isTrack('playing', 'paused') || isSeekInProgress() || machines.transport === 'toggling' || !player || !playerDeviceId;
  elements.pauseButton.setAttribute('aria-label', isPlaying() ? 'Pause current song' : 'Resume current song');
  elements.pauseButton.classList.toggle('is-paused', !isPlaying());
  elements.pauseIcon.innerHTML = isPlaying()
    ? '<path d="M8 5v14M16 5v14" />'
    : '<path d="m7 4 13 8-13 8z" />';
  elements.seekSlider.disabled = !hasTrack || !player || machines.spotify !== 'ready' || !lastTrackDuration || !isTrack('playing', 'paused', 'ended') || isSeekInProgress();
  elements.seekSlider.max = String(lastTrackDuration);
}

async function toggleCurrentTrack() {
  if (!currentTrack || !player || !isTrack('playing', 'paused') || machines.transport === 'toggling') return;
  if (machines.spotify !== 'ready') return;
  const wasPlaying = isPlaying();
  const thisToggleRequestId = ++toggleRequestId;
  const thisTrack = currentTrack;
  setState('transport', 'toggling');
  stopProgressPolling();
  updateRoundUi();
  try {
    await player.togglePlay();
    if (thisToggleRequestId !== toggleRequestId) return;
    if (thisTrack !== currentTrack || !isTrack(wasPlaying ? 'playing' : 'paused')) {
      setState('transport', 'idle');
      return;
    }
    setState('track', wasPlaying ? 'paused' : 'playing');
    setState('transport', 'idle');
    lastPlaybackObservationAt = Date.now();
    if (isPlaying()) startProgressPolling();
    else stopProgressPolling();
    updateRoundUi();
    setPlayerMessage(isPlaying() ? 'Song resumed. Make your guess before revealing the answer.' : 'Song paused. Resume whenever you’re ready.');
  } catch (error) {
    if (thisToggleRequestId !== toggleRequestId) return;
    if (thisTrack !== currentTrack || !isTrack(wasPlaying ? 'playing' : 'paused')) {
      setState('transport', 'idle');
      return;
    }
    setState('track', wasPlaying ? 'playing' : 'paused');
    setState('transport', 'idle');
    updateRoundUi();
    setPlayerMessage(`Could not ${wasPlaying ? 'pause' : 'resume'} the song: ${error.message}`);
  } finally {
    if (thisToggleRequestId === toggleRequestId && isPlaying() && machines.polling === 'stopped') startProgressPolling();
    if (thisToggleRequestId === toggleRequestId) updateRoundUi();
  }
}

function previewSeekPosition() {
  if (!currentTrack || !lastTrackDuration) return;
  if (machines.seek === 'idle') setState('seek', 'preview');
  const position = Number(elements.seekSlider.value);
  elements.seekSlider.style.setProperty('--seek-progress', `${(position / lastTrackDuration) * 100}%`);
  elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(position)} of ${formatTime(lastTrackDuration)}`);
  setText(elements.elapsedTime, formatTime(position));
  updateRoundUi();
}

function cancelSeekPreview() {
  if (machines.seek !== 'preview') return;
  setState('seek', 'idle');
  elements.seekSlider.value = String(lastTrackPosition);
  elements.seekSlider.style.setProperty('--seek-progress', `${lastTrackPosition / Math.max(1, lastTrackDuration) * 100}%`);
  elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(lastTrackPosition)} of ${formatTime(lastTrackDuration)}`);
  setText(elements.elapsedTime, formatTime(lastTrackPosition));
  updateRoundUi();
}

async function seekToSelectedPosition() {
  if (machines.seek === 'preview') setState('seek', 'idle');
  if (!currentTrack || !player || !lastTrackDuration || machines.seek === 'committing' || !isTrack('playing', 'paused', 'ended') || machines.spotify !== 'ready') {
    updateRoundUi();
    return;
  }
  const position = Math.min(lastTrackDuration, Math.max(0, Number(elements.seekSlider.value)));
  const resumeFromEnd = isEnded();
  const thisSeekRequestId = ++seekRequestId;
  setState('seek', 'committing');
  updateRoundUi();
  try {
    await player.seek(position);
    if (thisSeekRequestId !== seekRequestId) return;
    if (resumeFromEnd) await player.resume();
    if (thisSeekRequestId !== seekRequestId) return;
    lastTrackPosition = position;
    lastPlaybackObservationAt = Date.now();
    if (resumeFromEnd) {
      if (machines.round === 'complete') setState('round', 'in-progress');
      setState('track', 'playing');
      renderTrackPresentation();
      setPlayerMessage('Back in the song. Make your guess before revealing the answer.');
    }
    setState('seek', 'idle');
    elements.seekSlider.value = String(position);
    elements.seekSlider.style.setProperty('--seek-progress', `${(position / lastTrackDuration) * 100}%`);
    setText(elements.elapsedTime, formatTime(position));
    elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(position)} of ${formatTime(lastTrackDuration)}`);
    if (!resumeFromEnd) setPlayerMessage(`Skipped to ${formatTime(position)}.`);
    if (resumeFromEnd) startProgressPolling();
  } catch (error) {
    if (thisSeekRequestId !== seekRequestId) return;
    setState('seek', 'idle');
    elements.seekSlider.value = String(lastTrackPosition);
    elements.seekSlider.style.setProperty('--seek-progress', `${(lastTrackPosition / lastTrackDuration) * 100}%`);
    setText(elements.elapsedTime, formatTime(lastTrackPosition));
    setPlayerMessage(`Could not seek in the song: ${error.message}`);
    if (resumeFromEnd && machines.track === 'ended') void finishCurrentTrack();
  } finally {
    if (thisSeekRequestId === seekRequestId) {
      if (machines.seek !== 'idle') setState('seek', 'idle');
      updateRoundUi();
    }
  }
}

async function startNextSong() {
  if (machines.round === 'empty' || isTrack('starting', 'finishing') || !player) {
    if (!player) setPlayerMessage('The browser player is still connecting. Try again in a moment.');
    return;
  }
  if (nextTrackIndex >= shuffledTracks.length && (isEnded() || isAnswerRevealed())) {
    shuffledTracks = shuffle(tracksForCurrentFilter(currentPlaylist.tracks));
    nextTrackIndex = 0;
    setState('track', 'idle');
    setState('round', 'ready');
    currentTrack = null;
    resetPlayerPresentation();
  }
  if (nextTrackIndex >= shuffledTracks.length) return;
  if (machines.spotify !== 'ready' || !playerDeviceId) {
    setPlayerMessage('Waiting for Spotify’s browser player to become ready.');
    return;
  }

  const track = shuffledTracks[nextTrackIndex];
  const thisPlaybackRequestId = ++playbackRequestId;
  seekRequestId += 1;
  toggleRequestId += 1;
  if (machines.transport === 'toggling') setState('transport', 'idle');
  playbackAbortController?.abort();
  playbackAbortController = new AbortController();
  const playbackSignal = playbackAbortController.signal;
  stopProgressPolling();
  setState('track', 'starting');
  currentTrack = track;
  setState('observation', 'unseen');
  lastTrackPosition = 0;
  lastTrackDuration = 0;
  lastPlaybackObservationAt = 0;
  setState('answer', 'hidden');
  setState('seek', 'idle');
  resetPlayerPresentation();
  renderTrackPresentation();
  setText(elements.trackPosition, `TRACK ${nextTrackIndex + 1} OF ${shuffledTracks.length}`);
  setPlayerMessage('Starting the browser player…');
  updateRoundUi();

  try {
    await player.activateElement();
    if (thisPlaybackRequestId !== playbackRequestId) return;
    const token = await getAccessToken();
    if (thisPlaybackRequestId !== playbackRequestId) return;
    const response = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(playerDeviceId)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ uris: [track.uri] }),
      signal: playbackSignal,
    });
    if (thisPlaybackRequestId !== playbackRequestId) return;
    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      throw new Error(describePlaybackError(response.status, details));
    }
    nextTrackIndex += 1;
    if (machines.round === 'ready') setState('round', 'in-progress');
    else if (machines.round === 'complete') setState('round', 'in-progress');
    setState('track', 'playing');
    lastPlaybackObservationAt = Date.now();
    setPlayerMessage('Make your guess before revealing the answer.');
    updateRoundUi();
    startProgressPolling();
  } catch (error) {
    if (thisPlaybackRequestId !== playbackRequestId) return;
    currentTrack = null;
    setState('track', 'failed');
    renderTrackPresentation();
    if (nextTrackIndex >= shuffledTracks.length && machines.round === 'in-progress') {
      setState('round', 'complete');
    }
    setPlayerMessage(`${error.message || 'Could not start this track.'} Try starting again when the player is ready.`);
    updateRoundUi();
  } finally {
    if (thisPlaybackRequestId === playbackRequestId) {
      playbackAbortController = undefined;
      updateRoundUi();
    }
  }
}

function describePlaybackError(status, details) {
  const apiMessage = details?.error?.message || details?.message || '';
  if (status === 401) return 'Spotify sign-in expired. Disconnect and reconnect to Spotify.';
  if (status === 403) return 'Spotify Premium is required, or Spotify did not grant playback permission.';
  if (status === 404) return 'Spotify could not find the browser player. Wait for it to connect and try again.';
  return apiMessage ? `Spotify could not start playback: ${apiMessage}` : `Spotify could not start playback (HTTP ${status}).`;
}

function startProgressPolling() {
  stopProgressPolling();
  setState('polling', 'running');
  const thisPollRequestId = ++pollRequestId;
  pollTimer = window.setInterval(async () => {
    if (thisPollRequestId !== pollRequestId || machines.polling !== 'running' || !player || !currentTrack || isEnded()) return;
    setState('polling', 'checking');
    try {
      const state = await player.getCurrentState();
      if (thisPollRequestId !== pollRequestId) return;
      inspectPlayerState(state);
    } catch {
      // SDK events remain a fallback if polling is temporarily unavailable.
    } finally {
      if (thisPollRequestId === pollRequestId && machines.polling === 'checking') {
        setState('polling', 'running');
      }
    }
  }, 400);
}

function stopProgressPolling() {
  pollRequestId += 1;
  window.clearInterval(pollTimer);
  pollTimer = undefined;
  if (machines.polling !== 'stopped') setState('polling', 'stopped');
}

function inspectPlayerState(state) {
  if (!state) {
    const estimatedPosition = lastTrackPosition + (isPlaying() ? Date.now() - lastPlaybackObservationAt : 0);
    if (currentTrack && machines.observation === 'seen' && isPlaying() && lastTrackDuration > 0 && estimatedPosition >= lastTrackDuration - 350) {
      void finishCurrentTrack();
    }
    updateTransportControls();
    return;
  }

  const stateTrack = state.track_window?.current_track;
  const duration = Number(state.duration || stateTrack?.duration_ms || 0);
  const position = Number(state.position || 0);
  if (currentTrack && stateTrack?.uri === currentTrack.uri && !state.paused && duration > 0 && position >= duration - 400) {
    void finishCurrentTrack();
    return;
  }
  if (currentTrack && machines.observation === 'seen' && stateTrack?.uri && stateTrack.uri !== currentTrack.uri && isTrack('playing', 'paused')) {
    void finishCurrentTrack();
    return;
  }
  if (currentTrack && stateTrack?.uri === currentTrack.uri) {
    if (machines.observation === 'unseen') setState('observation', 'seen');
    if (machines.seek === 'idle' && isPlaying() && state.paused && duration > 0 && position >= duration - 250) {
      void finishCurrentTrack();
    }
    if (duration > 0) lastTrackDuration = duration;
    if (!isSeekInProgress() && (position > lastTrackPosition || !state.paused || state.paused && isPlaying())) {
      lastTrackPosition = position;
    }
    if (!isTrack('starting', 'finishing', 'ended', 'failed') && isTrack('playing', 'paused')) {
      setState('track', state.paused ? 'paused' : 'playing');
    }
    lastPlaybackObservationAt = Date.now();
    if (!isSeekInProgress()) {
      const progress = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
      elements.seekSlider.max = String(duration);
      elements.seekSlider.value = String(position);
      elements.seekSlider.style.setProperty('--seek-progress', `${progress}%`);
      elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(position)} of ${formatTime(duration)}`);
      setText(elements.elapsedTime, formatTime(position));
    }
    setText(elements.durationTime, formatTime(duration));
    updateTransportControls();
    if (machines.transport !== 'toggling' && isPlaying() && machines.polling === 'stopped') startProgressPolling();
    if (state.paused && machines.polling === 'running') stopProgressPolling();

    return;
  }

  if (isTrack('starting')) {
    updateTransportControls();
    return;
  }

  if (currentTrack && machines.observation === 'seen' && isPlaying() && stateTrack && stateTrack.uri !== currentTrack.uri) {
    void finishCurrentTrack();
    return;
  }
  const estimatedPosition = lastTrackPosition + (isPlaying() ? Date.now() - lastPlaybackObservationAt : 0);
  if (!isSeekInProgress() && currentTrack && machines.observation === 'seen' && isPlaying() && lastTrackDuration > 0 && estimatedPosition >= lastTrackDuration - 150) {
    void finishCurrentTrack();
  }
}

async function finishCurrentTrack() {
  if (isTrack('ended', 'finishing', 'idle', 'failed') || machines.view !== 'game') return;
  const thisTrack = currentTrack;
  const thisPlaybackRequestId = playbackRequestId;
  setState('track', 'finishing');
  if (nextTrackIndex >= shuffledTracks.length && machines.round === 'in-progress') {
    setState('round', 'complete');
  }
  stopProgressPolling();
  updateTransportControls();
  updateRoundUi();
  renderTrackPresentation();
  setPlayerMessage(nextTrackIndex < shuffledTracks.length ? 'The music has stopped. Start the next song when everyone is ready.' : 'Round complete. Shuffle for another listen when you’re ready.');
  try {
    await player?.pause();
  } catch {
    // The track can finish naturally while the pause request is in flight.
  } finally {
    if (thisTrack === currentTrack && thisPlaybackRequestId === playbackRequestId && machines.track === 'finishing' && machines.view === 'game') {
      setState('track', 'ended');
    }
    updateTransportControls();
    updateRoundUi();
  }
}

function handleRevealOrNext() {
  if (isAnswerRevealed()) {
    if (!isTrack('starting', 'finishing')) void startNextSong();
    return;
  }
  revealAnswer();
}

function revealAnswer() {
  if (!currentTrack || isAnswerRevealed()) return;
  setState('answer', 'revealed');
  setText(elements.answerTitle, currentTrack.title);
  setText(elements.answerYear, Number.isInteger(currentTrack.firstReleaseYear)
    ? String(currentTrack.firstReleaseYear)
    : 'Year unverified');
  setText(elements.answerArtist, currentTrack.artist);
  setText(elements.answerTrivia, currentTrack.trivia);
  const hasMetadata = [
    currentTrack.firstReleaseYearSourceUrl,
    currentTrack.releaseYearEvidence,
    currentTrack.triviaSource,
    currentTrack.triviaSourceUrl,
  ].some(value => typeof value === 'string' && value.trim());
  renderMetadataToggle(hasMetadata);
  renderAnswer();
  updateRoundUi();
}

function showTrackMetadata() {
  if (!isAnswerRevealed() || !currentTrack) return;

  const fields = [
    ['Release-year source', currentTrack.firstReleaseYearSourceUrl, true],
    ['Release-year evidence', currentTrack.releaseYearEvidence, false],
    ['Trivia source', currentTrack.triviaSource, false],
    ['Trivia source URL', currentTrack.triviaSourceUrl, true],
  ];
  elements.metadataList.replaceChildren();
  fields.forEach(([label, value, isUrl]) => {
    if (typeof value !== 'string' || !value.trim()) return;
    appendMetadataField(label, value.trim(), isUrl);
  });
  if (!elements.metadataList.childElementCount || elements.metadataDialog.open) return;

  elements.metadataDialog.showModal();
  setState('metadataFocus', 'restore-toggle');
  setState('metadata', 'open');
  elements.metadataClose.focus();
}

function appendMetadataField(label, value, isUrl) {
  const term = document.createElement('dt');
  term.textContent = label;
  const description = document.createElement('dd');
  if (isUrl && isSafeMetadataUrl(value)) {
    const link = document.createElement('a');
    link.href = value;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = value;
    description.append(link);
  } else {
    description.textContent = value;
  }
  elements.metadataList.append(term, description);
}

function isSafeMetadataUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function closeTrackMetadata(shouldRestoreFocus = true) {
  if (machines.metadata === 'open') {
    setState('metadataFocus', shouldRestoreFocus && isAnswerRevealed() ? 'restore-toggle' : 'none');
    setState('metadata', 'closed');
  }
  if (elements.metadataDialog.open) {
    elements.metadataDialog.close();
  }
}

function handleTrackMetadataClose() {
  if (machines.metadataFocus === 'restore-toggle' && isAnswerRevealed() && !elements.metadataToggle.classList.contains('hidden')) {
    elements.metadataToggle.focus();
  }
  if (machines.metadataFocus === 'restore-toggle') setState('metadataFocus', 'none');
  if (machines.metadata === 'open') setState('metadata', 'closed');
  if (machines.view !== 'game' && machines.metadataDialog.open) elements.metadataDialog.close();
}

function resetPlayerPresentation() {
  closeTrackMetadata(false);
  if (machines.answer === 'revealed') setState('answer', 'hidden');
  if (machines.seek !== 'idle') setState('seek', 'idle');
  elements.answerTitle.textContent = '';
  elements.answerYear.textContent = '';
  elements.answerArtist.textContent = '';
  elements.answerTrivia.textContent = '';
  renderMetadataToggle(false);
  elements.metadataList.replaceChildren();
  renderAnswer();
  elements.revealButton.disabled = false;
  elements.revealButton.removeAttribute('aria-label');
  elements.revealButton.innerHTML = 'Reveal answer <span aria-hidden="true">✦</span>';
  elements.seekSlider.value = '0';
  elements.seekSlider.max = '0';
  elements.seekSlider.style.setProperty('--seek-progress', '0%');
  elements.seekSlider.setAttribute('aria-valuetext', '0:00 of 0:00');
  setText(elements.elapsedTime, '0:00');
  setText(elements.durationTime, '0:00');
  if (!currentTrack) {
    renderTrackPresentation();
    setText(elements.trackPosition, 'READY WHEN YOU ARE');
  }
}

function formatTime(milliseconds) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

async function disconnectSpotify() {
  authRequestId += 1;
  tokenRefreshPromise = undefined;
  appRequestId += 1;
  spotifySdkRequestId += 1;
  playlistLoadId += 1;
  window.onSpotifyWebPlaybackSDKReady = null;
  playbackRequestId += 1;
  playbackAbortController?.abort();
  playbackAbortController = undefined;
  pollRequestId += 1;
  seekRequestId += 1;
  toggleRequestId += 1;
  if (machines.transport === 'toggling') setState('transport', 'idle');
  stopProgressPolling();
  const previousPlayer = player;
  player = null;
  playerDeviceId = '';
  setState('spotify', 'disconnected');
  setState('view', 'connect');
  renderView();
  if (machines.metadata === 'open') closeTrackMetadata(false);
  try {
    await previousPlayer?.pause();
  } catch {
    // Continue sign-out if playback is already paused or the SDK disconnected.
  }
  try {
    await previousPlayer?.disconnect();
  } catch {
    // Continue sign-out if the SDK has already disconnected.
  }
  if (machines.round !== 'empty') setState('round', 'empty');
  if (machines.track !== 'idle') setState('track', 'idle');
  if (machines.answer !== 'hidden') setState('answer', 'hidden');
  if (machines.selection !== 'loading') {
    if (machines.selection === 'building') setState('selection', 'ready');
    setState('selection', 'idle');
  }
  if (machines.selection === 'loading') setState('selection', 'idle');
  elements.playlistList.replaceChildren();
  elements.startRoundButton.disabled = true;
  elements.startButton.disabled = true;
  elements.revealButton.disabled = true;
  elements.roundPlaylists.textContent = '—';
  elements.roundCount.textContent = '—';
  elements.trackPosition.textContent = 'READY WHEN YOU ARE';
  elements.playerMessage.textContent = '';
  setText(elements.trackState, 'Choose playlists to begin');
  setText(elements.playerHeading, 'The floor is yours.');
  setDeviceStatus('Disconnected', 'disconnected');
  if (machines.seek !== 'idle') setState('seek', 'idle');
  if (machines.metadata !== 'closed') setState('metadata', 'closed');
  if (machines.metadataFocus !== 'none') setState('metadataFocus', 'none');
  if (machines.transport !== 'idle') setState('transport', 'idle');
  if (machines.polling !== 'stopped') setState('polling', 'stopped');
  currentPlaylist = null;
  playlistManifest = [];
  shuffledTracks = [];
  currentTrack = null;
  nextTrackIndex = 0;
  lastTrackPosition = 0;
  lastTrackDuration = 0;
  lastPlaybackObservationAt = 0;
  setState('observation', 'unseen');
  resetPlayerPresentation();
  updateRoundUi();
  setConnectMessage('');
  renderView();
  clearTokens();
  clearOAuthAttempt();
  window.location.replace(redirectUri);
}

async function initialize() {
  await handleAuthCallback();
  if (accessToken || sessionStorage.getItem(REFRESH_TOKEN_KEY)) {
    try {
      await getAccessToken();
      await showGame();
    } catch (error) {
      clearTokens();
      setConnectMessage(error.message || 'Please reconnect to Spotify.');
    }
  }
}

initialize();
