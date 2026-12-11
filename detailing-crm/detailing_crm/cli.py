"""CLI for detailing-crm."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import __version__
from .batches import make_batches, mark_sent, phones_for_batch
from .calendar_export import export_and_store, list_calendar_names
from .contacts import export_csv, rebuild_contacts, stats
from .db import default_db_path
from .parser import parse_title
from .sms import preview_batch, send_batch


def _cmd_calendars(_: argparse.Namespace) -> int:
    names = list_calendar_names()
    if not names:
        print("No calendars found (or access denied).")
        return 1
    for name in names:
        print(name)
    return 0


def _cmd_export(args: argparse.Namespace) -> int:
    n, path = export_and_store(
        start=args.start,
        end=args.end,
        calendar_filter=args.calendar or "",
        db_path=Path(args.db) if args.db else None,
    )
    print(f"OK — {n} events → {path}")
    return 0


def _cmd_build(args: argparse.Namespace) -> int:
    db = Path(args.db) if args.db else None
    n = rebuild_contacts(db_path=db)
    out = export_csv(
        out_path=Path(args.out) if args.out else None,
        db_path=db,
    )
    s = stats(db_path=db)
    print(f"Contacts: {n}")
    print(f"Events: {s['events']} (with phone: {s['events_with_phone']})")
    print(f"CSV: {out}")
    return 0


def _cmd_stats(args: argparse.Namespace) -> int:
    s = stats(db_path=Path(args.db) if args.db else None)
    print(json.dumps(s, indent=2, ensure_ascii=False))
    return 0


def _cmd_parse(args: argparse.Namespace) -> int:
    p = parse_title(args.title)
    print(
        json.dumps(
            {
                "phone_e164": p.phone_e164,
                "name": p.name,
                "car": p.car,
                "service": p.service,
                "remainder": p.remainder,
            },
            indent=2,
            ensure_ascii=False,
        )
    )
    return 0


def _cmd_pipeline(args: argparse.Namespace) -> int:
    """export → build → csv in one go."""
    export_ns = argparse.Namespace(
        start=args.start,
        end=args.end,
        calendar=args.calendar,
        db=args.db,
    )
    rc = _cmd_export(export_ns)
    if rc != 0:
        return rc
    build_ns = argparse.Namespace(db=args.db, out=args.out)
    return _cmd_build(build_ns)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="detailing-crm",
        description="Extract client phones from Apple Calendar into a local SQLite DB + CSV.",
    )
    p.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    p.add_argument(
        "--db",
        default=str(default_db_path()),
        help=f"SQLite path (default: {default_db_path()})",
    )

    sub = p.add_subparsers(dest="command", required=True)

    c = sub.add_parser("calendars", help="List Calendar.app calendar names")
    c.set_defaults(func=_cmd_calendars)

    e = sub.add_parser("export", help="Export events from Calendar.app into SQLite")
    e.add_argument("--start", default="2021-01-01", help="Start date YYYY-MM-DD")
    e.add_argument("--end", default="2026-12-31", help="End date YYYY-MM-DD")
    e.add_argument(
        "--calendar",
        default="sowa.progamer@gmail.com",
        help="Exact Calendar.app calendar name (default: sowa.progamer@gmail.com)",
    )
    e.set_defaults(func=_cmd_export)

    b = sub.add_parser("build", help="Parse events → contacts table + CSV")
    b.add_argument(
        "--out",
        default="",
        help="CSV output path (default: data/contacts.csv)",
    )
    b.set_defaults(func=_cmd_build)

    s = sub.add_parser("stats", help="Show DB counts")
    s.set_defaults(func=_cmd_stats)

    parse_p = sub.add_parser("parse", help="Debug-parse a single title")
    parse_p.add_argument("title", help="Event title to parse")
    parse_p.set_defaults(func=_cmd_parse)

    pipe = sub.add_parser("pipeline", help="export + build in one command")
    pipe.add_argument("--start", default="2021-01-01")
    pipe.add_argument("--end", default="2026-12-31")
    pipe.add_argument("--calendar", default="sowa.progamer@gmail.com")
    pipe.add_argument("--out", default="")
    pipe.set_defaults(func=_cmd_pipeline)

    bat = sub.add_parser("batches", help="Split contacts into batch_XX.csv (default 20)")
    bat.add_argument("--size", type=int, default=20, help="Contacts per batch (default 20)")
    bat.set_defaults(func=_cmd_batches)

    ms = sub.add_parser(
        "mark-sent",
        help="Mark phones as sent (✓). Use --batch N or pass phone numbers.",
    )
    ms.add_argument("phones", nargs="*", help="Phone numbers +48…")
    ms.add_argument("--batch", type=int, default=0, help="Mark whole batch number as sent")
    ms.add_argument("--size", type=int, default=20, help="Batch size (default 20)")
    ms.set_defaults(func=_cmd_mark_sent)

    sms = sub.add_parser(
        "sms",
        help="Preview/send SMS for a batch via Messages (iPhone). Default: dry-run.",
    )
    sms.add_argument("--batch", type=int, required=True, help="Batch number (1, 2, …)")
    sms.add_argument("--size", type=int, default=20, help="Batch size (default 20)")
    sms.add_argument(
        "--send",
        action="store_true",
        help="Really send (otherwise dry-run only)",
    )
    sms.add_argument("--delay-min", type=float, default=8.0, help="Min pause between SMS (s)")
    sms.add_argument("--delay-max", type=float, default=18.0, help="Max pause between SMS (s)")
    sms.set_defaults(func=_cmd_sms)

    return p


def _cmd_batches(args: argparse.Namespace) -> int:
    n, batches, out_dir = make_batches(batch_size=args.size, db_path=Path(args.db) if args.db else None)
    print(f"Contacts: {n}")
    print(f"Batches: {batches} × {args.size}")
    print(f"Folder: {out_dir}")
    print(f"Index:  {out_dir / 'INDEX.md'}")
    print(f"Main:   {Path(args.db).parent / 'contacts.csv' if args.db else 'data/contacts.csv'}")
    return 0


def _cmd_mark_sent(args: argparse.Namespace) -> int:
    phones: list[str] = list(args.phones or [])
    if args.batch:
        phones.extend(
            phones_for_batch(
                args.batch,
                db_path=Path(args.db) if args.db else None,
                batch_size=args.size,
            )
        )
    if not phones:
        print("Podaj numery albo --batch N", file=sys.stderr)
        return 1
    updated = mark_sent(phones, db_path=Path(args.db) if args.db else None)
    make_batches(batch_size=args.size, db_path=Path(args.db) if args.db else None)
    print(f"Oznaczone ✓: {updated}")
    return 0


def _cmd_sms(args: argparse.Namespace) -> int:
    db = Path(args.db) if args.db else None
    preview_batch(args.batch, batch_size=args.size, db_path=db)
    if not args.send:
        print("\nTo był podgląd. Żeby wysłać:")
        print(f"  python3 -m detailing_crm sms --batch {args.batch} --send")
        send_batch(
            args.batch,
            do_send=False,
            batch_size=args.size,
            db_path=db,
        )
        return 0
    print("\nSTART WYSYŁKI (--send)…")
    ok, _already, failed = send_batch(
        args.batch,
        do_send=True,
        batch_size=args.size,
        delay_min=args.delay_min,
        delay_max=args.delay_max,
        db_path=db,
    )
    return 1 if failed and not ok else 0


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    # Normalize empty --out
    if hasattr(args, "out") and args.out == "":
        args.out = None
    try:
        return args.func(args)
    except KeyboardInterrupt:
        print("\nInterrupted.", file=sys.stderr)
        return 130
    except Exception as exc:  # noqa: BLE001 — CLI surface
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
