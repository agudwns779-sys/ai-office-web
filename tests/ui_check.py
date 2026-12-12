#!/usr/bin/env python3
"""대시보드 UI 검증 (Playwright) — 390px 모바일 / 1280px 데스크톱.

- 로그인 게이트 → 대시보드 진입
- ① 비서실 지시: 대상 선택, 전송, 답변 표시, 자동 확인(ack)
- ② 에이전트 채팅방: 말풍선 3색, 회의 1턴 주제 카드, 2턴 이후 한 줄 배지, 정리/되돌리기
- 회의 모드 토글(4/6/8턴)과 sessionStorage 저장
- 콘솔/페이지 오류 0, 가로 스크롤 0
- 401 이면 로그인 화면으로 복귀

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
    def log_message(self, *args):  # 조용히
        pass


def serve(root: Path) -> tuple[ThreadingHTTPServer, str]:
    handler = functools.partial(QuietHandler, directory=str(root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/"


# ────────────────────────────────────────── 목 릴레이
class MockRelay:
    def __init__(self) -> None:
        self.items: list[dict] = []
        self.acks: list[str] = []
        self.sends: list[dict] = []
        self.unauthorized = False
        self.seq = 0

    def _add(self, message, source, status="pending", reply=None, meeting_id=None, turn=1, total=1):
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
        }
        self.items.append(item)
        return item

    def seed(self) -> None:
        self.items = []
        self._add("[자동 회의 1/4] 주제: PV5 차박 평탄화 견적 검토\n\n이번 주에 견적 두 곳 비교해줘",
                  "agent-room", "done", "평탄화는 30만원대 후반, 수납함 포함 52만원 견적이 있습니다.", "m1", 1, 4)
        self._add("[자동 회의 2/4] 주제: PV5 차박 평탄화 견적 검토\n\n직전 답변(메타 뮤즈):\n\"\"\"\n52만원\n\"\"\"",
                  "pickle", "done", "52만원이면 자재비 포함인지 확인해야 합니다. 시공 후 하중 테스트도 요청하세요.", "m1", 2, 4)
        self._add("[자동 회의 3/4] 주제: PV5 차박 평탄화 견적 검토\n\n직전 답변(피클):\n\"\"\"\n하중 테스트\n\"\"\"",
                  "agent-room", "pending", None, "m1", 3, 4)
        self._add("이번 주 금요일 광명 창고 검수 인원 확인", "web", "done", "금요일 검수는 2명, 09시부터 가능합니다.")

    def handle(self, route, request) -> None:
        url = request.url
        headers = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS"}
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=headers, body="")
        path = url.replace(RELAY, "")
        if self.unauthorized and path.startswith("/api/agent-chat/feed"):
            return route.fulfill(status=401, headers={**headers, "content-type": "application/json"},
                                 body=json.dumps({"detail": "expired"}))
        if path.startswith("/api/auth/google"):
            return route.fulfill(status=200, headers={**headers, "content-type": "application/json"},
                                 body=json.dumps({"ok": True, "token": "mock-session-token", "expires_at": 4102444800,
                                                  "email": "agudwns779@gmail.com", "name": "손형준"}))
        if path.startswith("/api/agent-chat/feed"):
            body = {"ok": True, "count": len(self.items), "items": self.items}
        elif path.startswith("/api/muse-chat/send"):
            payload = request.post_data_json or {}
            self.sends.append(payload)
            total = int(payload.get("meeting_turns") or 1)
            if total >= 2:
                self._add(f"[자동 회의 1/{total}] 주제: {payload['message']}\n\n{payload['message']}", "agent-room", "pending", None, f"m{self.seq+1}", 1, total)
            else:
                self._add(payload["message"], payload.get("source", "web"), "done", "테스트 답변입니다.")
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
    check(overflow_px(page) <= 0, f"[{label}] 로그인 화면 가로 넘침 없음", f"{overflow_px(page)}px")
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"{shot_prefix}-login.png"))

    # 로그인 → 대시보드
    page.click("#gsi-stub-button")
    page.wait_for_selector("#view-app:not([hidden])", timeout=10000)
    page.wait_for_selector(".order-card", timeout=10000)
    check(page.inner_text("#user-email") == "agudwns779@gmail.com", f"[{label}] 로그인 후 계정 표시")
    check(overflow_px(page) <= 0, f"[{label}] 지시 탭 가로 넘침 없음", f"{overflow_px(page)}px")
    page.screenshot(path=str(SHOTS / f"{shot_prefix}-order.png"))

    # ① 대상 선택 + 전송
    page.click('[data-target="pickle"]')
    check(page.get_attribute('[data-target="pickle"]', "class").find("active") >= 0, f"[{label}] 대상 선택 반영")
    page.fill("#order-input", "피클, 이번 주 검수 인원 정리해줘")
    page.click("#order-form button[type=submit]")
    page.wait_for_function("() => document.querySelectorAll('.order-card').length >= 2", timeout=10000)
    check(relay.sends and relay.sends[-1].get("source") == "pickle", f"[{label}] 지시 source=pickle 전송", str(relay.sends[-1:]))
    check("테스트 답변입니다" in page.inner_text("#order-log"), f"[{label}] 지시 답변 표시")
    page.wait_for_function("() => document.querySelectorAll('.order-card .a').length >= 2", timeout=8000)

    # ② 채팅방
    page.click("#tab-btn-chat")
    page.wait_for_selector(".meeting-card", timeout=10000)
    page.wait_for_selector(".relay-badge", timeout=10000)
    check("자동 회의 1/4" in page.inner_text(".meeting-card .head"), f"[{label}] 1턴 회의 주제 카드")
    check("[자동 회의" not in page.inner_text(".meeting-card .topic"), f"[{label}] 1턴 머리말 제거")
    badge_text = page.inner_text(".relay-badge")
    check("회의 2/4" in badge_text and "에게 전달 중" in badge_text, f"[{label}] 2턴 이후 한 줄 배지", badge_text)
    check(page.locator(".msg.me .bubble").count() >= 1, f"[{label}] 나 말풍선")
    check(bg_of(page, ".msg.me .bubble") == "rgb(254, 229, 0)", f"[{label}] 나 말풍선 노랑 #FEE500", bg_of(page, ".msg.me .bubble"))
    check(bg_of(page, ".msg.pickle .bubble") == "rgb(213, 243, 228)", f"[{label}] 피클 말풍선 민트", bg_of(page, ".msg.pickle .bubble"))
    check(bg_of(page, ".msg.muse .bubble") == "rgb(230, 224, 251)", f"[{label}] 뮤즈 말풍선 연보라", bg_of(page, ".msg.muse .bubble"))
    check(page.locator(".bubble.pending").count() >= 1, f"[{label}] '다음 답변을 기다려요' 대기 표시")
    check(overflow_px(page) <= 0, f"[{label}] 채팅방 가로 넘침 없음", f"{overflow_px(page)}px")
    page.screenshot(path=str(SHOTS / f"{shot_prefix}-chat.png"))

    # 배지 펼치기
    page.click(".relay-badge")
    check(page.locator(".meeting-card .detail").first.is_visible(), f"[{label}] 배지 클릭 시 중계문 펼침")

    # 회의 모드 토글
    page.click('[data-mode="meeting"]')
    check(page.is_visible("#turn-pills"), f"[{label}] 회의 모드에서 턴 알약 표시")
    page.click('[data-turns="6"]')
    placeholder = page.get_attribute("#chat-input", "placeholder")
    check("6턴" in (placeholder or ""), f"[{label}] 턴 선택이 안내 문구에 반영", placeholder)
    page.fill("#chat-input", "6턴으로 회의 시작")
    page.click("#chat-form button[type=submit]")
    page.wait_for_function("() => document.querySelectorAll('.meeting-card').length >= 2", timeout=10000)
    check(relay.sends[-1].get("meeting_turns") == 6, f"[{label}] meeting_turns=6 전송", str(relay.sends[-1]))

    # 선택값 sessionStorage 유지
    page.reload(wait_until="networkidle")
    page.wait_for_selector("#view-app:not([hidden])", timeout=10000)
    page.click("#tab-btn-chat")
    page.wait_for_selector(".chat-feed", timeout=8000)
    check(page.eval_on_selector('[data-turns="6"]', "el => el.classList.contains('active')"), f"[{label}] 새로고침 후 6턴 선택 유지")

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
