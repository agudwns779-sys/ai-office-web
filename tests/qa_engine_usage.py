#!/usr/bin/env python3
"""엔진별 사용량·초기화 시각 QA — 현황판·상세카드 글자 잘림/넘침·콘솔 오류 검사.

- '엔진 · 토큰 현황'판 각 행의 사용 줄(.u-use)·초기화 줄(.u-res)이 카드 밖으로 넘치지 않는지
- 상세 카드(.enguse)의 두 줄이 잘리지 않는지(scrollWidth>clientWidth)
- 직원 상세 카드를 4명(재미·그로·깃·클로) 열어 스크린샷으로 남긴다
- PC(1440)·폰(390) 두 뷰포트
실행: LD_LIBRARY_PATH=/workspace/tmp/sysroot/usr/lib/x86_64-linux-gnu python3 tests/qa_engine_usage.py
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

PROBE = """
() => {
  const out = { rows: [], clipped: [], overflow: 0, enguse: [] };
  document.querySelectorAll('.pl.eng').forEach((row) => {
    const rb = row.getBoundingClientRect();
    const card = row.closest('section.card');
    const cb = card ? card.getBoundingClientRect() : rb;
    const rec = { text: row.innerText.replace(/\\n/g, ' | '), w: Math.round(rb.width) };
    out.rows.push(rec);
    if (rb.right > cb.right + 1) out.overflow++;
    row.querySelectorAll('.u-use, .u-res').forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1) out.clipped.push('row:' + el.className + ':' + el.textContent.slice(0, 26));
      if (el.getBoundingClientRect().right > cb.right + 1) out.clipped.push('right:' + el.textContent.slice(0, 26));
    });
  });
  document.querySelectorAll('.enguse').forEach((box) => {
    const card = box.closest('section.card');
    const cb = card ? card.getBoundingClientRect() : box.getBoundingClientRect();
    box.querySelectorAll('span').forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1) out.clipped.push('card:' + el.className + ':' + el.textContent.slice(0, 26));
      if (el.getBoundingClientRect().right > cb.right + 1) out.clipped.push('card-right:' + el.textContent.slice(0, 26));
    });
    out.enguse.push(box.innerText.replace(/\\n/g, ' | '));
  });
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


def run(width: int, height: int, tag: str, agents=("gemini", "growth", "season", "claude"), url=""):
    srv, base = (None, url) if url else serve(ROOT)
    errs, report = [], {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": width, "height": height}, device_scale_factor=2)
        pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
        pg.goto((base + "office.html") if not url else url, wait_until="load")
        pg.wait_for_timeout(1800)
        # 전체 빌딩 → 엔진 · 토큰 현황
        pg.click("#btnBldg")
        pg.wait_for_timeout(900)
        el = pg.query_selector('xpath=//section[contains(@class,"card")][.//h4[contains(., "엔진 · 토큰 현황")]]')
        if el:
            el.screenshot(path=str(OUT / f"{tag}-board.png"))
        report["board"] = pg.evaluate(PROBE)
        pg.screenshot(path=str(OUT / f"{tag}-overview.png"))
        # 직원 상세 — 6층으로 가서 캐릭터 클릭
        pg.click('.floor[data-floor="6"]')
        pg.wait_for_timeout(900)
        for aid in agents:
            ok = pg.evaluate(
                """(aid) => { const ch = document.querySelector('.floor[data-floor="6"] .char[data-agent="'+aid+'"]')
                     || document.querySelector('.char[data-agent="'+aid+'"]'); if (!ch) return false; ch.click(); return true; }""",
                aid,
            )
            pg.wait_for_timeout(800)
            if not ok:
                report[f"agent_{aid}"] = "seat not found"
                continue
            card = pg.query_selector('xpath=//section[contains(@class,"card")][.//h4[contains(., "쓰는 엔진")]]')
            if card:
                card.scroll_into_view_if_needed()
                pg.wait_for_timeout(250)
                card.screenshot(path=str(OUT / f"{tag}-card-{aid}.png"))
                report[f"card_{aid}"] = card.inner_text().replace("\n", " | ")
            report[f"probe_{aid}"] = pg.evaluate(PROBE)
        b.close()
    if srv:
        srv.shutdown()
    out = OUT / f"{tag}-engusage-report.json"
    out.write_text(json.dumps({"report": report, "errors": errs}, ensure_ascii=False, indent=1))
    print("report:", out, "errors:", len(errs))
    return report, errs


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="engusage")
    ap.add_argument("--width", type=int, default=1440)
    ap.add_argument("--height", type=int, default=1100)
    ap.add_argument("--url", default="")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    rep, errors = run(a.width, a.height, a.tag, url=a.url)
    print("clipped:", rep.get("board", {}).get("clipped")[:5], "overflow:", rep.get("board", {}).get("overflow"))
