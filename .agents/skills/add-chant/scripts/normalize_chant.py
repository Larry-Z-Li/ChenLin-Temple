#!/usr/bin/env python3
"""Encode a chant as AAC .m4a at the house target loudness (−24.13 LUFS)."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

# Matched to om-mani-padme-hum.m4a (measured once; do not re-read that file).
TARGET_I = -24.13
LOUDNORM_JSON = re.compile(r"\{\s*\"input_i\"\s*:.*?\}", re.DOTALL)


def run(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, check=False)


def measure_i(path: Path) -> float:
    r = run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            str(path),
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
            "-f",
            "null",
            "-",
        ]
    )
    blob = r.stderr + r.stdout
    m = LOUDNORM_JSON.search(blob)
    if not m:
        raise RuntimeError(f"loudnorm JSON not found for {path}\n{blob[-2000:]}")
    return float(json.loads(m.group(0))["input_i"])


def encode(src: Path, dst: Path, gain_db: float) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    r = run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-i",
            str(src),
            "-af",
            f"volume={gain_db:.2f}dB",
            "-c:a",
            "aac",
            "-b:a",
            "96k",
            "-ar",
            "44100",
            "-ac",
            "2",
            str(dst),
        ]
    )
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-2000:] or "ffmpeg encode failed")


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path, help="input audio (mp3/m4a/…)")
    p.add_argument("output", type=Path, help="output .m4a path")
    args = p.parse_args()
    src, dst = args.source, args.output
    if not src.is_file():
        print(f"error: source not found: {src}", file=sys.stderr)
        return 1

    print(f"measuring source: {src}")
    src_i = measure_i(src)
    print(f"  input_i = {src_i:.2f} LUFS")
    gain = TARGET_I - src_i
    print(f"gain = {gain:.2f} dB (target {TARGET_I} LUFS) → {dst}")
    encode(src, dst, gain)
    out_i = measure_i(dst)
    print(f"output input_i = {out_i:.2f} LUFS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
