# Exporting a Spotify playlist with Chrome DevTools

This note documents a browser-based way to export the tracks of a public Spotify playlist when the Spotify MCP `get_playlist` response does not include track details and Spotify's public embed exposes only a partial list.

The approach reads Spotify's **rendered playlist tracklist** from the page DOM while scrolling its own scroll container. It does not use playback controls, press Next, or include Spotify's recommendations.

## Requirements

- Chrome DevTools MCP connected to a browser with the Spotify playlist page open.
- The playlist page should have finished loading. A public playlist can usually be read without signing in; sign-in may be needed for some pages or browser setups.
- Know the expected song count from the playlist page (for example, the page header may say `308 songs`).

## Procedure

1. List browser pages and select the page whose URL is the target playlist. Do not assume the page ID: it may differ between sessions. If needed, open the playlist in a new page first.
2. Take an accessibility snapshot to confirm the playlist title and expected count.
3. Run the extraction script below with `evaluate_script` on that page. Pass a `filePath` outside the repo (for example `/tmp/opencode/playlist-export.json`) if the DevTools MCP supports saving the result to a file.
4. Validate the saved JSON: the number of tracks should match the expected count; positions should be consecutive from 1; each ID should be a 22-character Spotify ID; and URIs should match the IDs.

## Extraction script

Pass this function as the `function` argument to Chrome DevTools MCP's `evaluate_script` tool. Change `expectedCount` to the page's reported count. The script returns a JSON object containing the playlist identity and ordered tracks.

```js
async () => {
  const expectedCount = 308;
  const root = document.querySelector('[data-testid="playlist-tracklist"]');
  if (!root) return { error: 'Spotify playlist tracklist not found' };

  // Find the scrollable ancestor containing the playlist, not the page's
  // recommendation section or a track row.
  let scroller = null;
  for (let element = root; element; element = element.parentElement) {
    const overflowY = getComputedStyle(element).overflowY;
    if ((overflowY === 'scroll' || overflowY === 'auto') &&
        element.scrollHeight > element.clientHeight + 100) {
      scroller = element;
      break;
    }
  }
  if (!scroller) return { error: 'Scrollable playlist container not found' };

  const originalScrollTop = scroller.scrollTop;
  const maxScrollTop = scroller.scrollHeight - scroller.clientHeight;
  const byPosition = new Map();

  function collectVisiblePlaylistRows() {
    // Scope strictly to the playlist tracklist. Spotify renders recommendations
    // elsewhere on the page; they must not be mistaken for playlist entries.
    for (const row of root.querySelectorAll('[data-testid="tracklist-row"]')) {
      const link = row.querySelector(
        'a[data-testid="internal-track-link"][href*="/track/"]'
      );
      if (!link) continue;

      const match = link.getAttribute('href').match(/\/track\/([^/?]+)/);
      if (!match) continue;

      const cells = [...row.querySelectorAll('[role="gridcell"]')];
      const position = Number((cells[0]?.innerText || '').trim());
      // A numbered position identifies a playlist row and excludes non-track
      // content even if Spotify changes the page layout.
      if (!Number.isInteger(position) || position < 1) continue;

      const artist = [...row.querySelectorAll('a[href^="/artist/"]')]
        .map(anchor => anchor.innerText.trim())
        .filter(Boolean)
        .join(', ');
      const id = match[1];

      byPosition.set(position, {
        order: position,
        id,
        uri: `spotify:track:${id}`,
        title: link.innerText.trim(),
        artist,
      });
    }
  }

  // Scroll in smaller increments to allow lazy-rendered/virtualized rows to
  // enter the DOM. Harvest after each move because not all rows are mounted at
  // once. Adjust the interval if a slower browser needs more time to render.
  for (let top = 0; top <= maxScrollTop; top += 300) {
    scroller.scrollTop = top;
    await new Promise(resolve => requestAnimationFrame(() =>
      requestAnimationFrame(resolve)
    ));
    collectVisiblePlaylistRows();
  }

  scroller.scrollTop = maxScrollTop;
  await new Promise(resolve => setTimeout(resolve, 250));
  collectVisiblePlaylistRows();
  scroller.scrollTop = originalScrollTop;

  const tracks = [...byPosition.values()].sort((a, b) => a.order - b.order);
  return {
    playlistTitle: document.querySelector('main h1')?.innerText?.trim() || '',
    playlistUrl: location.href,
    expectedCount,
    count: tracks.length,
    tracks,
  };
}
```

## Validation checklist

Run these checks on the exported file (replace the path as needed):

```sh
python3 - <<'PY'
import json, re

path = '/tmp/opencode/playlist-export.json'
data = json.load(open(path, encoding='utf-8'))
tracks = data['tracks']
ids = [track['id'] for track in tracks]
positions = [track['order'] for track in tracks]

print('count:', len(tracks), 'expected:', data['expectedCount'])
print('unique IDs:', len(set(ids)))
print('positions consecutive:', positions == list(range(1, len(tracks) + 1)))
print('IDs valid:', all(re.fullmatch(r'[A-Za-z0-9]{22}', value) for value in ids))
print('URIs match IDs:', all(track['uri'] == f"spotify:track:{track['id']}" for track in tracks))
PY
```

For the 308-song **HITSTER - Sweden** playlist, this method returned positions 1–308, with 308 unique, valid track IDs. Keep the raw export outside the repository unless you explicitly intend to commit it.

## Common pitfalls

- **Don't use playback `Next` to enumerate a playlist.** It changes the user's playback state, and playback state may advance into recommendations or other queue content. It may not expose IDs either.
- **Don't scrape all `/track/` links on the page.** Spotify also renders a recommendation section containing track links. Limit extraction to `[data-testid="playlist-tracklist"]` and numbered `[data-testid="tracklist-row"]` entries.
- **Don't trust one accessibility snapshot to contain every entry.** Long pages may virtualize or truncate the accessible tree. Scroll the tracklist and collect rendered rows repeatedly.
- **Avoid relying on Spotify's visible album release/date-added metadata as the song's first release date.** Those dates can describe a reissue or playlist-add date. Use independent sources for release-date research after exporting the accurate track list.
- **Expect selectors to change.** If the script reports that it can't find the playlist tracklist or scroller, inspect the current page with `take_snapshot` and `evaluate_script`, then update selectors based on the DOM rather than broadening extraction to the entire page.

## Researching years and trivia after export

Keep the raw export and an incrementally saved research checkpoint outside the public playlist directory (for example under `/tmp/opencode/`). A checkpoint row should be keyed by playlist position and Spotify track ID so a later session can resume without re-exporting or losing the match between research and recording.

For each track:

1. Use the rendered title, artist, and album name to identify the exact recording, but treat the Spotify album and its date-added column as identification clues only—not release-date evidence. Reissues, remasters, and compilations can have later dates than the original song or single.
2. Look for an independent source that states the original single/song release or original album release, such as a reputable music-history reference or an article with a cited release date. Record `firstReleaseYearSourceUrl` and a short `releaseYearEvidence` note. If the source only establishes an album edition or a later catalog date, mark it as a lead in the checkpoint; do not silently promote it to a verified original year.
3. Find one short song-specific fact in a secondary source (for example Songfacts, a reputable interview/history article, or an encyclopedia article). Store the attribution in `triviaSource`, its URL in `triviaSourceUrl`, and write the claim in `trivia`. If the source is crowdsourced, anecdotal, or otherwise uncertain, say so in the trivia text.
4. Save the checkpoint atomically after each track: write a temporary file, then rename it over the checkpoint. Include a completed/status marker so a resumed session can distinguish researched rows from unresolved rows.
5. Before encoding, validate unique IDs, playlist positions, all required display fields, year/source pairings, and trivia/source pairings. Missing release evidence should remain visibly unverified rather than being filled with Spotify copyright or reissue data.

The four provenance fields above are optional in the app payload. Research metadata is preserved through validation, while only the title, artist, year, and trivia are shown during normal play. A missing `firstReleaseYear` is accepted and displayed as **Year unverified**.
