#!/usr/bin/env python3
"""메타 뮤즈(Meta Muse)용 릴레이 CLI — 표준 라이브러리만 사용.

환경변수에서 읽습니다:
  RELAY_URL         예) https://ai-office-relay.onrender.com
  RELAY_SHARED_KEY  금고에 있는 공유 키 (스크립트에 적지 말 것)

사용 예:
  python3 scripts/muse_relay.py signal --source web,agent-room
  python3 scripts/muse_relay.py pending --source web,agent-room --limit 5 --json
  python3 scripts/muse_relay.py reply --id 3f2a... --text "답변 내용"
  python3 scripts/muse_relay.py feed --limit 20

종료 코드: 0 정상, 2 환경변수 누락, 3 HTTP 오류, 4 사용법 오류
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT = 30


def _base_url() -> str:
    url = os.environ.get("RELAY_URL", "").strip().rstrip("/")
    if not url:
        sys.stderr.write("RELAY_URL 환경변수가 필요합니다. 예: export RELAY_URL=https://ai-office-relay.onrender.com\n")
        raise SystemExit(2)
    return url


def _api_key() -> str:
    key = os.environ.get("RELAY_SHARED_KEY", "").strip()
    if not key:
        sys.stderr.write("RELAY_SHARED_KEY 환경변수가 필요합니다. 값은 금고에서 주입하세요.\n")
        raise SystemExit(2)
    return key


def request(method: str, path: str, payload: dict | None = None, params: dict | None = None) -> dict:
    url = _base_url() + path
    if params:
        clean = {k: v for k, v in params.items() if v not in (None, "")}
        if clean:
            url += "?" + urllib.parse.urlencode(clean)
    data = None
    headers = {"X-API-Key": _api_key(), "Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        retry = exc.headers.get("Retry-After") if exc.headers else None
        hint = f" (Retry-After: {retry}초)" if retry else ""
        sys.stderr.write(f"HTTP {exc.code}{hint}: {body}\n")
        raise SystemExit(3)
    except urllib.error.URLError as exc:
        sys.stderr.write(f"연결 실패: {exc.reason}\n")
        raise SystemExit(3)


def _print_items(items: list[dict]) -> None:
    if not items:
        print("(항목 없음)")
        return
    for item in items:
        meeting = ""
        if item.get("meeting_id"):
            meeting = f" [회의 {item.get('turn_index')}/{item.get('max_turns')}]"
        print(f"- id={item.get('id')} source={item.get('source')} status={item.get('status')}{meeting}")
        print(f"  topic: {item.get('topic') or '-'}")
        lines = str(item.get("message") or "").splitlines()
        for line in lines[:6]:
            print(f"  | {line}")
        if len(lines) > 6:
            print(f"  | … ({len(lines) - 6}줄 더)")
        if item.get("reply"):
            print(f"  ↳ 답변: {str(item['reply']).splitlines()[0][:120]}")


def cmd_signal(args: argparse.Namespace) -> int:
    data = request("GET", "/api/muse-chat/signal", params={"source": args.source})
    print(f"has_pending={data.get('has_pending')} count={data.get('count')} counts={data.get('counts')}")
    return 0


def cmd_pending(args: argparse.Namespace) -> int:
    data = request("GET", "/api/muse-chat/pending", params={"source": args.source, "limit": args.limit})
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0
    items = data.get("items", [])
    print(f"대기 {data.get('count', len(items))}건")
    _print_items(items)
    return 0


def cmd_reply(args: argparse.Namespace) -> int:
    text = args.text
    if args.text_file:
        with open(args.text_file, "r", encoding="utf-8") as fh:
            text = fh.read()
    if not text or not text.strip():
        sys.stderr.write("--text 또는 --text-file 로 답변 내용을 주세요.\n")
        return 4
    data = request("POST", "/api/muse-chat/reply", payload={"id": args.id, "reply": text})
    print(f"ok={data.get('ok')} duplicate={data.get('duplicate')} meeting_done={data.get('meeting_done')}")
    nxt = data.get("next")
    if nxt:
        print(f"다음 턴 생성: id={nxt.get('id')} source={nxt.get('source')} ({nxt.get('turn_index')}/{nxt.get('max_turns')})")
    return 0


def cmd_feed(args: argparse.Namespace) -> int:
    data = request("GET", "/api/agent-chat/feed", params={"limit": args.limit})
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0
    items = data.get("items", [])
    print(f"피드 {data.get('count', len(items))}건 (시간순)")
    _print_items(items)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="AI 비서실 릴레이 CLI (메타 뮤즈용)")
    sub = parser.add_subparsers(dest="command", required=True)

    p_signal = sub.add_parser("signal", help="대기 항목이 있는지만 확인")
    p_signal.add_argument("--source", default="web,agent-room", help="쉼표 구분 (기본 web,agent-room)")
    p_signal.set_defaults(func=cmd_signal)

    p_pending = sub.add_parser("pending", help="대기 항목 읽기")
    p_pending.add_argument("--source", default="web,agent-room")
    p_pending.add_argument("--limit", type=int, default=5)
    p_pending.add_argument("--json", action="store_true")
    p_pending.set_defaults(func=cmd_pending)

    p_reply = sub.add_parser("reply", help="답변 쓰기")
    p_reply.add_argument("--id", required=True)
    p_reply.add_argument("--text", default="")
    p_reply.add_argument("--text-file", default="")
    p_reply.set_defaults(func=cmd_reply)

    p_feed = sub.add_parser("feed", help="에이전트 채팅방 피드 읽기")
    p_feed.add_argument("--limit", type=int, default=20)
    p_feed.add_argument("--json", action="store_true")
    p_feed.set_defaults(func=cmd_feed)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
