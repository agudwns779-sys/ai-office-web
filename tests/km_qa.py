#!/usr/bin/env python3
"""킹스맨 인테리어 · 레이아웃 검수 — 뷰포트별 스크린샷 + DOM 겹침 실측.

사용 예:
  python3 tests/km_qa.py --width 1280 --height 950 --mode all --tag pc-all
  python3 tests/km_qa.py --width 390  --height 844 --mode floor8 --tag mo-8f
mode: all | floorN (예: floor8) | dc
"""
from __future__ import annotations

import argparse
import functools
import json
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXE = "/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


OVERLAP_JS = r"""
() => {
  const LBL = '.char .badge, .char .bubble, .signplate, .roombtns';
  const WALL = '[data-km="screen"], [data-km="frame"], [data-km="window"]';
  const HANG = '[data-km="chandelier"]';
  const LIFT = '.evh';
  const name = el => (el.getAttribute('data-km') || el.className || el.tagName).toString().slice(0, 34);
  function collect(scope) {
    const out = {lbl: [], wall: [], lift: [], hang: []};
    if (!scope) return out;
    [['lbl', LBL], ['wall', WALL], ['lift', LIFT], ['hang', HANG]].forEach(([k, sel]) => {
      scope.querySelectorAll(sel).forEach(el => {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        out[k].push({el, r, n: name(el)});
      });
    });
    return out;
  }
  function pairs(a, b, same) {
    const bad = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = (same ? i + 1 : 0); j < b.length; j++) {
        if (same && j >= a.length) break;
        const x = a[i], y = b[j];
        if (x.el.contains(y.el) || y.el.contains(x.el)) continue;
        const w = Math.min(x.r.right, y.r.right) - Math.max(x.r.left, y.r.left);
        const h = Math.min(x.r.bottom, y.r.bottom) - Math.max(x.r.top, y.r.top);
        if (w > 1 && h > 1) bad.push({a: x.n, b: y.n, w: Math.round(w), h: Math.round(h)});
      }
    }
    return bad;
  }
  function scan(scope) {
    const c = collect(scope);
    const res = [];
    res.push(...pairs(c.lbl, c.lbl, true));
    res.push(...pairs(c.lbl, c.wall, false));
    res.push(...pairs(c.lbl, c.lift, false));
    res.push(...pairs(c.wall, c.wall, true));
    res.push(...pairs(c.wall, c.lift, false).map(p => ({a: 'LIFT:' + p.a, b: p.b, w: p.w, h: p.h})));
    res.push(...pairs(c.hang, c.lbl, false).map(p => ({a: 'HANG:' + p.a, b: p.b, w: p.w, h: p.h})));
    return {bad: res, counts: {lbl: c.lbl.length, wall: c.wall.length, lift: c.lift.length, hang: c.hang.length}};
  }
  const room = scan(document.querySelector('#room'));
  let tower = {bad: [], counts: {}};
  const tw = document.querySelector('#tower');
  if (tw && tw.offsetParent !== null) {
    const all = [];
    tw.querySelectorAll('.floor').forEach(f => {
      const r = scan(f);
      r.bad.forEach(b => all.push(Object.assign({floor: f.getAttribute('data-floor')}, b)));
    });
    tower = {bad: all};
  }
  return {room: room.bad, roomCounts: room.counts, tower: tower.bad,
          scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth};
}
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--height", type=int, default=950)
    ap.add_argument("--mode", default="all")
    ap.add_argument("--out", default="/workspace/downloads/ai-office-web")
    ap.add_argument("--tag", default="now")
    ap.add_argument("--wait", type=int, default=1400)
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    srv, base = serve(ROOT)
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=EXE)
        pg = b.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=1)
        pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
        pg.goto(base + "office.html", wait_until="load")
        pg.wait_for_timeout(args.wait)
        if args.mode.startswith("floor"):
            n = int(args.mode.replace("floor", ""))
            if pg.evaluate("() => document.querySelector('#bpanel').hidden"):
                pg.click("#btnBldg")
                pg.wait_for_timeout(700)
            pg.click('.floor[data-floor="%d"] .fl-sign' % n)
            pg.wait_for_timeout(900)
        elif args.mode == "all":
            pg.click("#btnBldg")
            pg.wait_for_timeout(900)
        pg.wait_for_timeout(120)
        ov = pg.evaluate(OVERLAP_JS)
        shot = out / f"{args.tag}-{args.width}.png"
        pg.screenshot(path=str(shot))
        full = out / f"{args.tag}-{args.width}-full.png"
        pg.screenshot(path=str(full), full_page=True)
        metrics = pg.evaluate("""() => {
          const q = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top + scrollY), left: Math.round(r.left)}; };
          return {docH: document.documentElement.scrollHeight, vh: innerHeight, tower: q('#towerwrap'), dc: q('#dcSide'), room: q('#roomwrap'), stage: q('#stage'), bp: q('#bpanel')};
        }""")
        print(json.dumps({"shot": str(shot), "full": str(full), "overlap_room": ov["room"][:12], "n_room": len(ov["room"]), "roomCounts": ov.get("roomCounts"),
                          "overlap_tower": ov["tower"][:12], "n_tower": len(ov["tower"]), "scrollW": ov["scrollW"], "innerW": ov["innerW"],
                          "metrics": metrics, "errors": errs[:6]}, ensure_ascii=False, indent=1))
        b.close()
    srv.shutdown()


if __name__ == "__main__":
    main()
