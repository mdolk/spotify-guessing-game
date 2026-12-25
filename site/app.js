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
let player;
let playerDeviceId = '';
let pollTimer;
let currentPlaylist = null;
let playlistManifest = [];
let shuffledTracks = [];
let playlistLoadId = 0;
let nextTrackIndex = 0;
let currentTrack = null;
let hasSeenCurrentTrack = false;
let answerRevealed = false;
let trackEnded = false;
let isStartingTrack = false;
let isFinishingTrack = false;
let lastTrackPosition = 0;
let lastTrackDuration = 0;
let lastPlaybackObservationAt = 0;
let trackIsPlaying = false;
let isSeeking = false;
let isSeekPending = false;
let isBuildingRound = false;
let restoreMetadataFocus = false;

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
  elements.startRoundButton.disabled = selected.length === 0 || isBuildingRound;
  elements.playlistList.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.disabled = isBuildingRound;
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
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const oauthError = params.get('error');
  if (!code && !oauthError) return;

  window.history.replaceState({}, document.title, redirectUri);
  if (oauthError) {
    clearOAuthAttempt();
    setConnectMessage(oauthError === 'access_denied' ? 'Spotify access was cancelled.' : `Spotify sign-in failed: ${oauthError}`);
    return;
  }

  const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
  const verifier = sessionStorage.getItem(CODE_VERIFIER_KEY);
  clearOAuthAttempt();
  if (!expectedState || returnedState !== expectedState || !verifier) {
    setConnectMessage('Sign-in could not be verified. Please connect again.');
    return;
  }

  const clientId = localStorage.getItem(CLIENT_ID_KEY);
  if (!clientId) {
    setConnectMessage('Client ID is missing. Enter it and connect again.');
    return;
  }

  setConnectMessage('Finishing Spotify sign-in…', false);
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
    if (!response.ok) throw new Error(data.error_description || data.error || 'Spotify token exchange failed.');
    saveTokens(data);
  } catch (error) {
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
}

async function getAccessToken() {
  if (accessToken && Date.now() < tokenExpiry - 60_000) return accessToken;
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  const clientId = localStorage.getItem(CLIENT_ID_KEY);
  if (!refreshToken || !clientId) throw new Error('Your Spotify session expired. Please connect again.');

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
  if (!response.ok) {
    clearTokens();
    throw new Error('Your Spotify session expired. Please connect again.');
  }
  saveTokens(data);
  return accessToken;
}

function clearTokens() {
  accessToken = '';
  tokenExpiry = 0;
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_EXPIRY_KEY);
}

async function showGame() {
  elements.connectView.classList.add('hidden');
  elements.signOut.classList.remove('hidden');
  setConnectMessage('');
  await loadPlaylistManifest();
  elements.selectionView.classList.remove('hidden');
  await loadSpotifyPlayer();
}

async function loadPlaylistManifest() {
  elements.playlistList.replaceChildren(Object.assign(document.createElement('p'), {
    className: 'playlist-loading',
    textContent: 'Loading playlists…',
  }));
  elements.startRoundButton.disabled = true;
  try {
    const manifestUrl = new URL('playlists/index.json', appBase);
    const response = await fetch(manifestUrl);
    if (!response.ok) throw new Error(`Playlist list returned HTTP ${response.status}.`);
    const manifest = await response.json();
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
    updatePlaylistHelp();
  } catch (error) {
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
  if (!selectedPlaylists.length || isBuildingRound) return;

  const thisLoadId = ++playlistLoadId;
  isBuildingRound = true;
  updatePlaylistHelp('Preparing your playlist mix…');
  window.clearInterval(pollTimer);
  let roundBuildError = '';

  try {
    if (currentTrack && !trackEnded) {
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
    setText(elements.roundPlaylists, playlistTitles.join(' · '));
    shuffledTracks = shuffle(tracksInRound);
    nextTrackIndex = 0;
    currentTrack = null;
    hasSeenCurrentTrack = false;
    lastTrackPosition = 0;
    lastTrackDuration = 0;
    lastPlaybackObservationAt = 0;
    trackIsPlaying = false;
    trackEnded = false;
    isFinishingTrack = false;
    resetPlayerPresentation();
    elements.selectionView.classList.add('hidden');
    elements.gameView.classList.remove('hidden');
    setPlayerMessage(`Shuffled ${tracksInRound.length} unique song${tracksInRound.length === 1 ? '' : 's'} from ${selectedPlaylists.length} playlist${selectedPlaylists.length === 1 ? '' : 's'}.`);
    updateRoundUi();
  } catch (error) {
    if (thisLoadId === playlistLoadId) roundBuildError = error.message || 'Could not prepare this round.';
  } finally {
    if (thisLoadId === playlistLoadId) {
      isBuildingRound = false;
      updatePlaylistHelp(roundBuildError);
    }
  }
}

async function returnToPlaylistSelection() {
  ++playlistLoadId;
  closeTrackMetadata(false);
  window.clearInterval(pollTimer);
  if (currentTrack && !trackEnded) {
    try { await player?.pause(); } catch { /* The player may already be paused. */ }
  }
  trackIsPlaying = false;
  elements.gameView.classList.add('hidden');
  elements.selectionView.classList.remove('hidden');
  updateTransportControls();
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
  const playerReady = Boolean(playerDeviceId);
  setText(elements.roundCount, total ? `${nextTrackIndex} / ${total} played` : '—');
  updateTransportControls();
  const revealButtonAdvances = Boolean(answerRevealed && currentTrack);
  elements.startButton.classList.toggle('hidden', revealButtonAdvances);
  elements.revealButton.classList.toggle('hidden', !currentTrack);
  elements.revealButton.classList.toggle('button-primary', revealButtonAdvances);
  elements.revealButton.classList.toggle('button-quiet', !revealButtonAdvances);
  if (revealButtonAdvances) {
    const isLastTrack = nextTrackIndex >= total;
    elements.revealButton.innerHTML = isLastTrack
      ? 'Shuffle &amp; play again <span aria-hidden="true">↻</span>'
      : 'Play next song <span aria-hidden="true">→</span>';
    elements.revealButton.disabled = isStartingTrack || isFinishingTrack;
    elements.revealButton.setAttribute('aria-label', isLastTrack ? 'Shuffle and play this round again' : 'Play next song');
  }
  elements.startButton.disabled = !currentPlaylist || isStartingTrack || (nextTrackIndex >= total && !trackEnded);

  if (!currentPlaylist) {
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
  if (isFinishingTrack) {
    setText(elements.startButton, 'Stopping…');
    elements.startButton.disabled = true;
  } else if (currentTrack && !trackEnded) {
    setText(elements.startButton, 'Listening…');
    elements.startButton.disabled = true;
  } else if (nextTrackIndex === 0) {
    setText(elements.startButton, 'Start first song →');
    elements.startButton.disabled = isStartingTrack;
  } else if (nextTrackIndex < total) {
    setText(elements.startButton, trackEnded ? 'Start next song →' : 'Next song →');
    elements.startButton.disabled = !trackEnded || isStartingTrack;
  } else if (trackEnded) {
    setText(elements.startButton, 'Shuffle & play again ↻');
    elements.startButton.disabled = isStartingTrack;
  } else {
    setText(elements.startButton, 'Round complete');
    elements.startButton.disabled = true;
  }

  if (!playerReady) {
    setText(elements.startButton, 'Waiting for player…');
    elements.startButton.disabled = true;
  }

  if (currentTrack) {
    setText(elements.trackPosition, `TRACK ${nextTrackIndex} OF ${total}`);
  } else {
    setText(elements.trackPosition, `${total} SONG${remaining === 1 ? '' : 'S'} IN THE MIX`);
  }
}

async function loadSpotifyPlayer() {
  try {
    await getAccessToken();
    if (window.Spotify?.Player) {
      createSpotifyPlayer();
      return;
    }
    setDeviceStatus('Loading player…', false);
    window.onSpotifyWebPlaybackSDKReady = createSpotifyPlayer;
    if (!document.querySelector('#spotify-player-sdk')) {
      const script = document.createElement('script');
      script.id = 'spotify-player-sdk';
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      script.onerror = () => setPlayerMessage('Could not load Spotify’s web player. Check your connection and reload.');
      document.head.append(script);
    }
  } catch (error) {
    setPlayerMessage(error.message);
  }
}

function createSpotifyPlayer() {
  if (player) return;
  player = new window.Spotify.Player({
    name: 'Needle Drop',
    volume: 0.8,
    getOAuthToken: (callback) => {
      getAccessToken().then(callback).catch((error) => setPlayerMessage(error.message));
    },
  });

  player.addListener('ready', ({ device_id: deviceId }) => {
    playerDeviceId = deviceId;
    setDeviceStatus('Browser player ready', true);
    setPlayerMessage('Connected. Choose your playlist mix and start the first track.');
    updateRoundUi();
  });
  player.addListener('not_ready', () => {
    playerDeviceId = '';
    setDeviceStatus('Reconnecting…', false);
    updateRoundUi();
  });
  player.addListener('initialization_error', ({ message }) => setPlayerMessage(`Player setup failed: ${message}`));
  player.addListener('authentication_error', ({ message }) => setPlayerMessage(`Spotify sign-in expired: ${message}`));
  player.addListener('account_error', ({ message }) => setPlayerMessage(`Spotify Premium is required for browser playback: ${message}`));
  player.addListener('playback_error', ({ message }) => setPlayerMessage(`Spotify playback error: ${message}`));
  player.addListener('player_state_changed', (state) => {
    inspectPlayerState(state);
  });

  player.connect()
    .then((connected) => {
      if (!connected) setPlayerMessage('Could not connect the Spotify browser player. Try reloading.');
    })
    .catch((error) => setPlayerMessage(`Could not connect the Spotify browser player: ${error.message}`));
}

function setDeviceStatus(message, isReady) {
  setText(elements.deviceStatus, message);
  elements.deviceStatus.classList.toggle('is-ready', isReady);
}

function updateTransportControls() {
  const hasTrack = Boolean(currentTrack);
  elements.transportControls.classList.toggle('hidden', !hasTrack);
  elements.pauseButton.disabled = !hasTrack || trackEnded || isFinishingTrack || isStartingTrack || isSeekPending || !player;
  elements.pauseButton.setAttribute('aria-label', trackIsPlaying ? 'Pause current song' : 'Resume current song');
  elements.pauseButton.classList.toggle('is-paused', !trackIsPlaying);
  elements.pauseIcon.innerHTML = trackIsPlaying
    ? '<path d="M8 5v14M16 5v14" />'
    : '<path d="m7 4 13 8-13 8z" />';
  elements.seekSlider.disabled = !hasTrack || !player || !lastTrackDuration || isStartingTrack || isSeekPending || isFinishingTrack;
  elements.seekSlider.max = String(lastTrackDuration);
}

async function toggleCurrentTrack() {
  if (!currentTrack || !player || trackEnded || isFinishingTrack || isStartingTrack) return;
  const wasPlaying = trackIsPlaying;
  elements.pauseButton.disabled = true;
  try {
    await player.togglePlay();
    trackIsPlaying = !wasPlaying;
    lastPlaybackObservationAt = Date.now();
    if (trackIsPlaying) startProgressPolling();
    updateTransportControls();
    setPlayerMessage(trackIsPlaying ? 'Song resumed. Make your guess before revealing the answer.' : 'Song paused. Resume whenever you’re ready.');
  } catch (error) {
    trackIsPlaying = wasPlaying;
    updateTransportControls();
    setPlayerMessage(`Could not ${wasPlaying ? 'pause' : 'resume'} the song: ${error.message}`);
  }
}

function previewSeekPosition() {
  if (!currentTrack || !lastTrackDuration) return;
  isSeeking = true;
  const position = Number(elements.seekSlider.value);
  elements.seekSlider.style.setProperty('--seek-progress', `${(position / lastTrackDuration) * 100}%`);
  elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(position)} of ${formatTime(lastTrackDuration)}`);
  setText(elements.elapsedTime, formatTime(position));
}

function cancelSeekPreview() {
  if (!isSeeking || isSeekPending) return;
  isSeeking = false;
  elements.seekSlider.value = String(lastTrackPosition);
  elements.seekSlider.style.setProperty('--seek-progress', `${lastTrackPosition / Math.max(1, lastTrackDuration) * 100}%`);
  elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(lastTrackPosition)} of ${formatTime(lastTrackDuration)}`);
  setText(elements.elapsedTime, formatTime(lastTrackPosition));
}

async function seekToSelectedPosition() {
  if (!currentTrack || !player || !lastTrackDuration || isSeekPending) return;
  const position = Math.min(lastTrackDuration, Math.max(0, Number(elements.seekSlider.value)));
  const resumeFromEnd = trackEnded;
  isSeekPending = true;
  updateTransportControls();
  try {
    await player.seek(position);
    if (resumeFromEnd) await player.resume();
    lastTrackPosition = position;
    lastPlaybackObservationAt = Date.now();
    if (resumeFromEnd) {
      trackEnded = false;
      isFinishingTrack = false;
      trackIsPlaying = true;
      setText(elements.trackState, 'A new track is on');
      setText(elements.playerHeading, 'Listen closely…');
      setPlayerMessage('Back in the song. Make your guess before revealing the answer.');
    }
    isSeeking = false;
    elements.seekSlider.value = String(position);
    elements.seekSlider.style.setProperty('--seek-progress', `${(position / lastTrackDuration) * 100}%`);
    setText(elements.elapsedTime, formatTime(position));
    elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(position)} of ${formatTime(lastTrackDuration)}`);
    if (!resumeFromEnd) setPlayerMessage(`Skipped to ${formatTime(position)}.`);
    if (resumeFromEnd) startProgressPolling();
  } catch (error) {
    isSeeking = false;
    elements.seekSlider.value = String(lastTrackPosition);
    elements.seekSlider.style.setProperty('--seek-progress', `${(lastTrackPosition / lastTrackDuration) * 100}%`);
    setText(elements.elapsedTime, formatTime(lastTrackPosition));
    setPlayerMessage(`Could not seek in the song: ${error.message}`);
  } finally {
    isSeekPending = false;
    updateTransportControls();
  }
}

async function startNextSong() {
  if (!currentPlaylist || isStartingTrack || !player) {
    if (!player) setPlayerMessage('The browser player is still connecting. Try again in a moment.');
    return;
  }
  if (nextTrackIndex >= shuffledTracks.length && (trackEnded || answerRevealed)) {
    shuffledTracks = shuffle(tracksForCurrentFilter(currentPlaylist.tracks));
    nextTrackIndex = 0;
    currentTrack = null;
    trackEnded = false;
    resetPlayerPresentation();
  }
  if (nextTrackIndex >= shuffledTracks.length) return;
  if (!playerDeviceId) {
    setPlayerMessage('Waiting for Spotify’s browser player to become ready.');
    return;
  }

  const track = shuffledTracks[nextTrackIndex];
  isStartingTrack = true;
  elements.backToSelection.disabled = true;
  isFinishingTrack = false;
  trackEnded = false;
  currentTrack = track;
  hasSeenCurrentTrack = false;
  lastTrackPosition = 0;
  lastTrackDuration = 0;
  lastPlaybackObservationAt = 0;
  trackIsPlaying = false;
  resetPlayerPresentation();
  setText(elements.playerHeading, 'Listen closely…');
  setText(elements.trackState, 'A new track is on');
  setText(elements.trackPosition, `TRACK ${nextTrackIndex + 1} OF ${shuffledTracks.length}`);
  setPlayerMessage('Starting the browser player…');
  elements.revealButton.classList.remove('hidden');
  elements.revealButton.disabled = false;
  elements.startButton.disabled = true;

  try {
    await player.activateElement();
    const token = await getAccessToken();
    const response = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(playerDeviceId)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ uris: [track.uri] }),
    });
    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      throw new Error(describePlaybackError(response.status, details));
    }
    nextTrackIndex += 1;
    trackIsPlaying = true;
    lastPlaybackObservationAt = Date.now();
    setPlayerMessage('Make your guess before revealing the answer.');
    updateRoundUi();
    startProgressPolling();
  } catch (error) {
    currentTrack = null;
    trackEnded = true;
    elements.revealButton.classList.add('hidden');
    setPlayerMessage(`${error.message || 'Could not start this track.'} Try starting again when the player is ready.`);
    updateRoundUi();
  } finally {
    isStartingTrack = false;
    elements.backToSelection.disabled = false;
    updateRoundUi();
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
  window.clearInterval(pollTimer);
  pollTimer = window.setInterval(async () => {
    if (!player || !currentTrack || trackEnded) return;
    try {
      const state = await player.getCurrentState();
      inspectPlayerState(state);
    } catch {
      // SDK events remain a fallback if polling is temporarily unavailable.
    }
  }, 400);
}

function inspectPlayerState(state) {
  if (!state) {
    const estimatedPosition = lastTrackPosition + (trackIsPlaying ? Date.now() - lastPlaybackObservationAt : 0);
    if (currentTrack && hasSeenCurrentTrack && trackIsPlaying && lastTrackDuration > 0 && estimatedPosition >= lastTrackDuration - 350) {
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
  if (currentTrack && stateTrack?.uri === currentTrack.uri) {
    hasSeenCurrentTrack = true;
    if (!isSeeking && !isSeekPending && trackIsPlaying && state.paused && duration > 0 && position >= duration - 250) {
      void finishCurrentTrack();
    }
    if (duration > 0) lastTrackDuration = duration;
    if (!isSeeking && !isSeekPending && (position > lastTrackPosition || !state.paused || state.paused && !trackIsPlaying)) {
      lastTrackPosition = position;
    }
    trackIsPlaying = !state.paused;
    lastPlaybackObservationAt = Date.now();
    if (!isSeeking && !isSeekPending) {
      const progress = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
      elements.seekSlider.max = String(duration);
      elements.seekSlider.value = String(position);
      elements.seekSlider.style.setProperty('--seek-progress', `${progress}%`);
      elements.seekSlider.setAttribute('aria-valuetext', `${formatTime(position)} of ${formatTime(duration)}`);
      setText(elements.elapsedTime, formatTime(position));
    }
    setText(elements.durationTime, formatTime(duration));
    trackIsPlaying = !state.paused;
    updateTransportControls();

    return;
  }

  if (currentTrack && hasSeenCurrentTrack && trackIsPlaying && stateTrack && stateTrack.uri !== currentTrack.uri) {
    void finishCurrentTrack();
    return;
  }
  const estimatedPosition = lastTrackPosition + (trackIsPlaying ? Date.now() - lastPlaybackObservationAt : 0);
  if (!isSeeking && !isSeekPending && currentTrack && hasSeenCurrentTrack && trackIsPlaying && lastTrackDuration > 0 && estimatedPosition >= lastTrackDuration - 150) {
    void finishCurrentTrack();
  }
}

async function finishCurrentTrack() {
  if (trackEnded) return;
  trackEnded = true;
  isFinishingTrack = true;
  trackIsPlaying = false;
  window.clearInterval(pollTimer);
  updateTransportControls();
  setText(elements.trackState, 'Track complete');
  setText(elements.playerHeading, 'What was that one?');
  setPlayerMessage(nextTrackIndex < shuffledTracks.length ? 'The music has stopped. Start the next song when everyone is ready.' : 'Round complete. Shuffle for another listen when you’re ready.');
  try {
    await player?.pause();
  } catch {
    // The track can finish naturally while the pause request is in flight.
  } finally {
    isFinishingTrack = false;
    updateTransportControls();
    updateRoundUi();
  }
}

function handleRevealOrNext() {
  if (answerRevealed) {
    if (!isStartingTrack && !isFinishingTrack) void startNextSong();
    return;
  }
  revealAnswer();
}

function revealAnswer() {
  if (!currentTrack || answerRevealed) return;
  answerRevealed = true;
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
  elements.metadataToggle.classList.toggle('hidden', !hasMetadata);
  elements.answer.classList.remove('hidden');
  elements.answerPlaceholder.classList.add('hidden');
  updateRoundUi();
}

function showTrackMetadata() {
  if (!answerRevealed || !currentTrack) return;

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

  restoreMetadataFocus = true;
  elements.metadataDialog.showModal();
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
  restoreMetadataFocus = shouldRestoreFocus;
  if (elements.metadataDialog.open) {
    elements.metadataDialog.close();
  } else {
    restoreMetadataFocus = false;
  }
}

function handleTrackMetadataClose() {
  if (restoreMetadataFocus && answerRevealed && !elements.metadataToggle.classList.contains('hidden')) {
    elements.metadataToggle.focus();
  }
  restoreMetadataFocus = false;
}

function resetPlayerPresentation() {
  closeTrackMetadata(false);
  answerRevealed = false;
  isSeeking = false;
  isSeekPending = false;
  elements.answerTitle.textContent = '';
  elements.answerYear.textContent = '';
  elements.answerArtist.textContent = '';
  elements.answerTrivia.textContent = '';
  elements.metadataToggle.classList.add('hidden');
  elements.metadataList.replaceChildren();
  elements.answerPlaceholder.classList.remove('hidden');
  elements.answer.classList.add('hidden');
  elements.revealButton.classList.add('hidden');
  elements.revealButton.classList.remove('button-primary');
  elements.revealButton.classList.add('button-quiet');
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
    setText(elements.trackState, 'Choose playlists to begin');
    setText(elements.playerHeading, 'The floor is yours.');
    setText(elements.trackPosition, 'READY WHEN YOU ARE');
  }
}

function formatTime(milliseconds) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

async function disconnectSpotify() {
  window.clearInterval(pollTimer);
  try {
    await player?.pause();
  } catch {
    // Continue sign-out if playback is already paused or the SDK disconnected.
  }
  try {
    await player?.disconnect();
  } catch {
    // Continue sign-out if the SDK has already disconnected.
  }
  player = null;
  playerDeviceId = '';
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
