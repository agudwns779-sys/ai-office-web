#!/usr/bin/env python3
"""빠른 스크린샷 — 로컬 폴더를 임시 포트로 띄우고 office.html 을 캡처한다."""
from __future__ import annotations

import argparse
import functools
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--page", default="office.html")
    ap.add_argument("--out", default="/workspace/downloads/ai-office-web")
    ap.add_argument("--query", default="")
    ap.add_argument("--tag", default="now")
    ap.add_argument("--width", type=int, default=1440)
    ap.add_argument("--height", type=int, default=1100)
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--eval", default="")
    ap.add_argument("--click", default="")
    ap.add_argument("--wait", type=int, default=900)
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    srv, base = serve(ROOT)
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=1)
        pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type in ("error",) else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
        url = base + args.page + (("?" + args.query) if args.query else "")
        pg.goto(url, wait_until="load")
        pg.wait_for_timeout(args.wait)
        if args.click:
            for sel in args.click.split("|"):
                pg.click(sel)
                pg.wait_for_timeout(500)
        if args.eval:
            print("EVAL:", pg.evaluate(args.eval))
            pg.wait_for_timeout(500)
        n = 0
        for w, h, tag in ((1440, 1100, "pc"), (390, 844, "mob")):
            if w != args.width and args.width != 0:
                continue
            path = out / f"{args.tag}-{tag}.png"
            if args.width == 0:
                pg.set_viewport_size({"width": w, "height": h})
                pg.wait_for_timeout(700)
            pg.screenshot(path=str(path), full_page=args.full)
            print("shot:", path)
            n += 1
        if args.width == 0:
            pass
        b.close()
    srv.shutdown()
    for e in errs[:20]:
        print("ERR:", e)
    print("errors:", len(errs))


if __name__ == "__main__":
    main()
