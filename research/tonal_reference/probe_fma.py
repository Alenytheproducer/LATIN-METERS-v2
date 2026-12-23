import json, re, html
from urllib.request import Request, urlopen

TRACKS = [
    ("Agua", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/agua-1/"),
    ("Bounty", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/bounty/"),
    ("Magnetic", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/magnetic/"),
    ("Bloom", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/bloom-3/"),
    ("Touch", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/touch-1/"),
    ("Turquoise Water", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/turquoise-water/"),
    ("Copa", "https://freemusicarchive.org/index.php/music/1000-handz/cc-by-free-to-use-tropical-vibes/copa/"),
    ("Moth", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-electronicgaming-instrumentals/moth/"),
]

def main():
    results = []
    for title, url in TRACKS:
        item = {"title": title, "page": url, "http_status": None, "audio_urls": [], "page_bytes": 0, "error": None}
        try:
            req = Request(url, headers={"User-Agent": "LATIN-METERS-research/1.0 (open audio metadata probe)"})
            with urlopen(req, timeout=30) as response:
                body = response.read().decode("utf-8", "replace")
                item["http_status"] = response.status
                item["page_bytes"] = len(body)
            patterns = [
                r'https?://[^\\\"\\\'\\s<>]+\\.(?:mp3|ogg|wav|flac)(?:\\?[^\\\"\\'\\s<>]*)?',
                r'https?://files\\.freemusicarchive\\.org/[^\\\"\\'\\s<>]+',
                r'(?:audio|track|download)[^\\n]{0,180}'
            ]
            found = []
            for pattern in patterns:
                found.extend(re.findall(pattern, body, flags=re.I))
            item["audio_urls"] = list(dict.fromkeys(html.unescape(x) for x in found))[:30]
        except Exception as exc:
            item["error"] = str(exc)
        results.append(item)
        print(json.dumps(item, ensure_ascii=False))
    with open("fma_probe.json", "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)

if __name__ == "__main__":
    main()
