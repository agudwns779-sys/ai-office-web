#!/usr/bin/env python3
"""사옥 하단 정보칸(#stat2)·트래픽 보드·모든 지시/대화창 점검 (Playwright).

- #stat2: 7개 층 DONE/LIVE 실데이터, 담당자 이름, 진행률 NaN/‘남은 작업 100%’ 오류 없음
- 전체 빌딩 보기: 오늘 완료 총계 + 전 층 진행 현황 요약
- 플랫폼 오늘/누적 방문 보드: localStorage['traffic_stats'] 로 자동 최신화
- 지시 입력창(cmd/mon/floor/agent) · 빠른 지시 · 복사/후속 지시 · 회의록 ‘이 내용으로 지시’
  · 대시보드 3분할 채팅/비서실 지시: 한글 조합 Enter 중복전송 0, 빈 전송 0,
  전송 후 입력창 비움 + 포커스 유지, 429/오류 시 안내 문구 + pageerror/console.error 0
- 모바일 390px · PC 1440px 가로 넘침 0

실행: python3 tests/stat2_chat_check.py
"""

from __future__ import annotations

import functools
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

os.environ["LD_LIBRARY_PATH"] = "/workspace/.browserlibs/root/usr/lib/x86_64-linux-gnu:" + os.environ.get("LD_LIBRARY_PATH", "")

from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SHOTS = Path("/workspace/downloads/ai-office-web")
RELAY = "https://relay.test"
RESULTS: list[tuple[bool, str]] = []


def check(ok: bool, label: str, detail: str = "") -> None:
    RESULTS.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(root: Path) -> tuple[ThreadingHTTPServer, str]:
    handler = functools.partial(QuietHandler, directory=str(root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/"


# ────────────────────────────────────────────── 목 릴레이
AGENTS = [
    {"id": "agent-room", "name": "메타 뮤즈", "emoji": "🎭", "role": "상품 기획·디자인·콘텐츠",
     "title": "크리에이티브 디렉터 (CD)", "rank": "lead", "rank_label": "팀장", "duty": "상품 기획·디자인·콘텐츠",
     "provider": "polling", "mode": "polling", "color": "#e6e0fb", "ink": "#453a86", "border": "#d3c9f6",
     "order": 10, "meeting": True, "aliases": ["web"]},
    {"id": "pickle", "name": "피클", "emoji": "🥒", "role": "업무 배분·조율·취합",
     "title": "총괄 관리자 (COO)", "rank": "coo", "rank_label": "총괄관리자", "duty": "업무 배분·조율·취합",
     "provider": "polling", "mode": "polling", "color": "#d5f3e4", "ink": "#0f5c41", "border": "#b9e6d1",
     "order": 20, "meeting": True, "aliases": []},
    {"id": "gemini", "name": "제미나이", "emoji": "✨", "role": "시장분석·데이터 검증",
     "title": "전략기획실장 (CSO)", "rank": "lead", "rank_label": "팀장", "duty": "시장분석·데이터 검증",
     "provider": "gemini_rest", "mode": "auto", "color": "#dbe9fd", "ink": "#23407d", "border": "#bcd4f5",
     "order": 30, "meeting": True, "aliases": []},
    {"id": "claude", "name": "클로드", "emoji": "✍️", "role": "카피·문서·코드 검수",
     "title": "수석 카피·품질팀장 (QA)", "rank": "lead", "rank_label": "팀장", "duty": "카피·문서·코드 검수",
     "provider": "anthropic", "mode": "auto", "color": "#fdebc8", "ink": "#7a4a06", "border": "#f6d79b",
     "order": 40, "meeting": True, "aliases": []},
    {"id": "quant", "name": "퀀트 재무이사", "emoji": "📈", "role": "재무·숫자 검산",
     "title": "재무·투자 본부장 (CFO)", "rank": "lead", "rank_label": "팀장", "duty": "자산·정산·세무 검산",
     "provider": "gemini_rest", "mode": "auto", "color": "#cdefe0", "ink": "#065f46", "border": "#6ee7b7",
     "order": 60, "meeting": True, "aliases": []},
]
AGENTS_PAYLOAD = {
    "ok": True, "agents": AGENTS,
    "defaults": {"target": "agent-room", "participants": ["agent-room", "pickle"], "coo": "pickle",
                 "coo_participants": ["pickle", "agent-room", "gemini", "claude", "quant"]},
    "max_turns": 10,
}


class MockRelay:
    def __init__(self) -> None:
        self.sends: list[dict] = []
        self.items: list[dict] = []
        self.fail_mode = ""  # "" | "429" | "500"

    def handle(self, route, request) -> None:
        path = request.url.replace(RELAY, "")
        headers = {"access-control-allow-origin": "*", "access-control-allow-headers": "*",
                   "access-control-allow-methods": "GET, POST, OPTIONS"}
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers, body="")
        if path.startswith("/api/muse-chat/send"):
            if self.fail_mode == "429":
                return route.fulfill(status=429, headers={**headers, "content-type": "application/json"},
                                     body=json.dumps({"ok": False, "error": "rate_limited",
                                                      "message": "요청이 너무 많습니다. 30초 뒤에 다시 시도하세요."}))
            if self.fail_mode == "500":
                return route.fulfill(status=500, headers={**headers, "content-type": "application/json"},
                                     body="<html>bad gateway</html>")
            payload = request.post_data_json or {}
            self.sends.append(payload)
            return route.fulfill(status=200, headers={**headers, "content-type": "application/json"},
                                 body=json.dumps({"ok": True, "count": 1}))
        if path.startswith("/api/agents"):
            body = AGENTS_PAYLOAD
        elif path.startswith("/api/auth/google"):
            return route.fulfill(status=200, headers={**headers, "content-type": "application/json"},
                                 body=json.dumps({"ok": True, "token": "mock-session-token", "expires_at": 4102444800,
                                                  "email": "agudwns779@gmail.com", "name": "손형준"}))
        elif path.startswith("/api/agent-chat/feed"):
            body = {"ok": True, "count": len(self.items), "items": self.items}
        else:
            body = {"ok": True}
        return route.fulfill(status=200, headers={**headers, "content-type": "application/json"},
                             body=json.dumps(body, ensure_ascii=False))


GSI_STUB = """
window.google = { accounts: { id: {
  initialize: function (opts, cb) { window.__gsiCb = (opts && opts.callback) || cb; },
  renderButton: function (target) {
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'gsi-stub-button'; b.className = 'google-btn';
    b.textContent = 'Google 계정으로 로그인';
    b.addEventListener('click', function () { if (window.__gsiCb) window.__gsiCb({ credential: 'mock' }); });
    target.appendChild(b);
  },
  prompt: function () { if (window.__gsiCb) window.__gsiCb({ credential: 'mock' }); }
} } };
"""
TEST_CONFIG = f"""
window.AI_OFFICE_CONFIG = {{
  GOOGLE_CLIENT_ID: "1234567890-testclient.apps.googleusercontent.com",
  RELAY_URL: "{RELAY}",
}};
"""


def overflow_px(page) -> int:
    return page.evaluate(
        """() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth,
                          document.body.scrollWidth - document.body.clientWidth)"""
    )


def press_enter(page, selector: str, composing: bool) -> None:
    """실제 IME Enter를 흉내낸다 (isComposing=true 이면 브라우저가 보내는 조합 확정 Enter)."""
    page.eval_on_selector(selector, """(el, composing) => {
        el.focus();
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter',
            bubbles: true, cancelable: true, isComposing: composing }));
    }""", composing)


def type_text(page, selector: str, text: str) -> None:
    page.eval_on_selector(selector, """(el, text) => {
        el.focus(); el.value = text;
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }""", text)


# ────────────────────────────────────────────── 사옥(office.html)
def office_checks(pw, base_url: str, label: str, width: int, height: int, prefix: str) -> None:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={"width": width, "height": height})
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
    page.goto(base_url + "office.html?embed=1", wait_until="networkidle")
    page.wait_for_timeout(600)
    SHOTS.mkdir(parents=True, exist_ok=True)

    # 기본 화면은 8F 임원실 — 대표·이사 전용 층이 일반 직원층과 분리돼 있는지 먼저 본다
    top8 = page.inner_text("#ftop")
    check("임원실" in top8 and "EXECUTIVE" in top8.upper(), f"[{label}] 8F 임원실이 기본 화면", top8[:160])
    check(len(page.query_selector_all('.room .char')) == 3, f"[{label}] 임원실 3자리(대표·방미진·손은혜)",
          str(len(page.query_selector_all('.room .char'))))
    check(len(page.query_selector_all('.room .char.exec')) == 3, f"[{label}] 임원 좌석 표시(임원 배지 클래스)",
          str(len(page.query_selector_all('.room .char.exec'))))
    check(len(page.query_selector_all('.room .char .badge .tk')) == 3, f"[{label}] 임원 좌석 엔진·토큰 표시")
    check(len(page.query_selector_all('.room .char svg.person')) == 3, f"[{label}] 임원 좌석 캐릭터 렌더")
    page.click('#rail [data-go="7"]')
    page.wait_for_timeout(300)

    stat2 = page.inner_text("#stat2")
    check("유튜브 쇼츠 공개 업로드" in stat2, f"[{label}] 7F DONE 오늘 항목", stat2[:200])
    check("인스타 캐러셀 5장" not in stat2, f"[{label}] 옛 고정 DONE 문구 제거")
    check("방미진·손은혜 이사 권한 연동" in stat2, f"[{label}] 7F LIVE 항목")
    check("NaN" not in stat2, f"[{label}] NaN 없음")
    check("남은 작업 100%" not in stat2, f"[{label}] '남은 작업 100%' 오류 없음", stat2[-160:])
    check("검토·승인 대기 중" in stat2, f"[{label}] 대기 상태 문구 자연스러움")

    # 4F → 5F → 전체 빌딩
    page.click('#rail [data-go="4"]')
    page.wait_for_timeout(250)
    s4 = page.inner_text("#stat2")
    check("리틀리 8종 브랜드 표기 교정" in s4, f"[{label}] 4F DONE 반영", s4[:160])
    check("10초 생활비 컷 계산기 패키지 제작" in s4, f"[{label}] 4F LIVE 반영")
    page.click('#rail [data-go="5"]')
    page.wait_for_timeout(250)
    s5 = page.inner_text("#stat2")
    check("재고조사 내레이션 쇼츠 게시" in s5, f"[{label}] 5F DONE 반영", s5[:160])
    check("남은 작업 28%" in s5, f"[{label}] 5F 진행률 계산(72%)", s5[-160:])
    page.click('#rail [data-go="all"]')
    page.wait_for_timeout(300)
    sall = page.inner_text("#stat2")
    check("총 " in sall and "전 층 평균 진행률" in sall, f"[{label}] 전체 빌딩 요약 표시", sall[:200])
    check(page.is_visible("#stat2"), f"[{label}] 전체 빌딩에서 #stat2 보임")

    # 플랫폼 방문 보드
    tr = page.inner_text("#traffic")
    check(page.is_visible("#traffic") and tr.count("누적") >= 6, f"[{label}] 트래픽 보드 6타일", tr[:200])
    for token in ("105", "+41", "135+", "15편", "심사 6건"):
        check(token in tr, f"[{label}] 트래픽 값 {token}", tr[:300])
    page.locator("#stat2").screenshot(path=str(SHOTS / f"{prefix}-stat2-all.png"))
    page.locator("#traffic").screenshot(path=str(SHOTS / f"{prefix}-traffic.png"))
    page.click('#rail [data-go="8"]')
    page.wait_for_timeout(250)
    page.locator("#stat2").screenshot(path=str(SHOTS / f"{prefix}-stat2-8f.png"))
    page.locator("#traffic").screenshot(path=str(SHOTS / f"{prefix}-traffic-7f.png"))
    page.locator("#stat2").scroll_into_view_if_needed()
    page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / f"{prefix}-stat2-view.png"))

    # 지시 입력 — 한글 조합 Enter / 중복 / 빈 값 / 포커스
    type_text(page, "#cmdInput", "사옥 테스트 지시")
    press_enter(page, "#cmdInput", composing=True)
    page.wait_for_timeout(150)
    feed = page.evaluate("() => localStorage.getItem('of_feed_ceo') || ''")
    check("사옥 테스트 지시" not in feed, f"[{label}] 조합 중 Enter는 전송 안 함", feed[:120])
    press_enter(page, "#cmdInput", composing=False)
    page.wait_for_timeout(250)
    feed = page.evaluate("() => localStorage.getItem('of_feed_ceo') || ''")
    check(feed.count("사옥 테스트 지시") == 1, f"[{label}] Enter 1회 = 전송 1건", str(feed.count("사옥 테스트 지시")))
    check(page.eval_on_selector("#cmdInput", "el => el.value") == "", f"[{label}] 전송 후 입력창 비움")
    check(page.evaluate("() => document.activeElement && document.activeElement.id") == "cmdInput",
          f"[{label}] 전송 후 포커스 유지")
    press_enter(page, "#cmdInput", composing=False)
    page.wait_for_timeout(200)
    feed = page.evaluate("() => localStorage.getItem('of_feed_ceo') || ''")
    check(feed.count("사옥 테스트 지시") == 1, f"[{label}] 빈 값 재전송 없음", str(feed.count("사옥 테스트 지시")))

    # 연속 클릭 중복 차단
    type_text(page, "#cmdInput", "중복 확인 지시")
    page.eval_on_selector("#cmdSend", "el => { el.click(); el.click(); el.click(); }")
    page.wait_for_timeout(300)
    feed = page.evaluate("() => localStorage.getItem('of_feed_ceo') || ''")
    check(feed.count("중복 확인 지시") == 1, f"[{label}] 연속 클릭 = 1건", str(feed.count("중복 확인 지시")))

    # 빠른 지시 프리셋
    before = page.evaluate("() => (localStorage.getItem('of_feed_ceo') || '').length")
    page.eval_on_selector_all("#dkBody [data-send]", "els => els.length && els[0].click()")
    page.wait_for_timeout(250)
    after = page.evaluate("() => (localStorage.getItem('of_feed_ceo') || '').length")
    check(after > before, f"[{label}] 빠른 지시 프리셋 전송")

    # 담당자 모니터(#monInput) + 답변/오류 수신
    page.click('#rail [data-go="5"]')
    page.wait_for_timeout(250)
    page.eval_on_selector('.room .char[data-agent="viral"]', "el => el.click()")
    page.wait_for_timeout(450)
    check(page.is_visible("#monInput"), f"[{label}] 담당자 모니터 열림")
    type_text(page, "#monInput", "모니터 지시 테스트")
    page.click("#monSend")
    page.wait_for_timeout(250)
    mon = page.inner_text("#monFeed")
    check("모니터 지시 테스트" in mon, f"[{label}] 모니터 피드에 내 지시", mon[-200:])
    check(page.eval_on_selector("#monInput", "el => el.value") == "", f"[{label}] 모니터 입력창 비움")
    check(page.evaluate("() => document.activeElement && document.activeElement.id") == "monInput",
          f"[{label}] 모니터 포커스 유지")
    page.evaluate("""() => window.postMessage({ type:'office:reply', localId:'viral',
        name:'바이럴 마케터', text:'모니터 답변 도착' }, '*')""")
    page.wait_for_timeout(300)
    mon = page.inner_text("#monFeed")
    check("모니터 답변 도착" in mon, f"[{label}] 답변 수신", mon[-160:])
    check("typing" not in page.eval_on_selector("#monFeed", "el => el.innerHTML"), f"[{label}] 대기 말풍선 정리")
    page.evaluate("""() => window.postMessage({ type:'office:reply', localId:'viral',
        error:'지시를 보내지 못했습니다 (429)' }, '*')""")
    page.wait_for_timeout(300)
    check(page.locator("#monFeed .fmsg.err").count() == 1, f"[{label}] 오류 안내 말풍선")

    # 복사 / 후속 지시 버튼
    page.eval_on_selector_all("#monFeed [data-copy]", "els => els.length && els[0].click()")
    page.eval_on_selector_all("#monFeed [data-reply]", "els => els.length && els[0].click()")
    page.wait_for_timeout(200)
    check(page.eval_on_selector("#monInput", "el => el.value").startswith("↩"),
          f"[{label}] 후속 지시가 입력창에 채워짐", page.eval_on_selector("#monInput", "el => el.value"))

    # 회의록 '이 내용으로 지시'
    page.click("#monX")
    page.click('#rail [data-go="6"]')
    page.wait_for_timeout(250)
    page.eval_on_selector("#dkBody [data-meet]", "el => el.click()")
    page.wait_for_timeout(300)
    page.eval_on_selector("#mBody .meet-act [data-reply]", "el => el.click()")
    page.wait_for_timeout(200)
    check(page.eval_on_selector("#cmdInput", "el => el.value").startswith("↩"),
          f"[{label}] 회의록 → 입력창 채움", page.eval_on_selector("#cmdInput", "el => el.value"))
    page.eval_on_selector("#mBody [data-close]", "el => el.click()")

    # floor/agent 입력창도 같은 규칙
    type_text(page, "#floorInput", "층 지시 테스트")
    press_enter(page, "#floorInput", composing=True)
    page.wait_for_timeout(120)
    f6 = page.evaluate("() => localStorage.getItem('of_feed_pickle') || ''")
    check("층 지시 테스트" not in f6, f"[{label}] 층 입력창 조합 중 Enter 차단")
    press_enter(page, "#floorInput", composing=False)
    page.wait_for_timeout(200)
    f6 = page.evaluate("() => localStorage.getItem('of_feed_pickle') || ''")
    check(f6.count("층 지시 테스트") == 1, f"[{label}] 층 입력창 Enter 1건", str(f6.count("층 지시 테스트")))

    check(overflow_px(page) <= 0, f"[{label}] 가로 넘침 없음", f"{overflow_px(page)}px")
    page.screenshot(path=str(SHOTS / f"{prefix}-full.png"), full_page=False)
    check(not errors, f"[{label}] pageerror/console.error 0건", " | ".join(errors[:3]))
    browser.close()


def traffic_override(pw, base_url: str) -> None:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    stats = {"updated_at": "2026-12-13T21:05:00+09:00", "littly_pv": 118, "today_pv": 13,
             "littly_clicks": 15, "littly_orders": 1, "threads_views": 74, "threads_followers": 2,
             "instagram_followers": 5, "instagram_posts": 8, "instagram_reels_views": 142,
             "blog_posts": 16, "blog_indexed": 16, "kmong_pending": 5, "kmong_orders": 0,
             "youtube_total": "30+", "youtube_today": "+10"}
    page.add_init_script(f"try{{localStorage.setItem('traffic_stats', {json.dumps(json.dumps(stats))});}}catch(e){{}}")
    page.goto(base_url + "office.html", wait_until="networkidle")
    page.wait_for_timeout(400)
    tr = page.inner_text("#traffic")
    check("118" in tr and "+13" in tr, "traffic_stats 덮어쓰기 · 리틀리", tr[:200])
    check("74" in tr, "traffic_stats 덮어쓰기 · 스레드", tr[:200])
    check("142" in tr, "traffic_stats 덮어쓰기 · 인스타", tr[:200])
    check("16편" in tr, "traffic_stats 덮어쓰기 · 블로그", tr[:200])
    check("21:05" in tr, "traffic_stats 갱신 시각 표시", tr[:200])
    page.screenshot(path=str(SHOTS / "pc1440-traffic-override.png"))
    browser.close()


# ────────────────────────────────────────────── 대시보드(index.html)
def dashboard_checks(pw, base_url: str) -> None:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    errors: list[str] = []
    net_errors: list[str] = []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

    def on_console(m):
        if m.type != "error":
            return
        # 429/500 응답 자체는 브라우저가 남기는 네트워크 로그 — 일부러 낸 실패 2건만 허용
        (net_errors if m.text.startswith("Failed to load resource") else errors).append(m.text)

    page.on("console", on_console)
    relay = MockRelay()
    page.route(f"{RELAY}/**", lambda route, request: relay.handle(route, request))
    page.route("**/config.js", lambda route: route.fulfill(status=200, content_type="application/javascript", body=TEST_CONFIG))
    page.route("https://accounts.google.com/gsi/client",
               lambda route: route.fulfill(status=200, content_type="application/javascript", body=GSI_STUB))
    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("#gsi-stub-button", timeout=10000)
    page.click("#gsi-stub-button")
    page.wait_for_timeout(500)

    # ① 비서실 지시
    type_text(page, "#order-input", "비서실 지시 테스트")
    press_enter(page, "#order-input", composing=True)
    page.wait_for_timeout(250)
    check(len(relay.sends) == 0, "[대시보드] 비서실 조합 중 Enter 차단", str(relay.sends))
    press_enter(page, "#order-input", composing=False)
    page.wait_for_timeout(400)
    check(len(relay.sends) == 1 and relay.sends[0].get("message") == "비서실 지시 테스트",
          "[대시보드] 비서실 Enter 1회 전송", json.dumps(relay.sends, ensure_ascii=False)[:200])
    check(relay.sends and relay.sends[0].get("operator_name") == "손형준 대표님",
          "[대시보드] operator_name 전달", json.dumps(relay.sends[-1], ensure_ascii=False)[:200])
    check(page.eval_on_selector("#order-input", "el => el.value") == "", "[대시보드] 비서실 입력창 비움")
    check(page.evaluate("() => document.activeElement && document.activeElement.id") == "order-input",
          "[대시보드] 비서실 포커스 유지")

    # ② 채팅방
    page.click("#tab-btn-chat")
    page.wait_for_timeout(300)
    type_text(page, "#chat-input", "채팅방 지시 테스트")
    press_enter(page, "#chat-input", composing=True)
    page.wait_for_timeout(200)
    check(len(relay.sends) == 1, "[대시보드] 채팅 조합 중 Enter 차단", str(len(relay.sends)))
    press_enter(page, "#chat-input", composing=False)
    page.wait_for_timeout(400)
    check(len(relay.sends) == 2 and relay.sends[-1].get("message") == "채팅방 지시 테스트",
          "[대시보드] 채팅 Enter 1회 전송", str(len(relay.sends)))
    check(page.eval_on_selector("#chat-input", "el => el.value") == "", "[대시보드] 채팅 입력창 비움")
    check(page.evaluate("() => document.activeElement && document.activeElement.id") == "chat-input",
          "[대시보드] 채팅 포커스 유지")

    # 위임 모드 = delegate + participants (서버 focus_roster 대상)
    page.click("[data-mode='delegate']")
    page.wait_for_timeout(200)
    type_text(page, "#chat-input", "위임 지시 테스트")
    press_enter(page, "#chat-input", composing=False)
    page.wait_for_timeout(400)
    body = relay.sends[-1]
    check(body.get("delegate") is True and isinstance(body.get("participants"), list)
          and len(body.get("participants")) >= 2, "[대시보드] 위임 요청 형식", json.dumps(body, ensure_ascii=False)[:200])

    # 429 → 안내 문구 + 상태 유지
    relay.fail_mode = "429"
    type_text(page, "#chat-input", "한도 초과 테스트")
    press_enter(page, "#chat-input", composing=False)
    page.wait_for_timeout(500)
    toast = page.inner_text("#toast") if page.is_visible("#toast") else ""
    check("너무 많" in toast or "제한" in toast or "초" in toast, "[대시보드] 429 안내 문구", toast)
    relay.fail_mode = "500"
    type_text(page, "#chat-input", "서버 오류 테스트")
    press_enter(page, "#chat-input", composing=False)
    page.wait_for_timeout(500)
    toast = page.inner_text("#toast") if page.is_visible("#toast") else ""
    check("잠시" in toast or "다시" in toast, "[대시보드] 5xx 안내 문구", toast)
    relay.fail_mode = ""

    for op, expect in (("bangmijin", "방미진"), ("bang", "방미진"), ("grace", "손은혜"), ("ceo", "손형준")):
        page.goto(base_url + f"?operator={op}", wait_until="networkidle")
        page.wait_for_timeout(400)
        type_text(page, "#order-input", f"{op} 지시")
        press_enter(page, "#order-input", composing=False)
        page.wait_for_timeout(400)
        got = relay.sends[-1].get("operator_name", "")
        check(expect in got and relay.sends[-1].get("operator") is not None,
              f"[대시보드] ?operator={op} 전달", json.dumps(relay.sends[-1], ensure_ascii=False)[:200])

    # 사옥 탭(iframe) → 릴레이 : PC에서 가장 많이 쓰는 지시 경로
    page.click("#tab-btn-office")
    page.wait_for_timeout(1500)
    frame = page.frame_locator("#office-frame")
    frame.locator("#cmdInput").fill("사옥에서 지시 테스트")
    frame.locator("#cmdSend").click()
    page.wait_for_timeout(800)
    last = relay.sends[-1]
    check(last.get("message") == "사옥에서 지시 테스트" and last.get("source") == "pickle",
          "[대시보드] 사옥 지시창 → 릴레이", json.dumps(last, ensure_ascii=False)[:200])
    check(frame.locator("#cmdInput").input_value() == "", "[대시보드] 사옥 입력창 비움")

    check(overflow_px(page) <= 0, "[대시보드] 가로 넘침 없음", f"{overflow_px(page)}px")
    check(not errors, "[대시보드] pageerror/console.error 0건", " | ".join(errors[:3]))
    check(len(net_errors) <= 2, "[대시보드] 의도한 429/500 외 네트워크 오류 없음", " | ".join(net_errors[:4]))
    page.screenshot(path=str(SHOTS / "pc1440-dashboard.png"))
    browser.close()


def main() -> int:
    server, base = serve(ROOT)
    try:
        with sync_playwright() as pw:
            for fn, args in ((office_checks, (pw, base, "PC1440", 1440, 900, "pc1440")),
                             (office_checks, (pw, base, "PH390", 390, 844, "ph390")),
                             (traffic_override, (pw, base)),
                             (dashboard_checks, (pw, base))):
                try:
                    fn(*args)
                except Exception as exc:  # noqa: BLE001 — 한 단계가 죽어도 나머지를 계속 본다
                    RESULTS.append((False, f"{fn.__name__}{args[2] if len(args) > 2 else ''} 중단: {exc}"))
    finally:
        server.shutdown()

    ok = sum(1 for r, _ in RESULTS if r)
    for good, label in RESULTS:
        print(("PASS " if good else "FAIL ") + label)
    print(f"\n{ok}/{len(RESULTS)} 통과")
    return 0 if ok == len(RESULTS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
