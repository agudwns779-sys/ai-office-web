#!/usr/bin/env python3
"""아이템 현황판 검수 (2026-12-14 갱신판) — 판매 채널 5곳 · 아이템 34건 기준.

검사:
 1) 콘솔 오류 0 / 페이지 오류 0
 2) 문서 가로 넘침 0
 3) 대시보드 패널: 채널 칸 5개 · 아이템 34개 · 가로 넘침 0 · 이름/가격 글자 잘림 0
 4) 모달: 열림 · 38행(판매 34 + 홍보 4) · 탭 6개 · 그룹 6개 · 가로 넘침 0 · 세로 스크롤 · 마지막 행 도달
 5) 탭 전환: 리틀리 15행 · 그로블 11행
 6) 스크린샷 저장(패널·모달 상단/하단·탭별)
"""
from __future__ import annotations

import functools
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path("/workspace/downloads/ai-office-web")
EXPECT_ITEMS = 34
EXPECT_LITTLY = 15
EXPECT_GROBLE = 11


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def run(tag: str, width: int, height: int, mobile: bool) -> list[tuple[bool, str]]:
    res: list[tuple[bool, str]] = []
    srv, base = serve(ROOT)
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": width, "height": height},
                            is_mobile=mobile, has_touch=mobile, device_scale_factor=1)
        pg = ctx.new_page()
        errs: list[str] = []
        pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
        pg.goto(base + "office.html", wait_until="load")
        pg.wait_for_timeout(1500)

        def chk(ok, label, detail=""):
            res.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

        doc = pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
        chk(doc["sw"] <= doc["iw"] + 1, f"[{tag}] 페이지 가로 넘침 없음", f"{doc['sw']} > {doc['iw']}")

        panel = pg.evaluate("""() => {
          const el = document.getElementById('iboard');
          if (!el) return {ok:false};
          const cols = el.querySelectorAll('.ib-col').length;
          const items = el.querySelectorAll('.ib-item').length;
          const over = el.scrollWidth - el.clientWidth;
          const clipped = [...el.querySelectorAll('.ib-item .inm, .ib-item .ipr')]
            .filter(n => n.scrollWidth - n.clientWidth > 1).map(n => n.textContent.trim()).slice(0,5);
          return {ok:true, cols, items, over, clipped};
        }""")
        chk(panel.get("ok"), f"[{tag}] 현황판 패널 존재")
        chk(panel.get("cols") == 5, f"[{tag}] 채널 칸 5개", str(panel.get("cols")))
        chk(panel.get("items") == EXPECT_ITEMS, f"[{tag}] 아이템 {EXPECT_ITEMS}개 표시", str(panel.get("items")))
        chk(panel.get("over", 1) <= 1, f"[{tag}] 패널 가로 넘침 없음", str(panel.get("over")))
        chk(len(panel.get("clipped") or []) == 0, f"[{tag}] 항목 글자 잘림 없음", str(panel.get("clipped")))

        pg.locator("#iboard").screenshot(path=str(OUT / f"items34_panel_{tag}.png"))
        pg.screenshot(path=str(OUT / f"items34_page_{tag}.png"), full_page=False)

        pg.locator("#btnItems").click()
        pg.wait_for_timeout(700)
        modal = pg.evaluate("""() => {
          const m = document.getElementById('ibox');
          const body = document.getElementById('itBody');
          const card = m.querySelector('.ibox-card');
          return {
            open: m && !m.hidden,
            tabs: document.querySelectorAll('#itTabs .tb').length,
            rows: document.querySelectorAll('#itBody .irow').length,
            groups: document.querySelectorAll('#itBody .igrp').length,
            bodyScroll: body.scrollHeight - body.clientHeight,
            bodyOverX: body.scrollWidth - body.clientWidth,
            cardOverX: card.scrollWidth - card.clientWidth,
            docSW: document.documentElement.scrollWidth, iw: window.innerWidth,
            total: (document.getElementById('itTotal')||{}).textContent
          };
        }""")
        chk(modal["open"], f"[{tag}] 모달 열림")
        chk(modal["tabs"] == 6, f"[{tag}] 탭 6개", str(modal["tabs"]))
        chk(modal["rows"] == EXPECT_ITEMS + 4, f"[{tag}] 모달 {EXPECT_ITEMS + 4}행(홍보 4행 포함)", str(modal["rows"]))
        chk(modal["groups"] == 6, f"[{tag}] 그룹 6개(판매 5 + 홍보 1)", str(modal["groups"]))
        chk(str(modal.get("total")) == str(EXPECT_ITEMS), f"[{tag}] 머리말 총건수 {EXPECT_ITEMS}", str(modal.get("total")))
        chk(modal["bodyOverX"] <= 1, f"[{tag}] 모달 본문 가로 넘침 없음", str(modal["bodyOverX"]))
        chk(modal["cardOverX"] <= 1, f"[{tag}] 모달 카드 가로 넘침 없음", str(modal["cardOverX"]))
        chk(modal["docSW"] <= modal["iw"] + 1, f"[{tag}] 모달 열린 뒤 페이지 가로 넘침 없음",
            f"{modal['docSW']} > {modal['iw']}")

        pg.screenshot(path=str(OUT / f"items34_modal_{tag}_top.png"), full_page=False)
        pg.evaluate("() => { const b = document.getElementById('itBody'); b.scrollTop = b.scrollHeight; }")
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT / f"items34_modal_{tag}_bottom.png"), full_page=False)
        tail = pg.evaluate("""() => {
          const b = document.getElementById('itBody');
          const last = b.querySelector('.igrp:last-child .irow:last-child');
          const br = b.getBoundingClientRect(), lr = last.getBoundingClientRect();
          return {scrolled: b.scrollTop > 0, lastVisible: lr.bottom <= br.bottom + 1, txt: last.innerText.slice(0, 40)};
        }""")
        chk(tail["scrolled"], f"[{tag}] 본문 세로 스크롤 동작")
        chk(tail["lastVisible"], f"[{tag}] 마지막 행까지 도달", tail["txt"])

        for key, want in (("littly", EXPECT_LITTLY), ("groble", EXPECT_GROBLE)):
            pg.evaluate("() => { const b = document.getElementById('itBody'); b.scrollTop = 0; }")
            pg.locator(f'[data-icat="{key}"]').click()
            pg.wait_for_timeout(450)
            n = pg.evaluate("() => document.querySelectorAll('#itBody .irow').length")
            overx = pg.evaluate("""() => { const b = document.getElementById('itBody');
                return Math.max(b.scrollWidth - b.clientWidth,
                  ...[...b.querySelectorAll('.irow')].map(r => r.scrollWidth - r.clientWidth)); }""")
            chk(n == want, f"[{tag}] {key} 탭 {want}행", str(n))
            chk(overx <= 1, f"[{tag}] {key} 탭 가로 넘침 없음", str(overx))
            pg.screenshot(path=str(OUT / f"items34_modal_{tag}_{key}.png"), full_page=False)

        chk(len(errs) == 0, f"[{tag}] 콘솔·페이지 오류 0", "; ".join(errs[:3]))
        b.close()
    srv.shutdown()
    return res


def main() -> int:
    all_res: list[tuple[bool, str]] = []
    all_res += run("pc", 1440, 950, False)
    all_res += run("mobile", 390, 844, True)
    bad = [r for r in all_res if not r[0]]
    for ok, label in all_res:
        print(("OK   " if ok else "FAIL ") + label)
    print(f"\n{len(all_res) - len(bad)}/{len(all_res)} 통과")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
