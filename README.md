# Needle Drop

A static Spotify-powered music guessing game. Songs are shuffled for each round and play in the browser. Choose one or more playlists on the round setup screen; their songs are combined and shuffled together, with duplicate Spotify tracks included only once. The **Only validated years** checkbox is checked by default; uncheck it to include songs whose year is unverified. A large question mark stands in for the answer until it is revealed; the placeholder and answer share a fixed-size area so the controls stay put. Revealing the answer shows the title, artist, first-release year (or **Year unverified** when research is incomplete), and trivia, and changes that button into **Play next song** (or a reshuffle action at the end of the round), which can be used before the current song finishes. Choose **Choose playlists** in the player sidebar to return to setup and start a new round. During or after a song, use the seek slider to jump to a section; seeking after the song ends resumes playback from that position. Pause/resume playback with the adjacent control. Answers stay hidden until **Reveal answer** is pressed.

## Requirements

- A Spotify account with **Premium** (required by Spotify for browser playback).
- A Spotify app Client ID from the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
- HTTPS hosting. GitHub Pages works with a free GitHub account when the repository is public.

This is a static site in the repository's `site/` folder: no build step, application backend, or Spotify client secret is needed. A GitHub Actions workflow publishes that folder to GitHub Pages. Spotify sign-in uses Authorization Code with PKCE. The Client ID is public by design; never put a Spotify client secret in this repository.

## Set up Spotify

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app. If your app is in Development Mode, add the Spotify account you will use to the app's allowed users; playback also requires that account to have Premium.
2. In the app settings, add the deployed site URL as a **Redirect URI**, exactly as shown in the app. For this repository, the expected URL is:

   ```text
   https://mdolk.github.io/spotify-guessing-game/
   ```

   If you use a different Pages URL or a custom domain, register that exact URL instead. Keep the trailing slash if it appears in the app.
3. Copy the app's **Client ID**. Do not copy or publish a client secret.

## Publish with GitHub Pages

1. Push the contents of this repository to the `main` branch on GitHub.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The workflow in `.github/workflows/pages.yml` uploads `site/` in a build job, then deploys it from a separate dependent job. This separation also avoids an intermittent GitHub artifact-visibility race. It runs when changes are pushed to `main`; you can also run it manually from the repository's **Actions** tab.
5. Wait for the Pages workflow to finish, then open the Pages URL over HTTPS.
6. Paste your Spotify Client ID into the app and choose **Connect Spotify**. On the Spotify consent screen, approve access. The app returns to the registered Pages URL and starts the browser player.

The browser player may take a few seconds to report **Browser player ready**. Choose one or more playlists, start the round, then start each track manually. Keep the app page open while playing.

## Add playlists

Playlist definitions are obfuscated JSON files under `site/playlists/`. Register each file in `site/playlists/index.json`:

```json
{
  "playlists": [
    {
      "id": "friday",
      "title": "Friday night",
      "file": "friday.json",
      "songCount": 1,
      "firstYear": 1975,
      "lastYear": 1975
    }
  ]
}
```

First create a **clear-text source file outside the repository** (for example, `/tmp/friday.clear.json`). Each track needs a Spotify URI, title, artist, and trivia to show after revealing the answer. Include `firstReleaseYear` when the earliest official release year is verified; otherwise omit it and the game will show **Year unverified**. Provenance fields are optional:

```json
{
  "title": "Friday night",
  "tracks": [
    {
      "uri": "spotify:track:4u7EnebtmKWzUH433cf5Qv",
      "title": "Bohemian Rhapsody",
      "artist": "Queen",
      "firstReleaseYear": 1975,
      "trivia": "Queen built the song’s operatic middle from layers of vocal overdubs.",
      "firstReleaseYearSourceUrl": "https://www.example.org/song-release-history",
      "releaseYearEvidence": "Source identifies the 1975 original single release.",
      "triviaSource": "Music history reference",
      "triviaSourceUrl": "https://www.example.org/song-trivia"
    }
  ]
}
```

Convert that source into the public, obfuscated playlist file:

```sh
python3 scripts/encode_playlist.py < /tmp/friday.clear.json > site/playlists/friday.json
```

Then add its readable name, filename, and summary metadata to `site/playlists/index.json` as shown above. Set `songCount` to the number of tracks and `firstYear`/`lastYear` to the lowest/highest known `firstReleaseYear` in the playlist (use `null` if no years are known). These summary values are displayed in playlist setup; the app validates and plays the full track data from the playlist file. The encoder emits a versioned wrapper containing base64 of the UTF-8 JSON bytes XORed with the repeating key `needle-drop-v1`; the app decodes it in the browser. The key and decoder are public, so this only discourages casual spoilers—it is not encryption or protection for sensitive information.

Use a Spotify track URI (`spotify:track:…`), an `open.spotify.com/track/…` link, or the 22-character track ID. Duplicate track URIs are rejected. Set `firstReleaseYear` to the song’s **earliest official release** (including an earlier single release), not a copyright notice or a reissue/remaster/compilation date. Spotify album release dates can refer to later editions, so verify this year from a reliable source. If research cannot verify the year, omit `firstReleaseYear`; the game displays **Year unverified**. The optional `firstReleaseYearSourceUrl`, `releaseYearEvidence`, `triviaSource`, and `triviaSourceUrl` fields preserve research provenance in the encoded payload. The sample playlist includes years and trivia and can be replaced or removed.

Tracks from all selected playlists are shuffled together for a round, with duplicate Spotify track URIs deduplicated. Every unique entry is played once per round. Once the selected mix is exhausted, **Shuffle & play again** creates a new order. Titles, artists, years, and trivia are obfuscated in the public files, but anyone can decode them using the published app code and key; this is a casual-spoiler deterrent, not a way to keep answers secret.

### Spotify MCP for playlist creation

The [spotify-mcp server](https://github.com/darrenjaworski/spotify-mcp) is a useful tool when researching tracks and creating Spotify playlists. Its search tool can find candidate tracks and Spotify URIs. Search is rate-limited, so make one request at a time and avoid parallel retries. A `429` response means stop and honor the server's retry delay.

To check the current search response directly, run this one-request MCP probe in a shell with your Spotify app credentials. This performs a real Spotify search—it is not a passive status check and may count against the rate limit. Replace the example credentials locally; do not commit real credentials or paste them into chat. The redirect URI must also be registered for your Spotify app:

```bash
printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1.0"}}}\n{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"spotify_search","arguments":{"query":"Daft Punk","type":"track","limit":5}}}\n' | \
SPOTIFY_CLIENT_ID="your_id" \
SPOTIFY_CLIENT_SECRET="your_secret" \
SPOTIFY_REDIRECT_URI="http://127.0.0.1:3000/callback" \
npx -y @darrenjaws/spotify-mcp
```

If the probe reports a rate limit, do not immediately rerun it; wait for the indicated cooldown before searching again.

## Local preview

Because the app fetches JSON files and Spotify OAuth requires a registered web redirect, opening `site/index.html` directly as a `file://` URL is not supported. For a local preview, use a local static web server and register a callback URL Spotify accepts (HTTPS or a loopback address such as `http://127.0.0.1`) in the app settings. The deployed GitHub Pages site is the intended setup.

Run the UI and playback state-transition tests with:

```sh
node --test site/state-machines.test.mjs
```

## Troubleshooting

- **Redirect URI mismatch:** the URI in Spotify's app settings must exactly match the one shown on the connect screen, including path and trailing slash.
- **Browser player does not become ready:** confirm the account is Premium, allow audio for the site, keep the tab open, and try a current desktop browser.
- **Track will not start:** check that the Spotify track is available to your account and that the app received playback permissions. Spotify may also impose playback restrictions by account or region.
- **A playlist does not appear:** make sure its file is listed in `site/playlists/index.json`, the JSON is valid, and the filename is inside `site/playlists/`.

## Privacy note

OAuth tokens are kept in this browser tab's session storage and cleared when you disconnect. The Client ID is saved in local storage for convenience. Playlist data and source code are public on GitHub Pages; do not put secrets or private information in them.
