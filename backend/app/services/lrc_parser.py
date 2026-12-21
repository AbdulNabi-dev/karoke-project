"""Parsers for user-supplied timestamped lyrics (LRC, Enhanced word-timed LRC, JSON)."""

from __future__ import annotations

import json
import re

from app.schemas.lyrics import LyricLineIn, LyricWordIn

_LINE_TS_RE = re.compile(r"\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]")
_WORD_TS_RE = re.compile(r"<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>\s*([^<\n]+)")
_META_TAG_RE = re.compile(r"^\[[a-zA-Z]+:.*\]$")


def _to_ms(minutes: str, seconds: str, frac: str | None) -> float:
    total_ms = (int(minutes) * 60 + int(seconds)) * 1000.0
    if frac:
        if len(frac) == 1:
            total_ms += int(frac) * 100.0
        elif len(frac) == 2:
            total_ms += int(frac) * 10.0
        else:
            total_ms += int(frac[:3])
    return round(total_ms, 1)


def _distribute_words(text: str, start_ms: float, end_ms: float) -> list[LyricWordIn]:
    tokens = text.strip().split()
    if not tokens:
        return []
    span = max(150.0, end_ms - start_ms)
    step = span / len(tokens)
    return [
        LyricWordIn(
            word_index=i,
            word=tok,
            start_ms=round(start_ms + i * step, 1),
            end_ms=round(start_ms + (i + 1) * step, 1),
            confidence=None,
        )
        for i, tok in enumerate(tokens)
    ]


def parse_lrc(content: str, default_line_duration_ms: float = 3500.0) -> list[LyricLineIn]:
    """Parse standard LRC and Enhanced word-timed LRC into LyricLineIn list."""
    raw_entries: list[tuple[float, str, list[tuple[float, str]]]] = []

    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if _META_TAG_RE.match(line):
            continue

        matches = list(_LINE_TS_RE.finditer(line))
        if not matches:
            continue

        body = line[matches[-1].end() :].strip()
        if not body:
            continue

        word_matches = list(_WORD_TS_RE.finditer(body))
        parsed_words: list[tuple[float, str]] = []
        if word_matches:
            plain_parts: list[str] = []
            for wm in word_matches:
                w_ms = _to_ms(wm.group(1), wm.group(2), wm.group(3))
                w_text = wm.group(4).strip()
                if w_text:
                    for sub_tok in w_text.split():
                        parsed_words.append((w_ms, sub_tok))
                        plain_parts.append(sub_tok)
            plain_text = " ".join(plain_parts)
        else:
            plain_text = body

        if not plain_text:
            continue

        for m in matches:
            start_ms = _to_ms(m.group(1), m.group(2), m.group(3))
            raw_entries.append((start_ms, plain_text, parsed_words))

    raw_entries.sort(key=lambda item: item[0])

    lines: list[LyricLineIn] = []
    for idx, (start_ms, text, enhanced_words) in enumerate(raw_entries):
        next_start = raw_entries[idx + 1][0] if idx + 1 < len(raw_entries) else start_ms + default_line_duration_ms
        end_ms = max(start_ms + 300.0, next_start)

        if enhanced_words:
            words: list[LyricWordIn] = []
            for w_idx, (w_start, w_tok) in enumerate(enhanced_words):
                if w_idx + 1 < len(enhanced_words):
                    w_end = max(w_start + 80.0, enhanced_words[w_idx + 1][0])
                else:
                    w_end = max(w_start + 150.0, end_ms)
                words.append(
                    LyricWordIn(
                        word_index=w_idx,
                        word=w_tok,
                        start_ms=round(w_start, 1),
                        end_ms=round(w_end, 1),
                        confidence=None,
                    )
                )
            end_ms = max(end_ms, words[-1].end_ms)
        else:
            words = _distribute_words(text, start_ms, end_ms)

        lines.append(
            LyricLineIn(
                line_index=idx,
                text=text,
                start_ms=round(start_ms, 1),
                end_ms=round(end_ms, 1),
                words=words,
            )
        )
    return lines


def parse_json_lyrics(content: str) -> list[LyricLineIn]:
    """Parse JSON lyrics payload containing `lines` or a top-level list."""
    data = json.loads(content)
    raw_lines = data.get("lines") if isinstance(data, dict) else data
    if not isinstance(raw_lines, list):
        raise TypeError("JSON lyrics must be a list of lines or an object with a 'lines' array.")

    lines: list[LyricLineIn] = []
    for idx, item in enumerate(raw_lines):
        if not isinstance(item, dict):
            continue
        text = str(item.get("text", "")).strip()
        if not text:
            continue
        start_ms = max(0.0, float(item.get("start_ms", 0.0)))
        end_ms = max(start_ms, float(item.get("end_ms", start_ms + 3000.0)))

        raw_words = item.get("words") or []
        words: list[LyricWordIn] = []
        if isinstance(raw_words, list) and raw_words:
            for w_idx, rw in enumerate(raw_words):
                if not isinstance(rw, dict):
                    continue
                w_text = str(rw.get("word", "")).strip()
                if not w_text:
                    continue
                w_start = max(0.0, float(rw.get("start_ms", start_ms)))
                w_end = max(w_start, float(rw.get("end_ms", w_start + 200.0)))
                words.append(
                    LyricWordIn(
                        word_index=w_idx,
                        word=w_text,
                        start_ms=round(w_start, 1),
                        end_ms=round(w_end, 1),
                        confidence=float(rw["confidence"]) if rw.get("confidence") is not None else None,
                    )
                )
        else:
            words = _distribute_words(text, start_ms, end_ms)

        lines.append(
            LyricLineIn(
                line_index=idx,
                text=text,
                start_ms=round(start_ms, 1),
                end_ms=round(end_ms, 1),
                words=words,
            )
        )
    return lines


def parse_lyrics_content(content: str, fmt: str = "auto") -> tuple[str, list[LyricLineIn]]:
    """Auto-detect or parse explicit LRC/JSON lyrics format."""
    stripped = content.strip()
    if fmt == "json":
        return "imported_json", parse_json_lyrics(stripped)
    if fmt == "lrc":
        return "imported_lrc", parse_lrc(stripped)

    if stripped.startswith(("{", "[")):
        try:
            lines = parse_json_lyrics(stripped)
            return "imported_json", lines
        except json.JSONDecodeError:
            pass
    return "imported_lrc", parse_lrc(stripped)
