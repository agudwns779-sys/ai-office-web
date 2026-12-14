#!/usr/bin/env python3
"""아이템 현황판 검수 — PC(1440)·모바일(390)에서 패널·모달이 잘림 없이 열리고 스크롤되는지.

검사:
 1) 콘솔 오류 0
 2) 문서 가로 넘침 0 (scrollWidth <= innerWidth + 1)
 3) 대시보드 패널: 3개 채널 칸 + 19개 아이템 모두 DOM에 있고, 항목이 잘리지 않음(가로 넘침 0)
 4) 모달: 열림 · 아이템 19행 · 탭 4개 · 본문 세로 스크롤 가능 · 마지막 행까지 스크롤됨
 5) 모달 안 가로 넘침 0
 6) 스크린샷 저장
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
        pg.wait_for_timeout(1200)

        def chk(ok, label, detail=""):
            res.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

        # 2) 문서 가로 넘침
        doc = pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
        chk(doc["sw"] <= doc["iw"] + 1, f"[{tag}] 페이지 가로 넘침 없음", f"{doc['sw']} > {doc['iw']}")

        # 3) 패널
        panel = pg.evaluate("""() => {
          const el = document.getElementById('iboard');
          if (!el) return {ok:false};
          const cols = el.querySelectorAll('.ib-col').length;
          const items = el.querySelectorAll('.ib-item').length;
          const over = el.scrollWidth - el.clientWidth;
          const box = el.getBoundingClientRect();
          const clipped = [...el.querySelectorAll('.ib-item .inm, .ib-item .ipr')]
            .filter(n => n.scrollWidth - n.clientWidth > 1).length;
          return {ok:true, cols, items, over, clipped,
                  w: Math.round(box.width), vis: box.height > 40};
        }""")
        chk(panel.get("ok"), f"[{tag}] 현황판 패널 존재")
        chk(panel.get("cols") == 3, f"[{tag}] 채널 칸 3개", str(panel.get("cols")))
        chk(panel.get("items") == 19, f"[{tag}] 아이템 19개 표시", str(panel.get("items")))
        chk(panel.get("over", 1) <= 1, f"[{tag}] 패널 가로 넘침 없음", str(panel.get("over")))
        chk(panel.get("clipped", 1) == 0, f"[{tag}] 항목 글자 잘림 없음", str(panel.get("clipped")))

        pg.screenshot(path=str(OUT / f"items_panel_{tag}.png"), full_page=False)
        # 패널 요소만 따로
        pg.locator("#iboard").screenshot(path=str(OUT / f"items_panel_only_{tag}.png"))

        # 4) 모달
        if mobile:
            pg.locator("#btnItems").click()
        else:
            pg.locator("#btnItems").click()
        pg.wait_for_timeout(600)
        modal = pg.evaluate("""() => {
          const m = document.getElementById('ibox');
          const body = document.getElementById('itBody');
          return {
            open: m && !m.hidden,
            tabs: document.querySelectorAll('#itTabs .tb').length,
            rows: document.querySelectorAll('#itBody .irow').length,
            groups: document.querySelectorAll('#itBody .igrp').length,
            bodyScroll: body.scrollHeight - body.clientHeight,
            bodyOverX: body.scrollWidth - body.clientWidth,
            cardOverX: (() => { const c = m.querySelector('.ibox-card'); return c.scrollWidth - c.clientWidth; })(),
            docSW: document.documentElement.scrollWidth, iw: window.innerWidth
          };
        }""")
        chk(modal["open"], f"[{tag}] 모달 열림")
        chk(modal["tabs"] == 4, f"[{tag}] 탭 4개", str(modal["tabs"]))
        chk(modal["rows"] == 19, f"[{tag}] 모달 19행", str(modal["rows"]))
        chk(modal["groups"] == 3, f"[{tag}] 그룹 3개", str(modal["groups"]))
        chk(modal["bodyOverX"] <= 1, f"[{tag}] 모달 본문 가로 넘침 없음", str(modal["bodyOverX"]))
        chk(modal["cardOverX"] <= 1, f"[{tag}] 모달 카드 가로 넘침 없음", str(modal["cardOverX"]))
        chk(modal["docSW"] <= modal["iw"] + 1, f"[{tag}] 모달 열린 뒤 페이지 가로 넘침 없음",
            f"{modal['docSW']} > {modal['iw']}")

        pg.screenshot(path=str(OUT / f"items_board_{tag}_top.png"), full_page=False)
        # 끝까지 스크롤
        pg.evaluate("() => { const b = document.getElementById('itBody'); b.scrollTop = b.scrollHeight; }")
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT / f"items_board_{tag}_bottom.png"), full_page=False)
        tail = pg.evaluate("""() => {
          const b = document.getElementById('itBody');
          const last = b.querySelector('.igrp:last-child .irow:last-child');
          const br = b.getBoundingClientRect(), lr = last.getBoundingClientRect();
          return {scrolled: b.scrollTop > 0, lastVisible: lr.bottom <= br.bottom + 1, txt: last.innerText.slice(0, 40)};
        }""")
        chk(tail["scrolled"], f"[{tag}] 본문 세로 스크롤 동작")
        chk(tail["lastVisible"], f"[{tag}] 마지막 행까지 도달", tail["txt"])

        # 탭 전환 (확장 채널)
        pg.locator('[data-icat="ext"]').click()
        pg.wait_for_timeout(400)
        ext = pg.evaluate("() => document.querySelectorAll('#itBody .irow').length")
        chk(ext == 3, f"[{tag}] 확장 채널 탭 3행", str(ext))
        pg.screenshot(path=str(OUT / f"items_board_{tag}_ext.png"), full_page=False)

        chk(len(errs) == 0, f"[{tag}] 콘솔 오류 0", "; ".join(errs[:3]))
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
