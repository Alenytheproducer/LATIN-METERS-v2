import json, re, html, os, subprocess, shutil
from urllib.request import Request, urlopen
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import stft

TRACKS = [
    ("1000 Handz", "Agua", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/agua-1/"),
    ("1000 Handz", "Bounty", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/bounty/"),
    ("1000 Handz", "Magnetic", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/magnetic/"),
    ("1000 Handz", "Bloom", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/bloom-3/"),
    ("1000 Handz", "Touch", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/touch-1/"),
    ("1000 Handz", "Copa", "https://freemusicarchive.org/index.php/music/1000-handz/cc-by-free-to-use-tropical-vibes/copa/"),
    ("1000 Handz", "Moth", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-electronicgaming-instrumentals/moth/"),
    ("JMHBM / Beat Mekanik", "Margaritas", "https://freemusicarchive.org/music/beat-mekanik/single/margaritas/"),
    ("JMHBM / Beat Mekanik", "Honey", "https://freemusicarchive.org/music/beat-mekanik/single/honey-1/"),
    ("JMHBM / Beat Mekanik", "Mirage", "https://freemusicarchive.org/music/beat-mekanik/single/mirage-2/"),
    ("JMHBM / Beat Mekanik", "Pasion Hermosa", "https://freemusicarchive.org/music/beat-mekanik/single/pasion-hermosa/"),
    ("JMHBM / Beat Mekanik", "Escapada", "https://freemusicarchive.org/music/beat-mekanik/single/escapada/"),
    ("Chris Wolverine Matthew", "DONT WORRY", "https://freemusicarchive.org/music/chris-wolverine-matthew/single/dont-worry-1/"),
    ("Elijah_K", "Slow Fire", "https://freemusicarchive.org/music/elijah-k/single/slow-fire/"),
    ("Tadiwanaishe", "La Discoteca", "https://freemusicarchive.org/music/tadiwanaishe/wi-fi/la-discoteca/"),
    ("1000 Handz", "Turqouise Water", "https://freemusicarchive.org/music/1000-handz/cc-by-free-to-use-tropical-vibes/turqouise-water/"),
]

def get_page(url):
    req = Request(url, headers={"User-Agent": "LATIN-METERS-research/1.0"})
    with urlopen(req, timeout=45) as response:
        return response.read().decode("utf-8", "replace")

def download_track(artist, title, page_url, index):
    body = get_page(page_url)
    license_name = "CC0 1.0" if "CC0 1.0 Universal License" in body else ("CC BY 4.0" if "Attribution 4.0 International License" in body else "unverified")
    if license_name == "unverified":
        raise RuntimeError("Track license is not verified as CC BY 4.0 or CC0")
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
        "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", str(wav_path)
    ], check=True)
    return {
        "title": title, "artist": artist, "page": page_url, "audio_url": audio_url,
        "license": license_name,
        "mp3_bytes": mp3_path.stat().st_size, "wav_path": str(wav_path)
    }

def analyze_wav(path):
    sr, audio = wavfile.read(path)
    audio = audio.astype(np.float64)
    if audio.ndim == 1:
        audio = audio[:, None]
    peak = np.max(np.abs(audio)) if audio.size else 0
    if peak > 1.5:
        audio /= peak
    if len(audio) < sr * 8:
        raise RuntimeError("Track shorter than 8 seconds after decoding")
    channel_powers = []
    for channel in range(audio.shape[1]):
        freqs, times, z = stft(audio[:, channel], fs=sr, window="hann",
                               nperseg=8192, noverlap=4096,
                               boundary=None, padded=False)
        channel_powers.append(np.mean(np.abs(z) ** 2, axis=1))
    # Average L/R power; never downmix before analysis, which can cancel
    # out-of-phase stereo content and distort the measured tonal profile.
    power = np.mean(np.vstack(channel_powers), axis=0)
    centers = np.array([20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000], dtype=float)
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
    records, spectra, artists = [], [], []
    for i, (artist, title, page) in enumerate(TRACKS, 1):
        try:
            rec = download_track(artist, title, page, i)
            spectrum = analyze_wav(rec["wav_path"])
            rec["duration_analysis"] = "full track"
            rec["status"] = "analyzed"
            records.append(rec)
            spectra.append(spectrum)
            artists.append(artist)
            print(f"ANALYZED: {title} ({rec['mp3_bytes']} bytes)")
        except Exception as exc:
            records.append({"title": title, "page": page, "status": "failed", "error": str(exc)})
            print(f"FAILED: {title}: {exc}")
    if not spectra:
        raise RuntimeError("No audio tracks could be analyzed")
    matrix = np.vstack(spectra)
    artist_medians = {}
    artist_array = np.array(artists)
    for artist in sorted(set(artists)):
        artist_medians[artist] = np.nanmedian(matrix[artist_array == artist], axis=0)
    artist_matrix = np.vstack(list(artist_medians.values()))
    centers = np.array([20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000], dtype=float).tolist()
    median_curve = np.nanmedian(artist_matrix, axis=0)
    center_array = np.array(centers, dtype=float)
    def group_median(low, high, include_high=False):
        mask = (center_array >= low) & ((center_array <= high) if include_high else (center_array < high))
        return round(float(np.nanmedian(median_curve[mask])), 4)
    result = {
        "profile": "FMA CC BY reggaeton-tagged pilot; not a commercial-industry reference",
        "source": "Free Music Archive; individual track pages and CC BY declarations",
        "artist_count": len(set(r.get("artist") for r in records if r.get("status") == "analyzed")),
        "track_count": len(spectra),
        "track_count_by_artist": {name: int(np.sum(artist_array == name)) for name in sorted(set(artists))},
        "track_records": records,
        "method": "Stereo 44.1 kHz decode; Hann STFT 8192/4096 per channel; average L/R power without downmix; integrate one-third-octave bands; convert to power spectral density; subtract each track's mean band level; compute median per artist, then median across artists with equal artist weight.",
        "band_centers_hz": centers,
        "median_relative_db": np.nanmedian(artist_matrix, axis=0).round(4).tolist(),
        "band_group_median_relative_db": {
            "sub_20_60_hz": group_median(20, 60),
            "low_mid_60_250_hz": group_median(60, 250),
            "high_mid_250_4000_hz": group_median(250, 4000),
            "air_4000_20000_hz": group_median(4000, 20000, True)
        },
        "artist_median_relative_db": {name: values.round(4).tolist() for name, values in artist_medians.items()},
        "p20_relative_db": np.nanpercentile(artist_matrix, 20, axis=0).round(4).tolist(),
        "p80_relative_db": np.nanpercentile(artist_matrix, 80, axis=0).round(4).tolist(),
        "individual_relative_db": matrix.round(4).tolist(),
        "warning": "Small open-license pilot. Do not present as a validated genre-wide reggaeton target."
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
