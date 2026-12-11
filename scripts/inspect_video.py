#!/usr/bin/env python3
"""
Lightweight Visual + Audio + Transcript Video Inspector for Nextdraft.
Extracts:
  1. hook_0_6s.jpg   (3x2 crisp visual grid of the first 6 seconds)
  2. story_beats.jpg (3x3 crisp visual grid across the full video)
  3. Exact spoken transcript via local whisper-cli ($0.00)
  4. Real cut-pacing & audio-energy telemetry via ffmpeg
Caches outputs in data/media/inspected/<sha1>/ and deletes the raw mp4 afterward (<200KB stored).
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
CACHE_ROOT = os.path.join(PROJECT_ROOT, "data", "media", "inspected")

EXTENDED_PATH = os.pathsep.join(
    p
    for p in [
        *(["/opt/homebrew/bin", "/usr/local/bin"] if sys.platform == "darwin" else []),
        os.path.expanduser("~/.local/bin"),
        os.environ.get("PATH", ""),
    ]
    if p
)
ENV = {**os.environ, "PATH": EXTENDED_PATH}

WHISPER_MODELS = [
    os.path.expanduser("~/.cache/hyperframes/whisper/models/ggml-small.en.bin"),
    os.path.expanduser("~/.cache/whisper/ggml-small.en.bin"),
    os.path.expanduser("~/.cache/whisper/ggml-base.en.bin"),
]


def run(cmd, timeout=90, check=False):
    return subprocess.run(
        cmd,
        env=ENV,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=timeout,
        check=check,
    )


def find_whisper_model():
    for m in WHISPER_MODELS:
        if os.path.exists(m):
            return m
    return None


def probe_video(video_path):
    r = run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "json",
            video_path,
        ],
        timeout=20,
    )
    try:
        j = json.loads(r.stdout or "{}")
        stream = (j.get("streams") or [{}])[0]
        w = int(stream.get("width") or 0)
        h = int(stream.get("height") or 0)
        dur = float((j.get("format") or {}).get("duration") or 0.0)
        return w, h, dur
    except Exception:
        return 0, 0, 0.0


def build_contact_sheet(video_path, timestamps, cols, rows, out_jpg):
    """Extract exact frames at given timestamps and tile them into one compact JPEG."""
    tmp_dir = tempfile.mkdtemp(prefix="nextdraft-frames-")
    try:
        extracted = []
        for idx, ts in enumerate(timestamps):
            frame_path = os.path.join(tmp_dir, f"f_{idx:02d}.jpg")
            r = run(
                [
                    "ffmpeg",
                    "-y",
                    "-ss",
                    f"{max(0.0, ts):.2f}",
                    "-i",
                    video_path,
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=360:-2:flags=lanczos",
                    "-q:v",
                    "4",
                    frame_path,
                ],
                timeout=20,
            )
            if r.returncode == 0 and os.path.exists(frame_path):
                extracted.append(frame_path)

        if not extracted:
            return False

        # Pad to cols*rows if fewer frames were extracted
        total_slots = cols * rows
        while len(extracted) < total_slots:
            extracted.append(extracted[-1])

        # Re-sequence cleanly for image2 input
        seq_dir = os.path.join(tmp_dir, "seq")
        os.makedirs(seq_dir, exist_ok=True)
        for i, src in enumerate(extracted[:total_slots]):
            shutil.copyfile(src, os.path.join(seq_dir, f"img_{i+1:02d}.jpg"))

        r = run(
            [
                "ffmpeg",
                "-y",
                "-i",
                os.path.join(seq_dir, "img_%02d.jpg"),
                "-filter_complex",
                f"tile={cols}x{rows}:padding=6:margin=6:color=#0b1220",
                "-q:v",
                "4",
                out_jpg,
            ],
            timeout=25,
        )
        return r.returncode == 0 and os.path.exists(out_jpg)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def analyze_pacing_and_audio(video_path, duration_sec):
    # Analyze up to first 120s so long YouTube videos stay super fast
    cap = min(120.0, duration_sec) if duration_sec > 0 else 60.0

    # Scene cuts detection
    scene_res = run(
        [
            "ffmpeg",
            "-i",
            video_path,
            "-t",
            f"{cap:.1f}",
            "-vf",
            "select='gt(scene,0.32)',showinfo",
            "-f",
            "null",
            "-",
        ],
        timeout=45,
    )
    cut_times = [
        float(m)
        for m in re.findall(r"pts_time:([0-9]+(?:\.[0-9]+)?)", scene_res.stderr or "")
    ]
    cuts_count = len(cut_times)
    cuts_per_min = round((cuts_count / cap) * 60.0, 1) if cap > 0 else 0.0
    avg_shot_sec = round(cap / max(1, cuts_count + 1), 2) if cap > 0 else 0.0

    # Audio silence + loudness in a single pass
    aud_res = run(
        [
            "ffmpeg",
            "-i",
            video_path,
            "-t",
            f"{cap:.1f}",
            "-vn",
            "-af",
            "silencedetect=noise=-32dB:d=0.35,volumedetect",
            "-f",
            "null",
            "-",
        ],
        timeout=35,
    )
    stderr = aud_res.stderr or ""
    silences = [
        float(m)
        for m in re.findall(r"silence_duration:\s*([0-9]+(?:\.[0-9]+)?)", stderr)
    ]
    total_silence = sum(silences)
    silence_pct = round(min(100.0, (total_silence / cap) * 100.0), 1) if cap > 0 else 0.0

    mean_m = re.search(r"mean_volume:\s*(-?[0-9]+(?:\.[0-9]+)?)\s*dB", stderr)
    max_m = re.search(r"max_volume:\s*(-?[0-9]+(?:\.[0-9]+)?)\s*dB", stderr)

    return {
        "analyzedWindowSec": round(cap, 1),
        "sceneCuts": cuts_count,
        "cutsPerMinute": cuts_per_min,
        "avgShotLengthSec": avg_shot_sec,
        "firstCutSec": round(cut_times[0], 2) if cut_times else None,
        "silencePercent": silence_pct,
        "meanVolumeDb": float(mean_m.group(1)) if mean_m else None,
        "maxVolumeDb": float(max_m.group(1)) if max_m else None,
    }


def transcribe_audio(video_path, work_dir):
    model = find_whisper_model()
    if not model:
        return ""
    wav_path = os.path.join(work_dir, "audio_16k.wav")
    r = run(
        [
            "ffmpeg",
            "-y",
            "-i",
            video_path,
            "-t",
            "180",
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            wav_path,
        ],
        timeout=40,
    )
    if r.returncode != 0 or not os.path.exists(wav_path):
        return ""

    w = run(["whisper-cli", "-m", model, wav_path], timeout=90)
    if w.returncode != 0:
        return ""
    lines = [ln.strip() for ln in (w.stdout or "").splitlines() if ln.strip()]
    return "\n".join(lines)[:4500]


def inspect(source):
    os.makedirs(CACHE_ROOT, exist_ok=True)
    key = hashlib.sha1(source.strip().encode("utf-8")).hexdigest()[:14]
    out_dir = os.path.join(CACHE_ROOT, key)
    result_file = os.path.join(out_dir, "result.json")
    hook_jpg = os.path.join(out_dir, "hook_0_6s.jpg")
    story_jpg = os.path.join(out_dir, "story_beats.jpg")

    if os.path.exists(result_file) and os.path.exists(hook_jpg) and os.path.exists(story_jpg):
        with open(result_file, "r", encoding="utf-8") as f:
            cached = json.load(f)
            cached["cached"] = True
            return cached

    os.makedirs(out_dir, exist_ok=True)
    tmp_dir = tempfile.mkdtemp(prefix="nextdraft-inspect-")
    try:
        is_local = os.path.exists(source)
        meta = {}
        video_path = source

        if not is_local:
            # 1. Fetch metadata
            m_res = run(
                ["yt-dlp", "--dump-json", "--no-warnings", "--no-playlist", source],
                timeout=30,
            )
            if m_res.returncode == 0 and m_res.stdout.strip():
                try:
                    meta = json.loads(m_res.stdout.strip().splitlines()[0])
                except Exception:
                    meta = {}

            # 2. Download lightweight <=720p video (capped at 180s for long YT videos)
            dl_template = os.path.join(tmp_dir, "video.%(ext)s")
            dl_cmd = [
                "yt-dlp",
                "-f",
                "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[height<=720]/best",
                "--merge-output-format",
                "mp4",
                "--no-warnings",
                "--no-playlist",
                "--download-sections",
                "*0:00-3:00",
                "-o",
                dl_template,
                source,
            ]
            dl = run(dl_cmd, timeout=90)
            if dl.returncode != 0:
                # Fallback without --download-sections (some IG/TikTok extractors prefer full short download)
                dl = run(
                    [
                        "yt-dlp",
                        "-f",
                        "b[height<=720][ext=mp4]/b[ext=mp4]/best",
                        "--no-warnings",
                        "--no-playlist",
                        "-o",
                        dl_template,
                        source,
                    ],
                    timeout=90,
                )

            files = [f for f in os.listdir(tmp_dir) if f.startswith("video.")]
            if not files:
                raise RuntimeError(
                    f"Could not download video from URL: {(dl.stderr or '').strip()[:240]}"
                )
            video_path = os.path.join(tmp_dir, files[0])

        width, height, dur = probe_video(video_path)
        if dur <= 0 and meta.get("duration"):
            dur = float(meta["duration"])

        # Hook timestamps: 6 frames in first 6s (or scaled if video < 6s)
        hook_end = min(6.0, max(1.0, dur - 0.1))
        hook_ts = [round(0.15 + (hook_end - 0.15) * (i / 5.0), 2) for i in range(6)]
        has_hook = build_contact_sheet(video_path, hook_ts, 3, 2, hook_jpg)

        # Story beat timestamps: 9 evenly-spaced frames from 6s to end (or across whole video)
        story_start = min(6.0, dur * 0.15) if dur > 10 else 0.2
        story_end = max(story_start + 0.5, dur - 0.3)
        story_ts = [
            round(story_start + (story_end - story_start) * (i / 8.0), 2)
            for i in range(9)
        ]
        has_story = build_contact_sheet(video_path, story_ts, 3, 3, story_jpg)

        pacing = analyze_pacing_and_audio(video_path, dur)
        transcript = transcribe_audio(video_path, tmp_dir)

        aspect = "9:16 vertical" if height > width else "16:9 horizontal" if width > height else "1:1 square"
        result = {
            "source": source,
            "cached": False,
            "title": str(meta.get("title") or os.path.basename(video_path)),
            "channel": str(meta.get("channel") or meta.get("uploader") or "Unknown"),
            "views": meta.get("view_count"),
            "likes": meta.get("like_count"),
            "durationSec": round(float(meta.get("duration") or dur), 1),
            "resolution": f"{width}x{height}" if width and height else "unknown",
            "aspect": aspect,
            "description": str(meta.get("description") or "")[:600],
            "hookGridPath": hook_jpg if has_hook else None,
            "hookTimestampsSec": hook_ts,
            "storyGridPath": story_jpg if has_story else None,
            "storyTimestampsSec": story_ts,
            "pacing": pacing,
            "transcript": transcript,
        }

        with open(result_file, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2)

        return result
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: inspect_video.py <url_or_path>"}))
        sys.exit(1)
    try:
        out = inspect(sys.argv[1])
        print(json.dumps(out))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
