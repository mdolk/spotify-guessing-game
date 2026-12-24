#!/usr/bin/env python3
"""Obfuscate a clear-text playlist JSON from stdin to the app's versioned format."""

import base64
from datetime import date
import json
import sys


KEY = b"needle-drop-v1"


def main():
    playlist = json.load(sys.stdin)
    if not isinstance(playlist, dict) or not isinstance(playlist.get("tracks"), list):
        raise SystemExit("Playlist JSON must be an object with a tracks array.")

    for index, track in enumerate(playlist["tracks"], start=1):
        if not isinstance(track, dict):
            raise SystemExit(f"Track {index} must be a JSON object.")
        if not all(isinstance(track.get(field), str) and track[field].strip()
                   for field in ("uri", "title", "artist")):
            raise SystemExit(f"Track {index} needs non-empty uri, title, and artist fields.")
        if "trivia" in track and not isinstance(track["trivia"], str):
            raise SystemExit(f"Track {index} trivia must be a string when provided.")
        year = track.get("firstReleaseYear")
        if year is not None and (not isinstance(year, int) or isinstance(year, bool) or not 1877 <= year <= date.today().year):
            raise SystemExit(f"Track {index} firstReleaseYear must be a numeric year (for example, 1975) when provided.")
        for field in ("firstReleaseYearSourceUrl", "releaseYearEvidence", "triviaSource", "triviaSourceUrl"):
            if field in track and not isinstance(track[field], str):
                raise SystemExit(f"Track {index} {field} must be a string when provided.")

    raw = json.dumps(playlist, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    obfuscated = bytes(byte ^ KEY[index % len(KEY)] for index, byte in enumerate(raw))
    result = {
        "version": 1,
        "encoding": "xor-base64",
        "data": base64.b64encode(obfuscated).decode("ascii"),
    }
    json.dump(result, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
