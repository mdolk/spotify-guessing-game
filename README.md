# Needle Drop

A static Spotify-powered music guessing game. Songs are shuffled for each round and play in the browser. A large question mark stands in for the answer until it is revealed; the placeholder and answer share a fixed-size area so the controls stay put. Revealing the answer changes that button into **Play next song** (or a reshuffle action at the end of the round), which can be used before the current song finishes. During or after a song, use the seek slider to jump to a section; seeking after the song ends resumes playback from that position. Pause/resume playback with the adjacent control. Artist and title stay hidden until **Reveal answer** is pressed.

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
4. The workflow in `.github/workflows/pages.yml` will publish the `site/` folder when changes are pushed to `main`. You can also run it manually from the repository's **Actions** tab.
5. Wait for the Pages workflow to finish, then open the Pages URL over HTTPS.
6. Paste your Spotify Client ID into the app and choose **Connect Spotify**. On the Spotify consent screen, approve access. The app returns to the registered Pages URL and starts the browser player.

The browser player may take a few seconds to report **Browser player ready**. Choose a playlist, then start each track manually. Keep the app page open while playing.

## Add playlists

Playlist definitions are ordinary JSON files under `site/playlists/`. Register each file in `site/playlists/index.json`:

```json
{
  "playlists": [
    {
      "id": "friday",
      "title": "Friday night",
      "file": "friday.json"
    }
  ]
}
```

Create `site/playlists/friday.json` with a `tracks` array:

```json
{
  "title": "Friday night",
  "tracks": [
    {
      "uri": "spotify:track:4u7EnebtmKWzUH433cf5Qv",
      "title": "Bohemian Rhapsody",
      "artist": "Queen"
    }
  ]
}
```

Use a Spotify track URI (`spotify:track:…`), an `open.spotify.com/track/…` link, or the 22-character track ID. Each track needs `title` and `artist`; duplicate track URIs in one playlist are rejected. The example playlist contains three recognizable tracks and can be replaced or removed.

Tracks are shuffled when a playlist is selected. Every entry is played once per round. Once the playlist is exhausted, **Shuffle & play again** creates a new order. Track names are hidden in the interface until revealed, but the static JSON is public and can be inspected by anyone with access to the site; this is a game UI, not a way to keep answers secret.

## Local preview

Because the app fetches JSON files and Spotify OAuth requires a registered web redirect, opening `site/index.html` directly as a `file://` URL is not supported. For a local preview, use a local static web server and register a callback URL Spotify accepts (HTTPS or a loopback address such as `http://127.0.0.1`) in the app settings. The deployed GitHub Pages site is the intended setup.

## Troubleshooting

- **Redirect URI mismatch:** the URI in Spotify's app settings must exactly match the one shown on the connect screen, including path and trailing slash.
- **Browser player does not become ready:** confirm the account is Premium, allow audio for the site, keep the tab open, and try a current desktop browser.
- **Track will not start:** check that the Spotify track is available to your account and that the app received playback permissions. Spotify may also impose playback restrictions by account or region.
- **A playlist does not appear:** make sure its file is listed in `site/playlists/index.json`, the JSON is valid, and the filename is inside `site/playlists/`.

## Privacy note

OAuth tokens are kept in this browser tab's session storage and cleared when you disconnect. The Client ID is saved in local storage for convenience. Playlist data and source code are public on GitHub Pages; do not put secrets or private information in them.
