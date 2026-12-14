#!/usr/bin/env python3
"""신입 2명(전환 카피라이터·퍼널·이탈 분석가) 사옥 검수 — PC 1440 · 모바일 390.

검사:
 1) 콘솔 오류 0 · pageerror 0
 2) 문서 가로 넘침 0 (scrollWidth <= innerWidth + 1) — 층 카드·좌석 포함
 3) STAFF 에 copy(전환 카피라이터·5층)·funnel(퍼널·이탈 분석가·2층) 등록
 4) 5층·2층에 좌석(.char[data-agent])이 실제로 그려지고, 7석이 겹치지 않는다
 5) 좌석 뱃지에 엔진 아이콘·이름(⚡ 그로 / ✨ 재미) + 토큰바
 6) 좌석 클릭 → 오른쪽 창에 직책·업무·토큰 현황
 7) 스크린샷 저장 (PC/모바일 × 5층/2층/좌석 상세)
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


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def run(p, base, tag, width, height, mobile):
    res = []

    def chk(ok, label, detail=""):
        res.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": width, "height": height}, is_mobile=mobile,
                        has_touch=mobile, device_scale_factor=1)
    pg = ctx.new_page()
    errs: list[str] = []
    pg.on("console", lambda m: errs.append(f"console[{m.type}] {m.text}") if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append(f"pageerror {e}"))
    pg.goto(base + "tmp/ai-office-web/office.html", wait_until="load")
    pg.wait_for_timeout(1800)

    doc = pg.evaluate("({sw: document.documentElement.scrollWidth, iw: window.innerWidth})")
    chk(doc["sw"] <= doc["iw"] + 1, f"[{tag}] 페이지 가로 넘침 없음", f"{doc['sw']} > {doc['iw']}")

    def floor_info(floor, agent):
        pg.eval_on_selector(f'[data-go="{floor}"]', "el => el.click()")
        pg.wait_for_timeout(1100)
        return pg.evaluate("""(a) => {
          const room = document.getElementById('roomwrap') || document.body;
          const el = room.querySelector('.char[data-agent="' + a + '"]');
          const seats = [...room.querySelectorAll('.char[data-agent]')].map(n => {
            const r = n.getBoundingClientRect(); return {id: n.dataset.agent, x: r.x, w: r.width};
          }).sort((p, q) => p.x - q.x);
          let overlap = 0;
          for (let i = 1; i < seats.length; i++) if (seats[i].x < seats[i-1].x + seats[i-1].w - 1) overlap++;
          const tk = el ? el.querySelector('.tk') : null;
          const badges = [...room.querySelectorAll('.char .badge')].map(n => {
            const r = n.getBoundingClientRect(); return {x: r.x, r: r.right, w: r.width, y: Math.round(r.y / 6)};
          });
          // 같은 높이(줄)에 있는 뱃지만 서로 겹치면 안 된다 — 홀·짝 줄은 일부러 어긋나 있다.
          let bOverlap = 0;
          for (const row of [...new Set(badges.map(b => b.y))]) {
            const line = badges.filter(b => b.y === row).sort((p, q) => p.x - q.x);
            for (let i = 1; i < line.length; i++) if (line[i].x < line[i-1].r - 2) bOverlap++;
          }
          return {
            found: !!el,
            aria: el ? el.getAttribute('aria-label') : '',
            badge: el ? (el.querySelector('.badge').textContent || '') : '',
            tok: tk ? (tk.textContent || '') : '',
            bar: tk ? !!tk.querySelector('.tb i') : false,
            count: seats.length,
            overlap,
            bOverlap,
            ids: seats.map(s => s.id),
            roomOver: room.scrollWidth - room.clientWidth
          };
        }""", agent)

    f5 = floor_info(5, "copy")
    chk(f5["found"], f"[{tag}] 5층 전환 카피라이터 좌석 렌더", str(f5.get("ids")))
    chk("전환 카피라이터" in f5["aria"] and "COPY" in f5["aria"], f"[{tag}] 5층 좌석 aria(직책)", f5["aria"])
    chk("카피" in f5["badge"], f"[{tag}] 5층 좌석 뱃지(짧은 이름)", f5["badge"])
    if tag == "pc":
        chk("그로" in f5["tok"] and "⚡" in f5["tok"], f"[{tag}] 5층 엔진 뱃지(⚡ 그로)", f5["tok"])
    else:
        chk("⚡" in f5["tok"], f"[{tag}] 5층 엔진 아이콘(⚡ · 글씨는 상세 창)", f5["tok"])
    chk(f5["bar"], f"[{tag}] 5층 토큰바", f5["tok"])
    chk(f5["count"] == 7, f"[{tag}] 5층 좌석 7석(신입 포함)", str(f5["count"]))
    chk(f5["overlap"] == 0, f"[{tag}] 5층 좌석 겹침 0", str(f5["overlap"]))
    chk(f5["bOverlap"] == 0, f"[{tag}] 5층 이름 뱃지 겹침 0", f"겹친 뱃지 {f5['bOverlap']}쌍")
    chk(f5["roomOver"] <= 2, f"[{tag}] 5층 방 가로 넘침 없음", str(f5["roomOver"]))
    pg.screenshot(path=str(OUT / f"floor5_{tag}.png"))
    pg.evaluate("""(a) => {const el = [...document.querySelectorAll('.char[data-agent="'+a+'"]')].find(n => n.offsetParent !== null); if (el) el.click();}""", "copy")
    pg.wait_for_timeout(900)
    d5 = pg.evaluate("""() => {const m=document.getElementById('mon'), scr=document.getElementById('monScr'), ttl=document.getElementById('monTitle');const open=m&&!m.hidden;return {t:((ttl?ttl.textContent:'')+' '+(scr?scr.textContent:'')).replace(/\s+/g,' '), over:scr?scr.scrollWidth-scr.clientWidth:0, modal:!!open};}""")
    chk(d5["modal"] and "전환 카피라이터" in d5["t"] and "COPY" in d5["t"], f"[{tag}] 5층 좌석 클릭 → 업무 보드 창", d5["t"][:140])
    chk("그로" in d5["t"], f"[{tag}] 5층 상세에 엔진(그로)", d5["t"][:200])
    chk(d5["over"] <= 2, f"[{tag}] 5층 상세 창 가로 넘침 없음", str(d5["over"]))
    pg.screenshot(path=str(OUT / f"seat_copy_{tag}.png"))
    pg.evaluate("() => {const x=document.getElementById('monX'); if (x) x.click();}")

    pg.wait_for_timeout(400)
    pg.screenshot(path=str(OUT / f"floor5_{tag}_clean.png"))
    f2 = floor_info(2, "funnel")
    chk(f2["found"], f"[{tag}] 2층 퍼널·이탈 분석가 좌석 렌더", str(f2.get("ids")))
    chk("퍼널·이탈 분석가" in f2["aria"] and "CRO" in f2["aria"], f"[{tag}] 2층 좌석 aria(직책)", f2["aria"])
    chk("퍼널" in f2["badge"], f"[{tag}] 2층 좌석 뱃지(짧은 이름)", f2["badge"])
    if tag == "pc":
        chk("재미" in f2["tok"] and "✨" in f2["tok"], f"[{tag}] 2층 엔진 뱃지(✨ 재미)", f2["tok"])
    else:
        chk("✨" in f2["tok"], f"[{tag}] 2층 엔진 아이콘(✨ · 글씨는 상세 창)", f2["tok"])
    chk(f2["bar"], f"[{tag}] 2층 토큰바", f2["tok"])
    chk(f2["count"] == 7, f"[{tag}] 2층 좌석 7석(신입 포함)", str(f2["count"]))
    chk(f2["overlap"] == 0, f"[{tag}] 2층 좌석 겹침 0", str(f2["overlap"]))
    chk(f2["bOverlap"] == 0, f"[{tag}] 2층 이름 뱃지 겹침 0", f"겹친 뱃지 {f2['bOverlap']}쌍")
    chk(f2["roomOver"] <= 2, f"[{tag}] 2층 방 가로 넘침 없음", str(f2["roomOver"]))
    pg.screenshot(path=str(OUT / f"floor2_{tag}.png"))
    pg.evaluate("""(a) => {const el = [...document.querySelectorAll('.char[data-agent="'+a+'"]')].find(n => n.offsetParent !== null); if (el) el.click();}""", "funnel")
    pg.wait_for_timeout(900)
    d2 = pg.evaluate("""() => {const m=document.getElementById('mon'), scr=document.getElementById('monScr'), ttl=document.getElementById('monTitle');const open=m&&!m.hidden;return {t:((ttl?ttl.textContent:'')+' '+(scr?scr.textContent:'')).replace(/\s+/g,' '), over:scr?scr.scrollWidth-scr.clientWidth:0, modal:!!open};}""")
    chk(d2["modal"] and "퍼널·이탈 분석가" in d2["t"] and "CRO" in d2["t"], f"[{tag}] 2층 좌석 클릭 → 업무 보드 창", d2["t"][:140])
    chk("재미" in d2["t"], f"[{tag}] 2층 상세에 엔진(재미)", d2["t"][:200])
    chk(d2["over"] <= 2, f"[{tag}] 2층 상세 창 가로 넘침 없음", str(d2["over"]))
    pg.screenshot(path=str(OUT / f"seat_funnel_{tag}.png"))
    pg.evaluate("() => {const x=document.getElementById('monX'); if (x) x.click();}")


    # ── 채널 링크 (대표 지시 #33349) — 판매/홍보 카드·타일을 누르면 실제 채널이 새 창으로 열린다
    CH = {
        "리틀리": "https://litt.ly/agudwns779_", "크몽": "https://kmong.com", "그로블": "https://groble.im",
        "노션 글로벌": "https://app.notion.com/p/OS-2027-Pass-Study-OS-2027-4360867272c281f4b5adf81ff7aade3c",
        "카카오 이모티콘": "https://emoticonstudio.kakao.com",
        "인스타그램": "https://www.instagram.com/dailykit.kr/", "스레드": "https://www.threads.com/@dailykit.kr",
        "유튜브": "https://www.youtube.com/@dailykitnote", "블로그": "https://dailykitnote.blogspot.com",
    }
    ALIAS = {"인스타": "인스타그램", "리틀리 스토어": "리틀리", "노션·글로벌": "노션 글로벌"}
    links = pg.evaluate("""() => [...document.querySelectorAll('a.chlink')].map(a => ({
        text: (a.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
        href: a.getAttribute('href') || '',
        target: a.getAttribute('target') || '',
        rel: a.getAttribute('rel') || '',
        cursor: getComputedStyle(a).cursor,
        cls: a.className
    }))""")
    chk(len(links) >= 22, f"[{tag}] 채널 링크 개수(플랫폼 9 + 아이템 채널 9 + 아이템 모달 4)", str(len(links)))
    chk(all(l["target"] == "_blank" for l in links), f"[{tag}] 전부 새 창(target=_blank)", str([l['text'] for l in links if l['target'] != '_blank'][:3]))
    chk(all("noopener" in l["rel"] for l in links), f"[{tag}] 전부 rel=noopener", "x")
    chk(all(l["cursor"] == "pointer" for l in links), f"[{tag}] 커서 포인터", str([l['text'] for l in links if l['cursor'] != 'pointer'][:3]))
    hrefs = " ".join(l["href"] for l in links)
    for name, url in CH.items():
        chk(url in hrefs, f"[{tag}] {name} 링크 실제 URL 연결", url)
    # 카드 텍스트와 링크 URL 짝이 맞는지 (플랫폼 보드 타일)
    pairs = pg.evaluate("""() => [...document.querySelectorAll('#traffic a.chlink')].map(a => ({
        t: a.querySelector('.pf') ? a.querySelector('.pf').textContent.trim() : '',
        h: a.getAttribute('href') }))""")
    okpairs = True
    for pr in pairs:
        want = ALIAS.get(pr["t"], pr["t"])
        if CH.get(want) != pr["h"]:
            okpairs = False
    chk(okpairs and len(pairs) == 9, f"[{tag}] 플랫폼 타일 9개 텍스트↔URL 짝", str(pairs)[:200])
    # 파일에 직접 쓴 채널 바(폰에서도 눌리는 링크) — 9곳
    bar = pg.evaluate("""() => [...document.querySelectorAll('#chbar a')].map(a => ({h: a.getAttribute('href'), t: a.getAttribute('target'), r: a.getAttribute('rel'), c: getComputedStyle(a).cursor, txt: a.textContent.trim()}))""")
    chk(len(bar) == 9, f"[{tag}] 채널 바 링크 9곳", str(len(bar)))
    barhref = " ".join(b["h"] for b in bar)
    for name, url in CH.items():
        chk(url in barhref, f"[{tag}] 채널 바 {name} URL", url)
    chk(all(b["t"] == "_blank" and "noopener" in b["r"] for b in bar), f"[{tag}] 채널 바 새 창+noopener", str(bar[:2]))
    chk(all(b["c"] == "pointer" for b in bar), f"[{tag}] 채널 바 커서 포인터")

    # 실제 클릭 → 새 탭이 열리고 그 주소가 맞는지 (리틀리 타일)
    ctx = pg.context
    with ctx.expect_page(timeout=8000) as newp:
        pg.evaluate("""() => {const a=[...document.querySelectorAll('#traffic a.chlink')].find(n=>n.textContent.includes('리틀리')); if(a) a.click();}""")
    tab = newp.value
    pg.wait_for_timeout(300)
    chk("litt.ly" in tab.url or "litt.ly" in (tab.url if tab.url else ""), f"[{tag}] 리틀리 타일 클릭 → 새 탭으로 litt.ly", tab.url)
    tab.close()

    chk(len([e for e in errs if "favicon" not in e]) == 0, f"[{tag}] 콘솔 오류 0", "; ".join(errs[:3]))
    b.close()
    return res


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    srv, base = serve(ROOT)
    results = []
    with sync_playwright() as p:
        results += run(p, base, "pc", 1440, 950, False)
        results += run(p, base, "mobile", 390, 844, True)
    srv.shutdown()
    bad = [r for r in results if not r[0]]
    for ok, label in results:
        print(("OK   " if ok else "FAIL ") + label)
    print(f"\n{len(results) - len(bad)}/{len(results)} 통과")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
