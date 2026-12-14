#!/usr/bin/env python3
"""🛒 판매 채널 / 📣 홍보 채널 구분 검수 — 사옥(office.html) · 판매 관제 보드(kmong-dashboard).

검사:
 1) 콘솔 오류 0 · pageerror 0
 2) 문서 가로 넘침 0 (scrollWidth <= innerWidth + 1)
 3) 사옥: 플랫폼 보드가 판매/홍보 두 줄로 갈라짐 + 그로블 타일 존재
 4) 사옥: 아이템 현황판 판매 칸 5곳 · 홍보 줄 4곳 + 그로블 칸
 5) 사옥: 아이템 모달 탭 6개 · 행 19+4 · 가로 넘침 0
 6) 관제 보드: 판매 채널 5줄 · 홍보 채널 4줄 · 그로블 수치 카드 · 통합 현황 3묶음
 7) 스크린샷 저장
"""
from __future__ import annotations

import functools
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path("/workspace")
OUT = Path("/workspace/downloads/channel-split")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def open_page(p, base, rel, width, height, mobile):
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": width, "height": height},
                        is_mobile=mobile, has_touch=mobile, device_scale_factor=1)
    pg = ctx.new_page()
    errs: list[str] = []
    pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
    pg.goto(base + rel, wait_until="load")
    pg.wait_for_timeout(1500)
    return b, pg, errs


def run_office(p, base, tag, width, height, mobile):
    res = []
    b, pg, errs = open_page(p, base, "tmp/ai-office-web/office.html", width, height, mobile)

    def chk(ok, label, detail=""):
        res.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    doc = pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
    chk(doc["sw"] <= doc["iw"] + 1, f"[사옥 {tag}] 페이지 가로 넘침 없음", f"{doc['sw']} > {doc['iw']}")

    tr = pg.evaluate("""() => {
      const el = document.getElementById('traffic');
      const sell = el.querySelector('.tgh.sell'), promo = el.querySelector('.tgh.promo');
      return {
        sell: sell ? sell.innerText.trim() : '',
        promo: promo ? promo.innerText.trim() : '',
        tiles: el.querySelectorAll('.tile').length,
        groble: el.innerText.includes('그로블'),
        grobleTile: [...el.querySelectorAll('.tile .pf')].some(n => n.textContent.trim() === '그로블'),
        over: el.scrollWidth - el.clientWidth
      };
    }""")
    chk("판매 채널" in tr["sell"], f"[사옥 {tag}] 플랫폼 보드 판매 채널 머리", tr["sell"])
    chk("홍보 채널" in tr["promo"], f"[사옥 {tag}] 플랫폼 보드 홍보 채널 머리", tr["promo"])
    chk(tr["groble"] and tr["grobleTile"], f"[사옥 {tag}] 플랫폼 보드에 그로블 타일", str(tr["groble"]))
    chk(tr["tiles"] == 9, f"[사옥 {tag}] 타일 9개(판매 5 · 홍보 4)", str(tr["tiles"]))
    chk(tr["over"] <= 1, f"[사옥 {tag}] 플랫폼 보드 가로 넘침 없음", str(tr["over"]))

    ib = pg.evaluate("""() => {
      const el = document.getElementById('iboard');
      const promo = el.querySelector('.ib-promo');
      const clipped = [...el.querySelectorAll('.ib-item, .ib-promo .pc, .ibgh .bd')]
        .filter(n => n.scrollWidth - n.clientWidth > 1).length;
      return {
        sellHead: el.querySelector('.ibgh.sell') ? el.querySelector('.ibgh.sell').innerText : '',
        promoHead: promo ? promo.querySelector('.ibgh.promo').innerText : '',
        cols: el.querySelectorAll('.ib-col').length,
        items: el.querySelectorAll('.ib-item').length,
        promoCards: el.querySelectorAll('.ib-promo .pc').length,
        grobleCol: [...el.querySelectorAll('.ib-col .ch .cn')].some(n => n.textContent.trim() === '그로블'),
        clipped,
        over: el.scrollWidth - el.clientWidth
      };
    }""")
    chk("판매 채널" in ib["sellHead"], f"[사옥 {tag}] 아이템 판매 채널 머리", ib["sellHead"])
    chk("홍보 채널" in ib["promoHead"], f"[사옥 {tag}] 아이템 홍보 채널 머리", ib["promoHead"])
    chk(ib["cols"] == 5, f"[사옥 {tag}] 판매 채널 칸 5곳", str(ib["cols"]))
    chk(ib["items"] == 19, f"[사옥 {tag}] 아이템 19건", str(ib["items"]))
    chk(ib["promoCards"] == 4, f"[사옥 {tag}] 홍보 채널 4곳", str(ib["promoCards"]))
    chk(ib["grobleCol"], f"[사옥 {tag}] 아이템 칸에 그로블")
    chk(ib["clipped"] == 0, f"[사옥 {tag}] 잘린 글자 없음", str(ib["clipped"]))
    chk(ib["over"] <= 1, f"[사옥 {tag}] 아이템 판 가로 넘침 없음", str(ib["over"]))

    pg.screenshot(path=str(OUT / f"office_{tag}_top.png"))
    pg.locator("#iboard").screenshot(path=str(OUT / f"office_{tag}_itemboard.png"))
    pg.locator("#traffic").screenshot(path=str(OUT / f"office_{tag}_traffic.png"))

    pg.locator("#btnItems").click()
    pg.wait_for_timeout(700)
    mo = pg.evaluate("""() => {
      const m = document.getElementById('ibox'), b = document.getElementById('itBody');
      return { open: m && !m.hidden, tabs: document.querySelectorAll('#itTabs .tb').length,
               rows: document.querySelectorAll('#itBody .irow').length,
               groups: document.querySelectorAll('#itBody .igrp').length,
               promoGroup: b.innerText.includes('홍보 채널'),
               overX: b.scrollWidth - b.clientWidth };
    }""")
    chk(mo["open"], f"[사옥 {tag}] 아이템 모달 열림")
    chk(mo["tabs"] == 6, f"[사옥 {tag}] 모달 탭 6개(전체+판매 5)", str(mo["tabs"]))
    chk(mo["rows"] == 23, f"[사옥 {tag}] 모달 19건 + 홍보 4곳", str(mo["rows"]))
    chk(mo["promoGroup"], f"[사옥 {tag}] 모달에 홍보 채널 묶음")
    chk(mo["overX"] <= 1, f"[사옥 {tag}] 모달 가로 넘침 없음", str(mo["overX"]))
    pg.screenshot(path=str(OUT / f"office_{tag}_modal.png"))

    chk(len([e for e in errs if "favicon" not in e]) == 0, f"[사옥 {tag}] 콘솔 오류 0", "; ".join(errs[:3]))
    b.close()
    return res


def run_dash(p, base, tag, width, height, mobile):
    res = []
    b, pg, errs = open_page(p, base, "mini-apps/kmong-dashboard/index.html", width, height, mobile)

    def chk(ok, label, detail=""):
        res.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    doc = pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
    chk(doc["sw"] <= doc["iw"] + 1, f"[관제 {tag}] 페이지 가로 넘침 없음", f"{doc['sw']} > {doc['iw']}")

    d = pg.evaluate("""() => {
      const sell = document.querySelector('.chgh.sell'), promo = document.querySelector('.chgh.promo');
      const lists = document.querySelectorAll('.chlist');
      const clipped = [...document.querySelectorAll('.chrow .ct b, .chrow .cs, .metric dd')]
        .filter(n => n.scrollWidth - n.clientWidth > 1).length;
      return {
        sell: sell ? sell.innerText : '', promo: promo ? promo.innerText : '',
        sellRows: lists[0] ? lists[0].querySelectorAll('.chrow').length : 0,
        promoRows: lists[1] ? lists[1].querySelectorAll('.chrow').length : 0,
        groble: document.body.innerText.includes('그로블'),
        grobleMetric: document.body.innerText.includes('4.84%'),
        unisec: document.querySelectorAll('.unisec').length,
        rowsLittly: document.querySelectorAll('.unisec:nth-of-type(2) .urow').length,
        clipped,
        over: Math.max(...[...document.querySelectorAll('.card')].map(c => c.scrollWidth - c.clientWidth))
      };
    }""")
    chk("판매 채널" in d["sell"], f"[관제 {tag}] 🛒 판매 채널 머리", d["sell"])
    chk("홍보 채널" in d["promo"], f"[관제 {tag}] 📣 홍보 채널 머리", d["promo"])
    chk(d["sellRows"] == 5, f"[관제 {tag}] 판매 채널 5줄", str(d["sellRows"]))
    chk(d["promoRows"] == 4, f"[관제 {tag}] 홍보 채널 4줄", str(d["promoRows"]))
    chk(d["groble"] and d["grobleMetric"], f"[관제 {tag}] 그로블 채널·수치", str(d["groble"]))
    chk(d["unisec"] == 3, f"[관제 {tag}] 통합 현황 3묶음(크몽·리틀리·그로블)", str(d["unisec"]))
    chk(d["rowsLittly"] == 10, f"[관제 {tag}] 리틀리 10종", str(d["rowsLittly"]))
    chk(d["clipped"] == 0, f"[관제 {tag}] 잘린 글자 없음", str(d["clipped"]))
    chk(d["over"] <= 1, f"[관제 {tag}] 카드 가로 넘침 없음", str(d["over"]))

    pg.screenshot(path=str(OUT / f"dash_{tag}_top.png"), full_page=False)
    pg.evaluate("() => document.querySelector('.chgh.sell').scrollIntoView({block:'center'})")
    pg.wait_for_timeout(400)
    pg.screenshot(path=str(OUT / f"dash_{tag}_channels.png"))
    pg.evaluate("() => document.querySelector('.metrics') ? document.querySelector('.metrics').scrollIntoView({block:'center'}) : null")
    pg.wait_for_timeout(400)
    pg.screenshot(path=str(OUT / f"dash_{tag}_groble.png"))

    chk(len([e for e in errs if "favicon" not in e]) == 0, f"[관제 {tag}] 콘솔 오류 0", "; ".join(errs[:3]))
    b.close()
    return res


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    srv, base = serve(ROOT)
    all_res = []
    with sync_playwright() as p:
        all_res += run_office(p, base, "pc", 1440, 950, False)
        all_res += run_office(p, base, "mobile", 390, 844, True)
        all_res += run_dash(p, base, "pc", 1440, 950, False)
        all_res += run_dash(p, base, "mobile", 390, 844, True)
    srv.shutdown()
    bad = [r for r in all_res if not r[0]]
    for ok, label in all_res:
        print(("OK   " if ok else "FAIL ") + label)
    print(f"\n{len(all_res) - len(bad)}/{len(all_res)} 통과")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
