#!/usr/bin/env python3
"""사옥 겹침 실측 — 전체 빌딩 뷰 / 층 내부 뷰의 엘리베이터·책상·캐릭터·이름표·말풍선·벽면·가구 쌍별 교차 0 검증.

사용: python3 tests/qa_noclip.py [--width 1280] [--height 1000] [--views all,8,6,5,4,3,2,1] [--json out.json]
"""
from __future__ import annotations

import argparse
import functools
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

COLLECT = r"""
(opts) => {
  const sel = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    if (el.classList && el.classList.length) s += '.' + Array.from(el.classList).join('.');
    return s;
  };
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return {x:+r.left.toFixed(2), y:+r.top.toFixed(2), w:+r.width.toFixed(2), h:+r.height.toFixed(2)};
  };
  const out = {url: location.href, items: []};
  const scope = opts.root ? document.querySelector(opts.root) : document;
  if (!scope) return out;
  const add = (el, kind, extra) => {
    const r = rect(el);
    if (r.w < 0.6 || r.h < 0.6) return;
    const rec = {kind, sel: sel(el), cls: el.className && el.className.baseVal !== undefined ? el.className.baseVal : (el.className || ''), r};
    if (extra) Object.assign(rec, extra);
    out.items.push(rec);
  };
  // 엘리베이터
  Array.from(scope.querySelectorAll('.evShaft')).forEach(el => add(el, 'shaft', {id: el.id}));
  Array.from(scope.querySelectorAll('.evCar')).forEach(el => add(el, 'car', {id: el.id}));
  Array.from(scope.querySelectorAll('.evh')).forEach(el => add(el, 'door', {id: el.id}));
  // 캐릭터 본체 / 이름표 / 말풍선
  Array.from(scope.querySelectorAll('.char')).forEach(el => {
    const p = el.querySelector('.person');
    if (p) add(p, 'char', {agent: el.getAttribute('data-agent')});
    const b = el.querySelector('.badge');
    if (b && getComputedStyle(b).visibility !== 'hidden' && getComputedStyle(b).display !== 'none' && +getComputedStyle(b).opacity > 0.01) {
      add(b, 'badge', {agent: el.getAttribute('data-agent'), text: (b.textContent||'').trim().slice(0,40)});
    }
    const bu = el.querySelector('.bubble');
    if (bu && getComputedStyle(bu).visibility !== 'hidden' && getComputedStyle(bu).display !== 'none' && +getComputedStyle(bu).opacity > 0.01) {
      add(bu, 'bubble', {agent: el.getAttribute('data-agent'), text: (bu.textContent||'').trim().slice(0,40)});
    }
    const pl = el.querySelector('.plumb');
    if (pl && getComputedStyle(pl).display !== 'none') add(pl, 'plumb', {agent: el.getAttribute('data-agent')});
  });
  // SVG 가구·벽면
  const kindMap = {desk:'desk', desk2:'desk', plant:'plant', sofa:'sofa', table:'table', meet:'meet', reception:'reception',
    coffee:'coffee', water:'water', shelf:'shelf', cabinet:'cabinet', counter:'counter', pantry:'pantry', rack:'rack',
    printer:'printer', laptop:'laptop', rug:'rug', furg:'furn'};
  Array.from(scope.querySelectorAll('[data-km]')).forEach(el => {
    let k = el.getAttribute('data-km');
    try { k = decodeURIComponent(k); } catch (e) {}
    const mapped = kindMap[k] || (k === 'screen' || k === 'frame' || k === 'window' ? kindMap[k] || k : null);
    const kind = (k === 'screen' || k === 'frame' || k === 'window') ? k : (k === 'monitor' ? 'monitor' : (k === 'deskpanel' ? 'deskpanel' : (kindMap[k] || 'furn')));
    if (kind === 'rug') return; // 바닥 러그는 겹침 대상이 아니다
    if (kind === 'monitor') return; // 모니터는 책상 묶음 안에서 따로 본다
    if (kind === 'deskpanel') { add(el, 'deskpanel', {tag: k}); return; }
    add(el, kind, {tag: k});
  });
  // 책상 명패(건물 띠)
  Array.from(scope.querySelectorAll('.ofp')).forEach(el => add(el, 'plate', {agent: el.getAttribute('data-agent')}));
  // 사인판·버튼 등 고정 UI
  Array.from(scope.querySelectorAll('.signplate, .roombtns, .exec-ribbon')).forEach(el => add(el, 'ui'));
  out.vw = innerWidth; out.vh = innerHeight;
  return out;
}
"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def inter(a, b, pad=0.0):
    x = min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"])
    y = min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"])
    if x > pad and y > pad:
        return x, y
    return None


def overlaps(items, ignore=()):
    """겹침 쌍 계산 — kind 조합별."""
    res = []
    n = len(items)
    for i in range(n):
        for j in range(i + 1, n):
            a, b = items[i], items[j]
            ka, kb = a["kind"], b["kind"]
            key = tuple(sorted([ka, kb]))
            if key in ignore:
                continue
            ic = inter(a["r"], b["r"], 0.5)
            if ic:
                res.append({"a": {k: a[k] for k in ("kind", "sel", "id", "agent", "tag") if k in a},
                            "at": a.get("text"), "b": {k: b[k] for k in ("kind", "sel", "id", "agent", "tag") if k in b}, "bt": b.get("text"),
                            "ix": round(ic[0], 1), "iy": round(ic[1], 1)})
    return res


def face_checks(items):
    """책상(앞 레이어)이 캐릭터 머리/얼굴을 가리는지 — 캐릭터 상단 45% 위로 책상이 올라오면 실패."""
    chars = {}
    for it in items:
        if it["kind"] == "char":
            chars[it.get("agent")] = it["r"]
    bad = []
    for it in items:
        if it["kind"] != "deskpanel":
            continue
        for agent, r in chars.items():
            ic = inter(it["r"], r, 0.5)
            if not ic:
                continue
            face_line = r["y"] + r["h"] * 0.45
            if it["r"]["y"] < face_line - 0.5:
                bad.append({"agent": agent, "desk_top": round(it["r"]["y"], 1), "face_line": round(face_line, 1)})
    return bad


def gap_ok(items, kind):
    """같은 kind 끼리 최소 간격(가로·세로) — 이름표끼리."""
    out = []
    same = [it for it in items if it["kind"] == kind]
    for i in range(len(same)):
        for j in range(i + 1, len(same)):
            a, b = same[i]["r"], same[j]["r"]
            dx = max(b["x"] - (a["x"] + a["w"]), a["x"] - (b["x"] + b["w"]))
            dy = max(b["y"] - (a["y"] + a["h"]), a["y"] - (b["y"] + b["h"]))
            out.append({"dx": round(dx, 1), "dy": round(dy, 1)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--height", type=int, default=1000)
    ap.add_argument("--views", default="all,8,6,5,4,3,2,1")
    ap.add_argument("--json", default="")
    ap.add_argument("--shots", default="")
    ap.add_argument("--wait", type=int, default=1200)
    args = ap.parse_args()

    srv, base = serve(ROOT)
    report = {}
    errs = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=1)
        pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
        pg.goto(base + "office.html?nomotion", wait_until="load")
        pg.wait_for_timeout(args.wait)
        for v in [s for s in args.views.split(",") if s]:
            if v == "all":
                pg.evaluate("() => document.getElementById('btnBldg').click()")
                pg.wait_for_timeout(1200)
                root = "#tower"
            else:
                pg.evaluate(f"() => document.querySelector('.floor[data-floor=\"{v}\"]').click()")
                pg.wait_for_timeout(900)
                root = "#room"
            data = pg.evaluate(COLLECT, {"root": root})
            data["overlaps"] = overlaps(data["items"])
            data["badge_gaps"] = gap_ok(data["items"], "badge")
            data["face_bad"] = face_checks(data["items"])
            report[v] = data
            if args.shots:
                Path(args.shots).mkdir(parents=True, exist_ok=True)
                pg.screenshot(path=str(Path(args.shots) / f"qa-{v}.png"))
        b.close()
    srv.shutdown()
    json.dump(report, open(args.json or "/tmp/noclip.json", "w"), ensure_ascii=False, indent=1)
    for v, d in report.items():
        print(f"== view {v}: items={len(d['items'])} overlaps={len(d['overlaps'])}")
        for o in d["overlaps"][:40]:
            print("   ", o["a"], "X", o["b"], "ix", o["ix"], "iy", o["iy"])
    if errs:
        print("ERRORS:", errs[:6])


if __name__ == "__main__":
    main()
