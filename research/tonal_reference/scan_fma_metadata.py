#!/usr/bin/env python3
"""Scan FMA metadata for Latin/urban candidates; no audio is downloaded."""
import ast
import hashlib
import json
import os
import re
import zipfile
from pathlib import Path
from urllib.request import Request, urlopen

import pandas as pd

URL = "https://os.unil.cloud.switch.ch/fma/fma_metadata.zip"
EXPECTED_SHA1 = "f0df49ffe5f2a6008d7dc83c6915b31835dfe733"
ZIP_PATH = Path("fma_metadata.zip")
OUT = Path("fma_catalog_scan")
TERMS = ("reggaeton", "reggaetón", "dembow", "latin urban", "urbano latino",
         "latin hip hop", "latin rap", "latin pop", "latin dance", "dancehall")
ALLOWED = ("cc by 4.0", "cc by 3.0", "cc0", "public domain")

def download():
    if ZIP_PATH.exists():
        return
    req = Request(URL, headers={"User-Agent": "LATIN-METERS-research/1.0"})
    with urlopen(req, timeout=180) as response, ZIP_PATH.open("wb") as f:
        while True:
            block = response.read(1024 * 1024)
            if not block:
                break
            f.write(block)
    digest = hashlib.sha1(ZIP_PATH.read_bytes()).hexdigest()
    if digest != EXPECTED_SHA1:
        raise RuntimeError(f"Metadata checksum mismatch: {digest}")

def parse_list(value):
    if isinstance(value, list):
        return value
    if pd.isna(value):
        return []
    try:
        parsed = ast.literal_eval(str(value))
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []

def main():
    download()
    OUT.mkdir(exist_ok=True)
    with zipfile.ZipFile(ZIP_PATH) as zf:
        name = next(n for n in zf.namelist() if n.endswith("/tracks.csv") or n == "tracks.csv")
        with zf.open(name) as f:
            df = pd.read_csv(f, index_col=0, header=[0, 1], low_memory=False)

    def col(group, field, default=""):
        key = (group, field)
        return df[key] if key in df.columns else pd.Series(default, index=df.index)

    genre_text = col("track", "genre_top").fillna("").astype(str)
    license_text = col("track", "license").fillna("").astype(str)
    track_genres = col("track", "genres").map(parse_list)
    track_tags = col("track", "tags").map(parse_list)
    artist_tags = col("artist", "tags").map(parse_list)
    album_tags = col("album", "tags").map(parse_list)
    title = col("track", "title").fillna("").astype(str)
    artist = col("artist", "name").fillna("").astype(str)

    def text_for(i):
        vals = [genre_text.loc[i], title.loc[i], artist.loc[i]]
        vals += [str(x) for x in track_genres.loc[i] + track_tags.loc[i] +
                 artist_tags.loc[i] + album_tags.loc[i]]
        return " ".join(vals).lower()

    corpus = pd.Series({i: text_for(i) for i in df.index})
    hit = corpus.map(lambda s: any(t in s for t in TERMS))
    lic = license_text.str.lower()
    allowed = lic.map(lambda s: any(t in s for t in ALLOWED))
    candidates = df.loc[hit].copy()
    rows = []
    for i in candidates.index:
        rows.append({
            "track_id": int(i),
            "title": str(title.loc[i]),
            "artist": str(artist.loc[i]),
            "genre_top": str(genre_text.loc[i]),
            "license": str(license_text.loc[i]),
            "license_allowed_candidate": bool(allowed.loc[i]),
            "matched_terms": "; ".join(t for t in TERMS if t in corpus.loc[i]),
            "track_genres": json.dumps(track_genres.loc[i], ensure_ascii=False),
            "track_tags": json.dumps(track_tags.loc[i], ensure_ascii=False),
            "artist_tags": json.dumps(artist_tags.loc[i], ensure_ascii=False),
        })
    result = pd.DataFrame(rows).sort_values(
        ["license_allowed_candidate", "artist", "title"], ascending=[False, True, True]
    ) if rows else pd.DataFrame()
    result.to_csv(OUT / "latin_candidates.csv", index=False)
    summary = {
        "dataset_tracks": int(len(df)),
        "candidate_tracks": int(hit.sum()),
        "candidate_allowed_license_metadata": int((hit & allowed).sum()),
        "candidate_other_or_unverified_license": int((hit & ~allowed).sum()),
        "unique_candidate_artists": int(artist[hit].nunique()),
        "terms": list(TERMS),
        "license_note": "Metadata is a discovery filter only. Verify each track's current license on its original FMA page before downloading or using audio.",
        "method_note": "Searches track genre/title/artist and track, album, artist tags; does not download audio."
    }
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print("Top candidate rows:")
    print(result.head(40).to_string(index=False))

if __name__ == "__main__":
    main()
