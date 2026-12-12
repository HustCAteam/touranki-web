#!/usr/bin/env python3
"""Build short mono PCM WAVs with Python 3 and FFmpeg (Vorbis decoder).

Uses the original, checksum-pinned archives in assets/audio. Downloads missing
archives from Kenney; expiring download URLs are never stored in the project.
"""
from __future__ import annotations

from array import array
from hashlib import sha256
from io import BytesIO
import json
from math import copysign, exp, pi, sin, sqrt, tanh, tau
from pathlib import Path
from random import Random
import subprocess
import sys
from urllib.error import URLError
from urllib.request import HTTPCookieProcessor, Request, build_opener
import wave
from zipfile import ZipFile

WEB = Path(__file__).resolve().parents[1]
SOURCE = WEB / "assets" / "audio"
OUTPUT = WEB / "public" / "audio"
RATE = 24000
MS = RATE // 1000
ARCHIVES = {
    "casino-audio": "f36250766ac5bc378c13708ddf12a23a8e54a3251f8d482c7536e51b5dbafa18",
    "impact-sounds": "029d734af1582474edf3a694d1b0cebc97c1c152f2f39fa34d4c2bafc5de77f8",
}
# Cue: source stem, start/end in ms, target loudest 20 ms RMS (dBFS).
# Keep one shuffle, one short rattle and the first bounce of the throw; the
# presentation clock, not the recording, controls the next contact.
CLIPS = {
    "casino-audio": {
        "open": ("card-shuffle", 130, 360, -24),
        "deal": ("card-slide-1", 134, 255, -26),
        "grab": ("dice-grab-1", 399, 591, -26),
        "shake": ("dice-shake-1", 310, 549, -26),
        "die": ("dice-throw-1", 29, 210, -22),
        "land": ("chip-lay-1", 42, 154, -26),
        "slide": ("card-shove-1", 113, 404, -25),
        "flip": ("card-place-2", 137, 302, -23),
        "fan": ("card-fan-1", 272, 630, -25),
        "discard": ("card-place-1", 134, 282, -24),
    },
    "impact-sounds": {
        "turn": ("impactBell_heavy_004", 0, 201, -26),
        "equip": ("impactWood_light_000", 0, 138, -24),
        "hit": ("impactPunch_medium_000", 12, 263, -20),
        "heavy": ("impactPunch_heavy_000", 18, 433, -18),
        "guard": ("impactMetal_light_001", 0, 156, -26),
    },
}


def archive(slug: str) -> ZipFile:
    path = SOURCE / f"{slug}.zip"
    if path.exists():
        data = path.read_bytes()
    else:
        client = build_opener(HTTPCookieProcessor())
        client.addheaders = [
            ("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36"),
            ("Referer", f"https://kenney.nl/assets/{slug}"),
        ]
        key = f"assets/{slug}".encode().hex()
        request = Request(f"https://kenney.nl/download-link/{key}", headers={"Accept": "application/json"})
        try:
            with client.open(request, timeout=15) as response:
                url = json.load(response)["url"]
            with client.open(url, timeout=30) as response:
                data = response.read()
        except URLError as exc:
            raise SystemExit(f"Kenney download failed: {slug} ({exc.reason})") from None
    if sha256(data).hexdigest() != ARCHIVES[slug]:
        raise SystemExit(f"Unexpected SHA-256 for {slug}; not using this archive")
    if not path.exists():
        path.write_bytes(data)
    return ZipFile(BytesIO(data))


def decode(ogg: bytes, start: int, end: int) -> array:
    # Remove subsonic energy before measuring, particularly on punch samples.
    pcm = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", "pipe:0", "-af", "highpass=f=55",
        "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1",
    ], input=ogg)
    samples = array("f", pcm[start * MS * 4:end * MS * 4])
    if sys.byteorder != "little":
        samples.byteswap()
    if len(samples) != (end - start) * MS:
        raise ValueError("Clip extends beyond decoded source")
    return samples


def opening(shuffle: array) -> array:
    # Short D–A–E voicing over the first riffle; a single playback voice.
    notes = ((0, 293.665), (37, 440), (68, 659.255))
    peak = max(map(abs, shuffle))
    mix = array("f", [0]) * (650 * MS)
    for i in range(len(shuffle)):
        mix[i] = shuffle[i] / peak * min(1, (len(shuffle) - i) / (36 * MS))
    for delay, hz in notes:
        for i in range(delay * MS, len(mix)):
            t = (i - delay * MS) / RATE
            mix[i] += 0.085 * min(1, t * 150) * exp(-7.5 * t) * sin(tau * hz * t)
    return mix


def sweep(duration: int, low: int, high: int) -> array:
    # Original rushing-air texture: a moving band of deterministic noise.
    rng = Random(duration)
    bass = treble = 0.0
    samples = array("f")
    for i in range(duration * MS):
        t = i / (duration * MS)
        hz = low + (high - low) * sin(pi * t) ** 2
        noise = 2 * rng.random() - 1
        treble += (noise - treble) * (1 - exp(-tau * hz / RATE))
        bass += (noise - bass) * (1 - exp(-tau * hz / (RATE * 4)))
        samples.append((treble - bass) * sin(pi * t) ** 2)
    return samples


def limit(x: float) -> float:
    # Soft knee on the isolated spikes in the rattle and paper recordings.
    if abs(x) <= 0.22:
        return x
    return copysign(0.22 + 0.1 * tanh((abs(x) - 0.22) / 0.1), x)


def export(cue: str, samples: array, target_db: int) -> int:
    # Click-free edges with a short attack so chip, bell and wood retain their
    # initial transients. Independent peak ceiling leaves room for polyphony.
    for i in range(MS // 2):
        samples[i] *= i / (MS // 2)
    for i in range(18 * MS):
        samples[-1 - i] *= i / (18 * MS)
    window = 20 * MS
    rms = sqrt(max(sum(x * x for x in samples[i:i + window])
                   for i in range(0, len(samples) - window + 1, 5 * MS)) / window)
    gain = 10 ** (target_db / 20) / rms
    pcm = array("h", (round(limit(x * gain) * 32767) for x in samples))
    if sys.byteorder != "little":
        pcm.byteswap()
    path = OUTPUT / f"{cue}.wav"
    with wave.open(str(path), "wb") as stream:
        stream.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        stream.writeframes(pcm)
    return path.stat().st_size


def main() -> None:
    SOURCE.mkdir(parents=True, exist_ok=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    total = 0
    credits = []
    for slug, clips in CLIPS.items():
        with archive(slug) as pack:
            license_text = pack.read("License.txt").decode().strip().replace("\r", "")
            sources = [f"{cue}.wav: {stem}.ogg" for cue, (stem, *_) in clips.items()]
            credits.append("\n".join([f"https://kenney.nl/assets/{slug}", *sources, "", license_text]))
            for cue, (stem, start, end, level) in clips.items():
                clip = decode(pack.read(f"Audio/{stem}.ogg"), start, end)
                total += export(cue, opening(clip) if cue == "open" else clip, level)
    total += export("move", sweep(182, 270, 1320), -28)
    total += export("attack", sweep(135, 530, 3400), -23)
    credits.append("Original synthesis: move.wav, attack.wav and the chord in open.wav.")
    (OUTPUT / "LICENSE.txt").write_text("\n\n".join(credits) + "\n", encoding="utf-8")
    print(f"Generated mono {RATE} Hz 16-bit PCM WAVs ({total:,} bytes)")


if __name__ == "__main__":
    main()
