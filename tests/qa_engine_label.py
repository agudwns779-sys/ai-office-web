#!/usr/bin/env python3
"""엔진 표기 QA — 1~8층 좌석 배지·상세 카드에서 엔진 이름이 잘리지 않고 겹치지 않는지 검사.

- 좌석 배지(.char .badge) / 토큰 미니(.tk em, .tk b) 텍스트가 넘치는지(scrollWidth>clientWidth)
- 배지끼리, 배지와 방 경계가 겹치는지
- 콘솔/페이지 오류 수
- 층별 스크린샷 + 상세 패널·대화창 스크린샷

실행: LD_LIBRARY_PATH=/workspace/tmp/sysroot/usr/lib/x86_64-linux-gnu python3 tests/qa_engine_label.py --tag after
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
OUT = Path("/workspace/downloads/ai-office-web")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


PROBE = """
() => {
  const out = { badges: [], overflow: [], overlap: [], room: null };
  const room = document.querySelector('#roomScn') || document.querySelector('.fl-room');
  if (!room) return { err: 'no room' };
  const rb = room.getBoundingClientRect();
  out.room = { w: Math.round(rb.width), h: Math.round(rb.height) };
  const chars = [...room.querySelectorAll('.char')];
  const rects = [];
  chars.forEach((c) => {
    const b = c.querySelector('.badge');
    if (!b) return;
    const r = b.getBoundingClientRect();
    const tk = b.querySelector('.tk');
    const em = b.querySelector('.tk em');
    const pct = b.querySelector('.tk b');
    const rec = {
      agent: c.getAttribute('data-agent'),
      badge: b.innerText.replace(/\\n/g, '/'),
      w: Math.round(r.width), h: Math.round(r.height),
      left: Math.round(r.left - rb.left), top: Math.round(r.top - rb.top),
      em: em ? em.textContent : null,
      emClip: em ? (em.scrollWidth - em.clientWidth) : 0,
      pct: pct ? pct.textContent : null,
      pctClip: pct ? (pct.scrollWidth - pct.clientWidth) : 0,
      vis: getComputedStyle(b).visibility,
      accent: getComputedStyle(b).backgroundColor,
    };
    out.badges.push(rec);
    if (em && em.scrollWidth > em.clientWidth + 1) out.overflow.push('em:' + rec.agent + ':' + rec.em);
    if (pct && pct.scrollWidth > pct.clientWidth + 1) out.overflow.push('pct:' + rec.agent + ':' + rec.pct);
    if (rec.vis === 'visible') rects.push({ agent: rec.agent, ...r.toJSON ? r.toJSON() : { left: r.left, right: r.right, top: r.top, bottom: r.bottom } });
  });
  // 겹침 검사 (보이는 배지끼리)
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 2 && oy > 2) out.overlap.push(a.agent + '↔' + b.agent + ' ' + Math.round(ox) + 'x' + Math.round(oy));
    }
  }
  // 방 경계 밖으로 나간 배지
  rects.forEach((r) => { if (r.left < rb.left - 1 || r.right > rb.right + 1) out.overflow.push('edge:' + r.agent); });
  return out;
}
"""

CHIP_PROBE = """
() => {
  const chips = [...document.querySelectorAll('.tokchip')].map((c) => ({
    text: c.innerText.replace(/\\n/g, ' '),
    title: c.getAttribute('title'),
    enClip: (() => { const e = c.querySelector('.en'); return e ? e.scrollWidth - e.clientWidth : 0; })(),
    w: Math.round(c.getBoundingClientRect().width),
  }));
  return chips;
}
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="qa")
    ap.add_argument("--width", type=int, default=1440)
    ap.add_argument("--height", type=int, default=1100)
    ap.add_argument("--floors", default="1,2,4,5,6,8")
    ap.add_argument("--url", default="", help="배포된 페이지 주소(주면 로컬 서버 대신 사용)")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    srv, base = (None, args.url) if args.url else serve(ROOT)
    errs = []
    report = {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=2)
        pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
        pg.goto((base if args.url else base + "office.html"), wait_until="load")
        pg.wait_for_timeout(1600)
        # 전체 빌딩(타워) 뷰
        pg.screenshot(path=str(OUT / f"{args.tag}-tower.png"))
        for n in [int(x) for x in args.floors.split(",")]:
            pg.evaluate("document.querySelector('.floor[data-floor=\"%d\"]').click()" % n)
            pg.wait_for_timeout(1100)
            res = pg.evaluate(PROBE)
            report[n] = res
            box = pg.query_selector("#room")
            (box or pg).screenshot(path=str(OUT / f"{args.tag}-floor{n}.png"))
        # 상세 패널(담당자 카드 = tokChip) — 6층
        pg.evaluate("document.querySelector('.floor[data-floor=\"6\"]').click()")
        pg.wait_for_timeout(900)
        chips = pg.evaluate(CHIP_PROBE)
        report["chips"] = chips
        pg.screenshot(path=str(OUT / f"{args.tag}-panel.png"), full_page=False)
        # 전체 빌딩 — 엔진 · 토큰 현황판
        try:
            pg.click("#btnBldg")
            pg.wait_for_timeout(900)
            el = pg.query_selector('xpath=//section[contains(@class,"card")][.//h4[contains(., "엔진 · 토큰 현황")]]')
            if el:
                el.screenshot(path=str(OUT / f"{args.tag}-engboard.png"))
                report["engboard"] = el.inner_text()
        except Exception as e:
            report["engboard_err"] = str(e)
        # 담당자 카드(소속 담당자 섹션) — tokChip
        try:
            sec = pg.query_selector('xpath=//section[contains(@class,"card")][.//h4[contains(., "소속 담당자")]]')
            if sec:
                sec.scroll_into_view_if_needed()
                pg.wait_for_timeout(300)
                sec.screenshot(path=str(OUT / f"{args.tag}-pcards.png"))
                report["pcards"] = sec.inner_text()
        except Exception as e:
            report["pcards_err"] = str(e)
        # 대화창(헤더 토큰 칩)
        try:
            pg.click("#chatFab")
            pg.wait_for_timeout(1000)
            pg.screenshot(path=str(OUT / f"{args.tag}-chat.png"))
            report["chat_chips"] = pg.evaluate(CHIP_PROBE)
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(400)
        except Exception as e:
            report["chat_err"] = str(e)
        b.close()
    if srv: srv.shutdown()
    outp = OUT / f"{args.tag}-report.json"
    outp.write_text(json.dumps({"report": report, "errors": errs}, ensure_ascii=False, indent=1))
    print("report:", outp, "errors:", len(errs))


if __name__ == "__main__":
    main()
