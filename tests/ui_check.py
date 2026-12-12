#!/usr/bin/env python3
"""대시보드 UI 검증 (Playwright) — 390px 모바일 / 1280px 데스크톱.

- 로그인 게이트 → 대시보드 진입, 로그인 칩·대상 선택이 /api/agents 로 자동 생성
- ① 비서실 지시: 직원 7명 대상(직책 뱃지), 총괄관리자 위임 토글, 답변 색
- ② 에이전트 채팅방: 직원별 말풍선 색(인라인), 회의 주제 카드, 중계 배지,
     2~7인 참석자 선택 + 턴 수 자동(2인 4/6/8, 3인 3/6/9)
- ③ 7층 사옥: 7개 층 + 신규 데스크, 실시간 상태, 사람/층 클릭으로 지시·회의·위임
- 콘솔/페이지 오류 0, 가로 스크롤 0, 401 이면 로그인 화면 복귀

실행: python3 tests/ui_check.py [--url https://agudwns779-sys.github.io/ai-office-web/]
(--url 없이 실행하면 로컬 폴더를 임시 포트로 띄워 검사합니다.)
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
SHOTS = Path("/workspace/downloads/ai-office-web")

RELAY = "https://relay.test"
RESULTS: list[tuple[bool, str]] = []


def check(ok: bool, label: str, detail: str = "") -> None:
    RESULTS.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))


# ────────────────────────────────────────── 로컬 서버
class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(root: Path) -> tuple[ThreadingHTTPServer, str]:
    handler = functools.partial(QuietHandler, directory=str(root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/"


# ────────────────────────────────────────── /api/agents (릴레이 레지스트리 사본)
AGENTS = [
    {"id": "agent-room", "name": "메타 뮤즈", "emoji": "🎭", "role": "상품 기획·디자인·콘텐츠",
     "title": "크리에이티브 디렉터 (CD)", "rank": "lead", "rank_label": "팀장", "duty": "상품 기획·디자인·콘텐츠 제작",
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
    {"id": "trend-hunter", "name": "트렌드 헌터", "emoji": "🔍", "role": "실시간 이슈·공모전",
     "title": "리서치 팀장", "rank": "lead", "rank_label": "팀장", "duty": "이슈·공모전 발굴",
     "provider": "gemini_rest", "mode": "auto", "color": "#cdf3fa", "ink": "#05505f", "border": "#a5e7f2",
     "order": 50, "meeting": True, "aliases": []},
    {"id": "quant-cfo", "name": "퀀트 재무이사", "emoji": "📈", "role": "재무·숫자 검산",
     "title": "재무·투자 본부장 (CFO)", "rank": "lead", "rank_label": "팀장", "duty": "자산·정산·세무 검산",
     "provider": "gemini_rest", "mode": "auto", "color": "#cdefe0", "ink": "#065f46", "border": "#6ee7b7",
     "order": 60, "meeting": True, "aliases": []},
    {"id": "viral-marketer", "name": "바이럴 마케터", "emoji": "📣", "role": "훅·전환율",
     "title": "그로스 마케팅 팀장 (CMO)", "rank": "lead", "rank_label": "팀장", "duty": "인스타 훅·크몽 전환율",
     "provider": "gemini_rest", "mode": "auto", "color": "#fbdceb", "ink": "#8a1352", "border": "#f6bcd8",
     "order": 70, "meeting": True, "aliases": []},
]
AGENTS_PAYLOAD = {
    "ok": True,
    "agents": AGENTS,
    "defaults": {
        "target": "agent-room",
        "participants": ["agent-room", "pickle"],
        "coo": "pickle",
        "coo_participants": ["pickle", "agent-room", "gemini", "claude", "trend-hunter", "quant-cfo", "viral-marketer"],
    },
    "max_turns": 10,
}


# ────────────────────────────────────────── 목 릴레이
class MockRelay:
    def __init__(self) -> None:
        self.items: list[dict] = []
        self.acks: list[str] = []
        self.sends: list[dict] = []
        self.unauthorized = False
        self.seq = 0

    def _add(self, message, source, status="pending", reply=None, meeting_id=None, turn=1, total=1, participants=None):
        self.seq += 1
        item = {
            "id": f"item{self.seq}",
            "message": message,
            "source": source,
            "status": status,
            "reply": reply,
            "created_at": f"2026-12-12T07:{self.seq:02d}:00Z",
            "replied_at": f"2026-12-12T07:{self.seq:02d}:30Z" if status == "done" else None,
            "acked": False,
            "meeting_id": meeting_id,
            "topic": "PV5 차박 평탄화 견적 검토" if meeting_id else None,
            "turn_index": turn,
            "max_turns": total,
            "turns_left": max(0, total - turn),
            "participants": participants,
        }
        self.items.append(item)
        return item

    def seed(self) -> None:
        self.items = []
        duo = ["agent-room", "pickle"]
        self._add("[자동 회의 1/4] 주제: PV5 차박 평탄화 견적 검토\n\n이번 주에 견적 두 곳 비교해줘",
                  "agent-room", "done", "평탄화는 30만원대 후반, 수납함 포함 52만원 견적이 있습니다.", "m1", 1, 4, duo)
        self._add("[자동 회의 2/4] 주제: PV5 차박 평탄화 견적 검토\n\n직전 답변(메타 뮤즈):\n\"\"\"\n52만원\n\"\"\"",
                  "pickle", "done", "52만원이면 자재비 포함인지 확인해야 합니다. 하중 테스트도 요청하세요.", "m1", 2, 4, duo)
        self._add("[자동 회의 3/4] 주제: PV5 차박 평탄화 견적 검토\n\n직전 답변(피클):\n\"\"\"\n하중 테스트\n\"\"\"",
                  "gemini", "pending", None, "m1", 3, 4, duo)
        trio = ["agent-room", "pickle", "gemini"]
        self._add("[자동 회의 1/3] 주제: 크몽 상세페이지 개편\n\n카피와 전환율을 같이 봐줘",
                  "agent-room", "done", "상세페이지는 첫 화면에서 후킹이 필요합니다.", "m2", 1, 3, trio)
        self._add("이번 주 금요일 광명 창고 검수 인원 확인", "agent-room", "done", "금요일 검수는 2명, 09시부터 가능합니다.")
        self._add("경위서 문장 다듬어줘", "claude", "done", "결론 문장을 앞으로 빼고 원인을 3줄로 줄였습니다.")

    def handle(self, route, request) -> None:
        path = request.url.replace(RELAY, "")
        headers = {"access-control-allow-origin": "*", "access-control-allow-headers": "*",
                   "access-control-allow-methods": "GET, POST, OPTIONS"}
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers, body="")
        if self.unauthorized and path.startswith("/api/agent-chat/feed"):
            return route.fulfill(status=401, headers={**headers, "content-type": "application/json"},
                                 body=json.dumps({"detail": "expired"}))
        if path.startswith("/api/agents"):
            body = AGENTS_PAYLOAD
        elif path.startswith("/api/auth/google"):
            return route.fulfill(status=200, headers={**headers, "content-type": "application/json"},
                                 body=json.dumps({"ok": True, "token": "mock-session-token", "expires_at": 4102444800,
                                                  "email": "agudwns779@gmail.com", "name": "손형준"}))
        elif path.startswith("/api/agent-chat/feed"):
            body = {"ok": True, "count": len(self.items), "items": self.items}
        elif path.startswith("/api/muse-chat/send"):
            payload = request.post_data_json or {}
            self.sends.append(payload)
            total = int(payload.get("meeting_turns") or 1)
            if payload.get("delegate"):
                roster = ["pickle"] + (payload.get("participants") or ["agent-room", "gemini"])
                roster = list(dict.fromkeys(roster))
                self._add(f"[자동 회의 1/{len(roster)}] 주제: {payload['message']}\n\n{payload['message']}",
                          "pickle", "pending", None, f"m{self.seq + 1}", 1, len(roster), roster)
            elif total >= 2:
                roster = payload.get("participants") or ["agent-room", "pickle"]
                self._add(f"[자동 회의 1/{total}] 주제: {payload['message']}\n\n{payload['message']}",
                          roster[0], "pending", None, f"m{self.seq + 1}", 1, total, roster)
            else:
                self._add(payload["message"], payload.get("source", "agent-room"), "done", "테스트 답변입니다.")
            body = {"ok": True, "count": 1}
        elif path.startswith("/api/muse-chat/ack"):
            payload = request.post_data_json or {}
            for item_id in (payload.get("ids") or ([payload["id"]] if payload.get("id") else [])):
                self.acks.append(item_id)
                for item in self.items:
                    if item["id"] == item_id:
                        item["acked"] = True
            body = {"ok": True, "acked": self.acks[-1:]}
        elif path.startswith("/api/muse-chat/signal"):
            body = {"ok": True, "has_pending": True, "count": 1}
        else:
            body = {"ok": True}
        return route.fulfill(status=200, headers={**headers, "content-type": "application/json"},
                             body=json.dumps(body, ensure_ascii=False))


GSI_STUB = """
window.google = { accounts: { id: {
  initialize: function (opts, cb) {
    window.__gsiInit = opts;
    window.__gsiCb = (opts && opts.callback) || cb;
  },
  renderButton: function (target, opts) {
    var b = document.createElement('button');
    b.type = 'button';
    b.id = 'gsi-stub-button';
    b.className = 'google-btn';
    b.style.width = '100%';
    b.textContent = 'Google 계정으로 로그인';
    b.addEventListener('click', function () {
      if (window.__gsiCb) window.__gsiCb({ credential: 'mock-credential' });
    });
    target.appendChild(b);
  },
  prompt: function () { if (window.__gsiCb) window.__gsiCb({ credential: 'mock-credential' }); }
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
        """() => {
            const d = document.documentElement;
            const b = document.body;
            return Math.max(d.scrollWidth - d.clientWidth, b.scrollWidth - b.clientWidth);
        }"""
    )


def bg_of(page, selector: str) -> str:
    return page.eval_on_selector(selector, "el => getComputedStyle(el).backgroundColor")


def text_of(page, selector: str) -> str:
    return page.eval_on_selector(selector, "el => el.textContent")


# ────────────────────────────────────────── 시나리오
def run_viewport(pw, label: str, width: int, height: int, base_url: str, shot_prefix: str) -> None:
    browser = pw.chromium.launch()
    context = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1)
    page = context.new_page()

    console_errors: list[str] = []
    page_errors: list[str] = []
    page.on("console", lambda msg: console_errors.append(f"{msg.type}: {msg.text}") if msg.type == "error" else None)
    page.on("pageerror", lambda exc: page_errors.append(str(exc)))

    relay = MockRelay()
    relay.seed()
    page.route(f"{RELAY}/**", lambda route, request: relay.handle(route, request))
    page.route("**/config.js", lambda route: route.fulfill(status=200, content_type="application/javascript", body=TEST_CONFIG))
    page.route("https://accounts.google.com/gsi/client", lambda route: route.fulfill(status=200, content_type="application/javascript", body=GSI_STUB))

    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("#gsi-stub-button", timeout=10000)
    check(page.is_visible("#view-login"), f"[{label}] 로그인 화면 표시")
    check(page.locator("#login-chips .chip").count() == 7, f"[{label}] 로그인 칩 7명",
          str(page.locator("#login-chips .chip").count()))
    check(overflow_px(page) <= 0, f"[{label}] 로그인 화면 가로 넘침 없음", f"{overflow_px(page)}px")
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"{shot_prefix}-login.png"))

    # 로그인 → 대시보드
    page.click("#gsi-stub-button")
    page.wait_for_selector("#view-app:not([hidden])", timeout=10000)
    page.wait_for_selector(".order-card", timeout=10000)
    check(page.inner_text("#user-email") == "agudwns779@gmail.com", f"[{label}] 로그인 후 계정 표시")
    check(overflow_px(page) <= 0, f"[{label}] 지시 탭 가로 넘침 없음", f"{overflow_px(page)}px")

    # ① 대상 = /api/agents 7명 + 직책 뱃지
    page.wait_for_function("() => document.querySelectorAll('#target-pills [data-target]').length === 7", timeout=10000)
    check(page.locator("#target-pills [data-target]").count() == 7, f"[{label}] 대상 칩 7개")
    pickle_badge = page.locator('[data-target="pickle"] .title-badge')
    check("총괄 관리자" in pickle_badge.inner_text(), f"[{label}] 피클 직책 뱃지", pickle_badge.inner_text())
    check("coo" in (pickle_badge.get_attribute("class") or ""), f"[{label}] 피클 뱃지가 총괄관리자 스타일")
    gemini_badge = page.locator('[data-target="gemini"] .title-badge')
    check("전략기획실장" in gemini_badge.inner_text(), f"[{label}] 제미나이 직책 뱃지", gemini_badge.inner_text())
    check(page.locator('[data-target="claude"] .title-badge').inner_text().startswith("수석 카피"),
          f"[{label}] 클로드 직책 뱃지", page.locator('[data-target="claude"] .title-badge').inner_text())

    # 지시: 직원 선택 + 답변 색
    page.click('[data-target="pickle"]')
    check("active" in (page.get_attribute('[data-target="pickle"]', "class") or ""), f"[{label}] 대상 선택 반영")
    page.fill("#order-input", "피클, 이번 주 검수 인원 정리해줘")
    page.click("#order-form button[type=submit]")
    page.wait_for_function("() => document.querySelectorAll('.order-card').length >= 3", timeout=10000)
    check(relay.sends and relay.sends[-1].get("source") == "pickle", f"[{label}] 지시 source=pickle 전송", str(relay.sends[-1:]))
    check(relay.sends[-1].get("delegate") in (None, False), f"[{label}] 일반 지시에는 delegate 없음")
    page.wait_for_function("() => document.querySelectorAll('.order-card .a').length >= 2", timeout=8000)
    answer_colors = page.eval_on_selector_all(".order-card .a", "els => els.map(e => getComputedStyle(e).backgroundColor)")
    check("rgb(213, 243, 228)" in answer_colors and "rgb(230, 224, 251)" in answer_colors,
          f"[{label}] 답변 색이 직원별 색(피클 민트·뮤즈 연보라)", str(answer_colors))

    # 위임 토글 → delegate:true
    page.check("#delegate-toggle")
    check(page.is_visible("#delegate-row.on"), f"[{label}] 위임 토글 켜짐 표시")
    page.fill("#order-input", "이번 주 크몽 상세페이지 새로 만들고 홍보까지 알아서")
    page.click("#order-form button[type=submit]")
    page.wait_for_function("() => document.querySelectorAll('.meeting-card').length >= 1", timeout=10000)
    check(relay.sends[-1].get("delegate") is True, f"[{label}] 위임 지시 delegate=true 전송", str(relay.sends[-1]))
    check(page.is_visible("#tab-chat"), f"[{label}] 위임 후 채팅방으로 이동")
    page.screenshot(path=str(SHOTS / f"{shot_prefix}-order.png"))

    # ② 채팅방
    page.wait_for_selector(".meeting-card", timeout=10000)
    page.wait_for_selector(".relay-badge", timeout=10000)
    heads = page.locator(".meeting-card .head").all_inner_texts()
    check(any("자동 회의 1/4" in text for text in heads), f"[{label}] 2인 회의 주제 카드", str(heads[:2]))
    check(any("3자 회의 1/3" in text for text in heads), f"[{label}] 3자 회의 카드 라벨", str(heads[:3]))
    badge_text = page.locator(".relay-badge").first.inner_text()
    check("회의 2/4" in badge_text and "에게 전달 중" in badge_text, f"[{label}] 중계 배지", badge_text)
    check(page.locator(".msg.me .bubble").count() >= 1, f"[{label}] 나 말풍선")
    check(bg_of(page, ".msg.me .bubble") == "rgb(254, 229, 0)", f"[{label}] 나 말풍선 노랑 #FEE500", bg_of(page, ".msg.me .bubble"))
    check(bg_of(page, ".msg.agent-pickle .bubble") == "rgb(213, 243, 228)", f"[{label}] 피클 말풍선 민트", bg_of(page, ".msg.agent-pickle .bubble"))
    check(bg_of(page, ".msg.agent-agent-room .bubble") == "rgb(230, 224, 251)", f"[{label}] 뮤즈 말풍선 연보라", bg_of(page, ".msg.agent-agent-room .bubble"))
    check(bg_of(page, ".msg.agent-claude .bubble") == "rgb(253, 235, 200)", f"[{label}] 클로드 말풍선 앰버", bg_of(page, ".msg.agent-claude .bubble"))
    pending_bubble = page.locator(".msg.agent-gemini .bubble.pending")
    check(pending_bubble.count() >= 1, f"[{label}] 제미나이 대기 말풍선")
    check("✨" in page.locator(".msg.agent-gemini .avatar").first.inner_text(), f"[{label}] 제미나이 아바타 ✨")
    check("전략기획실장" in page.locator(".msg.agent-gemini .who").first.inner_text(), f"[{label}] 말풍선 이름표에 직책",
          page.locator(".msg.agent-gemini .who").first.inner_text())
    check(overflow_px(page) <= 0, f"[{label}] 채팅방 가로 넘침 없음", f"{overflow_px(page)}px")
    page.screenshot(path=str(SHOTS / f"{shot_prefix}-chat.png"))

    # 배지 펼치기
    page.locator(".relay-badge").first.click()
    check(page.locator(".meeting-card .detail").first.is_visible(), f"[{label}] 배지 클릭 시 중계문 펼침")

    # 회의 모드 + 참석자 선택 (3인 → 3/6/9턴)
    page.click('[data-mode="meeting"]')
    check(page.is_visible("#participant-row"), f"[{label}] 회의 모드에서 참석자 표시")
    check(page.locator("#participant-pills [data-participant]").count() == 7, f"[{label}] 참석자 칩 7명")
    page.click('[data-participant="gemini"]')
    page.wait_for_function("() => document.querySelectorAll('#turn-pills [data-turns]').length === 3", timeout=5000)
    turns = [t.strip() for t in page.locator("#turn-pills [data-turns]").all_inner_texts()]
    check(turns == ["3턴", "6턴", "9턴"], f"[{label}] 3인 회의 턴 = 3/6/9", str(turns))
    page.click('[data-turns="6"]')
    check("회의는" not in (page.get_attribute("#chat-input", "placeholder") or ""), f"[{label}] 6턴 안내 문구")
    check("6턴" in (page.get_attribute("#chat-input", "placeholder") or ""), f"[{label}] 턴 선택이 안내 문구에 반영",
          page.get_attribute("#chat-input", "placeholder"))
    page.fill("#chat-input", "3자 회의로 상세페이지 개편")
    page.click("#chat-form button[type=submit]")
    page.wait_for_function("() => document.querySelectorAll('.meeting-card').length >= 3", timeout=10000)
    sent = relay.sends[-1]
    check(sent.get("meeting_turns") == 6, f"[{label}] meeting_turns=6 전송", str(sent))
    check(sent.get("participants") == ["agent-room", "pickle", "gemini"], f"[{label}] 참석자 3명 전송", str(sent))

    # 선택값 sessionStorage 유지
    page.reload(wait_until="networkidle")
    page.wait_for_selector("#view-app:not([hidden])", timeout=10000)
    page.click("#tab-btn-chat")
    page.wait_for_selector(".chat-feed", timeout=8000)
    page.wait_for_function("() => !!document.querySelector('#turn-pills [data-turns=\"6\"].active')", timeout=8000)
    check(page.eval_on_selector('[data-turns="6"]', "el => el.classList.contains('active')"), f"[{label}] 새로고침 후 6턴 유지")

    # 정리 / 되돌리기
    page.wait_for_function("() => document.querySelectorAll('.msg').length > 0", timeout=10000)
    msgs_before = page.locator(".msg").count()
    page.click("#tidy")
    page.wait_for_selector("#untidy:not([hidden])", timeout=5000)
    page.wait_for_function("() => document.querySelectorAll('.msg').length < " + str(msgs_before), timeout=5000)
    check(page.locator(".msg").count() < msgs_before, f"[{label}] 정리 후 표시 메시지 축소",
          f"{page.locator('.msg').count()} / {msgs_before}")
    check("화면만 정리" in page.inner_text("#chat-feed"), f"[{label}] 정리는 화면에만 적용된다는 안내")
    page.click("#untidy")
    page.wait_for_selector("#tidy:not([hidden])", timeout=5000)
    check(page.locator(".msg").count() == msgs_before, f"[{label}] 되돌리기로 복원")

    # ③ 7층 사옥
    page.click("#tab-btn-office")
    page.wait_for_selector(".floor", timeout=10000)
    page.wait_for_function("() => document.querySelectorAll('.floor').length >= 7", timeout=8000)
    floors = page.locator(".floor").count()
    check(floors == 7, f"[{label}] 사옥 층 카드 7개", str(floors))
    office_text = page.inner_text("#office-building")
    for name in ["대표실 & 스카이 라운지", "총괄관리본부", "콘텐츠 · 디자인 스튜디오", "크몽 · 리틀리 커머스 본부",
                 "퀀트 · 주식 · 리서치 센터", "현장 · 펌프 · 물류 엔지니어링실", "로비 · PV5 차박 쇼룸"]:
        check(name in office_text, f"[{label}] {name} 표시")
    check("손형준 대표님" in office_text, f"[{label}] 7F 대표님 카드")
    check(page.locator(".floor-3 .person").count() == 3, f"[{label}] 3F 직원 3명", str(page.locator(".floor-3 .person").count()))
    check(page.locator(".floor-status.busy").count() >= 1, f"[{label}] 실시간 '가동 중' 상태")
    check("회의 3/4" in page.inner_text(".floor-3"), f"[{label}] 제미나이 진행 상태 표시", page.inner_text(".floor-3"))
    check(overflow_px(page) <= 0, f"[{label}] 사옥 가로 넘침 없음", f"{overflow_px(page)}px")
    page.screenshot(path=str(SHOTS / f"{shot_prefix}-office.png"))

    # 사람 클릭 → 지시 탭으로 이동 + 이름 프리필
    page.click('.floor-5 [data-agent="claude"]')
    page.wait_for_selector("#tab-order:not([hidden])", timeout=8000)
    check(page.input_value("#order-input").startswith("클로드"), f"[{label}] 사람 클릭 → 지시 프리필", page.input_value("#order-input"))
    check("active" in (page.get_attribute('[data-target="claude"]', "class") or ""), f"[{label}] 사람 클릭 → 대상 전환")

    # 층 부서 회의 → 채팅 탭 + 참석자 3명
    page.click("#tab-btn-office")
    page.click('.floor-3 [data-floor-meeting="3"]')
    page.wait_for_selector("#tab-chat:not([hidden])", timeout=8000)
    picked = page.eval_on_selector_all("#participant-pills [data-participant].active", "els => els.map(e => e.getAttribute('data-participant'))")
    check(sorted(picked) == ["gemini", "quant-cfo", "trend-hunter"], f"[{label}] 3F 부서 회의 참석자", str(picked))

    # 7F 대표실 → 위임
    page.click("#tab-btn-office")
    page.click(".floor-7 [data-floor-delegate]")
    page.wait_for_selector("#tab-order:not([hidden])", timeout=8000)
    check(page.is_checked("#delegate-toggle"), f"[{label}] 7F 위임 버튼 → 위임 토글 켜짐")
    check("active" in (page.get_attribute('[data-target="pickle"]', "class") or ""), f"[{label}] 위임 시 대상 = 피클")

    check(not page_errors, f"[{label}] 페이지 오류 0", "; ".join(page_errors))
    check(not console_errors, f"[{label}] 콘솔 오류 0", "; ".join(console_errors[:3]))
    context.close()

    # 401 → 로그인 화면 복귀
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    relay2 = MockRelay()
    relay2.seed()
    relay2.unauthorized = True
    page.route(f"{RELAY}/**", lambda route, request: relay2.handle(route, request))
    page.route("**/config.js", lambda route: route.fulfill(status=200, content_type="application/javascript", body=TEST_CONFIG))
    page.route("https://accounts.google.com/gsi/client", lambda route: route.fulfill(status=200, content_type="application/javascript", body=GSI_STUB))
    page.goto(base_url, wait_until="networkidle")
    page.wait_for_selector("#gsi-stub-button", timeout=10000)
    page.click("#gsi-stub-button")
    page.wait_for_selector("#view-login:not([hidden])", timeout=15000)
    page.wait_for_function("() => (document.getElementById('login-hint')?.textContent || '').includes('만료')", timeout=10000)
    check("만료" in page.inner_text("#login-hint"), f"[{label}] 401 이면 로그인 화면 복귀", page.inner_text("#login-hint"))
    context.close()
    browser.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="")
    args = parser.parse_args()

    server = None
    base_url = args.url
    if not base_url:
        server, base_url = serve(ROOT)
    print(f"대상 URL: {base_url}")

    with sync_playwright() as pw:
        run_viewport(pw, "390 모바일", 390, 844, base_url, "mobile")
        run_viewport(pw, "1280 데스크톱", 1280, 900, base_url, "desktop")

    if server:
        server.shutdown()

    passed = sum(1 for ok, _ in RESULTS if ok)
    for ok, label in RESULTS:
        print(("PASS " if ok else "FAIL ") + label)
    print(f"\n{passed}/{len(RESULTS)} 통과")
    return 0 if passed == len(RESULTS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
