"""Split contacts into visible batches of N and track SMS sent checkmarks."""

from __future__ import annotations

import csv
import shutil
from datetime import datetime, timezone
from pathlib import Path

from .contacts import load_blocklist
from .db import connect, default_db_path, init_db

CHECK = "✓"
BATCH_SIZE_DEFAULT = 20


def data_dir() -> Path:
    return Path(__file__).resolve().parent.parent / "data"


def batches_dir() -> Path:
    return data_dir() / "batches"


def _contact_fieldnames() -> list[str]:
    return [
        "sms_sent",
        "phone_e164",
        "suggested_name",
        "display_name",
        "iphone_name",
        "cars",
        "top_car",
        "car_score",
        "services",
        "visit_count",
        "first_visit",
        "last_visit",
        "sample_titles",
        "notes",
        "sms_sent_at",
    ]


def load_contacts_ordered(db_path: Path | None = None) -> list[dict]:
    conn = connect(db_path or default_db_path())
    init_db(conn)
    blocked = load_blocklist()
    rows = conn.execute(
        """
        SELECT phone_e164, suggested_name, display_name, iphone_name, cars, top_car,
               car_score, services, visit_count, first_visit, last_visit,
               sample_titles, notes,
               COALESCE(sms_sent, '') AS sms_sent,
               sms_sent_at
        FROM contacts
        ORDER BY last_visit DESC, visit_count DESC, car_score DESC
        """
    ).fetchall()
    conn.close()
    out = []
    for row in rows:
        phone = row["phone_e164"]
        if phone in blocked:
            continue
        out.append({k: row[k] for k in row.keys()})
    return out


def mark_sent(phones: list[str], db_path: Path | None = None) -> int:
    """Mark phones as sent with ✓. Returns how many rows updated."""
    conn = connect(db_path or default_db_path())
    init_db(conn)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    updated = 0
    with conn:
        for phone in phones:
            phone = phone.strip()
            if not phone:
                continue
            cur = conn.execute(
                """
                UPDATE contacts
                SET sms_sent = ?, sms_sent_at = ?, updated_at = datetime('now')
                WHERE phone_e164 = ?
                """,
                (CHECK, now, phone),
            )
            updated += cur.rowcount
    conn.close()
    return updated


def clear_sent(phones: list[str] | None = None, db_path: Path | None = None) -> int:
    conn = connect(db_path or default_db_path())
    init_db(conn)
    updated = 0
    with conn:
        if phones:
            for phone in phones:
                cur = conn.execute(
                    """
                    UPDATE contacts
                    SET sms_sent = '', sms_sent_at = NULL, updated_at = datetime('now')
                    WHERE phone_e164 = ?
                    """,
                    (phone.strip(),),
                )
                updated += cur.rowcount
        else:
            cur = conn.execute(
                """
                UPDATE contacts
                SET sms_sent = '', sms_sent_at = NULL, updated_at = datetime('now')
                WHERE sms_sent != '' OR sms_sent_at IS NOT NULL
                """
            )
            updated = cur.rowcount
    conn.close()
    return updated


def write_contacts_csv(rows: list[dict], dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    fields = _contact_fieldnames()
    with dest.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            payload = {k: row.get(k, "") for k in fields}
            # Normalize checkmark display
            if payload.get("sms_sent") in ("1", "true", "yes", "sent", CHECK):
                payload["sms_sent"] = CHECK
            elif not payload.get("sms_sent"):
                payload["sms_sent"] = ""
            writer.writerow(payload)
        f.write("koniec\n")
    return dest


def export_with_status(db_path: Path | None = None) -> Path:
    rows = load_contacts_ordered(db_path=db_path)
    return write_contacts_csv(rows, data_dir() / "contacts.csv")


def make_batches(
    batch_size: int = BATCH_SIZE_DEFAULT,
    db_path: Path | None = None,
) -> tuple[int, int, Path]:
    """
    Write data/batches/batch_01.csv … and INDEX.md overview.
    Returns (num_contacts, num_batches, batches_dir).
    """
    rows = load_contacts_ordered(db_path=db_path)
    out_dir = batches_dir()
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Also refresh main contacts.csv with sms_sent column first
    write_contacts_csv(rows, data_dir() / "contacts.csv")

    batches: list[list[dict]] = []
    for i in range(0, len(rows), batch_size):
        batches.append(rows[i : i + batch_size])

    index_lines = [
        "# Paczki SMS (po %d)" % batch_size,
        "",
        f"Kontaktów: **{len(rows)}** · paczek: **{len(batches)}**",
        "",
        "| Paczka | Plik | Numery | Wysłane | Status |",
        "|--------|------|--------|---------|--------|",
    ]

    for idx, batch in enumerate(batches, start=1):
        name = f"batch_{idx:02d}.csv"
        path = out_dir / name
        write_contacts_csv(batch, path)
        sent = sum(1 for r in batch if r.get("sms_sent") == CHECK or r.get("sms_sent") == "✓")
        total = len(batch)
        status = "done ✓" if sent == total and total else ("częściowo" if sent else "do wysłania")
        phones_preview = ", ".join(r["phone_e164"][-9:] for r in batch[:3])
        if total > 3:
            phones_preview += ", …"
        index_lines.append(
            f"| {idx} | `{name}` | {total} | {sent}/{total} | {status} |"
        )

        # human-readable checklist beside each batch
        checklist = out_dir / f"batch_{idx:02d}.txt"
        with checklist.open("w", encoding="utf-8") as f:
            f.write(f"Paczka {idx}/{len(batches)} — {total} numerów\n")
            f.write("-" * 40 + "\n")
            for n, r in enumerate(batch, start=1):
                mark = CHECK if (r.get("sms_sent") in (CHECK, "✓")) else " "
                label = (
                    r.get("iphone_name")
                    or r.get("display_name")
                    or r.get("suggested_name")
                    or ""
                )
                car = r.get("top_car") or r.get("cars") or ""
                f.write(
                    f"[{mark}] {n:2d}. {r['phone_e164']}  {label[:40]}  {car[:30]}\n"
                )

    index_lines.extend(
        [
            "",
            "## Jak czytać",
            "",
            "- Kolumna `sms_sent` w CSV: puste = jeszcze nie, `✓` = wysłane",
            "- Po wysłce paczki: `python3 -m detailing_crm mark-sent --batch 1`",
            "- Albo pojedynczo: `python3 -m detailing_crm mark-sent +48123456789`",
            "",
        ]
    )
    (out_dir / "INDEX.md").write_text("\n".join(index_lines) + "\n", encoding="utf-8")
    return len(rows), len(batches), out_dir


def phones_for_batch(batch_num: int, db_path: Path | None = None, batch_size: int = BATCH_SIZE_DEFAULT) -> list[str]:
    rows = load_contacts_ordered(db_path=db_path)
    start = (batch_num - 1) * batch_size
    end = start + batch_size
    chunk = rows[start:end]
    return [r["phone_e164"] for r in chunk]
