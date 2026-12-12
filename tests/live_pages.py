#!/usr/bin/env python3
"""배포된 GitHub Pages 대시보드 스모크 테스트.

- 200 응답, 제목, 콘솔·페이지 오류 0, 390/1280 가로 넘침 0
- config.js 가 아직 비어 있으면 "설정이 남았습니다" 안내가 뜨는지 확인
- 설정이 채워졌으면 Google 로그인 버튼이 뜨는지 확인

실행: python3 tests/live_pages.py [--url https://agudwns779-sys.github.io/ai-office-web/]
"""

from __future__ import annotations

import argparse
from pathlib import Path

from playwright.sync_api import sync_playwright

SHOTS = Path("/workspace/downloads/ai-office-web")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="https://agudwns779-sys.github.io/ai-office-web/")
    args = parser.parse_args()

    results: list[tuple[bool, str]] = []

    def check(ok, label, detail=""):
        results.append((bool(ok), label + (f" — {detail}" if detail and not ok else "")))

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for label, width, height in (("390 모바일", 390, 844), ("1280 데스크톱", 1280, 900)):
            ctx = browser.new_context(viewport={"width": width, "height": height})
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

            resp = page.goto(args.url, wait_until="networkidle")
            check(resp is not None and resp.status == 200, f"[{label}] HTTP 200", str(resp and resp.status))
            check("AI 비서실" in page.title(), f"[{label}] 제목 표시", page.title())

            configured = not page.is_visible("#setup-note")
            if configured:
                check(page.is_visible(".gsi-wrap"), f"[{label}] 설정 완료 — 로그인 영역 표시")
            else:
                note = page.inner_text("#setup-note")
                check("GOOGLE_CLIENT_ID" in note and "RELAY_URL" in note, f"[{label}] 설정 안내 표시(아직 값 미입력)", note[:80])

            overflow = page.evaluate("() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, document.body.scrollWidth - document.body.clientWidth)")
            check(overflow <= 0, f"[{label}] 가로 넘침 없음", f"{overflow}px")
            check(not errors, f"[{label}] 콘솔·페이지 오류 0", "; ".join(errors[:3]))

            SHOTS.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(SHOTS / f"live-{width}.png"))
            ctx.close()
        browser.close()

    passed = sum(1 for ok, _ in results if ok)
    for ok, text in results:
        print(("PASS " if ok else "FAIL ") + text)
    print(f"\n{passed}/{len(results)} 통과")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
