#!/usr/bin/env python3
"""Discover commercially usable Latin music candidates through Openverse; no audio download."""
import json
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

API = "https://api.openverse.org/v1/audio/"
QUERIES = ["reggaeton", "dembow", "latin urban", "urbano latino", "reggaeton instrumental"]
OUT = Path("openverse_latin_scan")
LICENSES = {"cc0", "by"}

def fetch(query, page=1):
    params = urlencode({
        "q": query,
        "license": "cc0,by",
        "license_type": "commercial",
        "category": "music",
        "filter_dead": "true",
        "page_size": 50,
        "page": page,
    })
    req = Request(API + "?" + params, headers={"User-Agent": "LATIN-METERS-research/1.0"})
    for attempt in range(4):
        try:
            with urlopen(req, timeout=45) as response:
                return json.load(response)
        except (HTTPError, URLError, TimeoutError) as exc:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)

def main():
    OUT.mkdir(exist_ok=True)
    unique = {}
    search_summary = []
    for query in QUERIES:
        payload = fetch(query)
        results = payload.get("results", [])
        search_summary.append({
            "query": query,
            "result_count": payload.get("result_count", 0),
            "returned": len(results),
            "page_count": payload.get("page_count", 0),
        })
        for item in results:
            lic = (item.get("license") or "").lower()
            if lic not in LICENSES:
                continue
            key = item.get("id") or item.get("foreign_landing_url")
            if not key:
                continue
            unique[key] = {
                "id": item.get("id"),
                "title": item.get("title"),
                "creator": item.get("creator"),
                "provider": item.get("provider"),
                "source": item.get("source"),
                "license": lic,
                "license_version": item.get("license_version"),
                "license_url": item.get("license_url"),
                "foreign_landing_url": item.get("foreign_landing_url"),
                "audio_url": item.get("url"),
                "duration_ms": item.get("duration"),
                "filetype": item.get("filetype"),
                "matched_queries": sorted(set(
                    (unique.get(key, {}).get("matched_queries", []) + [query])
                )),
                "attribution": item.get("attribution"),
            }
        time.sleep(0.4)
    rows = sorted(unique.values(), key=lambda x: (x["creator"] or "", x["title"] or ""))
    (OUT / "candidates.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
    summary = {
        "queries": search_summary,
        "unique_candidates": len(rows),
        "license_filter": "CC0 and CC BY only; API filter additionally requests commercial-use permission.",
        "warning": "Openverse is a discovery index and does not verify individual licenses. Verify each original source page, creator, license version, and reuse terms before downloading or analyzing audio.",
        "downloaded_audio": False,
    }
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    for row in rows[:50]:
        print(f'{row["title"]} | {row["creator"]} | {row["license"]} | {row["foreign_landing_url"]}')

if __name__ == "__main__":
    main()
