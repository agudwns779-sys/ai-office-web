/* ─────────────────────────────────────────────────────────────
   AI 비서실 대시보드 설정
   ─────────────────────────────────────────────────────────────
   Google Cloud Console → API 및 서비스 → 사용자 인증 정보
     → OAuth 클라이언트 ID 만들기 → 웹 애플리케이션
     → 승인된 JavaScript 원본: https://agudwns779-sys.github.io
        (로컬 테스트용으로 http://localhost:8000 도 추가)
   위에서 받은 클라이언트 ID 를 아래 GOOGLE_CLIENT_ID 에 넣고,
   Render 에서 받은 서비스 주소를 RELAY_URL 에 넣으세요.
   예) https://ai-office-relay.onrender.com
   ※ 여기에는 비밀값(공유 키)을 절대 넣지 않습니다. 클라이언트 ID 는 공개 값입니다.
*/
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "697996721911-kijng628uu4419t3vdoh9fcspoi25nvr.apps.googleusercontent.com",
  RELAY_URL: "https://ai-office-relay-kulk.onrender.com",
};
