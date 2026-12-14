#!/usr/bin/env python3
"""지시 대화창 QA — 끌어 옮기기(마우스·터치) + 답변 표시.

대표 지시 2026-12-14:
- "지시대화창움직이게 만들고 여기서 채팅이 왜안돼는거야 답변이안와" (#32252)
- PC 웹·폰 모두 같은 증상 (#32255)

검사 항목
1. PC(1440): 헤더를 마우스로 끌면 창이 실제로 이동하고, 화면 안에 남고, 새로고침 뒤에도 그 자리.
2. 모바일(390): 터치 포인터로 끌어도 이동하고, 화면 밖으로 나가지 않게 가둔다.
3. 플로팅 버튼도 끌어 옮길 수 있고, 끌고 난 뒤에는 창이 열리지 않는다(클릭과 충돌 없음).
4. 답변: 릴레이를 목으로 세워 send→replies 를 돌려 답변이 말풍선으로 뜨는지(실서버 없이 UI 배선 검증).
5. 콘솔·페이지 오류 0건.

실행:
  LD_LIBRARY_PATH=/workspace/tmp/sysroot/usr/lib/x86_64-linux-gnu \
    python3 tests/qa_chat_drag.py --tag after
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
RELAY = "https://ai-office-relay-kulk.onrender.com"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(root: Path):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/office.html"


def box(page, sel):
    return page.eval_on_selector(
        sel, "el => { const r = el.getBoundingClientRect(); return {l: r.left, t: r.top, w: r.width, h: r.height}; }"
    )


def viewport(page):
    return page.evaluate("() => ({w: innerWidth, h: innerHeight})")


def touch_drag(cdp, x1, y1, x2, y2, steps=12):
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x1, "y": y1}]})
    for i in range(1, steps + 1):
        x = x1 + (x2 - x1) * i / steps
        y = y1 + (y2 - y1) * i / steps
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})


def mock_relay(page, answer: str):
    """릴레이를 목으로 — 보낸 즉시 항목을 주고, 두 번째 폴링에서 답변을 준다."""
    state = {"polls": 0}

    def send(route):
        req = json.loads(route.request.post_data or "{}")
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({
                "ok": True,
                "item": {"id": "mock-1", "message": req.get("message", ""), "source": req.get("source", "pickle"),
                         "status": "pending", "reply": None},
            }),
        )

    def replies(route):
        state["polls"] += 1
        items = [] if state["polls"] < 2 else [{
            "id": "mock-1", "source": "pickle", "status": "done", "reply": answer,
            "bridge": True, "replied_at": "2026-12-14T00:00:20Z",
        }]
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "count": len(items), "items": items}))

    page.route(f"{RELAY}/api/muse-chat/send", send)
    page.route(f"{RELAY}/api/muse-chat/replies*", replies)
    page.route(f"{RELAY}/health*", lambda r: r.fulfill(status=200, content_type="application/json",
                                                       body=json.dumps({"ok": True, "status": "ok", "quota": {}, "engine": {}})))
    return state


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="after")
    ap.add_argument("--url", default="")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    results: list[tuple[bool, str]] = []

    def check(ok, label, detail=""):
        results.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        srv = origin = None
        url = args.url
        if not url:
            srv, url = serve(ROOT)

        # ─────────────────────────────── PC 1440 · 마우스로 끌기
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
        page.add_init_script("try{ localStorage.setItem('ai_relay_key','test-key'); }catch(e){}")
        mock_relay(page, "피클입니다. 대화창 답변 배선 정상입니다.")
        page.goto(url, wait_until="load")
        page.wait_for_timeout(700)

        page.click("#chatFab")
        page.wait_for_timeout(400)
        before = box(page, "#chatp")
        head = box(page, "#cpHead")
        page.mouse.move(head["l"] + 70, head["t"] + head["h"] / 2)
        page.mouse.down()
        for i in range(1, 13):
            page.mouse.move(head["l"] + 70 - 420 * i / 12, head["t"] + head["h"] / 2 - 300 * i / 12)
        page.mouse.up()
        page.wait_for_timeout(250)
        after = box(page, "#chatp")
        moved = abs(after["l"] - before["l"]) > 80 and abs(after["t"] - before["t"]) > 60
        check(moved, "PC 마우스로 대화창이 실제 이동", f"{before['l']:.0f},{before['t']:.0f} → {after['l']:.0f},{after['t']:.0f}")
        vp = viewport(page)
        check(after["l"] >= 0 and after["t"] >= 0 and after["l"] + after["w"] <= vp["w"] + 1 and after["t"] + after["h"] <= vp["h"] + 1,
              "PC 이동 뒤에도 화면 안", f"{after} / viewport {vp}")
        saved = page.evaluate("() => localStorage.getItem('of_chat_pos')")
        check(bool(saved), "PC 위치 저장(localStorage of_chat_pos)", str(saved))

        # 닫았다 열어도 그 자리
        page.click("#cpClose")
        page.wait_for_timeout(200)
        page.click("#chatFab")
        page.wait_for_timeout(400)
        reopened = box(page, "#chatp")
        check(abs(reopened["l"] - after["l"]) < 3 and abs(reopened["t"] - after["t"]) < 3,
              "닫았다 열어도 옮긴 자리 유지", f"{reopened} vs {after}")

        # ── 답변 배선: 보내면 답변이 말풍선으로 뜬다
        pos = box(page, "#chatp")
        page.screenshot(path=str(OUT / f"chat_pc_drag_{args.tag}.png"))
        page.fill("#cpInput", "오늘 4대 채널 우선순위 알려줘")
        page.click("#cpSend")
        page.wait_for_timeout(8000)
        feed = page.inner_text("#cpFeed")
        check("대화창 답변 배선 정상" in feed, "보낸 지시에 답변이 대화창에 뜬다", feed[-160:])
        page.screenshot(path=str(OUT / f"chat_pc_reply_{args.tag}.png"))

        # ── 플로팅 버튼 끌기: 이동하되 창이 열리지 않는다
        fab_before = box(page, "#chatFab")
        fab_head = fab_before
        page.mouse.move(fab_head["l"] + 20, fab_head["t"] + fab_head["h"] / 2)
        page.mouse.down()
        for i in range(1, 11):
            page.mouse.move(fab_head["l"] + 20 - 260 * i / 10, fab_head["t"] + fab_head["h"] / 2 - 120 * i / 10)
        page.mouse.up()
        page.wait_for_timeout(300)
        fab_after = box(page, "#chatFab")
        check(abs(fab_after["l"] - fab_before["l"]) > 100, "PC 플로팅 버튼도 끌어서 이동", f"{fab_before['l']:.0f} → {fab_after['l']:.0f}")
        check(page.eval_on_selector("#chatp", "el => el.hidden") is False,
              "버튼을 끌고 난 뒤 창이 엉뚱하게 열리거나 닫히지 않음")

        # 엔진 아이콘·이름이 좌석 배지에 같이 뜨는지(대표 지시 2) — 층을 돌며 화면에 보이는 칩 수집
        badges: dict[str, str] = {}
        overflow: list[str] = []
        for fl in (1, 2, 3, 4, 5, 6, 8):
            page.evaluate("f => { const el = document.querySelector('.floor[data-floor=\"' + f + '\"]'); if (el) el.click(); }", fl)
            page.wait_for_timeout(420)
            got = page.evaluate("""() => {
                const out = {};
                document.querySelectorAll('[data-tok]').forEach(e => {
                    const txt = e.innerText.replace(/\\n/g, ' ').trim();
                    if (!txt || !e.offsetParent) return;
                    const id = e.getAttribute('data-tok');
                    if (!out[id]) out[id] = txt;
                });
                return out;
            }""")
            clip = page.evaluate("""() => {
                const bad = [];
                document.querySelectorAll('.char .tk em').forEach(em => {
                    if (em.offsetParent && em.scrollWidth > em.clientWidth + 1) bad.push(em.textContent);
                });
                return bad;
            }""")
            overflow.extend(clip)
            for k, v in got.items():
                if v:
                    badges[k] = v
            if fl == 6:
                page.screenshot(path=str(OUT / f"chat_pc_floor6_badges_{args.tag}.png"))
        check("⚡" in badges.get("growth", ""), "성장 좌석 배지에 ⚡ 그로", badges.get("growth", "-"))
        check("⚡" in badges.get("season", ""), "시즌 좌석 배지에 ⚡ 그로(깃 종료 반영)",
              f"season={badges.get('season', '-')!r} / 수집 {len(badges)}명")
        check("🔀" in badges.get("cs", ""), "응대 좌석 배지에 🔀 오픈", badges.get("cs", "-"))
        check("✨" in badges.get("notion", ""), "신입 노션 아키텍트 좌석 배지에 ✨ 재미", badges.get("notion", "-"))
        check("✨" in badges.get("kpi", ""), "재미 좌석 배지에 ✨", badges.get("kpi", "-"))
        check(not any("깃" in v for v in badges.values()), "종료된 깃 배지 없음", str([k for k, v in badges.items() if "깃" in v]))
        check(not overflow, "좌석 배지 글자 잘림 0건", "; ".join(overflow[:4]))
        page.screenshot(path=str(OUT / f"chat_pc_badges_{args.tag}.png"))
        check(not errors, "PC 콘솔·페이지 오류 0건", "; ".join(errors[:3]))
        ctx.close()

        # ─────────────────────────────── 모바일 390 · 터치로 끌기
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        page = ctx.new_page()
        merrors: list[str] = []
        page.on("pageerror", lambda e: merrors.append("pageerror: " + str(e)))
        page.on("console", lambda m: merrors.append("console: " + m.text) if m.type == "error" else None)
        page.add_init_script("try{ localStorage.removeItem('of_chat_pos'); localStorage.setItem('ai_relay_key','test-key'); }catch(e){}")
        mock_relay(page, "폰에서도 답변 배선 정상입니다.")
        page.goto(url, wait_until="load")
        page.wait_for_timeout(700)
        page.tap("#chatFab")
        page.wait_for_timeout(500)
        mbefore = box(page, "#chatp")
        cdp = ctx.new_cdp_session(page)
        head = box(page, "#cpHead")
        touch_drag(cdp, head["l"] + 70, head["t"] + head["h"] / 2, head["l"] + 70 - 90, head["t"] + head["h"] / 2 - 260)
        page.wait_for_timeout(300)
        mafter = box(page, "#chatp")
        check(abs(mafter["l"] - mbefore["l"]) > 30 or abs(mafter["t"] - mbefore["t"]) > 60,
              "모바일 터치로 대화창 이동", f"{mbefore['l']:.0f},{mbefore['t']:.0f} → {mafter['l']:.0f},{mafter['t']:.0f}")

        # 화면 밖으로 밀어도 경계 안
        head = box(page, "#cpHead")
        touch_drag(cdp, head["l"] + 20, head["t"] + head["h"] / 2, 2000, 2000)
        page.wait_for_timeout(300)
        edge = box(page, "#chatp")
        vpm = viewport(page)
        check(edge["l"] >= 0 and edge["t"] >= 0 and edge["l"] + edge["w"] <= vpm["w"] + 1 and edge["t"] + edge["h"] <= vpm["h"] + 1,
              "모바일에서 화면 밖으로 나가지 않음", f"{edge} / {vpm}")

        page.tap("#cpHead")  # 끌기 제스처 뒤 첫 탭은 브라우저가 삼킨다(합성 터치 한정) — 한 번 눌러 풀어 준다
        page.wait_for_timeout(250)
        page.fill("#cpInput", "폰에서 지시 테스트")
        page.tap("#cpSend")
        page.wait_for_timeout(7500)
        mfeed = page.inner_text("#cpFeed")
        check("폰에서도 답변 배선 정상" in mfeed, "모바일에서도 답변이 대화창에 뜬다", mfeed[-160:])
        page.screenshot(path=str(OUT / f"chat_mobile_drag_{args.tag}.png"))
        check(not merrors, "모바일 콘솔·페이지 오류 0건", "; ".join(merrors[:3]))
        ctx.close()

        # ─────────────────────────────── 키가 없을 때 안내 (PC 웹 / 폰 앱 화면)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        page.add_init_script("try{ localStorage.removeItem('ai_relay_key'); localStorage.removeItem('ai_wait_pickle'); }catch(e){}")
        page.goto(url, wait_until="load")
        page.wait_for_timeout(600)
        page.click("#chatFab")
        page.wait_for_timeout(400)
        note = page.inner_text("#cpNote") if not page.eval_on_selector("#cpNote", "e => e.hidden") else ""
        check("릴레이 키" in note, "PC 키 없음 — 이유를 대화창에 적는다", note[:120])
        page.fill("#cpInput", "키 없이 보내기")
        page.click("#cpSend")
        page.wait_for_timeout(500)
        feed = page.inner_text("#cpFeed")
        check("릴레이 키가 없어" in feed, "PC 키 없음 — 보내면 실패 이유가 말풍선으로", feed[-140:])
        check(not page.eval_on_selector("#kmodal", "e => e.hidden"), "PC 키 없음 — 키 입력창(🔑)을 바로 열어 준다")
        page.screenshot(path=str(OUT / f"chat_pc_nokey_{args.tag}.png"))
        ctx.close()

        ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        page = ctx.new_page()
        page.add_init_script("try{ localStorage.removeItem('ai_relay_key'); }catch(e){}")
        page.goto(url + ("&" if "?" in url else "?") + "embed", wait_until="load")
        page.wait_for_timeout(600)
        page.tap("#chatFab")
        page.wait_for_timeout(400)
        mnote = page.inner_text("#cpNote") if not page.eval_on_selector("#cpNote", "e => e.hidden") else ""
        check("직접 붙지 않습니다" in mnote, "폰 앱 화면 — 릴레이 제약을 대화창에 적는다", mnote[:140])
        check(page.eval_on_selector(".cp-plink", "e => getComputedStyle(e).display !== 'none'"), "폰 앱 화면 — '피클에게 직접 전달' 링크를 남긴다")
        page.screenshot(path=str(OUT / f"chat_app_note_{args.tag}.png"))
        ctx.close()
        browser.close()
        if srv:
            srv.shutdown()

    print()
    ok_all = True
    for ok, label in results:
        print(("PASS  " if ok else "FAIL  ") + label)
        ok_all = ok_all and ok
    print(f"\n{sum(1 for o, _ in results if o)}/{len(results)} 통과 · 스크린샷 {OUT}")
    return 0 if ok_all else 1


if __name__ == "__main__":
    raise SystemExit(main())
