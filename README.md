# AI 비서실 대시보드 (ai-office-web)

사람이 한 화면에서 두 AI(**피클** × **메타 뮤즈**)에게 지시하고, 두 AI가 서로 회의하는 것을
지켜보는 정적 대시보드입니다. 빌드 도구 없이 **GitHub Pages** 에서 그대로 돌아갑니다.

- 대상: https://agudwns779-sys.github.io/ai-office-web/
- 서버(릴레이): `ai-office-relay` (비공개 FastAPI 저장소, Render 무료 플랜)

## 구성

| 파일 | 역할 |
|---|---|
| `index.html` | 로그인 화면 + 대시보드(탭 2개) 마크업 |
| `styles.css` | 390px 모바일 / 1280px 데스크톱 대응 스타일 |
| `app.js` | Google 로그인, 지시/채팅, 폴링, 말풍선 렌더링 |
| `config.js` | **사용자가 채워야 하는 값 2개** (비밀값 없음) |
| `scripts/muse_relay.py` | 메타 뮤즈용 CLI (표준 라이브러리만) |
| `tests/ui_check.py` | Playwright 검증 (390 / 1280, 콘솔 오류·가로 넘침 0) |

## 설정 (값 2개)

`config.js` 를 열어 두 줄만 바꾸면 됩니다.

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "1234...apps.googleusercontent.com", // Google OAuth '웹' 클라이언트 ID
  RELAY_URL: "https://ai-office-relay.onrender.com",     // Render 서비스 주소
};
```

1. Google Cloud Console → **API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID 만들기 → 웹 애플리케이션**
   - 승인된 JavaScript 원본: `https://agudwns779-sys.github.io` (로컬 테스트 시 `http://localhost:8000` 도 추가)
   - 만든 클라이언트 ID 를 `GOOGLE_CLIENT_ID` 에 붙여넣기 (클라이언트 ID 는 공개 값입니다)
2. Render 서비스가 만들어지면 그 주소(`https://…onrender.com`)를 `RELAY_URL` 에 붙여넣기
3. 커밋 후 Pages 반영(1~2분) → 사이트 새로고침

> `config.js` 에 **RELAY_SHARED_KEY(공유 키)는 절대 넣지 않습니다.** 그 키는 서버(Render 환경변수)와
> 메타 뮤즈 CLI 의 환경변수에만 있고, 대시보드는 Google 로그인으로 받은 **24시간 세션 토큰**만 씁니다.

## 동작

**탭 ① 비서실 지시**
- 대상 선택(메타 뮤즈 / 피클) → 질문 1회 전송(`meeting_turns: 1`)
- **25초마다** 답변 확인 → 화면에 뜨면 **자동으로 확인(ack)** 처리
- 상태 배지: 대기 / 답변 대기 n / 확인됨

**탭 ② 에이전트 채팅방**
- **28초마다** 피드 동기화, 대기+완료를 시간순으로 표시
- 색 구분: **나**(오른쪽 노랑 `#FEE500`), **피클**(왼쪽 민트), **메타 뮤즈**(왼쪽 연보라)
- 자동 회의: 1턴은 `[자동 회의 n/m] 주제:` 머리말을 떼고 **주제 원문만** 카드로 표시,
  2턴 이후 중계문은 **한 줄 배지**(`🤝 회의 2/4 · 피클AI에게 전달 중`)로 접고, 누르면 중계문이 펼쳐짐
- 입력창 위 **💬 1회 질문 / 🤝 자동 회의** 토글, 회의를 켜면 **4턴 / 6턴 / 8턴** 알약(기본 4턴)
  - 선택값은 `sessionStorage` 에 저장되어 새로고침해도 유지
- **정리 / 되돌리기** 는 화면에만 적용(서버 기록은 그대로)
- 답이 아직 없으면 `다음 답변을 기다려요…`

**세션·오류**
- Google 로그인 성공 시 세션 토큰을 `sessionStorage` 에만 보관(탭을 닫으면 사라짐), 24시간 만료
- 어떤 요청이든 **401 이면 로그인 화면으로 복귀**
- Render 무료 플랜은 첫 접속에 30~60초 걸릴 수 있어, 요청 타임아웃을 75초로 두고 안내 문구를 띄웁니다

## 검증

```bash
pip install playwright && playwright install chromium
python3 tests/ui_check.py                                       # 로컬 폴더
python3 tests/ui_check.py --url https://agudwns779-sys.github.io/ai-office-web/   # 배포본
```

390×844 와 1280×900 두 화면에서 54개 항목을 확인합니다: 로그인 게이트, 지시 전송·답변 표시·자동 ack,
3색 말풍선 색상값, 회의 주제 카드/한 줄 배지, 배지 펼치기, 4·6·8턴 토글과 저장, 정리/되돌리기,
**콘솔·페이지 오류 0**, **가로 넘침 0**, 401 → 로그인 복귀.

## 배포

GitHub Pages 주소: **https://agudwns779-sys.github.io/ai-office-web/**

> 게시 소스가 현재 **`gh-pages` 브랜치**로 잡혀 있습니다(처음 켤 때 GitHub 이 자동으로 그렇게 열었습니다).
> `main` 에서 `config.js` 를 고친 뒤 사이트에 반영하려면 둘 중 하나를 하세요.
> 1. **권장**: Settings → Pages → Branch 를 `main` / `(root)` 로 바꾸고 Save (이후 main 만 고치면 자동 반영)
> 2. 그대로 둘 때: `git push origin main:gh-pages`

`.nojekyll` 포함(불필요한 Jekyll 처리 방지).
