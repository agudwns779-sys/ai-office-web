#!/usr/bin/env python3
"""판매·수익 관제 미니앱 — 판매/홍보 채널 9곳 링크 검수 (PC 1440 · 모바일 390).

검사: 채널 행 9개가 <a class="chrow chlink"> 로 실제 URL·새 창·noopener·포인터 커서를 갖는지,
      그로블 카드 머리 링크, 콘솔 오류 0, 가로 넘침 0, 스크린샷.
"""

from __future__ import annotations

import functools
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path("/workspace")
OUT = Path("/workspace/downloads/new-hires-qa")
CH = {
    "리틀리": "https://litt.ly/agudwns779_",
    "크몽": "https://kmong.com",
    "그로블": "https://groble.im",
    "노션 글로벌": "https://app.notion.com/p/OS-2027-Pass-Study-OS-2027-4360867272c281f4b5adf81ff7aade3c",
    "카카오 이모티콘": "https://emoticonstudio.kakao.com",
    "인스타그램": "https://www.instagram.com/dailykit.kr/",
    "스레드": "https://www.threads.com/@dailykit.kr",
    "유튜브": "https://www.youtube.com/@dailykitnote",
    "블로그": "https://dailykitnote.blogspot.com",
}


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/"
    res = []

    def chk(ok, label, detail=""):
        res.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    with sync_playwright() as p:
        for tag, w, h, mob in (("pc", 1440, 950, False), ("mobile", 390, 844, True)):
            b = p.chromium.launch()
            ctx = b.new_context(viewport={"width": w, "height": h}, is_mobile=mob, has_touch=mob)
            pg = ctx.new_page()
            errs = []
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(base + "mini-apps/kmong-dashboard/index.html", wait_until="load")
            pg.wait_for_timeout(1500)

            doc = pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
            chk(doc["sw"] <= doc["iw"] + 1, f"[관제 {tag}] 가로 넘침 없음", f"{doc['sw']}>{doc['iw']}")

            rows = pg.evaluate("""() => [...document.querySelectorAll('.chlist a.chrow')].map(a => ({
                name: (a.querySelector('.ct b') || {}).textContent || '',
                href: a.getAttribute('href') || '', target: a.getAttribute('target') || '',
                rel: a.getAttribute('rel') || '', cursor: getComputedStyle(a).cursor }))""")
            chk(len(rows) == 9, f"[관제 {tag}] 채널 행 9곳 링크", str(len(rows)))
            for r in rows:
                want = CH.get(r["name"].strip())
                chk(want == r["href"], f"[관제 {tag}] {r['name']} URL", f"{r['href']} ≠ {want}")
                chk(r["target"] == "_blank" and "noopener" in r["rel"], f"[관제 {tag}] {r['name']} 새 창+noopener", str(r))
                chk(r["cursor"] == "pointer", f"[관제 {tag}] {r['name']} 커서 포인터", r["cursor"])

            groble = pg.evaluate("""() => [...document.querySelectorAll('a.lk')].map(a => a.getAttribute('href')).join(' ')""")
            chk("https://groble.im" in groble, f"[관제 {tag}] 그로블 카드 머리 링크", groble)

            with ctx.expect_page(timeout=8000) as newp:
                pg.evaluate("""() => {const a=[...document.querySelectorAll('.chlist a.chrow')].find(n=>n.textContent.includes('리틀리')); if(a) a.click();}""")
            tab = newp.value
            pg.wait_for_timeout(300)
            chk("litt.ly" in tab.url, f"[관제 {tag}] 리틀리 행 클릭 → 새 탭 litt.ly", tab.url)
            tab.close()

            pg.evaluate("""() => {const el=document.querySelector('.chlist'); if(el) el.scrollIntoView({block:'center'});}""")
            pg.wait_for_timeout(400)
            pg.screenshot(path=str(OUT / f"dash_links_{tag}.png"))
            chk(len([e for e in errs if "favicon" not in e]) == 0, f"[관제 {tag}] 콘솔 오류 0", "; ".join(errs[:3]))
            b.close()

    srv.shutdown()
    for ok, label in res:
        print(("OK   " if ok else "FAIL ") + label)
    bad = [r for r in res if not r[0]]
    print(f"\n{len(res) - len(bad)}/{len(res)} 통과")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
