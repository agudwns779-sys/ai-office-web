#!/usr/bin/env python3
"""AI 데이터센터 시각화 QA — 사옥 옆 데이터센터 구역·엔진/모델별 탱크·물결 게이지 검수.

- PC(1440)·폰(390) 두 뷰포트에서 office.html 을 열어 '전체 사옥'으로 간다
- #dcZone(데이터센터 구역)·.dcz-tank(탱크)·.dcv .water(물결 게이지) 존재·넘침·콘솔 오류 검사
- #dcZone·#dcCard·전체 화면을 스크린샷으로 남긴다(/workspace/downloads/ai-office-web/)
실행: LD_LIBRARY_PATH=/workspace/tmp/sysroot/usr/lib/x86_64-linux-gnu python3 tests/qa_datacenter.py
"""
from __future__ import annotations

import functools
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path("/workspace/downloads/ai-office-web")
OUT.mkdir(parents=True, exist_ok=True)

PROBE = """
() => {
  const q = (s) => document.querySelector(s);
  const z = q('#dcZone');
  const tanks = Array.from(document.querySelectorAll('.dcz-tank')).map((el) => {
    const r = el.getBoundingClientRect();
    const water = el.querySelector('.dcv .water');
    const box = el.querySelector('.dcv');
    const pct = el.querySelector('.dcp');
    const em = el.querySelector('.dcmeta em');
    return {
      id: el.getAttribute('data-dc'),
      pct: pct ? pct.textContent : '',
      name: (el.querySelector('.dcn b') || {}).textContent || '',
      model: (el.querySelector('.dcm') || {}).textContent || '',
      basis: em ? em.textContent : '',
      waterH: water && box ? Math.round(water.getBoundingClientRect().height) / Math.round(box.getBoundingClientRect().height) : -1,
      w: Math.round(r.width), overflow: el.scrollWidth > el.clientWidth + 1,
    };
  });
  return {
    zone: !!z,
    zoneText: z ? z.innerText.replace(/\\n/g, ' | ').slice(0, 400) : '',
    tanks,
    card: !!q('#dcCard'),
    cardText: q('#dcCard') ? q('#dcCard').innerText.replace(/\\n/g, ' | ').slice(0, 300) : '',
    chip: q('#dcChipTxt') ? q('#dcChipTxt').textContent : '',
    docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    badge: q('#dcRouteBadge') ? q('#dcRouteBadge').textContent.trim() : '',
  };
}
"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def run(width: int, height: int, tag: str) -> dict:
    srv, base = serve(ROOT)
    errs: list[str] = []
    report: dict = {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": width, "height": height}, device_scale_factor=2)
        pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
        pg.goto(base + "office.html", wait_until="load")
        pg.wait_for_timeout(1500)
        pg.click("#btnBldg")
        pg.wait_for_timeout(900)
        report = pg.evaluate(PROBE)
        zone = pg.query_selector("#dcZone")
        if zone:
            zone.scroll_into_view_if_needed()
            pg.wait_for_timeout(500)
            zone.screenshot(path=str(OUT / f"dc-{tag}-zone.png"))
        # 업무 보드(접힘)를 펼쳐 AI 데이터센터 카드(#dcCard)를 검수한다
        pg.evaluate("() => { const b = document.querySelector('#pans .acc-h'); if (b) b.click(); }")
        pg.wait_for_timeout(600)
        card = pg.query_selector("#dcCard")
        if card:
            pg.evaluate("document.getElementById('dcCard').scrollIntoView({block:'center'})")
            pg.wait_for_timeout(400)
            card.screenshot(path=str(OUT / f"dc-{tag}-card.png"))
        pg.evaluate("window.scrollTo(0, 0)")
        pg.wait_for_timeout(300)
        pg.screenshot(path=str(OUT / f"dc-{tag}-full.png"), full_page=False)
        # 키보드 접근성용 제목 확인
        report["h"] = pg.evaluate("() => ({h: document.documentElement.scrollWidth, w: window.innerWidth})")
        b.close()
    srv.shutdown()
    report["errors"] = errs
    report["tag"] = tag
    return report


def main() -> None:
    for width, height, tag in ((1440, 1100, "pc"), (390, 844, "mobile")):
        r = run(width, height, tag)
        print(f"=== {tag} ({width}px) ===")
        print("zone:", r.get("zone"), "| card:", r.get("card"), "| chip:", r.get("chip"), "| badge:", r.get("badge"))
        print("overflow:", r.get("docOverflow"), "errors:", r.get("errors"))
        for t in r.get("tanks", []):
            print("  tank", t["id"], "|", t["name"], "|", t["pct"], "|", t["model"], "|", t["basis"], "| water≈", t["waterH"], "| overflow", t["overflow"])
        print("cardText:", r.get("cardText")[:200])
    print(json.dumps({"ok": True}))


if __name__ == "__main__":
    main()
