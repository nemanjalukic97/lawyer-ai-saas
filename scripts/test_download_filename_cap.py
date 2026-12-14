"""
Tests for cap_filename in scripts/_download_refresh.py.

Run: python -I scripts/test_download_filename_cap.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _download_refresh import (  # noqa: E402
    MAX_FILENAME_BYTES,
    cap_filename,
    collision_suffix,
    is_capped_name,
)

URL = "https://pravno-informacioni-sistem.rs/viewAct/d52f4532-b909-4dab-beae-a2bef9ceaba4"


def nbytes(s: str) -> int:
    return len(s.encode("utf-8"))


def name_of(total_bytes: int, char: str = "a") -> str:
    stem = char * (total_bytes - 4)
    assert nbytes(stem + ".txt") == total_bytes
    return stem + ".txt"


def test_at_limit_unchanged() -> None:
    for n in (5, 100, 246, MAX_FILENAME_BYTES):
        name = name_of(n)
        assert cap_filename(name, URL) == name, n
        assert not is_capped_name(name, URL)


def test_over_limit_capped() -> None:
    for n in (MAX_FILENAME_BYTES + 1, 255, 256, 503):
        out = cap_filename(name_of(n), URL)
        assert nbytes(out) <= MAX_FILENAME_BYTES, (n, nbytes(out))
        assert out.endswith(collision_suffix(URL) + ".txt"), out
        assert nbytes(out + ".partial") <= 255
        assert is_capped_name(out, URL)


def test_same_url_same_name_every_run() -> None:
    name = name_of(400)
    assert cap_filename(name, URL) == cap_filename(name, URL)


def test_shared_prefix_distinct_by_url() -> None:
    prefix = "zakon-o-davanju-garancije-republike-srbije-u-korist-" * 6
    names = {
        cap_filename(f"{prefix}{i}.txt", f"https://pravno-informacioni-sistem.rs/viewAct/{i:032d}")
        for i in range(20)
    }
    assert len(names) == 20


def test_multibyte_cut_on_character_boundary() -> None:
    for char in ("ж", "č", "đ", "š", "€"):
        out = cap_filename(char * 200 + ".txt", URL)
        raw = out.encode("utf-8")
        assert raw.decode("utf-8") == out
        assert nbytes(out) <= MAX_FILENAME_BYTES
        stem = out[: -len(collision_suffix(URL) + ".txt")]
        assert set(stem) == {char}, (char, stem[-3:])


def test_trailing_separator_stripped() -> None:
    stem = "a" * 236 + "-" + "b" * 50
    out = cap_filename(stem + ".txt", URL)
    assert not out[: -len(collision_suffix(URL) + ".txt")].endswith("-")


def test_existing_names_never_change() -> None:
    # Every name of at most 247 bytes, with or without a collision suffix,
    # comes back byte-identical.
    for name in (
        "ustav-republike-srbije.txt",
        "a" * 233 + "__1a2b3c4d.txt",
        name_of(MAX_FILENAME_BYTES, "a"),
    ):
        assert cap_filename(name, URL) == name


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
        print(f"ok  {t.__name__}")
    print(f"{len(tests)} passed")
