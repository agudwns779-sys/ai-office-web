#!/usr/bin/env python3
"""로컬 통합 검증 — 진짜 릴레이 서버 + 진짜 대시보드.

목킹은 두 곳만 합니다: Google 로그인 스크립트(GSI)와 /api/auth/google(실제 Google 토큰이 필요하므로).
그 외 전송·피드·회의 턴·ack 는 모두 실제 FastAPI 서버와 주고받습니다.

준비:
  pip install playwright && playwright install chromium
  (릴레이 저장소에서) pip install -r requirements.txt

실행:
  RELAY_SHARED_KEY=<금고 값> python3 tests/live_local.py --relay-dir ../ai-office-relay

검사 항목:
  1) 24시간 세션 토큰으로 대시보드 진입
  2) ① 지시 탭: 전송 → 서버에 pending 생성 → 뮤즈가 reply → 화면에 답변 → 자동 ack(acked=true)
  3) ② 채팅방: 4턴 회의 전송 → 1/4 생성(agent-room) → reply → 2/4(pickle) 자동 생성 → 배지 표시
"""

from __future__ import annotations

import argparse
import functools
import json
import os
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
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


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--relay-dir", default=str(ROOT.parent / "ai-office-relay"))
    parser.add_argument("--port", type=int, default=8111)
    parser.add_argument("--ui-port", type=int, default=8765)
    args = parser.parse_args()

    key = os.environ.get("RELAY_SHARED_KEY", "")
    if not key:
        sys.exit("RELAY_SHARED_KEY 환경변수가 필요합니다 (금고 값 주입).")

    relay_dir = Path(args.relay_dir).resolve()
    store = Path("/workspace/tmp/live-store.json")
    if store.exists():
        store.unlink()

    env = dict(os.environ)
    env.update({
        "RELAY_SHARED_KEY": key,
        "GOOGLE_CLIENT_ID": "test-client.apps.googleusercontent.com",
        "ALLOWED_EMAILS": "agudwns779@gmail.com",
        "STORE_PATH": str(store),
        "RATE_LIMIT_PER_MINUTE": "1000",
    })
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(args.port), "--log-level", "warning"],
        cwd=str(relay_dir), env=env,
    )

    handler = functools.partial(Quiet, directory=str(ROOT))
    ui = ThreadingHTTPServer(("127.0.0.1", args.ui_port), handler)
    threading.Thread(target=ui.serve_forever, daemon=True).start()

    relay_url = f"http://127.0.0.1:{args.port}"
    ui_url = f"http://127.0.0.1:{args.ui_port}/"

    # 서버가 살아날 때까지 대기
    import httpx
    for _ in range(60):
        try:
            if httpx.get(relay_url + "/health", timeout=2).status_code == 200:
                break
        except Exception:
            pass
        time.sleep(0.5)

    # 서버와 같은 키로 세션 토큰 발급 (실제 Google 토큰 대신)
    sys.path.insert(0, str(relay_dir))
    from app.security import create_session_token  # noqa: E402

    token, exp = create_session_token(email="agudwns779@gmail.com", name="손형준", key=key)
    api_key_headers = {"X-API-Key": key}

    results: list[tuple[bool, str]] = []

    def check(ok, label, detail=""):
        results.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    config = json.dumps({"GOOGLE_CLIENT_ID": "test-client.apps.googleusercontent.com", "RELAY_URL": relay_url})
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 390, "height": 844})
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

            page.route("**/config.js", lambda r: r.fulfill(status=200, content_type="application/javascript",
                                                          body=f"window.AI_OFFICE_CONFIG = {config};"))
            page.route("https://accounts.google.com/gsi/client", lambda r: r.fulfill(status=200, content_type="application/javascript", body=GSI_STUB))
            page.route(f"{relay_url}/api/auth/google", lambda r: r.fulfill(
                status=200, content_type="application/json",
                headers={"access-control-allow-origin": "*"},
                body=json.dumps({"ok": True, "token": token, "expires_at": exp, "email": "agudwns779@gmail.com"})))

            page.goto(ui_url, wait_until="networkidle")
            page.wait_for_selector("#gsi-stub-button", timeout=15000)
            page.click("#gsi-stub-button")
            page.wait_for_selector("#view-app:not([hidden])", timeout=15000)
            check(True, "실제 서버 세션 토큰으로 대시보드 진입")

            # ① 지시 → 뮤즈 답변 → 자동 ack
            page.fill("#order-input", "실서버 통합 확인: 이번 주 검수 인원")
            page.click("#order-form button[type=submit]")
            page.wait_for_function("() => document.querySelectorAll('.order-card').length >= 1", timeout=15000)
            pending = httpx.get(f"{relay_url}/api/muse-chat/pending", params={"limit": 10}, headers=api_key_headers).json()
            singles = [i for i in pending["items"] if int(i.get("max_turns") or 1) == 1]
            check(len(singles) == 1, "지시가 서버에 pending 으로 들어감", str(pending))
            item_id = singles[0]["id"]
            replied = httpx.post(f"{relay_url}/api/muse-chat/reply", headers=api_key_headers,
                                 json={"id": item_id, "reply": "실서버 답변: 검수는 2명, 09시 시작입니다."}).json()
            check(replied["ok"], "뮤즈(스크립트)가 /reply 로 답변")
            page.evaluate("AIOffice.refresh()")
            page.wait_for_function("() => (document.getElementById('order-log')?.innerText || '').includes('실서버 답변')", timeout=15000)
            check(True, "답변이 화면에 표시됨")
            page.wait_for_timeout(800)
            unacked = httpx.get(f"{relay_url}/api/muse-chat/replies", params={"unacked_only": True}, headers=api_key_headers).json()
            check(unacked["count"] == 0, "화면 표시 후 자동 ack (미확인 0건)", str(unacked["count"]))

            # ② 채팅방 4턴 회의
            page.click("#tab-btn-chat")
            page.click('[data-mode="meeting"]')
            page.fill("#chat-input", "실서버 통합 확인: PV5 평탄화 견적 비교")
            page.click("#chat-form button[type=submit]")
            page.wait_for_selector(".meeting-card", timeout=15000)
            check("자동 회의 1/4" in page.inner_text(".meeting-card .head"), "회의 1턴 주제 카드 표시")
            p1 = httpx.get(f"{relay_url}/api/muse-chat/pending", params={"source": "agent-room", "limit": 10}, headers=api_key_headers).json()
            meet1 = [i for i in p1["items"] if i.get("meeting_id") and i["turn_index"] == 1]
            check(len(meet1) == 1, "서버가 1턴(agent-room) 생성", str(p1))
            httpx.post(f"{relay_url}/api/muse-chat/reply", headers=api_key_headers,
                       json={"id": meet1[0]["id"], "reply": "실서버 1턴 답변"})
            p2 = httpx.get(f"{relay_url}/api/muse-chat/pending", params={"source": "pickle", "limit": 10}, headers=api_key_headers).json()
            meet2 = [i for i in p2["items"] if i.get("meeting_id") and i["turn_index"] == 2]
            check(len(meet2) == 1, "답변 후 2턴(pickle) 자동 생성", str(p2))
            page.evaluate("AIOffice.refresh()")
            page.wait_for_selector(".relay-badge", timeout=15000)
            check("회의 2/4" in page.inner_text(".relay-badge"), "2턴 이후 한 줄 배지 표시", page.inner_text(".relay-badge"))
            check(not errors, "콘솔·페이지 오류 0", "; ".join(errors[:3]))

            page.screenshot(path="/workspace/downloads/ai-office-web/live-chat.png")
            browser.close()
    finally:
        ui.shutdown()
        server.terminate()
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()

    passed = sum(1 for ok, _ in results if ok)
    for ok, label in results:
        print(("PASS " if ok else "FAIL ") + label)
    print(f"\n{passed}/{len(results)} 통과")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
