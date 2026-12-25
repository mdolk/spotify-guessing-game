# Svensktoppen #1 Playlist — Research and Status

## Current status (2026-12-25)

- The encoded playlist is `site/playlists/svensktoppen-ettor.json`, registered in `site/playlists/index.json` as **Svensktoppen #1**.
- It contains **237 tracks** spanning 62 active chart years. The 1983–84 hiatus is omitted. There are no duplicate Spotify URIs; all included entries have a chart-entry date, chart evidence, a Spotify URI, and total-weeks trivia.
- Fifteen unavailable songs were replaced by distinct Svensktoppen #1 songs from the **same year**. These alternatives were selected from the collected weekly chart inventory, then matched and track-page checked on Spotify before the current cooldown. No Spotify searches were made during final assembly after the user instructed us not to call the rate-limited service.
- 1997 has three songs, not four: the collected #1 inventory contained only one additional unused 1997 candidate for the two missing Spotify matches. No song from another year was used to fill the remaining slot.
- The user confirmed the artist-credit discrepancy for **“Counting Miracles”**: chart databases list Malena Ernman and Jerry Williams, while some platform entries promote Malena alone and retain Jerry only in underlying performer credits. The playlist uses the dual-primary-credit Spotify entry `spotify:track:01WFhdDyAb5VS97My3kiLQ` (Spotify page: `https://open.spotify.com/track/01WFhdDyAb5VS97My3kiLQ`, *I decembertid*, 2013). Its provenance retains single-primary-credit variants.
- Existing playlist entries, including **HITSTER - Sweden**, are preserved.

## Playlist data and interpretation

The app requires each track to have `uri`, `title`, and `artist`. This playlist also has `firstReleaseYear`, `trivia`, and research provenance including `rankOneChartDate`, `rankOneDates`, `rankOneWeeks`, `rankOneSource`, `chartAppearanceCount`, `chartAppearanceDates`, `spotifyTrackPage`, and `verificationNotes`.

The field `firstReleaseYear` normally means the earliest official release year in the project README. For this playlist the user chose the **year of the song’s earliest collected Svensktoppen appearance**; later Spotify compilation recordings are acceptable. The playlist’s `releaseYearEvidence` states this. These values are chart-entry years, not claims about original commercial release dates. The selected playlist slot/year is still based on the year of the song’s first #1 date (`rankOneChartDate`).

Trivia uses a Swedish sentence such as `Låten låg på Svensktoppen i 12 veckor.` The number is the count of distinct weekly archive appearance dates, not the number of #1 weeks. Chart-date evidence and its source URL are retained per entry.

## Current rate-limit status

The user reports Spotify MCP is rate-limited until tomorrow and disconnected it. **Do not call Spotify search tools during the cooldown.** The current playlist was built using already-searched and previously page-checked matches, including same-year replacements. Optional follow-up after the service returns is to look for a second unused 1997 #1 replacement, if one can be matched, and update the playlist without changing year or artist/song identity rules.

## Best practices

1. **Prove weekly #1 status from dated chart evidence.** Use Sveriges Radio’s weekly charts or archive sheets, not annual point totals. Store each song’s complete chart appearance dates, rank-one dates, and evidence URLs.
2. **Choose within the first-#1 calendar year.** Select up to four distinct #1 songs per active chart year, prioritizing total chart tenure. Do not pad a short year with tracks from another year. The source inventory contains 514 candidates; the selected year-balanced candidate set had 238 records across 62 active years before Spotify matching.
3. **Treat Spotify results as leads, not proof.** Search sequentially; verify the exact candidate against its Spotify track page. Later compilations are acceptable when the recording/song and credited performer match. Record title variants, performer aliases, and primary-credit discrepancies. Do not guess based on a matching title alone.
4. **Stop on rate limits.** A 429, interrupted request, missing tool, or disconnected Spotify MCP is not a `not-found` result. Stop searching until the cooldown is over; never launch parallel retries or retry loops. Do not infer Spotify availability for a new candidate from another candidate’s URI.
5. **Checkpoint by stable identity, never array index.** Use `(firstRankOneDate, chartTitle, chartArtist)` when updating matching records. Write checkpoint JSON atomically. Preserve rejected URI/page evidence and replacement history.
6. **Keep chart metadata separate from recording metadata.** Spotify compilation dates do not establish original release dates. For this project, the user-authorized chart-entry year is in `firstReleaseYear`, with the distinction stated in `releaseYearEvidence`.
7. **Encode and validate privately.** Keep clear-text source and progress files outside the repository. Encode with `scripts/encode_playlist.py`, decode-test the result, verify unique valid Spotify URIs, required fields, rank-one provenance, tenure trivia, and no more than four tracks per first-#1 year. Register the output in `site/playlists/index.json` without removing existing entries.

### Replacements added while Spotify MCP was disconnected

After the initial 221 verified matches were in hand, the user requested same-year alternatives for the 16 `not-found` tracks and prohibited further Spotify searches during the active rate limit. Fifteen slots were replaced using alternate #1 songs from the stored chart inventory **and Spotify matches/page checks already recorded before the cooldown**. No Spotify URI was guessed from a title or newly queried during the cooldown. The replaced original remains recorded in `replacementHistory` in the private checkpoint. The replacements are: 1964 “Lite sentimental”; 1967 “Lyckliga gatan”; 1968 “Kring de små husen i gränderna vid hamnen”; 1970 “Till min syster”; 1971 “Man ska visa lite ömhet mot varandra”; 1972 “Jag vill ha en egen måne” and “Tänk en så’n vacker värld”; 1973 “Ding-dong”; 1974 “Min kärlekssång till dej”; 1976 “C’est la vie” and “Moviestar”; 1977 “Jackpot”; 1979 “Vem får din sång?”; 1980 “Växeln hallå”; and 1997 “Från kust till kust”.

Only one unused 1997 #1 candidate was present in the collected inventory, so the unavailable Henrik Åberg track remains omitted and 1997 has three entries. The recorded candidate inventory is the basis of this decision; do not fill the slot from another year.

## Sources

- Sveriges Radio dated weekly Svensktoppen charts: `https://www.sverigesradio.se/topplista.aspx?programid=2023&date=YYYY-MM-DD`
- Early chart archives include file numbers 3460 onward; later chart years use the dated archive. Example archive: `https://www.sverigesradio.se/Diverse/AppData/Isidor/files/2023/3460.txt`.
- Spotify verification is recorded per song in the private checkpoint and playlist provenance.

## Private working files

- `/tmp/opencode/svensktoppen_spotify_progress.json` — current candidate/match/replacement checkpoint.
- `/tmp/opencode/svensktoppen_tenure_candidates.json` — collected #1-song and weekly chart evidence inventory.
- `/tmp/opencode/svensktoppen.clear.json` — private clear-text playlist used for encoding; do not copy to the public site.
