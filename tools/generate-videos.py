#!/usr/bin/env python3
"""
Generate vertical 9:16 HD (720x1280 @ 30fps) explainer MP4 videos, poster thumbnails,
WebVTT subtitles, and js/data-videos.js manifest for Japan Railway Atlas
from tools/video-scripts.json.

Format (SNS Shorts / TikTok / Reels safe-zone compliant):
  1. Intro (railway hero / region map / vintage chronicle plaque / animated tech diagram)
  2. Insight scene(s) (animated route stops, timelines, comparisons, spotlights)
  3. Outro (key takeaways)
  4. Silent HisatorNotebook Ad End-Card (3.5s, BGM + soft chime only, icon + text only — no app internals)

Usage:
  python3 tools/generate-videos.py                              # Build all videos
  python3 tools/generate-videos.py --id line-tokaido-shinkansen # Build specific video(s)
  python3 tools/generate-videos.py --skip-existing              # Resume missing videos
  python3 tools/generate-videos.py --workers 2                  # Parallel workers
  python3 tools/generate-videos.py --id glossary-gauge --preview-frames /tmp/qa
  python3 tools/generate-videos.py --manifest-only              # Rebuild js/data-videos.js from existing files
"""

import argparse
import asyncio
import base64
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import edge_tts
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_PATH = ROOT / "tools" / "video-scripts.json"
TEMPLATE_PATH = ROOT / "tools" / "video-template.html"
AD_LOGO_HD_PATH = ROOT / "assets" / "hisator-logo-hd.png"
AD_LOGO_FALLBACK_PATH = ROOT / "assets" / "hisator-logo.png"
OUT_DIR = ROOT / "videos"
MANIFEST_JS_PATH = ROOT / "js" / "data-videos.js"

FPS = 30
SR = 48000
WIDTH = 720
HEIGHT = 1280
DEFAULT_VOICE = "ja-JP-NanamiNeural"
DEFAULT_RATE = "+10%"
AD_DURATION_SEC = 3.5

NOTE_FREQ = {
    "C3": 130.81, "D3": 146.83, "E3": 164.81, "F3": 174.61, "G3": 196.00, "A3": 220.00, "B3": 246.94,
    "C4": 261.63, "D4": 293.66, "E4": 329.63, "F4": 349.23, "G4": 392.00, "A4": 440.00, "B4": 493.88,
    "C5": 523.25, "D5": 587.33, "E5": 659.25, "F5": 698.46, "G5": 783.99, "A5": 880.00, "B5": 987.77,
    "C6": 1046.50, "D6": 1174.66, "E6": 1318.51, "G6": 1567.98, "A6": 1760.00,
}

KEY_SEMITONE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": -3}

# Japanese railway-specific reading dictionary so ja-JP-NanamiNeural reads proper nouns & tech terms cleanly
RAILWAY_READINGS = [
    ("大井川鐵道", "おおいがわてつどう"),
    ("官営幌内鉄道", "かんえいほろないてつどう"),
    ("幌内鉄道", "ほろないてつどう"),
    ("阪堺鉄道", "はんかいてつどう"),
    ("箕面有馬電気軌道", "みのおありまでんききどう"),
    ("釧網本線", "せんもうほんせん"),
    ("五能線", "ごのうせん"),
    ("予讃線", "よさんせん"),
    ("土讃線", "どさんせん"),
    ("高徳線", "こうとくせん"),
    ("日豊本線", "にっぽうほんせん"),
    ("久大本線", "きゅうだいほんせん"),
    ("鴨東線", "おうとうせん"),
    ("常磐線", "じょうばんせん"),
    ("山陰本線", "さんいんほんせん"),
    ("函館本線", "はこだてほんせん"),
    ("高山本線", "たかやまほんせん"),
    ("御堂筋線", "みどうすじせん"),
    ("江ノ島電鉄", "えのしまでんてつ"),
    ("箱根登山電車", "はこねとざんでんしゃ"),
    ("広島電鉄", "ひろしまでんてつ"),
    ("伊予鉄道", "いよてつどう"),
    ("四日市あすなろう鉄道", "よっかいちあすなろうてつどう"),
    ("肥薩おれんじ鉄道", "ひさつおれんじてつどう"),
    ("肥薩線", "ひさつせん"),
    ("下灘駅", "しもなだえき"),
    ("下灘", "しもなだ"),
    ("坪尻駅", "つぼじりえき"),
    ("坪尻", "つぼじり"),
    ("大歩危", "おおぼけ"),
    ("幡生", "はたぶ"),
    ("敦賀", "つるが"),
    ("丹那トンネル", "たんなトンネル"),
    ("青函トンネル", "せいかんトンネル"),
    ("関門トンネル", "かんもんトンネル"),
    ("新関門トンネル", "しんかんもんトンネル"),
    ("赤嶺駅", "あかみねえき"),
    ("赤嶺", "あかみね"),
    ("てだこ浦西", "てだこうらにし"),
    ("武雄温泉", "たけおおんせん"),
    ("新函館北斗", "しんはこだてほくと"),
    ("多度津", "たどつ"),
    ("米原", "まいばら"),
    ("三ノ宮", "さんのみや"),
    ("千頭", "せんず"),
    ("川根温泉笹間渡", "かわねおんせんささまど"),
    ("陸蒸気", "おかじょうき"),
    ("軌間", "きかん"),
    ("特殊狭軌", "とくしゅきょうき"),
    ("馬車軌間", "ばしゃきかん"),
    ("標準軌", "ひょうじゅんき"),
    ("狭軌", "きょうき"),
    ("三線軌条", "さんせんきじょう"),
    ("改軌", "かいき"),
    ("複々線", "ふくふくせん"),
    ("交直流", "こうちょくりゅう"),
    ("直流", "ちょくりゅう"),
    ("交流", "こうりゅう"),
    ("気動車", "きどうしゃ"),
    ("振子", "ふりこ"),
    ("十河信二", "そごうしんじ"),
    ("島秀雄", "しまひでお"),
    ("早川徳次", "はやかわのりつぐ"),
    ("辰野金吾", "たつのきんご"),
    ("小林一三", "こばやしいちぞう"),
    ("隈研吾", "くまけんご"),
    ("動態保存", "どうたいほぞん"),
    ("粘着式", "ねんちゃくしき"),
    ("急勾配", "きゅうこうばい"),
    ("宇都宮LRT", "うつのみやエルアールティー"),
    ("D&S列車", "ディーアンドエスれっしゃ"),
    ("SL", "エスエル"),
    ("DX", "ディーエックス"),
    ("ICカード", "アイシーカード"),
    ("JR", "ジェイアール"),
    ("JNR", "ジェイエヌアール"),
    ("Osaka Metro", "オオサカメトロ"),
    ("Suica", "スイカ"),
    ("PASMO", "パスモ"),
    ("ICOCA", "イコカ"),
    ("TOICA", "トイカ"),
    ("SUGOCA", "スゴカ"),
    ("SE車", "エスイーしゃ"),
    ("N700S", "エヌ700エス"),
    ("N700系", "エヌ700けい"),
    ("JY01", "ジェイワイゼロイチ"),
    ("JY26", "ジェイワイにじゅうろく"),
    ("M16", "エムじゅうろく"),
    ("HK-01", "エイチケーゼロイチ"),
    ("IGRいわて銀河鉄道", "アイジーアールいわてぎんがてつどう"),
    ("IRいしかわ鉄道", "アイアールいしかわてつどう"),
]


def transpose(freq: float, semitones: int) -> float:
    return freq * (2.0 ** (semitones / 12.0))


def read_wav_stereo(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        assert sr == SR and sw == 2, f"Unexpected wav format: sr={sr}, sw={sw}"
        raw = wf.readframes(wf.getnframes())
    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch == 1:
        return np.stack([arr, arr], axis=1)
    return arr.reshape(-1, ch)[:, :2]


def write_wav_stereo(path: Path, stereo: np.ndarray) -> None:
    clipped = np.clip(stereo, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def load_ad_assets() -> dict:
    """Load ONLY the HisatorNotebook app icon (no app screenshots / no internal UI)."""
    logo_path = AD_LOGO_HD_PATH if AD_LOGO_HD_PATH.exists() else AD_LOGO_FALLBACK_PATH
    assets = {}
    if logo_path.exists():
        b64 = base64.b64encode(logo_path.read_bytes()).decode("ascii")
        assets["logo"] = f"data:image/png;base64,{b64}"
    return assets


def strip_markup(text: str) -> str:
    return re.sub(r"</?hl>", "", text)


def normalize_japanese_tts(text: str) -> str:
    s = strip_markup(text).replace("\n", "")
    # Remove commas inside numbers like 1,067mm -> 1067mm
    s = re.sub(r"(\d),(\d{3})", r"\1\2", s)
    # Apply railway pronunciation dictionary
    for src, dst in RAILWAY_READINGS:
        s = s.replace(src, dst)
    # Ranges & units
    s = re.sub(r"(\d+(?:\.\d+)?)\s*[〜～]\s*(\d+(?:\.\d+)?)", r"\1から\2", s)
    s = re.sub(r"([^\s、。]+)\s*[〜～]\s*([^\s、。]+)", r"\1から\2", s)
    s = s.replace("‰", "パーミル")
    s = s.replace("km/h", "キロ")
    s = re.sub(r"(\d+(?:\.\d+)?)km", r"\1キロメートル", s)
    s = re.sub(r"(\d+(?:\.\d+)?)mm", r"\1ミリメートル", s)
    s = re.sub(r"(\d+(?:\.\d+)?)kV", r"\1キロボルト", s)
    s = re.sub(r"(\d+(?:\.\d+)?)V(?![a-zA-Z])", r"\1ボルト", s)
    s = re.sub(r"(\d+(?:\.\d+)?)Hz", r"\1ヘルツ", s)
    s = s.replace("％", "パーセント").replace("%", "パーセント")
    s = s.replace("＋", "プラス").replace("×", "かける").replace("＆", "と").replace("&", "と")
    s = s.replace("／", "、").replace("/", "、")
    s = re.sub(r"\s+", " ", s).strip()
    return s


# ==================== PROCEDURAL AUDIO (BGM & RAILWAY-CHIME SFX) ====================
def synth_rhodes_note(freq: float, dur: float, amp: float = 0.15) -> np.ndarray:
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    env = np.minimum(t / 0.012, 1.0) * np.exp(-t * 3.0)
    tone = (
        1.0 * np.sin(2 * np.pi * freq * t)
        + 0.26 * np.sin(2 * np.pi * freq * 2.0 * t) * np.exp(-t * 6.0)
        + 0.09 * np.sin(2 * np.pi * freq * 3.0 * t) * np.exp(-t * 10.0)
    )
    return (tone * env * amp).astype(np.float32)


def synth_marimba_note(freq: float, dur: float = 0.22, amp: float = 0.12) -> np.ndarray:
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    env = np.minimum(t / 0.004, 1.0) * np.exp(-t * 16.0)
    tone = np.sin(2 * np.pi * freq * t) + 0.24 * np.sin(2 * np.pi * freq * 3.98 * t) * np.exp(-t * 28.0)
    return (tone * env * amp).astype(np.float32)


def synth_bass_note(freq: float, dur: float, amp: float = 0.16) -> np.ndarray:
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    env = np.minimum(t / 0.015, 1.0) * np.exp(-t * 3.8)
    tone = 0.85 * np.sin(2 * np.pi * freq * t) + 0.24 * np.sin(2 * np.pi * freq * 2.0 * t)
    return (tone * env * amp).astype(np.float32)


def synth_bgm(total_sec: float, key: str = "C") -> np.ndarray:
    """Warm, upbeat copyright-free railway-travel stereo BGM loop."""
    semi = KEY_SEMITONE.get(key, 0)
    bpm = 112.0
    beat = 60.0 / bpm
    bar = beat * 4.0
    n_total = int(math.ceil(total_sec * SR))
    out = np.zeros((n_total, 2), dtype=np.float32)

    chords = [
        ("C3", ["C4", "E4", "G4", "B4"], ["E5", "G5", "B5", "G5"]),
        ("A3", ["A3", "C4", "E4", "G4"], ["E5", "A5", "G5", "E5"]),
        ("F3", ["F3", "A3", "C4", "E4"], ["A5", "C5", "E5", "G5"]),
        ("G3", ["G3", "B3", "D4", "E4"], ["B5", "G5", "D5", "E5"]),
    ]

    rng = np.random.default_rng(77 + abs(semi))
    num_bars = int(math.ceil(total_sec / bar)) + 1

    for b_idx in range(num_bars):
        bass_n, chord_ns, arp_ns = chords[b_idx % len(chords)]
        bar_start = b_idx * bar

        for offset_beats, dur_beats in [(0.0, 1.8), (2.5, 1.4)]:
            s = int((bar_start + offset_beats * beat) * SR)
            if s < n_total:
                sig = synth_bass_note(transpose(NOTE_FREQ[bass_n], semi), dur_beats * beat, 0.13)
                e = min(n_total, s + len(sig))
                out[s:e, 0] += sig[: e - s]
                out[s:e, 1] += sig[: e - s]

        for offset_beats, dur_beats, amp in [(0.0, 2.5, 0.06), (2.5, 1.4, 0.042)]:
            s = int((bar_start + offset_beats * beat) * SR)
            if s < n_total:
                for ci, cn in enumerate(chord_ns):
                    sig = synth_rhodes_note(transpose(NOTE_FREQ[cn], semi), dur_beats * beat, amp)
                    e = min(n_total, s + len(sig))
                    pan_l = 0.64 if ci % 2 == 0 else 0.36
                    out[s:e, 0] += sig[: e - s] * pan_l
                    out[s:e, 1] += sig[: e - s] * (1.0 - pan_l)

        for step in range(8):
            if step in (0, 2, 3, 5, 6):
                s = int((bar_start + step * 0.5 * beat) * SR)
                if s < n_total:
                    note = arp_ns[step % len(arp_ns)]
                    sig = synth_marimba_note(transpose(NOTE_FREQ[note], semi), 0.20, 0.058)
                    e = min(n_total, s + len(sig))
                    pan_l = 0.36 if step % 2 == 0 else 0.64
                    out[s:e, 0] += sig[: e - s] * pan_l
                    out[s:e, 1] += sig[: e - s] * (1.0 - pan_l)

        # Soft rail-rhythm shaker
        for step in range(8):
            s = int((bar_start + step * 0.5 * beat) * SR)
            n_sh = int(SR * 0.030)
            if s < n_total:
                t = np.arange(n_sh, dtype=np.float32) / SR
                noise = rng.standard_normal(n_sh).astype(np.float32)
                hp = np.diff(noise, prepend=0.0)
                amp = 0.015 if step % 2 == 1 else 0.007
                sh = hp * np.exp(-t * 95.0) * amp
                e = min(n_total, s + n_sh)
                out[s:e, 0] += sh[: e - s]
                out[s:e, 1] += sh[: e - s]

    fade_in = int(SR * 0.50)
    fade_out = int(SR * 1.05)
    if n_total > fade_in:
        out[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)[:, None]
    if n_total > fade_out:
        out[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)[:, None]
    return out


def synth_sfx(kind: str) -> np.ndarray:
    """Synthesize crisp stereo UI & gentle train-chime sound effects at 48kHz."""
    if kind == "whoosh":
        dur = 0.20
        n = int(SR * dur)
        t = np.arange(n, dtype=np.float32) / SR
        rng = np.random.default_rng(7)
        noise = rng.standard_normal(n).astype(np.float32)
        kernel = np.ones(18, dtype=np.float32) / 18.0
        soft = np.convolve(noise, kernel, mode="same")
        env = np.sin(np.pi * t / dur) ** 1.6
        sig = soft * env * 0.18
        return np.stack([sig, sig], axis=1)

    if kind == "pop":
        dur = 0.13
        n = int(SR * dur)
        t = np.arange(n, dtype=np.float32) / SR
        freq = 440.0 + 480.0 * (t / dur)
        phase = 2 * np.pi * np.cumsum(freq) / SR
        env = np.minimum(t / 0.004, 1.0) * np.exp(-t * 28.0)
        sig = np.sin(phase) * env * 0.16
        return np.stack([sig, sig], axis=1)

    if kind == "chime":
        # Gentle original 4-note Japanese station-inspired bell arpeggio
        dur = 0.85
        n = int(SR * dur)
        out = np.zeros((n, 2), dtype=np.float32)
        freqs = [659.25, 783.99, 1046.50, 1318.51]
        for i, f in enumerate(freqs):
            s = int(i * 0.085 * SR)
            m = n - s
            t = np.arange(m, dtype=np.float32) / SR
            env = np.minimum(t / 0.005, 1.0) * np.exp(-t * 5.0)
            tone = (np.sin(2 * np.pi * f * t) + 0.22 * np.sin(2 * np.pi * f * 2.0 * t)) * env * 0.13
            pan = 0.38 + (i % 2) * 0.24
            out[s:, 0] += tone * pan
            out[s:, 1] += tone * (1.0 - pan)
        return out

    return np.zeros((1, 2), dtype=np.float32)


# ==================== TTS SYNTHESIS ====================
async def synthesize_line_tts(
    text: str, voice: str, rate: str, mp3_path: Path, sem: asyncio.Semaphore
) -> None:
    last_err = None
    for attempt in range(5):
        try:
            async with sem:
                comm = edge_tts.Communicate(text, voice=voice, rate=rate)
                await comm.save(str(mp3_path))
            if mp3_path.exists() and mp3_path.stat().st_size > 200:
                return
            last_err = RuntimeError("Empty TTS output")
        except Exception as err:
            last_err = err
        await asyncio.sleep(0.9 * (attempt + 1))
    raise RuntimeError(f"TTS failed after retries for {text!r}: {last_err}")


def mp3_to_trimmed_wav(mp3_path: Path, wav_path: Path) -> float:
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-i", str(mp3_path),
        "-af",
        "silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,"
        "areverse,silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,"
        "areverse,aresample=48000",
        "-ac", "2", "-ar", str(SR), "-sample_fmt", "s16",
        str(wav_path),
    ]
    subprocess.run(cmd, check=True)
    with wave.open(str(wav_path), "rb") as wf:
        return wf.getnframes() / float(SR)


async def generate_all_tts_lines(line_jobs: list, voice: str, rate: str) -> None:
    sem = asyncio.Semaphore(5)
    tasks = [synthesize_line_tts(job["tts"], voice, rate, job["mp3"], sem) for job in line_jobs]
    await asyncio.gather(*tasks)


def format_vtt_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60.0
    return f"{h:02d}:{m:02d}:{s:06.3f}"


# ==================== BUILD SINGLE VIDEO ====================
def build_video(
    entry: dict,
    ad_assets: dict,
    preview_dir: Path | None = None,
    page=None,
    cdp=None,
) -> float:
    vid_id = entry["id"]
    voice = entry.get("voice", DEFAULT_VOICE)
    rate = entry.get("rate", DEFAULT_RATE)
    bgm_key = entry.get("bgmKey", "C")
    cat_label = entry.get("categoryLabel", "鉄道ガイド")

    print(f"=== Building: {vid_id} ({cat_label}) ===", flush=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix=f"rail_vid_{vid_id}_") as tmp_str:
        tmp = Path(tmp_str)

        line_jobs = []

        def add_lines(scene_key: str, lines: list):
            idxs = []
            for item in lines:
                idx = len(line_jobs)
                raw_tts = item.get("tts") or strip_markup(item["text"])
                line_jobs.append({
                    "idx": idx,
                    "scene_key": scene_key,
                    "text": item["text"],
                    "tts": normalize_japanese_tts(raw_tts),
                    "mp3": tmp / f"line_{idx:02d}.mp3",
                    "wav": tmp / f"line_{idx:02d}.wav",
                })
                idxs.append(idx)
            return idxs

        intro_idxs = add_lines("intro", entry["intro"]["lines"])
        insight_idxs = [add_lines(f"insight_{i}", ins["lines"]) for i, ins in enumerate(entry["insights"])]
        outro_idxs = add_lines("outro", entry["outro"]["lines"])

        # Synthesize TTS lines (thread-safe alongside Playwright)
        try:
            asyncio.get_running_loop()
            loop_running = True
        except RuntimeError:
            loop_running = False
        if loop_running:
            with ThreadPoolExecutor(max_workers=1) as tex:
                tex.submit(asyncio.run, generate_all_tts_lines(line_jobs, voice, rate)).result()
        else:
            asyncio.run(generate_all_tts_lines(line_jobs, voice, rate))

        for job in line_jobs:
            job["dur"] = mp3_to_trimmed_wav(job["mp3"], job["wav"])

        # Deterministic scene timeline
        scenes = []
        captions = []
        voice_events = []
        sfx_events = []
        cursor = 0.0

        def schedule_lines(idxs: list, lead_pad: float = 0.14, inter_gap: float = 0.14, tail_pad: float = 0.22):
            nonlocal cursor
            cursor += lead_pad
            for k, idx in enumerate(idxs):
                job = line_jobs[idx]
                st = cursor
                en = cursor + job["dur"]
                voice_events.append({"start": st, "end": en, "wav": job["wav"]})
                captions.append({"start": st, "end": en, "text": job["text"]})
                cursor = en + (inter_gap if k < len(idxs) - 1 else 0.0)
            cursor += tail_pad

        # Act 1: INTRO
        sc_start = cursor
        sfx_events.append((0.02, "whoosh"))
        sfx_events.append((0.12, "pop"))
        schedule_lines(intro_idxs, lead_pad=0.15, inter_gap=0.14, tail_pad=0.22)
        scenes.append({"type": "intro", "hudLabel": "概要", "start": sc_start, "end": cursor})

        # Acts 2..N: INSIGHTS
        for i, idxs in enumerate(insight_idxs):
            ins = entry["insights"][i]
            sc_start = cursor
            sfx_events.append((sc_start + 0.02, "whoosh"))
            sfx_events.append((sc_start + 0.11, "pop"))
            schedule_lines(idxs, lead_pad=0.14, inter_gap=0.14, tail_pad=0.22)
            scenes.append({
                "type": "insight",
                "insightIndex": i,
                "hudLabel": ins.get("hudLabel") or f"解説 {i + 1}",
                "start": sc_start,
                "end": cursor,
            })

        # Act N+1: OUTRO
        sc_start = cursor
        sfx_events.append((sc_start + 0.03, "chime"))
        schedule_lines(outro_idxs, lead_pad=0.15, inter_gap=0.12, tail_pad=0.35)
        scenes.append({"type": "outro", "hudLabel": "まとめ", "start": sc_start, "end": cursor})

        # Final Act: SILENT HISATORNOTEBOOK AD END-CARD (icon + text only, BGM + soft chime)
        ad_start = cursor
        sfx_events.append((ad_start + 0.03, "whoosh"))
        sfx_events.append((ad_start + 0.14, "chime"))
        cursor += AD_DURATION_SEC
        scenes.append({"type": "ad", "hudLabel": "PR", "start": ad_start, "end": cursor})

        total_dur = round(cursor, 3)
        total_frames = int(math.ceil(total_dur * FPS))

        # Mix BGM + ducking + Voice + SFX
        n_samples = int(math.ceil(total_dur * SR)) + SR // 4
        bgm = synth_bgm(n_samples / float(SR), key=bgm_key)
        voice_mix = np.zeros((n_samples, 2), dtype=np.float32)
        sfx_mix = np.zeros((n_samples, 2), dtype=np.float32)

        duck_env = np.ones(n_samples, dtype=np.float32) * 0.48
        for ev in voice_events:
            v_arr = read_wav_stereo(ev["wav"])
            peak = float(np.max(np.abs(v_arr))) or 1.0
            v_arr = v_arr * (0.78 / peak)
            s = int(ev["start"] * SR)
            e = min(n_samples, s + len(v_arr))
            voice_mix[s:e] += v_arr[: e - s]

            ds = max(0, s - int(0.06 * SR))
            de = min(n_samples, e + int(0.15 * SR))
            duck_env[ds:de] = 0.20

        smooth_len = int(0.08 * SR)
        duck_smooth = np.convolve(duck_env, np.ones(smooth_len, dtype=np.float32) / smooth_len, mode="same")

        sfx_cache = {}
        for ts, kind in sfx_events:
            if kind not in sfx_cache:
                sfx_cache[kind] = synth_sfx(kind)
            arr = sfx_cache[kind]
            s = int(ts * SR)
            if s < n_samples:
                e = min(n_samples, s + len(arr))
                sfx_mix[s:e] += arr[: e - s]

        master = voice_mix + bgm[:n_samples] * duck_smooth[:, None] + sfx_mix
        master_peak = float(np.max(np.abs(master))) or 1.0
        if master_peak > 0.92:
            master = master * (0.92 / master_peak)
        master = np.tanh(master * 1.06) / math.tanh(1.06)
        audio_wav = tmp / "master.wav"
        write_wav_stereo(audio_wav, master[: int(total_dur * SR)])

        # Write WebVTT subtitles (narration only; silent ad has no captions)
        vtt_path = OUT_DIR / f"{vid_id}.vtt"
        vtt_lines = ["WEBVTT", ""]
        for ci, cap in enumerate(captions, 1):
            vtt_lines.append(str(ci))
            vtt_lines.append(f"{format_vtt_time(cap['start'])} --> {format_vtt_time(cap['end'])}")
            vtt_lines.append(strip_markup(cap["text"]))
            vtt_lines.append("")
        vtt_path.write_text("\n".join(vtt_lines), encoding="utf-8")

        spec = {
            "id": vid_id,
            "title": entry["title"],
            "posterHeadline": entry.get("posterHeadline", entry["title"]),
            "posterSub": entry.get("posterSub", entry["summary"]),
            "summary": entry["summary"],
            "topics": entry.get("topics", []),
            "categoryLabel": cat_label,
            "theme": entry["theme"],
            "intro": entry["intro"],
            "insights": entry["insights"],
            "outro": entry["outro"],
            "adAssets": ad_assets,
            "scenes": scenes,
            "captions": captions,
            "totalDuration": total_dur,
        }

        mp4_path = OUT_DIR / f"{vid_id}.mp4"
        mp4_tmp_path = OUT_DIR / f".{vid_id}.tmp.mp4"
        poster_path = OUT_DIR / f"{vid_id}.jpg"

        def _render_with_page(pg, cdp_sess):
            pg.evaluate("(spec) => window.initVideo(spec)", spec)

            # Capture poster JPG
            pg.evaluate("() => window.renderPoster()")
            poster_res = cdp_sess.send("Page.captureScreenshot", {"format": "jpeg", "quality": 86})
            poster_path.write_bytes(base64.b64decode(poster_res["data"]))

            # Optional QA preview frames
            if preview_dir:
                preview_dir.mkdir(parents=True, exist_ok=True)
                shutil.copy2(poster_path, preview_dir / f"{vid_id}_00_poster.jpg")
                for si, sc in enumerate(scenes, 1):
                    mid_t = sc["start"] + (sc["end"] - sc["start"]) * 0.72
                    pg.evaluate("(t) => window.renderFrame(t)", mid_t)
                    r = cdp_sess.send("Page.captureScreenshot", {"format": "jpeg", "quality": 90})
                    (preview_dir / f"{vid_id}_{si:02d}_{sc['type']}.jpg").write_bytes(base64.b64decode(r["data"]))

            # Capture only changed frames and feed exact durations via ffmpeg concat demuxer -> 30fps CFR H.264 Main L4.0
            frames_dir = tmp / "frames"
            frames_dir.mkdir(exist_ok=True)
            segments = []  # list of [filename, frame_count]
            captured = 0
            for fi in range(total_frames):
                t_sec = fi / float(FPS)
                changed = pg.evaluate("(t) => window.renderFrame(t)", t_sec)
                if changed is not False or not segments:
                    res = cdp_sess.send(
                        "Page.captureScreenshot",
                        {"format": "jpeg", "quality": 84, "optimizeForSpeed": True},
                    )
                    fname = f"f_{captured:04d}.jpg"
                    (frames_dir / fname).write_bytes(base64.b64decode(res["data"]))
                    segments.append([fname, 1])
                    captured += 1
                else:
                    segments[-1][1] += 1

            concat_lines = []
            for fname, count in segments:
                concat_lines.append(f"file '{fname}'")
                concat_lines.append(f"duration {count / float(FPS):.6f}")
            if segments:
                concat_lines.append(f"file '{segments[-1][0]}'")
            concat_path = frames_dir / "frames.txt"
            concat_path.write_text("\n".join(concat_lines) + "\n", encoding="utf-8")

            ff_cmd = [
                "ffmpeg", "-y", "-v", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_path),
                "-i", str(audio_wav),
                "-fps_mode", "cfr", "-r", str(FPS),
                "-c:v", "libx264", "-profile:v", "main", "-level", "4.0",
                "-pix_fmt", "yuv420p", "-crf", "27", "-preset", "veryfast",
                "-c:a", "aac", "-b:a", "128k", "-ar", str(SR), "-ac", "2",
                "-movflags", "+faststart",
                "-shortest",
                str(mp4_tmp_path),
            ]
            ret = subprocess.run(ff_cmd).returncode
            if ret != 0:
                mp4_tmp_path.unlink(missing_ok=True)
                raise RuntimeError(f"ffmpeg failed with exit code {ret}")
            mp4_tmp_path.replace(mp4_path)
            return captured

        if page is not None and cdp is not None:
            captured = _render_with_page(page, cdp)
        else:
            with sync_playwright() as p:
                browser = p.chromium.launch()
                try:
                    pg = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1.0)
                    pg.goto(TEMPLATE_PATH.as_uri(), wait_until="load")
                    cdp_sess = pg.context.new_cdp_session(pg)
                    captured = _render_with_page(pg, cdp_sess)
                finally:
                    browser.close()

        mb = mp4_path.stat().st_size / (1024 * 1024)
        kb_p = poster_path.stat().st_size / 1024.0
        print(
            f"  Done: {mp4_path.name} ({mb:.2f} MB, {total_dur:.1f}s, {captured}/{total_frames} cap) + poster ({kb_p:.0f} KB)",
            flush=True,
        )
        return total_dur


def probe_duration(mp4_path: Path) -> int:
    try:
        out = subprocess.check_output(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(mp4_path),
            ],
            text=True,
        ).strip()
        return max(1, int(round(float(out))))
    except Exception:
        return 25


def write_manifest_js(entries: list) -> None:
    """Export js/data-videos.js containing metadata for every generated video."""
    records = []
    for e in entries:
        vid_id = e["id"]
        mp4_p = OUT_DIR / f"{vid_id}.mp4"
        if not mp4_p.exists():
            continue
        dur = e.get("duration") or probe_duration(mp4_p)
        records.append({
            "id": vid_id,
            "section": e["section"],
            "targetId": e["targetId"],
            "group": e["group"],
            "categoryLabel": e["categoryLabel"],
            "title": e["title"],
            "summary": e["summary"],
            "topics": e.get("topics", []),
            "duration": int(dur),
            "src": f"./videos/{vid_id}.mp4",
            "poster": f"./videos/{vid_id}.jpg",
            "vtt": f"./videos/{vid_id}.vtt",
        })

    js_body = (
        "/* ==========================================================================\n"
        "   日本鉄道大鑑 — 解説ショート動画カタログ（自動生成マニフェスト）\n"
        "   720x1280 9:16 HD @ 30fps / 日本語ナレーション・字幕・BGM・末尾HisatorNotebook PR付\n"
        "   ========================================================================== */\n"
        "(function () {\n"
        "  \"use strict\";\n"
        f"  window.RAILWAY_VIDEOS = {json.dumps(records, ensure_ascii=False, separators=(',', ':'))};\n"
        "})();\n"
    )
    MANIFEST_JS_PATH.write_text(js_body, encoding="utf-8")
    print(f"\nExported {len(records)} video entries -> {MANIFEST_JS_PATH.relative_to(ROOT)}", flush=True)


def _worker_build_batch(args_tuple):
    batch, ad_assets, preview_dir_str = args_tuple
    pdir = Path(preview_dir_str) if preview_dir_str else None
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1.0)
            page.goto(TEMPLATE_PATH.as_uri(), wait_until="load")
            cdp = page.context.new_cdp_session(page)
            for entry in batch:
                dur = build_video(entry, ad_assets, preview_dir=pdir, page=page, cdp=cdp)
                results.append((entry["id"], dur))
        finally:
            browser.close()
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Japan Railway Atlas explainer videos (9:16 HD @ 30fps)")
    parser.add_argument("--id", help="Comma-separated video IDs to build")
    parser.add_argument("--preview-frames", help="Directory to save QA preview JPG frames")
    parser.add_argument("--skip-existing", action="store_true", help="Skip IDs that already have .mp4, .jpg, and .vtt")
    parser.add_argument("--workers", type=int, default=2, help="Parallel worker processes (default: 2)")
    parser.add_argument("--limit", type=int, default=0, help="Max number of missing videos to build in this run (0 = all)")
    parser.add_argument("--manifest-only", action="store_true", help="Only rebuild js/data-videos.js from existing MP4s")
    args = parser.parse_args()

    entries = json.loads(SCRIPTS_PATH.read_text(encoding="utf-8"))
    if args.manifest_only:
        write_manifest_js(entries)
        return

    ad_assets = load_ad_assets()
    if args.id:
        want = {x.strip() for x in args.id.split(",") if x.strip()}
        targets = [e for e in entries if e["id"] in want]
    else:
        targets = list(entries)

    if not targets:
        sys.exit(f"Error: no video script found for id={args.id!r}")

    if args.skip_existing:
        filtered = []
        for e in targets:
            vid_id = e["id"]
            has_all = (
                (OUT_DIR / f"{vid_id}.mp4").exists()
                and (OUT_DIR / f"{vid_id}.jpg").exists()
                and (OUT_DIR / f"{vid_id}.vtt").exists()
            )
            if has_all:
                print(f"Skipping existing: {vid_id}")
            else:
                filtered.append(e)
        targets = filtered
        if not targets:
            print("All target videos already exist.")
            write_manifest_js(entries)
            return

    if args.limit and args.limit > 0:
        targets = targets[: args.limit]
        print(f"Batch limit active: building {len(targets)} videos in this run", flush=True)

    durations = {}
    workers = max(1, min(args.workers, len(targets)))
    if workers == 1:
        res = _worker_build_batch((targets, ad_assets, args.preview_frames))
        for vid_id, dur in res:
            durations[vid_id] = dur
    else:
        buckets = [[] for _ in range(workers)]
        for idx, e in enumerate(targets):
            buckets[idx % workers].append(e)
        jobs = [(b, ad_assets, args.preview_frames) for b in buckets if b]
        with ProcessPoolExecutor(max_workers=len(jobs)) as ex:
            for batch_res in ex.map(_worker_build_batch, jobs):
                for vid_id, dur in batch_res:
                    durations[vid_id] = dur

    # Persist durations back into video-scripts.json
    updated = False
    for entry in entries:
        if entry["id"] in durations:
            new_dur = int(round(durations[entry["id"]]))
            if entry.get("duration") != new_dur:
                entry["duration"] = new_dur
                updated = True
    if updated:
        SCRIPTS_PATH.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    write_manifest_js(entries)


if __name__ == "__main__":
    main()
