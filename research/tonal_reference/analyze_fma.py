import json, re, html, os, subprocess, shutil
from urllib.request import Request, urlopen
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import stft

TRACKS = [
    ("Agua", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/agua-1/"),
    ("Bounty", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/bounty/"),
    ("Magnetic", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/magnetic/"),
    ("Bloom", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/bloom-3/"),
    ("Touch", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/touch-1/"),
    ("Copa", "https://freemusicarchive.org/index.php/music/1000-handz/cc-by-free-to-use-tropical-vibes/copa/"),
    ("Moth", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-electronicgaming-instrumentals/moth/"),
]

def get_page(url):
    req = Request(url, headers={"User-Agent": "LATIN-METERS-research/1.0"})
    with urlopen(req, timeout=45) as response:
        return response.read().decode("utf-8", "replace")

def download_track(title, page_url, index):
    body = get_page(page_url)
    license_ok = ("Attribution 4.0 International License" in body or "CC BY" in body)
    normalized = html.unescape(body).replace("\\/", "/")
    key = '"fileUrl":"'
    position = normalized.find(key)
    if position < 0:
        raise RuntimeError("FMA page did not expose a direct fileUrl")
    start = position + len(key)
    end = normalized.find('"', start)
    audio_url = html.unescape(normalized[start:end])
    if not audio_url.startswith("https://files.freemusicarchive.org/"):
        raise RuntimeError("Unexpected audio host: " + audio_url[:100])
    audio_dir = Path("audio")
    audio_dir.mkdir(exist_ok=True)
    mp3_path = audio_dir / f"{index:02d}.mp3"
    req = Request(audio_url, headers={"User-Agent": "LATIN-METERS-research/1.0"})
    with urlopen(req, timeout=90) as response, open(mp3_path, "wb") as out:
        shutil.copyfileobj(response, out)
    if mp3_path.stat().st_size < 10000:
        raise RuntimeError("Downloaded file is unexpectedly small")
    wav_path = audio_dir / f"{index:02d}.wav"
    subprocess.run([
        "ffmpeg", "-y", "-v", "error", "-i", str(mp3_path),
        "-ac", "1", "-ar", "44100", "-c:a", "pcm_f32le", str(wav_path)
    ], check=True)
    return {
        "title": title, "page": page_url, "audio_url": audio_url,
        "license_cc_by_page_marker": license_ok,
        "mp3_bytes": mp3_path.stat().st_size, "wav_path": str(wav_path)
    }

def analyze_wav(path):
    sr, audio = wavfile.read(path)
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    audio = audio.astype(np.float64)
    peak = np.max(np.abs(audio)) if len(audio) else 0
    if peak > 1.5:
        audio /= peak
    if len(audio) < sr * 8:
        raise RuntimeError("Track shorter than 8 seconds after decoding")
    freqs, times, z = stft(audio, fs=sr, window="hann", nperseg=8192,
                           noverlap=4096, boundary=None, padded=False)
    power = np.mean(np.abs(z) ** 2, axis=1)
    centers = 31.5 * (2 ** (np.arange(1, 29) / 3))
    rows = []
    for center in centers:
        lo, hi = center / (2 ** (1/6)), center * (2 ** (1/6))
        mask = (freqs >= lo) & (freqs < hi)
        if np.any(mask):
            band_power = np.sum(power[mask])
            density = band_power / (hi - lo)
            rows.append(10 * np.log10(max(density, 1e-20)))
        else:
            rows.append(float("nan"))
    values = np.array(rows, dtype=float)
    valid = np.isfinite(values)
    values[valid] -= np.mean(values[valid])
    return values

def main():
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg is required")
    records, spectra = [], []
    for i, (title, page) in enumerate(TRACKS, 1):
        try:
            rec = download_track(title, page, i)
            spectrum = analyze_wav(rec["wav_path"])
            rec["duration_analysis"] = "full track"
            rec["status"] = "analyzed"
            records.append(rec)
            spectra.append(spectrum)
            print(f"ANALYZED: {title} ({rec['mp3_bytes']} bytes)")
        except Exception as exc:
            records.append({"title": title, "page": page, "status": "failed", "error": str(exc)})
            print(f"FAILED: {title}: {exc}")
    if not spectra:
        raise RuntimeError("No audio tracks could be analyzed")
    matrix = np.vstack(spectra)
    centers = (31.5 * (2 ** (np.arange(1, 29) / 3))).tolist()
    result = {
        "profile": "FMA CC BY reggaeton-tagged pilot; not a commercial-industry reference",
        "source": "Free Music Archive; individual track pages and CC BY declarations",
        "artist_count": 1,
        "track_count": len(spectra),
        "track_records": records,
        "method": "Mono 44.1 kHz decode; Hann STFT 8192/4096; average frame power; integrate one-third-octave bands; convert to dB density; subtract each track's mean band level; aggregate tracks equally.",
        "band_centers_hz": centers,
        "median_relative_db": np.nanmedian(matrix, axis=0).round(4).tolist(),
        "p20_relative_db": np.nanpercentile(matrix, 20, axis=0).round(4).tolist(),
        "p80_relative_db": np.nanpercentile(matrix, 80, axis=0).round(4).tolist(),
        "individual_relative_db": matrix.round(4).tolist(),
        "warning": "Small pilot from one artist only. Do not present as a validated genre-wide reggaeton target."
    }
    with open("tonal_reference_pilot.json", "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    with open("tonal_reference_pilot.csv", "w", encoding="utf-8") as f:
        f.write("center_hz,median_relative_db,p20_relative_db,p80_relative_db\\n")
        for row in zip(centers, result["median_relative_db"], result["p20_relative_db"], result["p80_relative_db"]):
            f.write(",".join(map(str, row)) + "\\n")
    print(f"SUMMARY: analyzed {len(spectra)} unique tracks from {len(set(r.get('artist','1000 Handz') for r in records if r.get('status') == 'analyzed'))} artist(s)")

if __name__ == "__main__":
    main()
