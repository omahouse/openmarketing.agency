"""Offline speech-to-text for audio challenges (reCAPTCHA, AWS WAF), with faster-whisper on the CPU."""

from __future__ import annotations

import re
import tempfile
from functools import lru_cache
from pathlib import Path

from .config import models_dir

MODEL = "base.en"


@lru_cache(maxsize=1)
def _model(name: str = MODEL):
    from faster_whisper import WhisperModel   # heavy import: only when an audio challenge needs it

    return WhisperModel(name, device="cpu", compute_type="int8", download_root=str(models_dir() / "whisper"))


def fetch_model(name: str = MODEL) -> Path:
    _model(name)
    return models_dir() / "whisper"


def clean(text: str) -> str:
    """Challenge answers are lower-case words or digits without punctuation."""
    text = text.lower().replace("-", " ")
    text = re.sub(r"[^a-z0-9 ]+", "", text)
    return re.sub(r"\s+", " ", text).strip()


def transcribe(audio: bytes, suffix: str = ".mp3") -> str:
    with tempfile.NamedTemporaryFile(suffix=suffix) as handle:
        handle.write(audio)
        handle.flush()
        segments, _info = _model().transcribe(handle.name, language="en", beam_size=5, vad_filter=False,
                                              condition_on_previous_text=False)
        return clean(" ".join(segment.text for segment in segments))
