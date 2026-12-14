#!/usr/bin/env python3
"""배포본 실서버 종단 검사 — 지시 대화창에서 피클(COO)에게 보내면 실제 릴레이가 답하는지.

- GitHub Pages(office.html) + Render 릴레이(실서버·실키)
- 키는 환경변수 RELAY_SHARED_KEY 에서만 읽어 브라우저 localStorage 에 넣는다(출력하지 않는다).
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "https://agudwns779-sys.github.io/ai-office-web/office.html"
OUT = Path("/workspace/downloads/ai-office-web")


def main() -> int:
    key = os.environ.get("RELAY_SHARED_KEY", "").strip()
    if not key:
        print("RELAY_SHARED_KEY 없음")
        return 2
    results: list[tuple[bool, str]] = []

    def check(ok, label, detail=""):
        results.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
        page.add_init_script(
            "try{ localStorage.setItem('ai_relay_key', %s); localStorage.removeItem('of_chat_pos'); }catch(e){}" % json.dumps(key)
        )
        page.goto(URL, wait_until="load")
        page.wait_for_timeout(900)
        page.click("#chatFab")
        page.wait_for_timeout(500)
        check(page.eval_on_selector("#cpNote", "e => e.hidden"), "릴레이 키 있음 — 안내문이 뜨지 않는다")

        head = page.eval_on_selector("#cpHead", "e => { const r = e.getBoundingClientRect(); return {l: r.left, t: r.top, w: r.width, h: r.height}; }")
        page.mouse.move(head["l"] + 70, head["t"] + head["h"] / 2)
        page.mouse.down()
        for i in range(1, 11):
            page.mouse.move(head["l"] + 70 - 300 * i / 10, head["t"] + head["h"] / 2 - 160 * i / 10)
        page.mouse.up()
        page.wait_for_timeout(300)
        moved = page.eval_on_selector("#chatp", "e => { const r = e.getBoundingClientRect(); return {l: r.left, t: r.top}; }")
        check(abs(moved["l"] - head["l"]) > 60, "배포본에서도 대화창이 끌려 옮겨진다", str(moved))

        sent_at = time.time()
        page.fill("#cpInput", "지시 대화창 점검입니다. 12초 다리로 답이 오는지 한 줄로 알려 주세요.")
        page.click("#cpSend")
        answer = ""
        for _ in range(24):  # 최대 60초
            page.wait_for_timeout(2500)
            bubbles = page.eval_on_selector_all(
                "#cpFeed .fmsg.ai .fx", "els => els.map(e => e.innerText.trim()).filter(Boolean)"
            )
            if bubbles:
                answer = bubbles[-1]
                break
        took = time.time() - sent_at
        check(bool(answer), "실서버 — 피클(COO) 자리 지시에 답이 대화창에 뜬다", f"{took:.0f}s")
        check(took < 40, "실서버 — 40초 안에 답(다리 12초 + 생성)", f"{took:.1f}s: {answer[:80]}")
        print(f"[실측] 답변 도착 {took:.1f}초: {answer[:200]}")
        page.screenshot(path=str(OUT / "live_chat_reply.png"))

        status = page.inner_text("#cpSt")
        check("릴레이 정상" in status or "실시간" in status, "릴레이 상태줄이 살아 있는 값을 읽는다", status[:80])
        check(not errors, "배포본 콘솔·페이지 오류 0건", "; ".join(errors[:3]))
        ctx.close()

        # 폰 390 — 이동 + 키 없음 안내
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        page = ctx.new_page()
        me: list[str] = []
        page.on("pageerror", lambda e: me.append(str(e)))
        page.add_init_script("try{ localStorage.removeItem('ai_relay_key'); }catch(e){}")
        page.goto(URL, wait_until="load")
        page.wait_for_timeout(800)
        page.tap("#chatFab")
        page.wait_for_timeout(400)
        note = page.inner_text("#cpNote") if not page.eval_on_selector("#cpNote", "e => e.hidden") else ""
        check("릴레이 키" in note, "폰 — 키가 없으면 이유를 대화창에 적는다", note[:100])
        page.screenshot(path=str(OUT / "live_mobile_nokey.png"))
        ctx.close()
        browser.close()

    print()
    ok_all = True
    for ok, label in results:
        print(("PASS  " if ok else "FAIL  ") + label)
        ok_all = ok_all and ok
    print(f"\n{sum(1 for o, _ in results if o)}/{len(results)} 통과")
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
