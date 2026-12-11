"""Send SMS via macOS Messages (iPhone Continuity), in batches, with ✓ tracking."""

from __future__ import annotations

import random
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from .batches import (
    BATCH_SIZE_DEFAULT,
    CHECK,
    data_dir,
    export_with_status,
    load_contacts_ordered,
    make_batches,
    mark_sent,
)
from .db import connect, default_db_path, init_db


def message_path() -> Path:
    return data_dir() / "message.txt"


def applescript_path() -> Path:
    return Path(__file__).resolve().parent.parent / "scripts" / "send_sms.applescript"


def sms_log_path() -> Path:
    return data_dir() / "sms_log.csv"


def load_message(path: Path | None = None) -> str:
    p = path or message_path()
    if not p.exists():
        raise FileNotFoundError(f"Brak pliku wiadomości: {p}")
    text = p.read_text(encoding="utf-8").strip()
    if not text:
        raise ValueError("Plik wiadomości jest pusty.")
    return text


def append_log(phone: str, status: str, detail: str = "") -> None:
    path = sms_log_path()
    new_file = not path.exists()
    with path.open("a", encoding="utf-8") as f:
        if new_file:
            f.write("ts,phone_e164,status,detail\n")
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        detail_esc = detail.replace('"', "'").replace("\n", " ")
        f.write(f'{ts},{phone},{status},"{detail_esc}"\n')


def send_one_sms(phone: str, message_file: Path) -> None:
    script = applescript_path()
    if not script.exists():
        raise FileNotFoundError(f"Missing {script}")
    proc = subprocess.run(
        ["osascript", str(script), phone, str(message_file)],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "unknown error").strip()
        raise RuntimeError(err)
    out = (proc.stdout or "").strip()
    if out and out != "OK":
        # Some macOS versions echo OK with noise
        if "OK" not in out:
            raise RuntimeError(out or "Messages did not confirm send")


def pending_for_batch(
    batch_num: int,
    batch_size: int = BATCH_SIZE_DEFAULT,
    db_path: Path | None = None,
    include_sent: bool = False,
) -> list[dict]:
    rows = load_contacts_ordered(db_path=db_path)
    start = (batch_num - 1) * batch_size
    end = start + batch_size
    chunk = rows[start:end]
    if include_sent:
        return chunk
    return [r for r in chunk if r.get("sms_sent") not in (CHECK, "✓")]


def preview_batch(
    batch_num: int,
    batch_size: int = BATCH_SIZE_DEFAULT,
    db_path: Path | None = None,
) -> None:
    rows = load_contacts_ordered(db_path=db_path)
    start = (batch_num - 1) * batch_size
    chunk = rows[start : start + batch_size]
    pending = [r for r in chunk if r.get("sms_sent") not in (CHECK, "✓")]
    msg = load_message()
    print(f"Paczka {batch_num}: {len(chunk)} numerów, do wysłania: {len(pending)}")
    print(f"Wiadomość ({len(msg)} znaków) z {message_path()}:")
    print("-" * 40)
    print(msg[:280] + ("…" if len(msg) > 280 else ""))
    print("-" * 40)
    for i, r in enumerate(chunk, start=1):
        mark = CHECK if r.get("sms_sent") in (CHECK, "✓") else " "
        label = r.get("iphone_name") or r.get("suggested_name") or ""
        print(f"[{mark}] {i:2d}. {r['phone_e164']}  {label[:40]}")


def send_batch(
    batch_num: int,
    *,
    do_send: bool,
    batch_size: int = BATCH_SIZE_DEFAULT,
    delay_min: float = 8.0,
    delay_max: float = 18.0,
    db_path: Path | None = None,
) -> tuple[int, int, int]:
    """
    Returns (sent_ok, skipped_already, failed).
    """
    msg_file = message_path()
    load_message(msg_file)  # validate
    pending = pending_for_batch(batch_num, batch_size=batch_size, db_path=db_path)
    chunk_all = pending_for_batch(
        batch_num, batch_size=batch_size, db_path=db_path, include_sent=True
    )
    already = len(chunk_all) - len(pending)

    if not do_send:
        print(f"DRY-RUN paczka {batch_num}: wysłano by {len(pending)} SMS (pominięte już ✓: {already})")
        for r in pending:
            print(f"  would send → {r['phone_e164']}")
        return 0, already, 0

    if not pending:
        print(f"Paczka {batch_num}: nic do wysłania (wszystkie mają ✓).")
        return 0, already, 0

    ok = 0
    failed = 0
    print(f"Wysyłam paczkę {batch_num}: {len(pending)} SMS…")
    for i, r in enumerate(pending, start=1):
        phone = r["phone_e164"]
        try:
            send_one_sms(phone, msg_file)
            mark_sent([phone], db_path=db_path)
            append_log(phone, "sent")
            ok += 1
            print(f"  {CHECK} [{i}/{len(pending)}] {phone}")
        except Exception as exc:  # noqa: BLE001
            failed += 1
            append_log(phone, "error", str(exc))
            print(f"  ✗ [{i}/{len(pending)}] {phone}: {exc}", file=sys.stderr)

        if i < len(pending):
            pause = random.uniform(delay_min, delay_max)
            time.sleep(pause)

    # Refresh CSV + batch files so ✓ is visible
    export_with_status(db_path=db_path)
    make_batches(batch_size=batch_size, db_path=db_path)
    print(f"Gotowe: OK={ok}, już były={already}, błędy={failed}")
    return ok, already, failed
