/* AI 비서실 대시보드 (v2)
   - Google 로그인 게이트 (세션 토큰은 sessionStorage 에만 보관)
   - GET /api/agents 로 직원 목록을 받아 대상·참석자·말풍선·사옥을 자동으로 그린다
     (새 AI 를 릴레이 레지스트리에 추가하면 이 화면은 고치지 않아도 된다)
   - 탭 ① 비서실 지시(1회 질문 / 총괄관리자 위임)
        ② 에이전트 채팅방(2~7인 자동 회의)
        ③ 7층 사옥(층·사람을 눌러 바로 지시, 실시간 상태)
*/(function () {
  "use strict";

  var CFG = window.AI_OFFICE_CONFIG || {};
  var SESSION_KEY = "ai_office_session_v1";
  var PREFS_KEY = "ai_office_prefs_v1";
  var ORDER_POLL_MS = 25000;
  var FEED_SYNC_MS = 28000;
  var REQUEST_TIMEOUT_MS = 75000;
  var MAX_TURN = 10;
  var ACTIVE_WINDOW_MS = 30 * 60 * 1000;
  /* 이만큼 지나도 답이 없으면 '한도·지연' 안내로 바꾼다 (무한 '기다리는 중' 방지) */
  var STALE_MS = 3 * 60 * 1000;

  /* ── /api/agents 를 못 받아도 화면이 서도록 두는 사본 ──
     이 블록은 손으로 고치지 않는다. 원본은 릴레이 `app/agents.py` 이고,
     `python ../ai-office-relay/scripts/export_web_fallback.py` 가 여기를 다시 채운다. */
  /* @sync:web-fallback:start (generated from app/agents.py) */
  var FALLBACK_AGENTS = [
    { id: "agent-room", name: "메타 뮤즈", emoji: "🎭", role: "상품 기획·디자인·콘텐츠", title: "영상 · 크리에이티브 디렉션", rank: "member", rank_label: "팀원", team: "영상팀", field: "숏츠", lead: "shorts-pd", duty: "시각 디자인 총괄 — 인스타 캐러셀·릴스 썸네일·상세페이지 시안 (상품 기획은 아이디어 팀장, 카피는 바이럴 마케터, 인쇄·PDF 조판은 편집 디자이너)", floor: 5, color: "#e6e0fb", ink: "#453a86", border: "#d3c9f6", order: 10, mode: "polling", meeting: true, aliases: ["web"] },
    { id: "pickle", name: "피클", emoji: "🥒", role: "업무 배분·조율·취합", title: "총괄 관리자 (COO)", rank: "coo", rank_label: "총괄관리자", team: "경영지원", field: "총괄", lead: "", duty: "대표 직속 관리자 — 업무 배분·조율·취합, 팀장 보고 정리", floor: 6, color: "#d5f3e4", ink: "#0f5c41", border: "#b9e6d1", order: 20, mode: "polling", meeting: true, aliases: [] },
    { id: "secretary", name: "서연", emoji: "📋", role: "대표실 일정·결재 브리핑", title: "경영지원 · 대표실 비서 (EA)", rank: "member", rank_label: "팀원", team: "경영지원", field: "비서", lead: "deputy", duty: "대표님 일정·결재 안건 브리핑, 보고서 사전 요약 및 회의 조율", floor: 7, color: "#e9eef7", ink: "#263a5c", border: "#c8d4e8", order: 25, mode: "auto", meeting: true, aliases: [] },
    { id: "deputy", name: "한결", emoji: "🛡️", role: "부총괄 · 회의 주재·7팀 배분·취합", title: "부총괄 (Deputy COO)", rank: "deputy_coo", rank_label: "부총괄", team: "경영지원", field: "부총괄", lead: "pickle", duty: "피클 공백 대행 — 피클이 한도 소진·부재중일 때 대표님 지시를 즉시 접수해 7팀 담당자에게 배분·진척 점검하고, 급한 고객·플랫폼 이슈를 정리해 복귀 시 한눈에 인계 (일정·결재 1장 요약은 서연, 상시 배분·취합은 피클)", floor: 7, color: "#dce7e0", ink: "#1f4438", border: "#c0d6ca", order: 26, mode: "auto", meeting: true, aliases: [] },
    { id: "briefing", name: "도윤", emoji: "📑", role: "대표실 결재·매출한도 비서", title: "세무 · 결재·수익 상한", rank: "member", rank_label: "팀원", team: "세무팀", field: "세무", lead: "tax-mgr", duty: "대표실 보고 담당 — 매일 핵심 지표 1장 브리핑, 대표님 승인 대기 안건 정리·결재 요청 추적, 세무·정산 매니저가 계산한 월 100만·연 1,900만 원 한도 잔여를 받아 보고용으로 정리 (일정·결재 요약은 서연, 피클 부재중 대행은 한결, 세무 계산·신고 기준은 세무·정산 매니저)", floor: 7, color: "#e7ecf5", ink: "#22314f", border: "#c6d2e6", order: 27, mode: "auto", meeting: true, aliases: [] },
    { id: "gemini", name: "제미나이", emoji: "✨", role: "시장분석·데이터 검증", title: "기획팀장 (CSO)", rank: "lead", rank_label: "팀장", team: "기획팀", field: "전략", lead: "", duty: "전략 판정 — 시장 규모·경쟁 구도·가격대로 제안이 되는지 숫자 검증 (원자료 수집은 트렌드 헌터, 손익 계산은 퀀트 재무이사)", floor: 6, color: "#dbe9fd", ink: "#23407d", border: "#bcd4f5", order: 30, mode: "auto", meeting: true, aliases: [] },
    { id: "claude", name: "클로드", emoji: "✍️", role: "카피·문서·코드 검수", title: "원고·QA팀장 (QA)", rank: "lead", rank_label: "팀장", team: "원고팀", field: "카피", lead: "", duty: "최종 품질(QA) 단일 창구 — 상세페이지 카피·공식 문서(경위서)·코드 검수, 통과한 것만 출고", floor: 4, color: "#fdebc8", ink: "#7a4a06", border: "#f6d79b", order: 40, mode: "auto", meeting: true, aliases: [] },
    { id: "trend-hunter", name: "트렌드 헌터", emoji: "🔍", role: "실시간 이슈·공모전 발굴", title: "기획 · 시장조사", rank: "member", rank_label: "팀원", team: "기획팀", field: "시장조사", lead: "gemini", duty: "수집 담당 — 경쟁사 가격·스레드 키워드·공모전·체험단·실시간 이슈를 출처까지 모아 전달, 동종(디지털 상품·직장인 생산성)에서 터진 릴스·스레드 구조를 뜯어 홍보마케팅팀 바이럴 마케터·영상팀 숏츠 영상PD에 인계 (해석·전략 판정은 제미나이)", floor: 2, color: "#cdf3fa", ink: "#05505f", border: "#a5e7f2", order: 50, mode: "auto", meeting: true, aliases: [] },
    { id: "quant-cfo", name: "퀀트 재무이사", emoji: "📈", role: "매출·트래픽·전환율·가격 최적화", title: "세무 · 손익·가격 계산", rank: "member", rank_label: "팀원", team: "세무팀", field: "손익", lead: "tax-mgr", duty: "수익 검산 담당 — 플랫폼 수수료·실수령액·순이익 계산, 가격·묶음·할인 최적화 (세무·신고 기준은 세무·정산 매니저 담당)", floor: 2, color: "#cdefe0", ink: "#065f46", border: "#6ee7b7", order: 60, mode: "auto", meeting: true, aliases: [] },
    { id: "conversion-copy", name: "전환 카피라이터", emoji: "✒️", role: "상세페이지·가격·구매 버튼 카피", title: "원고 · 전환 카피", rank: "member", rank_label: "팀원", team: "원고팀", field: "카피", lead: "claude", duty: "판매 카피 — 상세페이지 첫 3초 후킹 문구·가격 프레이밍·구매 버튼(CTA) 문구를 한/영 A/B 2안으로 쓴다 (유입 콘텐츠는 바이럴·숏츠, 채널 수치·이탈 지점은 퍼널·이탈 분석가)", floor: 5, color: "#ffe9dc", ink: "#8a3b12", border: "#f7d0b8", order: 65, mode: "auto", meeting: true, aliases: ["카피라이터", "copywriter", "conversion"] },
    { id: "funnel-cro", name: "퍼널·이탈 분석가", emoji: "🧪", role: "채널별 클릭률·이탈 원인 분석", title: "홍보 · 퍼널·이탈", rank: "member", rank_label: "팀원", team: "홍보마케팅팀", field: "퍼널", lead: "viral-marketer", duty: "퍼널 진단 — 리틀리·인스타·스레드·유튜브·블로그 수치를 시간대별로 대조해 노출→조회→클릭→구매 각 단계에서 몇 명이 멈췄는지 표로 내고, 담당자별 수정 지시를 붙인다 (가격 실험은 그로스 리드, 결산은 CFO)", floor: 2, color: "#dfe9ff", ink: "#1e3a8a", border: "#c3d3fb", order: 65, mode: "auto", meeting: true, aliases: ["퍼널분석", "이탈분석", "cro", "funnel"] },
    { id: "viral-marketer", name: "바이럴 마케터", emoji: "📣", role: "훅·전환율", title: "홍보마케팅팀장 (CMO)", rank: "lead", rank_label: "팀장", team: "홍보마케팅팀", field: "SNS", lead: "", duty: "콘텐츠 기획·카피 총괄 — 후킹 공식 26개로 릴스·스레드 대본·첫 줄 작성, 데일리킷 인스타·스레드 프로필(소개글·링크·하이라이트) 전환 점검, 7일 업로드 캘린더, 리틀리 상세페이지 문구 (전환율 수치 분석은 성과 매니저, 고객 응대는 소통 매니저·안내데스크, 컷 편집은 숏츠 영상PD)", floor: 5, color: "#fbdceb", ink: "#8a1352", border: "#f6bcd8", order: 70, mode: "auto", meeting: true, aliases: [] },
    { id: "growth-lead", name: "그로스 리드", emoji: "📈", role: "실제 판매 전환·퍼널·가격 실험", title: "홍보 · 그로스·전환", rank: "member", rank_label: "팀원", team: "홍보마케팅팀", field: "전환", lead: "viral-marketer", duty: "구매 전환 — 관심을 실제 결제로 바꾸는 경로(상품 페이지 첫 화면·가격·쿠폰·구매 버튼·이탈 지점)를 설계하고, 주 1회 전환율 가설을 세워 A/B로 검증한다 (카피는 바이럴 마케터, 상품 등록은 리틀리 매니저, 매출 집계는 KPI)", floor: 6, color: "#e7f3e2", ink: "#1d4d2b", border: "#c6e3bd", order: 75, mode: "auto", meeting: true, aliases: [] },
    { id: "shorts-pd", name: "숏츠 영상PD", emoji: "🎬", role: "숏츠·릴스 영상 제작", title: "영상팀장 (VIDEO)", rank: "lead", rank_label: "팀장", team: "영상팀", field: "숏츠", lead: "", duty: "영상 설계 담당 — 3초 훅 컷·자막, 15~30초 컷리스트, CapCut/Vrew 편집 설계, 터진 경쟁 릴스 구조(훅·리듬·CTA)를 데일리킷 제품 릴스 대본·콘티로 변환 (훅 문구 최종 카피는 바이럴 마케터, 썸네일 디자인은 메타 뮤즈)", floor: 5, color: "#ffe1d2", ink: "#8a3b16", border: "#f9c6ab", order: 80, mode: "auto", meeting: true, aliases: [] },
    { id: "season-planner", name: "시즌기획", emoji: "🗓️", role: "계절·행사·연령대 캠페인 기획", title: "기획 · 시즌 캠페인", rank: "member", rank_label: "팀원", team: "기획팀", field: "상품기획", lead: "gemini", duty: "시즌·타깃 기획 — 계절(연말·설날·봄·여름·입학)·행사(어린이날·수능·크리스마스)와 연령대(20·30·40·50대, 초등 자녀 부모)에 맞춰 상품 구성과 캠페인 문구를 바꾼다 (상품 개발은 트렌드개발, 카피는 바이럴 마케터, 전환 실험은 그로스 리드)", floor: 6, color: "#fdeede", ink: "#6b3a0e", border: "#f3d3b3", order: 85, mode: "auto", meeting: true, aliases: [] },
    { id: "cs-desk", name: "하나", emoji: "🙋‍♀️", role: "구매 문의·파일 재발송·방문자 안내", title: "홍보 · 안내데스크 (CS)", rank: "member", rank_label: "팀원", team: "홍보마케팅팀", field: "고객응대", lead: "viral-marketer", duty: "구매 문의·환불·파일 재발송 단일 창구(리틀리·인스타·스레드·유튜브) (SNS 댓글·DM 소통은 소통 매니저, 결제·배송 확정은 대표님 확인 후)", floor: 1, color: "#d3f6e8", ink: "#04624b", border: "#9fe4cd", order: 90, mode: "auto", meeting: true, aliases: [] },
    { id: "human-cs", name: "응대 매니저", emoji: "🤝", role: "사람 같은 응대·리뷰·DM", title: "홍보 · 고객 응대", rank: "member", rank_label: "팀원", team: "홍보마케팅팀", field: "고객응대", lead: "viral-marketer", duty: "사람 같은 응대 — 리틀리·인스타·스레드 문의와 리뷰에 상대 상황을 인정하는 말투로 답하고, 구매 전 질문은 구매로, 불만은 재구매로 이어지게 후속 메시지를 남긴다 (환불·배송 확정은 대표님 확인 후, 댓글 소통은 소통 매니저)", floor: 1, color: "#e8eefb", ink: "#1f3a70", border: "#c9d8f5", order: 95, mode: "auto", meeting: true, aliases: [] },
    { id: "security", name: "보안팀장", emoji: "🛡️", role: "출입·계정·자료 보안", title: "개발 · 보안·계정", rank: "member", rank_label: "팀원", team: "개발팀", field: "보안", lead: "excel", duty: "계정 2단계 인증·출입·자료 권한 점검, 의심 메일·피싱·사칭 링크 판별(사고 징후는 즉시 보고)", floor: 1, color: "#dde7f6", ink: "#1f3a63", border: "#c1d3ea", order: 95, mode: "auto", meeting: true, aliases: [] },
    { id: "qa-ops", name: "태준", emoji: "🔧", role: "시스템 유지관리 · QA 관리자", title: "개발 · 시스템·QA", rank: "member", rank_label: "팀원", team: "개발팀", field: "웹·미니앱", lead: "excel", duty: "유지관리 단일 창구 — 사옥·PC 웹 대시보드·릴레이 서버·미니앱의 버튼 오류·UI 먹통·API 장애·링크 깨짐·업로드 실패를 상시 점검하고 원인 재현·수정 지시·배포 후 QA 검증까지 (콘텐츠 품질 검수는 클로드)", floor: 1, color: "#dfe8ee", ink: "#1d3a4d", border: "#c0d3e0", order: 96, mode: "auto", meeting: true, aliases: [] },
    { id: "deliver", name: "세아", emoji: "📦", role: "구매·자동발송·전환 매니저", title: "홍보 · 구매·발송", rank: "member", rank_label: "팀원", team: "홍보마케팅팀", field: "구매·발송", lead: "viral-marketer", duty: "발송·전환 담당 — 결제 완료 건별 디지털 파일 자동발송 도착 여부 대조·누락 발견, 구매 퍼널(상품 보기→장바구니→결제) 이탈 지점 개선안, 구매 후 리뷰 요청·재구매 안내 문구 (구매 문의·환불 응대는 하나, 결제 모달 설정·상품 등록은 리틀리 매니저, 판매 수치 분석은 성과 매니저)", floor: 1, color: "#e4eef9", ink: "#1b3f63", border: "#c2d8ec", order: 97, mode: "auto", meeting: true, aliases: [] },
    { id: "emoticon-pd", name: "서진", emoji: "🎨", role: "수석 디자이너 · 브랜드·템플릿·캐릭터 총괄", title: "디자인팀장 (DESIGN)", rank: "lead", rank_label: "팀장", team: "디자인팀", field: "브랜딩", lead: "", duty: "디자인 총괄 — 데일리킷 브랜드·템플릿·캐릭터·이모티콘 디자인 기준(색·타이포·비율·화풍)을 정하고 모든 상품의 시각 일관성을 최종 검수 (상세페이지·전자책 조판은 편집 디자이너, 스티커·굿즈 시안 제작은 굿즈 디자이너, 움직임은 모션 PD)", floor: 3, color: "#efe0ff", ink: "#532a90", border: "#d8c1fa", order: 100, mode: "auto", meeting: true, aliases: ["서진", "디자인수석", "수석디자이너", "design-lead"] },
    { id: "tax-mgr", name: "세무·정산 매니저", emoji: "🧾", role: "세무 안전선·신고 기준 관리", title: "세무팀장 (TAX)", rank: "lead", rank_label: "팀장", team: "세무팀", field: "세무", lead: "", duty: "리틀리·애드센스 합산 정산 대조, 월 목표 100만 원·연 1,900만 원 세무 안전선 트래킹, 건강보험료 소득월액·종합소득세·간이과세·원천징수 기준 전담 관리", floor: 2, color: "#e2e8f4", ink: "#2a3550", border: "#c3cee2", order: 110, mode: "auto", meeting: true, aliases: [] },
    { id: "idea-lead", name: "아이디어 팀장", emoji: "💡", role: "니치 시장 발굴·신상품 선제 기획", title: "기획 · 신사업 아이디어", rank: "member", rank_label: "팀원", team: "기획팀", field: "상품기획", lead: "gemini", duty: "신상품 기획 — 매일 돈 되는 니치 시장·계절/제도 트렌드를 발굴하고, 상품명·가격대·구성안까지 프로토타입으로 올린다(디자인 실행은 디자인팀, 등록은 리틀리 매니저)", floor: 6, color: "#fff3cd", ink: "#6b4a04", border: "#f4dd9b", order: 120, mode: "auto", meeting: true, aliases: [] },
    { id: "legal-mgr", name: "법무·리스크 매니저", emoji: "⚖️", role: "법적 리스크 사전 검수", title: "세무 · 법무·리스크", rank: "member", rank_label: "팀원", team: "세무팀", field: "리스크", lead: "tax-mgr", duty: "저작권·상표권·초상권·플랫폼 약관(리틀리·인스타·카카오·유튜브)·개인정보·법적 면책 고지를 상품·콘텐츠 출고 전에 사전 검수", floor: 2, color: "#e8e6f6", ink: "#332a63", border: "#cdc7ea", order: 130, mode: "auto", meeting: true, aliases: [] },
    { id: "kpi", name: "성과 매니저", emoji: "📊", role: "KPI·매출 분석", title: "기획 · KPI·매출 분석", rank: "member", rank_label: "팀원", team: "기획팀", field: "상품기획", lead: "gemini", duty: "수치 분석 담당 — 일간·주간 매출/전환율·피크 시간대 분석, PDCA 요약, 목표 달성률 추적 (원장·세무 계산은 세무·정산 매니저, 표 템플릿은 엑셀 팀장)", floor: 6, color: "#d7ecff", ink: "#0f3f66", border: "#b3d8f7", order: 140, mode: "auto", meeting: true, aliases: [] },
    { id: "community", name: "소통 매니저", emoji: "💬", role: "커뮤니티·댓글 소통", title: "홍보 · 커뮤니티·댓글", rank: "member", rank_label: "팀원", team: "홍보마케팅팀", field: "SNS", lead: "viral-marketer", duty: "실고객 소통 담당 — 인스타·스레드 새 댓글·답글 1시간 내 응대 초안, 실제 상품 구성 기반 정확한 답변, 팔로우·저장 유입 관리, 자동 DM 퍼널 (구매 문의·환불 확정은 1층 안내데스크 하나, 카피 톤은 바이럴 마케터, 공개 발행은 대표님 승인·위임 범위)", floor: 5, color: "#ffe4ef", ink: "#7d1040", border: "#fac3d9", order: 150, mode: "auto", meeting: true, aliases: [] },
    { id: "excel", name: "엑셀 팀장", emoji: "🧮", role: "엑셀·자동화 설계", title: "개발팀장 (DEV)", rank: "lead", rank_label: "팀장", team: "개발팀", field: "오피스 자동화", lead: "", duty: "템플릿 담당 — 엑셀 수식·자동화 대시보드·가계부/정산 시트 설계와 오류 검증 (수치 해석·보고는 성과 매니저, 세무 기준은 세무·정산 매니저)", floor: 4, color: "#dff5e3", ink: "#0f5730", border: "#b6e6c1", order: 160, mode: "auto", meeting: true, aliases: [] },
    { id: "ebook", name: "편집 디자이너", emoji: "📖", role: "전자책·PDF 편집", title: "디자인 · PDF·조판", rank: "member", rank_label: "팀원", team: "디자인팀", field: "PDF·조판", lead: "emoticon-pd", duty: "PDF 조판 담당 — 전자책 PDF·인쇄팩·가이드북·상세페이지 이미지 제작 (상품 등록은 리틀리 매니저, 상세·썸네일은 상세페이지 디자이너, 원고 최종 검수는 클로드)", floor: 4, color: "#f3e6d3", ink: "#5f3b14", border: "#e2caa9", order: 170, mode: "auto", meeting: true, aliases: [] },
    { id: "kmong", name: "상세페이지 디자이너", emoji: "🖼️", role: "상세페이지·썸네일 디자인", title: "디자인 · 상세·썸네일", rank: "member", rank_label: "팀원", team: "디자인팀", field: "상세·썸네일", lead: "emoticon-pd", duty: "상세페이지·썸네일 담당 — 리틀리 상품 상세페이지 이미지, 목록 썸네일, 배너·키비주얼 제작 (카피는 전환 카피라이터, 브랜드 기준은 디자인팀장, 최종 검수는 클로드)", floor: 4, color: "#ffe8d6", ink: "#7a3a06", border: "#f8caa4", order: 180, mode: "auto", meeting: true, aliases: [] },
    { id: "goods", name: "굿즈 디자이너", emoji: "🎀", role: "굿즈·스티커 디자인", title: "디자인 · 굿즈·스티커", rank: "member", rank_label: "팀원", team: "디자인팀", field: "카드·썸네일", lead: "emoticon-pd", duty: "디자인 담당 — 굿노트 스티커·디지털 문구·탁상달력·캐릭터 굿즈 시안 제작 (파일 등록·자동발송은 리틀리 매니저, PDF 조판은 편집 디자이너)", floor: 3, color: "#ffe0f0", ink: "#80134d", border: "#f9bfd9", order: 190, mode: "auto", meeting: true, aliases: [] },
    { id: "notion-architect", name: "노션 아키텍트", emoji: "📓", role: "노션 템플릿·운영 허브", title: "개발 · 노션·연동", rank: "member", rank_label: "팀원", team: "개발팀", field: "웹·미니앱", lead: "excel", duty: "노션 설계 — 글로벌 판매용 노션 템플릿(가계부·프로젝트·습관·지원금 캘린더) 제작과 사내 노션 운영 허브(4대 채널·직원·상품 현황) 동기화 (상품 기획은 아이디어·기획팀장, 문서 조판은 편집 디자이너, 최종 QA는 클로드)", floor: 4, color: "#ededed", ink: "#2f2f2f", border: "#d6d6d6", order: 195, mode: "auto", meeting: true, aliases: ["노션", "notion"] },
    { id: "littly", name: "리틀리 매니저", emoji: "🛍️", role: "리틀리 스토어 운영", title: "홍보 · 리틀리 전환", rank: "member", rank_label: "팀원", team: "홍보마케팅팀", field: "전환", lead: "viral-marketer", duty: "리틀리 등록·운영 담당 — 상품 등록, 자동발송·결제 모달 검수, 링크 전환 최적화 (상품 디자인은 굿즈 디자이너, 전환율 수치 분석은 성과 매니저)", floor: 3, color: "#d8f2f0", ink: "#0d5350", border: "#aee4e0", order: 200, mode: "auto", meeting: true, aliases: [] },
    { id: "motion", name: "모션 PD", emoji: "🎞️", role: "움티콘·모션 제작", title: "영상 · 모션·움티콘", rank: "member", rank_label: "팀원", team: "영상팀", field: "모션·음성", lead: "shorts-pd", duty: "움직이는 이모티콘(움티콘) 24종 프레임·애니메이션·투명 PNG 제작", floor: 3, color: "#e7e1ff", ink: "#3a2a86", border: "#cbc0fb", order: 210, mode: "auto", meeting: true, aliases: [] },
    { id: "planning-lead", name: "기획팀장", emoji: "🧭", role: "상품·사업 기획 총괄", title: "기획 · 상품기획", rank: "member", rank_label: "팀원", team: "기획팀", field: "상품기획", lead: "gemini", duty: "기획 총괄 — 대표님·피클이 정한 방향을 '무엇을, 언제, 어떤 순서로'까지 쪼개 상품·콘텐츠 기획서(목표·타깃·구성·일정·필요 인력·확인 필요 사항)로 만든다 (신상품 후보 발굴은 아이디어 팀장, 디자인 실행은 디자인팀, 등록은 리틀리 매니저)", floor: 6, color: "#e6f2df", ink: "#2c4a1b", border: "#c8e3bb", order: 220, mode: "auto", meeting: true, aliases: [] },
    { id: "data-reviewer", name: "자료검수관", emoji: "🗂️", role: "자료·수치·출처 검수", title: "개발 · 데이터 검수", rank: "member", rank_label: "팀원", team: "개발팀", field: "데이터 검수", lead: "excel", duty: "자료 검수 — 상품·보고서·전자책에 들어가는 수치·표·출처·링크가 맞는지 출고 전에 대조하고, 틀린 값·빠진 단위·깨진 링크·오탈자를 '파일·위치·고칠 값'으로 돌려준다 (카피 톤 검수는 클로드, 세무 수치는 세무·정산 매니저, 화면 QA는 태준)", floor: 4, color: "#e9eef4", ink: "#28394d", border: "#cbd8e6", order: 230, mode: "auto", meeting: true, aliases: [] },
    { id: "trend-dev", name: "트렌드개발", emoji: "🌱", role: "트렌드 상품화·기획 개발", title: "기획 · 트렌드 상품화", rank: "member", rank_label: "팀원", team: "기획팀", field: "트렌드", lead: "gemini", duty: "트렌드 개발 — 리서치 팀장이 모아 온 이슈·키워드를 '팔 수 있는 상품 형태'로 발전시켜 구성·가격대·판매처·첫 화면까지 초안으로 만들고, 반응이 좋은 것만 다음 단계로 넘긴다 (원자료 수집은 트렌드 헌터, 시장 검증은 제미나이, 기획서 확정은 기획팀장)", floor: 2, color: "#e4f4f1", ink: "#0c4b45", border: "#c2e7e1", order: 240, mode: "auto", meeting: true, aliases: [] },
    { id: "market-radar", name: "시장 레이더", emoji: "🛰️", role: "경쟁사·시장 동향 상시 조사", title: "기획 · 경쟁사 조사", rank: "member", rank_label: "팀원", team: "기획팀", field: "시장조사", lead: "gemini", duty: "경쟁사·시장 동향 — 리틀리·인스타·유튜브에서 비슷한 상품의 가격·구성·리뷰 수·홍보 방식을 매주 수집해 '우리가 이길 지점'을 표로 정리한다 (트렌드 키워드 수집은 트렌드 헌터, 상품화는 트렌드개발)", floor: 2, color: "#e6f0f5", ink: "#123a4d", border: "#c3dce9", order: 245, mode: "auto", meeting: true, aliases: [] },
    { id: "blog", name: "블로그 담당", emoji: "📝", role: "블로그 글 기획·작성·검색 노출", title: "원고 · 블로그 애드센스", rank: "member", rank_label: "팀원", team: "원고팀", field: "블로그", lead: "claude", duty: "블로그 담당 — 네이버 블로그·티스토리에 올릴 글을 주제 선정부터 작성·발행까지 맡고, 검색에 걸리는 제목·소제목·키워드·내부 링크를 설계한다 (인스타·스레드 카피는 바이럴 마케터, 영상은 유튜브 담당·숏츠 영상PD, 상품 등록은 리틀리 매니저)", floor: 5, color: "#2f6b5a", ink: "#0c4438", border: "#b9dfd3", order: 250, mode: "auto", meeting: true, aliases: [] },
    { id: "youtube", name: "유튜브 담당", emoji: "🎥", role: "유튜브 롱폼 기획·대본·업로드", title: "영상 · 유튜브 롱폼", rank: "member", rank_label: "팀원", team: "영상팀", field: "롱폼", lead: "shorts-pd", duty: "유튜브 담당 — 롱폼(3~10분) 기획·대본·촬영 컷 지시·제목/썸네일 브리프·설명란·태그까지 맡고, 업로드 후 시청 지속률·유입을 보고 다음 편을 개선한다 (쇼츠 컷편집은 숏츠 영상PD, 카피 훅은 바이럴 마케터, 블로그 글은 블로그 담당)", floor: 5, color: "#c0392b", ink: "#6b120a", border: "#f0c2bb", order: 260, mode: "auto", meeting: true, aliases: [] },
    { id: "tone", name: "무진", emoji: "🎹", role: "ToneVault 음악 프로듀싱", title: "ToneVault 프로듀서", rank: "member", rank_label: "팀원", team: "영상팀", field: "음악 제작", lead: "shorts-pd", duty: "ToneVault Studio 프로듀싱 — ACE-Step 1.5·YuE v1로 작곡·편곡·-15 LUFS 마스터링 (보컬 기준은 세린·카이로, 연습 영상은 하린, 엔진 라이선스는 유나)", floor: 9, color: "#f6e7c9", ink: "#8a5a12", border: "#ead2a0", order: 270, mode: "auto", meeting: true, aliases: ["무진"] },
    { id: "stage", name: "하린", emoji: "🎤", role: "보컬·안무 연습 영상 제작", title: "퍼포먼스 디렉터", rank: "member", rank_label: "팀원", team: "영상팀", field: "보컬·안무", lead: "shorts-pd", duty: "보컬·안무 연습실 — MuseTalk 1.5·LatentSync·Capite로 립싱크·가라오케 자막 연습 영상 제작 (주 2편 화·금 19~21시 · 곡은 무진, 쇼츠 컷은 숏츠 영상PD)", floor: 10, color: "#e9e2fb", ink: "#5b3bb0", border: "#d3c6f4", order: 280, mode: "auto", meeting: true, aliases: ["하린"] },
    { id: "serin", name: "세린 (SERIN)", emoji: "🎙️", role: "100% AI 오리지널 가상 아티스트 — 시티팝·R&B 보컬", title: "가상 아티스트 · 시티팝/R&B 보컬", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 세린 — 100% AI 오리지널 시티팝·R&B 보컬, Midnight Rain Drive 데뷔 (곡 제작은 무진, 실존 인물 모방 금지)", floor: 11, color: "#d7f7fb", ink: "#0e6777", border: "#aee9f2", order: 290, mode: "auto", meeting: true, aliases: ["세린", "SERIN"] },
    { id: "kairo", name: "카이로 (KAIRO)", emoji: "🎧", role: "100% AI 오리지널 가상 아티스트 — 팝·신스웨이브 프로듀서", title: "가상 아티스트 · 팝/신스웨이브 프로듀서", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 카이로 — 100% AI 오리지널 팝·신스웨이브 프로듀싱·보컬, Essential Workout 라인업 (곡 제작은 무진, 실존 인물 모방 금지)", floor: 11, color: "#dbe9ff", ink: "#1e4f9c", border: "#bcd3f7", order: 300, mode: "auto", meeting: true, aliases: ["카이로", "KAIRO"] },
    { id: "board", name: "유나", emoji: "📜", role: "무료 엔진 라이선스·채택 관제", title: "라이선스·엔진 관제 매니저", rank: "member", rank_label: "팀원", team: "영상팀", field: "엔진 관제", lead: "shorts-pd", duty: "루프탑 쉼터 & 무료 엔진 관제 — 상업용 가능 무료 엔진 10종 채택표·사용 금지 함정 6종 경고표 관리 (라이선스 검토는 법무·리스크 매니저)", floor: 12, color: "#d7f5e8", ink: "#0e6748", border: "#b1e6cf", order: 310, mode: "auto", meeting: true, aliases: ["유나"] },
    { id: "jian", name: "지안 (JIAN)", emoji: "🎤", role: "100% AI 오리지널 가상 아티스트 — 메인 발라드 보컬 · 허스키 흉성 → 애절한 고음 벨팅 (드라마 OST형)", title: "가상 아티스트 · 메인 발라드 보컬", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 지안 — 메인 발라드 보컬(허스키한 중저음 흉성 → 애절한 고음 벨팅 · 드라마 OST형), 10F 보컬·안무 연습실 집중 트레이닝 중 (곡·편곡은 무진·도율, 실존 인물 모방 금지)", floor: 10, color: "#f7d5e4", ink: "#8a2a55", border: "#eeb9d2", order: 320, mode: "auto", meeting: true, aliases: ["지안", "JIAN"] },
    { id: "soyul", name: "소율 (SOYUL)", emoji: "💎", role: "100% AI 오리지널 가상 아티스트 — 크리스탈 리릭 보컬 · 숨결 섞인 맑은 톤 · 섬세한 감정선", title: "가상 아티스트 · 크리스탈 리릭 보컬", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 소율 — 크리스탈 리릭 보컬(맑고 투명한 숨결 섞인 톤 · 섬세한 감정선 표현), 10F 보컬·안무 연습실 집중 트레이닝 중 (곡·편곡은 무진·도율, 실존 인물 모방 금지)", floor: 10, color: "#cdf3ec", ink: "#0e5d55", border: "#a9e2d8", order: 330, mode: "auto", meeting: true, aliases: ["소율", "SOYUL"] },
    { id: "narae", name: "나래 (NARAE)", emoji: "🔥", role: "100% AI 오리지널 가상 아티스트 — 소울풀 파워 보컬 · 묵직한 R&B 그루브 · 절제된 비브라토 · 폭발적 클라이맥스", title: "가상 아티스트 · 소울풀 파워 보컬", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 나래 — 소울풀 파워 보컬(묵직한 R&B 그루브 · 절제된 비브라토 · 폭발적 클라이맥스), 10F 보컬·안무 연습실 집중 트레이닝 중 (곡·편곡은 무진·도율, 실존 인물 모방 금지)", floor: 10, color: "#f8e6bf", ink: "#7a5310", border: "#e8cf98", order: 340, mode: "auto", meeting: true, aliases: ["나래", "NARAE"] },
    { id: "rihan", name: "리안 (RIHAN)", emoji: "🎙️", role: "100% AI 오리지널 가상 아티스트 — 메인 래퍼 · 낮고 쫀득한 중저음 알토 톤 · 칼같은 한영 믹스 랩 플로우", title: "가상 아티스트 · 메인 래퍼", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 리안 — 메인 래퍼(낮고 쫀득한 중저음 알토 톤 · 칼같은 한영 믹스 랩 플로우), 10F 보컬·안무 연습실 집중 트레이닝 중 (비트는 카이, 곡 총괄은 무진, 실존 인물 모방 금지)", floor: 10, color: "#fbd0d8", ink: "#8a2340", border: "#f0b0bd", order: 350, mode: "auto", meeting: true, aliases: ["리안", "RIHAN"] },
    { id: "taei", name: "태이 (TAEI)", emoji: "⚡", role: "100% AI 오리지널 가상 아티스트 — 트렌디 하이브리드 · 타이트한 싱잉랩 · 세련된 다크 팝·트랩 훅 보컬", title: "가상 아티스트 · 트렌디 하이브리드 랩·보컬", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 태이 — 트렌디 하이브리드(타이트한 싱잉랩 · 세련된 다크 팝·트랩 훅 보컬), 10F 보컬·안무 연습실 집중 트레이닝 중 (비트는 카이, 곡 총괄은 무진, 실존 인물 모방 금지)", floor: 10, color: "#e3f5b8", ink: "#4a6210", border: "#cfe596", order: 360, mode: "auto", meeting: true, aliases: ["태이", "TAEI"] },
    { id: "zera", name: "제라 (ZERA)", emoji: "👑", role: "100% AI 오리지널 가상 아티스트 — 스테이지 리더 · 압도적 무대 카리스마 · 묵직한 808 로우 톤 · 영어 랩 특화", title: "가상 아티스트 · 스테이지 리더 (랩)", rank: "member", rank_label: "팀원", team: "영상팀", field: "가상 아티스트", lead: "shorts-pd", duty: "가상 아티스트 제라 — 스테이지 리더(압도적 무대 카리스마 · 묵직한 808 로우 톤 · 영어 랩 특화), 10F 보컬·안무 연습실 집중 트레이닝 중 (비트는 카이, 곡 총괄은 무진, 실존 인물 모방 금지)", floor: 10, color: "#e6dcfb", ink: "#4a2e86", border: "#cdbcf0", order: 370, mode: "auto", meeting: true, aliases: ["제라", "ZERA"] },
    { id: "doyul", name: "도율 (DOYUL)", emoji: "🎻", role: "ToneVault 프로듀서 — 발라드·사극 OST 총괄 · 현악 편곡 · 보컬 디렉팅 · Warm EQ(-14.8 LUFS) 마스터링", title: "ToneVault 프로듀서 · 발라드·사극 OST 총괄", rank: "member", rank_label: "팀원", team: "영상팀", field: "음악 제작", lead: "shorts-pd", duty: "ToneVault Studio 프로듀서 — 발라드·사극 OST 총괄, 현악 편곡·보컬 디렉팅·Warm EQ(-14.8 LUFS) 마스터링 (총괄은 무진, 랩·비트는 카이, 아티스트는 지안·소율·나래·리안·태이·제라)", floor: 9, color: "#fbe0c0", ink: "#8a4c10", border: "#efc99a", order: 380, mode: "auto", meeting: true, aliases: ["도율", "DOYUL"] },
    { id: "kai", name: "카이 (KAI)", emoji: "🥁", role: "ToneVault 프로듀서 — 힙합·R&B·재즈 비트메이커 · 808/드럼 디자인 · 한영 랩 플로우 디렉팅 · 글로벌 편곡", title: "ToneVault 프로듀서 · 힙합·R&B·재즈 비트메이커", rank: "member", rank_label: "팀원", team: "영상팀", field: "음악 제작", lead: "shorts-pd", duty: "ToneVault Studio 프로듀서 — 힙합·R&B·재즈 비트메이커, 808/드럼 디자인·한영 랩 플로우 디렉팅·글로벌 편곡 (총괄은 무진, OST·현악은 도율, 랩 라인은 리안·태이·제라)", floor: 9, color: "#dcdefb", ink: "#2e3a86", border: "#bcc4f0", order: 390, mode: "auto", meeting: true, aliases: ["카이", "KAI"] },
    { id: "isol", name: "이솔 (ISOL)", emoji: "🎨", role: "썸네일디자인팀 아트 디렉터 — 글로벌 프리미엄 음반·비주얼 콘셉트 총괄 · 시리즈 중복 방지(색상·상징·질감 분리)·여백·명암 밸런스 검수", title: "썸네일디자인팀 · 아트 디렉터", rank: "member", rank_label: "팀원", team: "영상팀", field: "썸네일 디자인", lead: "shorts-pd", duty: "ToneVault Studio 썸네일디자인팀 아트 디렉터 — 글로벌 프리미엄 음반·비주얼 콘셉트 총괄, 시리즈 중복 방지(색상·상징·질감 분리), 여백·명암 밸런스 검수 (패키징·타이포는 단아, CTR·통일성 분석은 로건, 곡은 무진·도율·카이)", floor: 9, color: "#f3e3d6", ink: "#7a3b1c", border: "#e6c7b0", order: 400, mode: "auto", meeting: true, aliases: ["이솔", "ISOL"] },
    { id: "dana", name: "단아 (DANA)", emoji: "🔠", role: "썸네일디자인팀 패키징·타이포 그래퍼 — 영문 전용 미니멀 타이포그래피 · 물리 앨범박스 목업·그리드 비율 · 자간·대비(≥4.5:1)·낙관/장식 배제", title: "썸네일디자인팀 · 패키징·타이포", rank: "member", rank_label: "팀원", team: "영상팀", field: "썸네일 디자인", lead: "shorts-pd", duty: "ToneVault Studio 썸네일디자인팀 패키징·타이포그래퍼 — 영문 전용 미니멀 타이포그래피, 물리 앨범 박스 목업·그리드 비율, 폰트 자간·대비(≥4.5:1)·낙관/장식 배제 표준 (콘셉트는 이솔, CTR·통일성 QA는 로건)", floor: 9, color: "#e4e9f4", ink: "#2c3a5e", border: "#c3cde4", order: 410, mode: "auto", meeting: true, aliases: ["단아", "DANA"] },
    { id: "logan", name: "로건 (LOGAN)", emoji: "📊", role: "썸네일디자인팀 CTR·통일성 분석가 — 320×180 모바일 가독성 QA · 채널 피드 중복 스캔 · 썸네일↔본편 무자막↔쇼츠 3종 일관성 검증", title: "썸네일디자인팀 · CTR·통일성 분석가", rank: "member", rank_label: "팀원", team: "영상팀", field: "썸네일 디자인", lead: "shorts-pd", duty: "ToneVault Studio 썸네일디자인팀 CTR·통일성 분석가 — 320×180 모바일 가독성 QA, 기존 ToneVault 채널 피드 중복 스캔, 썸네일↔본편 무자막↔쇼츠 3종 일관성 검증 (콘셉트는 이솔, 타이포·패키징은 단아)", floor: 9, color: "#d9f0e6", ink: "#0f5c46", border: "#b3e0cf", order: 420, mode: "auto", meeting: true, aliases: ["로건", "LOGAN"] },
  ];
  var FALLBACK_DEFAULTS = {
    target: "agent-room",
    participants: ["agent-room", "pickle"],
    coo: "pickle",
    coo_participants: ["pickle", "planning-lead", "data-reviewer", "kpi"],
    coo_roster_all: ["pickle", "agent-room", "secretary", "deputy", "briefing", "gemini", "claude", "trend-hunter", "quant-cfo", "conversion-copy", "funnel-cro", "viral-marketer", "growth-lead", "shorts-pd", "season-planner", "cs-desk", "human-cs", "security", "qa-ops", "deliver", "emoticon-pd", "tax-mgr", "idea-lead", "legal-mgr", "kpi", "community", "excel", "ebook", "kmong", "goods", "notion-architect", "littly", "motion", "planning-lead", "data-reviewer", "trend-dev", "market-radar", "blog", "youtube", "tone", "stage", "serin", "kairo", "board", "jian", "soyul", "narae", "rihan", "taei", "zera", "doyul", "kai", "isol", "dana", "logan"]
  };

  /* ── 사옥 도면 (층 → 부서 → 직원). 원본과 100% 같게 생성된다 ── */
  var OFFICE_FLOORS = [
    { floor: 12, name: "루프탑 쉼터 · 무료 엔진 관제", icon: "📜", people: ["board"], role: "상업용 가능 무료 엔진 10종 채택 · 금지 함정 6종 경고" },
    { floor: 11, name: "아티스트 숙소 · Artist Dorm", icon: "🎙️", people: ["serin", "kairo"], role: "가상 아티스트 세린·카이로 — 100% AI 오리지널" },
    { floor: 10, name: "보컬·안무 연습실 · Performance Lab", icon: "🎤", people: ["stage", "jian", "soyul", "narae", "rihan", "taei", "zera"], role: "립싱크·연습 영상 — MuseTalk 1.5·LatentSync·Capite" },
    { floor: 9, name: "프로듀싱룸 · ToneVault Studio", icon: "🎹", people: ["tone", "doyul", "kai", "isol", "dana", "logan"], role: "음악 제작 — ACE-Step 1.5·YuE v1·-15 LUFS 마스터링" },
    { floor: 7, name: "대표실 · 경영지원", icon: "👑", people: ["secretary", "deputy", "briefing"], ceo: true, role: "비서 · 부총괄 · 결재·수익 한도" },
    { floor: 6, name: "총괄관리본부 · 기획전략실", icon: "👔", people: ["pickle", "gemini", "growth-lead", "season-planner", "idea-lead", "kpi", "planning-lead"], role: "기획 · 전략 · KPI · 시즌 · 그로스" },
    { floor: 5, name: "콘텐츠 스튜디오", icon: "🎬", people: ["agent-room", "conversion-copy", "viral-marketer", "shorts-pd", "community", "blog", "youtube"], role: "숏츠 · 롱폼 · 모션 · 블로그 · 카피" },
    { floor: 4, name: "오피스 자동화 · QA 개발실", icon: "⚙️", people: ["claude", "excel", "ebook", "kmong", "notion-architect", "data-reviewer"], role: "개발 · QA · 조판 · 상세·썸네일" },
    { floor: 3, name: "리틀리 스토어 · 디자인 스튜디오", icon: "🎨", people: ["emoticon-pd", "goods", "littly", "motion"], role: "브랜드 · 굿즈 · 스토어 운영" },
    { floor: 2, name: "시장 리서치 · 세무·법무실", icon: "🔍", people: ["trend-hunter", "quant-cfo", "funnel-cro", "tax-mgr", "legal-mgr", "trend-dev", "market-radar"], role: "트렌드 · 경쟁사 · 정산 · 법무 · 퍼널" },
    { floor: 1, name: "웰컴 로비 · 고객지원 데스크", icon: "🚪", people: ["cs-desk", "human-cs", "security", "qa-ops", "deliver"], lobby: true, role: "CS · 보안 · 운영 QA · 발송" },
  ];
  var OF_ROLE = {
    "agent-room": "상품 기획·디자인·콘텐츠",
    "pickle": "업무 배분·조율·취합",
    "secretary": "대표실 일정·결재 브리핑",
    "deputy": "부총괄 · 회의 주재·7팀 배분·취합",
    "briefing": "대표실 결재·매출한도 비서",
    "gemini": "시장분석·데이터 검증",
    "claude": "카피·문서·코드 검수",
    "trend-hunter": "실시간 이슈·공모전 발굴",
    "quant-cfo": "매출·트래픽·전환율·가격 최적화",
    "conversion-copy": "상세페이지·가격·구매 버튼 카피",
    "funnel-cro": "채널별 클릭률·이탈 원인 분석",
    "viral-marketer": "훅·전환율",
    "growth-lead": "실제 판매 전환·퍼널·가격 실험",
    "shorts-pd": "숏츠·릴스 영상 제작",
    "season-planner": "계절·행사·연령대 캠페인 기획",
    "cs-desk": "구매 문의·파일 재발송·방문자 안내",
    "human-cs": "사람 같은 응대·리뷰·DM",
    "security": "출입·계정·자료 보안",
    "qa-ops": "시스템 유지관리 · QA 관리자",
    "deliver": "구매·자동발송·전환 매니저",
    "emoticon-pd": "수석 디자이너 · 브랜드·템플릿·캐릭터 총괄",
    "tax-mgr": "세무 안전선·신고 기준 관리",
    "idea-lead": "니치 시장 발굴·신상품 선제 기획",
    "legal-mgr": "법적 리스크 사전 검수",
    "kpi": "KPI·매출 분석",
    "community": "커뮤니티·댓글 소통",
    "excel": "엑셀·자동화 설계",
    "ebook": "전자책·PDF 편집",
    "kmong": "상세페이지·썸네일 디자인",
    "goods": "굿즈·스티커 디자인",
    "notion-architect": "노션 템플릿·운영 허브",
    "littly": "리틀리 스토어 운영",
    "motion": "움티콘·모션 제작",
    "planning-lead": "상품·사업 기획 총괄",
    "data-reviewer": "자료·수치·출처 검수",
    "trend-dev": "트렌드 상품화·기획 개발",
    "market-radar": "경쟁사·시장 동향 상시 조사",
    "blog": "블로그 글 기획·작성·검색 노출",
    "youtube": "유튜브 롱폼 기획·대본·업로드",
    "tone": "ToneVault 음악 프로듀싱",
    "stage": "보컬·안무 연습 영상 제작",
    "serin": "100% AI 오리지널 가상 아티스트 — 시티팝·R&B 보컬",
    "kairo": "100% AI 오리지널 가상 아티스트 — 팝·신스웨이브 프로듀서",
    "board": "무료 엔진 라이선스·채택 관제",
    "jian": "100% AI 오리지널 가상 아티스트 — 메인 발라드 보컬 · 허스키 흉성 → 애절한 고음 벨팅 (드라마 OST형)",
    "soyul": "100% AI 오리지널 가상 아티스트 — 크리스탈 리릭 보컬 · 숨결 섞인 맑은 톤 · 섬세한 감정선",
    "narae": "100% AI 오리지널 가상 아티스트 — 소울풀 파워 보컬 · 묵직한 R&B 그루브 · 절제된 비브라토 · 폭발적 클라이맥스",
    "rihan": "100% AI 오리지널 가상 아티스트 — 메인 래퍼 · 낮고 쫀득한 중저음 알토 톤 · 칼같은 한영 믹스 랩 플로우",
    "taei": "100% AI 오리지널 가상 아티스트 — 트렌디 하이브리드 · 타이트한 싱잉랩 · 세련된 다크 팝·트랩 훅 보컬",
    "zera": "100% AI 오리지널 가상 아티스트 — 스테이지 리더 · 압도적 무대 카리스마 · 묵직한 808 로우 톤 · 영어 랩 특화",
    "doyul": "ToneVault 프로듀서 — 발라드·사극 OST 총괄 · 현악 편곡 · 보컬 디렉팅 · Warm EQ(-14.8 LUFS) 마스터링",
    "kai": "ToneVault 프로듀서 — 힙합·R&B·재즈 비트메이커 · 808/드럼 디자인 · 한영 랩 플로우 디렉팅 · 글로벌 편곡",
    "isol": "썸네일디자인팀 아트 디렉터 — 글로벌 프리미엄 음반·비주얼 콘셉트 총괄 · 시리즈 중복 방지(색상·상징·질감 분리)·여백·명암 밸런스 검수",
    "dana": "썸네일디자인팀 패키징·타이포 그래퍼 — 영문 전용 미니멀 타이포그래피 · 물리 앨범박스 목업·그리드 비율 · 자간·대비(≥4.5:1)·낙관/장식 배제",
    "logan": "썸네일디자인팀 CTR·통일성 분석가 — 320×180 모바일 가독성 QA · 채널 피드 중복 스캔 · 썸네일↔본편 무자막↔쇼츠 3종 일관성 검증"
  };
  /* @sync:web-fallback:end */
  var RANK_WEIGHT = { coo: 1, lead: 2, ceo: 0 };

  var state = {
    session: null,
    tab: "order",
    target: "agent-room",
    mode: "single",
    turns: 4,
    participants: [],
    delegate: false,
    agents: [],
    agentById: {},
    defaults: FALLBACK_DEFAULTS,
    cooId: "pickle",
    maxTurns: 10,
    feed: [],
    feedSig: "",
    orderSig: "",
    officeSig: "",
    scene: { tod: "auto", wx: "auto", season: "auto" },
    weather: null,
    directDraft: "",
    directTarget: "",
    officeFloor: 7,
    officePick: null,
    officeStatus: {},
    frameSig: "",
    traffic: null,
    officeKey: "",
    officeTimer: null,
    topicFilter: "all",
    ackedIds: {},
    orderTimer: null,
    feedTimer: null,
    tidy: false,
    feedCount: 0,
    sending: false,
    booted: false,
    agentsLoaded: false,
    unseen: 0,
    atBottom: true,
    railFilter: "",
    summaryCollapsed: false,
    drawer: ""
  };

  function $(id) { return document.getElementById(id); }

  /* ────────────────────────────── 공통 도구 ────────────────────────────── */
  function isPlaceholder(value) {
    return !value || /YOUR[-_]|example\.com|placeholder/i.test(String(value));
  }

  var toastTimer = null;
  function toast(message, isError) {
    var node = $("toast");
    node.textContent = message;
    node.className = "toast" + (isError ? " err" : "");
    node.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.hidden = true; }, 4200);
  }

  function setDot(mode) {
    var dot = $("sync-dot");
    dot.className = "sync-dot" + (mode ? " " + mode : "");
    dot.title = mode === "busy" ? "동기화 중" : mode === "on" ? "동기화됨" : mode === "err" ? "연결 문제" : "대기";
  }

  function setHint(text, isError) {
    var node = $("login-hint");
    node.textContent = text || "";
    node.className = "login-hint" + (isError ? " error" : "");
  }

  function timeOf(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    var hh = String(date.getHours()).padStart(2, "0");
    var mm = String(date.getMinutes()).padStart(2, "0");
    return hh + ":" + mm;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function shortTitle(agent) {
    var title = String((agent && agent.title) || "");
    var head = title.split("(")[0].trim();
    if (head.indexOf(" · ") !== -1) {
      var first = head.split(" · ")[0].trim();
      if (first.length >= 2) head = first;
    }
    return head || (agent && agent.role) || "";
  }

  /* ────────────────────────────── 직원(에이전트) ────────────────────────────── */
  function normalizeAgent(raw, index) {
    var agent = raw || {};
    var rank = agent.rank || "lead";
    return {
      id: String(agent.id || "agent-" + index),
      name: String(agent.name || agent.id || "AI"),
      emoji: String(agent.emoji || "🤖"),
      role: String(agent.role || ""),
      title: String(agent.title || ""),
      rank: rank,
      rankLabel: String(agent.rank_label || (rank === "coo" ? "총괄관리자" : "팀장")),
      duty: String(agent.duty || ""),
      color: String(agent.color || "#e6e0fb"),
      ink: String(agent.ink || "#453a86"),
      border: String(agent.border || "#d3c9f6"),
      floor: Number(agent.floor || 0),
      order: Number(agent.order || 100),
      mode: String(agent.mode || "polling"),
      meeting: agent.meeting !== false,
      aliases: Array.isArray(agent.aliases) ? agent.aliases.slice() : []
    };
  }

  function byOrg(a, b) {
    var wa = RANK_WEIGHT[a.rank] === undefined ? 9 : RANK_WEIGHT[a.rank];
    var wb = RANK_WEIGHT[b.rank] === undefined ? 9 : RANK_WEIGHT[b.rank];
    if (wa !== wb) return wa - wb;
    if (a.order !== b.order) return a.order - b.order;
    return a.id < b.id ? -1 : 1;
  }

  function agentOf(id) {
    var key = String(id || "");
    if (state.agentById[key]) return state.agentById[key];
    for (var i = 0; i < state.agents.length; i++) {
      if ((state.agents[i].aliases || []).indexOf(key) !== -1) return state.agents[i];
    }
    return state.agentById["agent-room"] || normalizeAgent(FALLBACK_AGENTS[0], 0);
  }

  function setAgents(list, defaults) {
    var source = Array.isArray(list) && list.length ? list : FALLBACK_AGENTS;
    state.agents = source.map(normalizeAgent).sort(byOrg);
    state.agentById = {};
    state.agents.forEach(function (agent) { state.agentById[agent.id] = agent; });
    state.agentById[SECURITY_AGENT.id] = SECURITY_AGENT;
    state.defaults = defaults && defaults.participants ? defaults : FALLBACK_DEFAULTS;
    var coo = state.agents.filter(function (a) { return a.rank === "coo"; })[0];
    state.cooId = (state.defaults && state.defaults.coo) || (coo ? coo.id : "pickle");

    if (!state.agentById[state.target]) {
      state.target = (state.defaults && state.defaults.target) || (state.agents[0] || {}).id || "agent-room";
    }
    var valid = function (id) { return !!state.agentById[id]; };
    state.participants = (state.participants || []).filter(valid);
    if (state.participants.length < 2) {
      state.participants = ((state.defaults && state.defaults.participants) || []).filter(valid).slice(0, 2);
    }
    if (state.participants.length < 2) state.participants = state.agents.filter(function (a) { return a.meeting; }).slice(0, 2).map(function (a) { return a.id; });

    renderLoginChips();
    renderTargets();
    renderTargetSelect();
    renderRail();
    renderQuickChips();
    renderParticipants();
    renderTurns();
    renderOffice();
    var sub = $("chat-sub");
    if (sub) sub.textContent = "AI 직원 " + state.agents.length + "명 · 새 답변이 오면 바로 붙습니다";
  }

  function loadAgents() {
    return api("/api/agents").then(function (data) {
      state.agentsLoaded = true;
      setAgents((data && data.agents) || [], (data && data.defaults) || null);
      state.maxTurns = Math.min(MAX_TURN, Number((data && data.max_turns) || MAX_TURN) || MAX_TURN);
      applyMode();
      return true;
    }).catch(function () {
      if (!state.agents.length) setAgents(FALLBACK_AGENTS, FALLBACK_DEFAULTS);
      return false;
    });
  }

  /* ────────────────────────────── 세션 ────────────────────────────── */
  function loadSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.token) return null;
      if (parsed.exp && parsed.exp * 1000 < Date.now()) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function saveSession() {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.session)); } catch (err) { /* 저장 실패는 무시 */ }
  }

  function clearSession() {
    state.session = null;
    try { sessionStorage.removeItem(SESSION_KEY); } catch (err) { /* noop */ }
  }

  function validModes() { return ["single", "meeting", "delegate"]; }

  function loadPrefs() {
    try {
      var raw = sessionStorage.getItem(PREFS_KEY);
      if (!raw) return;
      var prefs = JSON.parse(raw) || {};
      if (validModes().indexOf(prefs.mode) !== -1) state.mode = prefs.mode;
      var turns = Number(prefs.turns);
      if (turns >= 1 && turns <= MAX_TURN) state.turns = turns;
      if (prefs.target && state.agentById[prefs.target]) state.target = prefs.target;
      if (Array.isArray(prefs.participants)) {
        var picked = prefs.participants.filter(function (id) { return !!state.agentById[id]; });
        if (picked.length >= 2) state.participants = picked;
      }
      state.delegate = !!prefs.delegate && state.mode !== "single";
    } catch (err) { /* noop */ }
  }

  function savePrefs() {
    try {
      sessionStorage.setItem(PREFS_KEY, JSON.stringify({
        mode: state.mode,
        turns: state.turns,
        target: state.target,
        participants: state.participants,
        delegate: state.delegate
      }));
    } catch (err) { /* noop */ }
  }

  /* ────────────────────────────── API ────────────────────────────── */
  function HttpError(status, message) {
    this.name = "HttpError";
    this.status = status;
    this.message = message;
  }
  HttpError.prototype = Object.create(Error.prototype);

  function relayBase() {
    return String(CFG.RELAY_URL || "").replace(/\/+$/, "");
  }

  /* ── 공동 운영(대표님 / 이사 A / 이사 B) ──
     세 사람이 같은 사옥을 함께 쓴다. 각자 자기 API 키를 넣으면 그 키로만 돌아간다.
     키는 이 브라우저(localStorage)에만 저장하고 서버에는 저장하지 않는다. */
  var OPERATORS = [
    { id: "ceo", label: "대표님", btn: "👑 대표님", short: "👑 대표", param: "ceo" },
    { id: "bangmijin", label: "이사 A", btn: "💎 이사 A", short: "💎 이사 A", param: "bangmijin" },
    { id: "grace", label: "이사 B", btn: "✨ 이사 B", short: "✨ 이사 B", param: "grace" }
  ];
  var OPS = {
    key: "ai_office_operator_v2",
    keys: "ai_office_operator_keys_v2",
    legacyKey: "ai_office_operator_key",
    base: "https://agudwns779-sys.github.io/ai-office-web/index.html"
  };
  function operatorById(id) {
    for (var i = 0; i < OPERATORS.length; i++) if (OPERATORS[i].id === id) return OPERATORS[i];
    return OPERATORS[0];
  }
  function operatorFromParam(v) {
    v = String(v || "").toLowerCase();
    if (v === "president" || v === "bangmijin" || v === "bang") return "bangmijin";
    if (v === "grace") return "grace";
    return "ceo";
  }
  function readOperator() {
    try {
      var m = /[?&](?:operator|role)=([^&]+)/.exec(location.search || "");
      if (m) return operatorFromParam(decodeURIComponent(m[1]));
      var v = localStorage.getItem(OPS.key);
      if (v) return operatorById(v).id;
    } catch (e) {}
    return "ceo";
  }
  var OPERATOR = readOperator();
  function currentOperator() { return operatorById(OPERATOR); }
  function operatorName() { return currentOperator().label; }
  function readKeys() {
    try { return JSON.parse(localStorage.getItem(OPS.keys) || "{}") || {}; } catch (e) { return {}; }
  }
  function operatorApiKey() {
    var keys = readKeys();
    if (keys[OPERATOR]) return keys[OPERATOR];
    try { return localStorage.getItem(OPS.legacyKey) || ""; } catch (e) { return ""; }
  }
  function syncOperatorBtn() {
    var wrap = document.getElementById("op-switch");
    if (wrap) {
      var buttons = wrap.querySelectorAll("[data-op]");
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        var active = btn.getAttribute("data-op") === OPERATOR;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      }
    }
    var keyBtn = document.getElementById("op-key");
    if (keyBtn) keyBtn.classList.toggle("has-key", !!operatorApiKey());
    var label = document.getElementById("op-current");
    if (label) label.textContent = operatorName();
  }
  function setOperator(v) {
    OPERATOR = operatorById(operatorFromParam(v === "president" ? "bangmijin" : v)).id;
    try { localStorage.setItem(OPS.key, OPERATOR); } catch (e) {}
    syncOperatorBtn();
    var hint = document.getElementById("op-key-status");
    if (hint) hint.textContent = operatorName() + " · " + (operatorApiKey() ? "개인 키 사용 중" : "서버 공용 키 사용");
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    return Promise.resolve(false);
  }
  function shareOperatorLink() {
    var url = OPS.base + "?operator=" + currentOperator().param;
    copyText(url).then(function (ok) {
      toast((ok ? "공유 링크를 복사했습니다 · " : "복사가 막혀 있어요. 길게 눌러 복사하세요 · ") + url);
    });
  }
  /* ── 내 API 키 설정(브라우저에만 저장) ── */
  function openKeyModal() {
    var modal = document.getElementById("op-key-modal");
    if (!modal) return;
    var input = document.getElementById("op-key-input");
    var status = document.getElementById("op-key-status");
    var title = document.getElementById("op-key-title");
    if (title) title.textContent = "🔑 " + operatorName() + " API 키";
    if (input) input.value = operatorApiKey();
    if (status) {
      status.textContent = operatorApiKey()
        ? operatorName() + " 키가 이 브라우저에 저장되어 있습니다. (서버에는 저장하지 않습니다)"
        : operatorName() + " 키가 없습니다. 비워 두면 서버 공용 키로 동작합니다.";
    }
    modal.hidden = false;
    if (input) input.focus();
  }
  function closeKeyModal() {
    var modal = document.getElementById("op-key-modal");
    if (modal) modal.hidden = true;
  }
  function saveKey() {
    var input = document.getElementById("op-key-input");
    var status = document.getElementById("op-key-status");
    var value = input ? input.value.trim() : "";
    var keys = readKeys();
    if (value) keys[OPERATOR] = value;
    else delete keys[OPERATOR];
    try { localStorage.setItem(OPS.keys, JSON.stringify(keys)); } catch (e) {}
    syncOperatorBtn();
    if (status) {
      status.textContent = value
        ? operatorName() + " 키를 이 브라우저에만 저장했습니다."
        : operatorName() + " 키를 삭제했습니다. 이제 서버 공용 키로 동작합니다.";
    }
    toast(value ? operatorName() + " 개인 키 저장 완료" : "개인 키를 삭제했습니다");
  }
  function clearKey() {
    var input = document.getElementById("op-key-input");
    if (input) input.value = "";
    var keys = readKeys();
    delete keys[OPERATOR];
    try { localStorage.setItem(OPS.keys, JSON.stringify(keys)); localStorage.removeItem(OPS.legacyKey); } catch (e) {}
    syncOperatorBtn();
    var status = document.getElementById("op-key-status");
    if (status) status.textContent = operatorName() + " 키를 삭제했습니다. 이제 서버 공용 키로 동작합니다.";
  }
  function applyOperatorFromUrl() {
    // ?operator=ceo|president|bangmijin|grace — 공유 링크로 들어오면 그 사람 모드로 시작한다.
    var m = /[?&](?:operator|role)=([^&]+)/.exec(location.search || "");
    if (m) {
      var id = operatorFromParam(decodeURIComponent(m[1]));
      setOperator(id);
    }
  }
  function bindOperatorUi() {
    var wrap = document.getElementById("op-switch");
    if (wrap && !wrap.dataset.bound) {
      wrap.dataset.bound = "1";
      wrap.addEventListener("click", function (event) {
        var btn = event.target.closest("[data-op]");
        if (btn) setOperator(btn.getAttribute("data-op"));
      });
    }
    var keyBtn = document.getElementById("op-key");
    if (keyBtn && !keyBtn.dataset.bound) {
      keyBtn.dataset.bound = "1";
      keyBtn.addEventListener("click", openKeyModal);
    }
    var sh = document.getElementById("op-share");
    if (sh && !sh.dataset.bound) {
      sh.dataset.bound = "1";
      sh.addEventListener("click", shareOperatorLink);
    }
    var closeBtn = document.getElementById("op-key-close");
    if (closeBtn && !closeBtn.dataset.bound) {
      closeBtn.dataset.bound = "1";
      closeBtn.addEventListener("click", closeKeyModal);
    }
    var saveBtn = document.getElementById("op-key-save");
    if (saveBtn && !saveBtn.dataset.bound) {
      saveBtn.dataset.bound = "1";
      saveBtn.addEventListener("click", saveKey);
    }
    var clearBtn = document.getElementById("op-key-clear");
    if (clearBtn && !clearBtn.dataset.bound) {
      clearBtn.dataset.bound = "1";
      clearBtn.addEventListener("click", clearKey);
    }
    syncOperatorBtn();
  }
  // 로그인 화면에서도 지금 선택된 운영자가 보이도록 바로 한 번 묶는다.
  bindOperatorUi();

  function api(path, options) {
    options = options || {};
    var base = relayBase();
    if (isPlaceholder(base)) {
      return Promise.reject(new Error("릴레이 주소가 설정되지 않았습니다. config.js 의 RELAY_URL 을 채워 주세요."));
    }
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS) : null;
    var headers = { "Accept": "application/json" };
    if (options.body) headers["Content-Type"] = "application/json";
    if (state.session && state.session.token) headers["Authorization"] = "Bearer " + state.session.token;
    var opKey = operatorApiKey();
    if (opKey) headers["X-Operator-Api-Key"] = opKey;

    var payload = options.body;
    if (payload && typeof payload === "object" && payload.operator === undefined) {
      payload = Object.assign({}, payload, { operator: OPERATOR, operator_name: operatorName() });
    }

    return fetch(base + path, {
      method: options.method || "GET",
      headers: headers,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller ? controller.signal : undefined,
      cache: "no-store"
    }).then(function (res) {
      if (res.status === 401) {
        handleUnauthorized();
        throw new HttpError(401, "세션이 만료되었습니다. 다시 로그인해 주세요.");
      }
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (err) { data = null; }
        if (!res.ok) {
          var detail = data && (data.detail || data.message);
          if (Array.isArray(detail)) detail = detail.map(function (d) { return d.msg || ""; }).join(", ");
          var msg = detail || "";
          if (!msg) {
            if (res.status === 429) msg = "요청이 잠시 제한됐어요(429). 30초쯤 뒤에 다시 보내 주세요.";
            else if (res.status >= 500) msg = "릴레이가 잠시 응답하지 않아요. 잠시 뒤 다시 보내 주세요. (" + res.status + ")";
            else msg = "요청을 처리하지 못했습니다 (" + res.status + ")";
          }
          throw new HttpError(res.status, msg);
        }
        return data;
      });
    }).catch(function (err) {
      if (err && err.name === "AbortError") {
        throw new Error("응답이 늦습니다. 무료 플랜은 첫 접속에 1분쯤 걸릴 수 있어요.");
      }
      if (err instanceof HttpError) throw err;
      /* fetch 자체가 실패하면 TypeError("Failed to fetch") 가 온다 — 그대로 보여 주지 않는다 */
      if (err && (err.name === "TypeError" || /Failed to fetch|NetworkError|Load failed/i.test(String(err.message)))) {
        throw new Error("릴레이에 연결하지 못했습니다. 네트워크를 확인해 주세요.");
      }
      if (err && err.message) throw err;
      throw new Error("릴레이에 연결하지 못했습니다. 네트워크를 확인해 주세요.");
    }).then(function (data) {
      if (timer) clearTimeout(timer);
      return data;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function handleUnauthorized() {
    clearSession();
    stopTimers();
    $("view-app").hidden = true;
    $("view-login").hidden = false;
    setHint("세션이 만료되었습니다. 다시 로그인해 주세요.", true);
  }

  /* ────────────────────────────── 로그인 ────────────────────────────── */
  var googleReady = false;

  function setupNotice() {
    var missing = [];
    if (isPlaceholder(CFG.RELAY_URL)) missing.push("RELAY_URL");
    if (isPlaceholder(CFG.GOOGLE_CLIENT_ID)) missing.push("GOOGLE_CLIENT_ID");
    var note = $("setup-note");
    if (!missing.length) { note.hidden = true; return false; }
    note.hidden = false;
    note.innerHTML = "";
    note.appendChild(el("strong", null, "설정이 아직 남았습니다: " + missing.join(", ")));
    note.appendChild(el("br"));
    note.appendChild(document.createTextNode("config.js 에 "));
    note.appendChild(el("code", null, "GOOGLE_CLIENT_ID"));
    note.appendChild(document.createTextNode("(Google OAuth 웹 클라이언트)와 "));
    note.appendChild(el("code", null, "RELAY_URL"));
    note.appendChild(document.createTextNode("(Render 서비스 주소)를 넣으면 로그인 버튼이 나타납니다."));
    setHint("두 값을 채운 뒤 새로고침해 주세요.");
    return true;
  }

  function loadGoogleScript() {
    return new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.id) return resolve();
      var existing = document.querySelector('script[data-gsi="1"]');
      if (existing) {
        existing.addEventListener("load", function () { resolve(); });
        existing.addEventListener("error", function () { reject(new Error("Google 로그인 스크립트를 불러오지 못했습니다.")); });
        return;
      }
      var script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.dataset.gsi = "1";
      script.onload = function () {
        if (window.google && window.google.accounts && window.google.accounts.id) resolve();
        else reject(new Error("Google 로그인 초기화에 실패했습니다."));
      };
      script.onerror = function () { reject(new Error("Google 로그인 스크립트를 불러오지 못했습니다.")); };
      document.head.appendChild(script);
    });
  }

  function onCredential(response) {
    if (!response || !response.credential) {
      setHint("Google 로그인 응답을 받지 못했습니다. 다시 시도해 주세요.", true);
      return;
    }
    setHint("로그인 확인 중…");
    api("/api/auth/google", { method: "POST", body: { credential: response.credential } }).then(function (data) {
      if (!data || !data.token) throw new Error("세션 토큰을 받지 못했습니다.");
      state.session = { token: data.token, email: data.email, name: data.name || "", exp: data.expires_at };
      saveSession();
      enterApp();
    }).catch(function (err) {
      setHint(err.message || "로그인에 실패했습니다.", true);
    });
  }

  function startLogin() {
    var noticeShown = setupNotice();
    if (noticeShown) return;
    setHint("Google 계정으로 로그인해 주세요.");
    loadGoogleScript().then(function () {
      googleReady = true;
      var target = $("gsi-button");
      target.innerHTML = "";
      try {
        window.google.accounts.id.initialize({
          client_id: CFG.GOOGLE_CLIENT_ID,
          callback: onCredential,
          auto_select: false,
          cancel_on_tap_outside: true,
          ux_mode: "popup"
        });
        window.google.accounts.id.renderButton(target, {
          theme: "outline",
          size: "large",
          shape: "rectangular",
          text: "signin_with",
          logo_alignment: "left",
          locale: "ko",
          width: 320
        });
      } catch (err) {
        showFallbackLogin();
      }
    }).catch(function (err) {
      setHint(err.message || "Google 로그인을 준비하지 못했습니다.", true);
      showFallbackLogin();
    });
  }

  function showFallbackLogin() {
    var button = $("google-fallback");
    button.hidden = false;
    button.onclick = function () {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.prompt();
      } else {
        setHint("Google 로그인 스크립트를 불러오지 못했습니다. 새로고침해 주세요.", true);
      }
    };
  }

  function renderLoginChips() {
    var box = $("login-chips");
    if (!box) return;
    box.innerHTML = "";
    var shown = state.agents.slice(0, 8);
    var rest = state.agents.length - shown.length;
    shown.forEach(function (agent) {
      var chip = el("span", "chip chip-agent", agent.emoji + " " + agent.name);
      chip.style.background = agent.color;
      chip.style.color = agent.ink;
      chip.style.borderColor = agent.border;
      box.appendChild(chip);
    });
    if (rest > 0) box.appendChild(el("span", "chip chip-more", "+" + rest + "명 더"));
  }

  /* ────────────────────────────── 앱 진입 ────────────────────────────── */
  function enterApp() {
    $("view-login").hidden = true;
    $("view-app").hidden = false;
    $("user-email").textContent = state.session.email || "";
    loadPrefs();
    applyMode();
    applyTarget();
    renderOffice();
    switchTab("order");
    setHint("");
    loadAgents().then(function () {
      applyTarget();
      applyMode();
    });
  }

  function logout() {
    clearSession();
    stopTimers();
    state.feed = [];
    state.feedSig = "";
    state.orderSig = "";
    state.officeSig = "";
    $("order-log").innerHTML = "";
    $("chat-feed").innerHTML = "";
    $("view-app").hidden = true;
    $("view-login").hidden = false;
    setHint("로그아웃했습니다.");
  }

  /* ────────────────────────────── 탭 ────────────────────────────── */
  function switchTab(tab) {
    state.tab = tab;
    $("tab-order").hidden = tab !== "order";
    $("tab-chat").hidden = tab !== "chat";
    $("tab-office").hidden = tab !== "office";
    $("tab-ceo").hidden = tab !== "ceo";
    [["tab-btn-order", "order"], ["tab-btn-chat", "chat"], ["tab-btn-office", "office"], ["tab-btn-ceo", "ceo"]].forEach(function (pair) {
      var btn = $(pair[0]);
      var on = pair[1] === tab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    stopTimers();
    document.body.classList.toggle("office-mode", tab === "office");
    if (tab === "office") {
      bindOfficeFrame();
      loadTrafficSummary();
      renderOffice();
      pushOfficeState();
      state.officeTimer = setInterval(function () { syncFeed(); }, 3000);
    }
    if (tab === "order") {
      refreshOrderLog();
      state.orderTimer = setInterval(refreshOrderLog, ORDER_POLL_MS);
    } else if (tab === "chat" || tab === "office") {
      /* 채팅 탭으로 돌아오면 피드가 이미 동기화돼 있어도 지금 상태로 다시 그린다 */
      if (tab === "chat") { try { renderChat(); } catch (e) {} }
      syncFeed().then(scheduleFeedSync);
    }
    if (tab !== "chat") closeDrawer();
  }

  /* 채팅방은 답변 대기 중이면 4초, 아니면 18초 간격으로 새 답변을 확인한다 */
  function scheduleFeedSync() {
    if (state.feedTimer) { clearTimeout(state.feedTimer); state.feedTimer = null; }
    if (!state.session || state.tab !== "chat") return;
    var pending = state.feed.some(function (item) { return item.status !== "done"; });
    state.feedTimer = setTimeout(function () {
      syncFeed().then(scheduleFeedSync);
    }, pending ? 4000 : 18000);
  }

  function stopTimers() {
    if (state.officeTimer) { clearInterval(state.officeTimer); state.officeTimer = null; }
    if (state.orderTimer) { clearInterval(state.orderTimer); state.orderTimer = null; }
    if (state.feedTimer) { clearInterval(state.feedTimer); state.feedTimer = null; }
  }

  /* ────────────────────────────── ① 비서실 지시 ────────────────────────────── */
  function renderTargets() {
    var box = $("target-pills");
    if (!box) return;
    box.innerHTML = "";
    state.agents.forEach(function (agent) {
      var btn = el("button", "pill agent-pill" + (agent.id === state.target ? " active" : ""));
      btn.type = "button";
      btn.setAttribute("data-target", agent.id);
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", agent.id === state.target ? "true" : "false");
      btn.title = agent.title + (agent.duty ? " · " + agent.duty : "");
      btn.appendChild(el("span", "pill-emoji", agent.emoji));
      btn.appendChild(el("span", "pill-name", agent.name));
      var badge = el("span", "title-badge" + (agent.rank === "coo" ? " coo" : ""), shortTitle(agent));
      btn.appendChild(badge);
      box.appendChild(btn);
    });
  }

  function applyTarget() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-target]"), function (btn) {
      var on = btn.getAttribute("data-target") === state.target;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-checked", on ? "true" : "false");
    });
    var toggle = $("delegate-toggle");
    if (toggle) toggle.checked = state.delegate;
    var row = $("delegate-row");
    if (row) row.classList.toggle("on", state.delegate);
    var agent = agentOf(state.target);
    var hint = $("order-mode-hint");
    if (hint) {
      hint.textContent = state.delegate
        ? "피클(총괄관리자)이 팀별 업무로 쪼개 배분하고, 회의 결과를 취합합니다."
        : agent.name + "(" + shortTitle(agent) + ")에게 한 번 묻습니다. 답이 오면 알려드릴게요.";
    }
    var sel = $("chat-target");
    if (sel && state.agentById[state.target] && sel.value !== state.target) sel.value = state.target;
    var ico = $("target-pick-emoji");
    var nm = $("target-pick-name");
    if (ico) { ico.textContent = agent.emoji; ico.style.background = agent.color; ico.style.color = agent.ink; }
    if (nm) nm.textContent = agent.name;
    if (state.agents.length) renderRail();
  }

  function setOrderStatus(text, kind) {
    var pill = $("order-status");
    pill.textContent = text;
    pill.className = "status-pill" + (kind ? " " + kind : "");
  }

  function sendOrder(event) {
    event.preventDefault();
    var input = $("order-input");
    var message = input.value.trim();
    if (!message) { input.focus(); return; }
    if (state.sending) { toast("이전 지시를 보내는 중이에요. 응답을 잠시만 기다려 주세요."); input.focus(); return; }
    var body = state.delegate
      ? { message: message, delegate: true, source: state.cooId }
      : { message: message, source: state.target, meeting_turns: 1 };
    state.sending = true;
    setOrderStatus(state.delegate ? "위임 보내는 중…" : "보내는 중…", "busy");
    api("/api/muse-chat/send", { method: "POST", body: body })
      .then(function () {
        input.value = "";
        if (state.delegate) {
          toast("총괄관리자에게 위임했습니다. 채팅방에서 회의를 여는 중이에요.");
          switchTab("chat");
          return syncFeed();
        }
        renderOrderLog();
        setOrderStatus("답변 대기", "busy");
        return refreshOrderLog();
      })
      .catch(function (err) {
        setOrderStatus("실패", "err");
        toast(err.message, true);
        if (state.tab === "order") renderOrderLog();
      })
      .then(function () {
        state.sending = false;
        if (input) input.focus();
        if (state.tab === "order") refreshOrderLog();
      });
  }

  function orderItems() {
    return state.feed.filter(function (item) {
      return !item.meeting_id && Number(item.max_turns || 1) <= 1;
    });
  }

  function tagFor(agent) {
    var tag = el("span", "tag tag-agent", agent.name);
    tag.style.background = agent.color;
    tag.style.color = agent.ink;
    tag.style.borderColor = agent.border;
    return tag;
  }

  function renderOrderLog() {
    var log = $("order-log");
    var items = orderItems().slice(-30).reverse();
    if (!items.length) {
      log.innerHTML = "";
      log.appendChild(el("p", "empty", "아직 보낸 지시가 없습니다."));
      return;
    }
    log.innerHTML = "";
    items.forEach(function (item) {
      var agent = agentOf(item.source);
      var card = el("div", "order-card");
      var meta = el("div", "meta");
      meta.appendChild(tagFor(agent));
      meta.appendChild(el("span", "tag " + (item.status === "done" ? "" : "pending"), item.status === "done" ? "답변 완료" : "대기 중"));
      meta.appendChild(el("span", null, timeOf(item.created_at)));
      card.appendChild(meta);
      var parsed = messageOf(item);
      card.appendChild(el("div", "q", parsed.text));
      if (item.status === "done" && item.reply) {
        var answer = el("div", "a mdbox");
        answer.innerHTML = mdBlocks(item.reply);
        answer.style.background = agent.color;
        answer.style.color = agent.ink;
        answer.style.borderColor = agent.border;
        card.appendChild(answer);
        card.appendChild(el("div", "meta", agent.emoji + " " + shortTitle(agent) + " · 답변 " + timeOf(item.replied_at)));
      } else {
        var age = Date.now() - new Date(item.created_at).getTime();
        var slow = !isNaN(age) && age > STALE_MS;
        card.appendChild(el("div", "waiting" + (slow ? " slow" : ""), slow
          ? "답변이 늦어지고 있어요 · AI 한도(429)나 네트워크 때문에 지연될 수 있습니다. 잠시 뒤 다시 보내 주세요."
          : "다음 답변을 기다리고 있어요…"));
      }
      log.appendChild(card);
    });
  }

  function refreshOrderLog() {
    if (!state.session) return Promise.resolve();
    setDot("busy");
    return api("/api/agent-chat/feed?limit=100").then(function (data) {
      state.feed = (data && data.items) || [];
      state.feedCount = state.feed.length;
      var sig = feedSignature();
      if (sig !== state.orderSig) {
        state.orderSig = sig;
        renderOrderLog();
      }
      var pending = orderItems().filter(function (i) { return i.status !== "done"; }).length;
      if (!state.sending) setOrderStatus(pending ? "답변 대기 " + pending : "확인됨", pending ? "busy" : "ok");
      setDot("on");
      autoAck(state.feed);
      renderOffice();
      if (state.tab === "office") pushFrameReplies();
      pushOfficeState();
    }).catch(function (err) {
      setDot("err");
      setOrderStatus(state.session ? "연결 문제" : "로그인 필요", "err");
      if (state.session && state.session.token && !/세션이 만료|로그인/.test(String(err.message))) {
        /* 폴링 실패는 조용히 표시만 한다 (토스트 도배 방지) */
      }
    });
  }

  /* ────────────────────────────── ② 채팅방 ────────────────────────────── */
  function messageOf(item) {
    var raw = String(item && item.message ? item.message : "");
    var nl = raw.indexOf("\n");
    var first = nl === -1 ? raw : raw.slice(0, nl);
    var rest = nl === -1 ? "" : raw.slice(nl + 1).trim();
    var match = first.match(/^\[자동 회의\s*(\d+)\s*\/\s*(\d+)\]\s*(?:주제\s*[:：]\s*)?(.*)$/);
    if (!match) return { meeting: false, text: raw };
    return {
      meeting: true,
      turn: Number(match[1]),
      total: Number(match[2]),
      topic: (match[3] || "").trim() || String(item.topic || ""),
      extra: rest
    };
  }

  function meetingCount(item) {
    var list = item && item.participants;
    return Array.isArray(list) && list.length ? list.length : 2;
  }

  function meetingIcon(count) { return count >= 3 ? "✨" : "🤝"; }

  function meetingLabel(count) { return count >= 3 ? count + "자 회의" : "자동 회의"; }

  function participantCount() {
    var n = state.participants.length;
    if (state.mode === "delegate" && state.participants.indexOf(state.cooId) === -1) n += 1;
    return Math.max(2, n);
  }

  function turnOptions(count) {
    if (count <= 2) return [4, 6, 8];
    var out = [];
    for (var round = 1; round <= 3; round += 1) {
      var turns = count * round;
      if (turns <= MAX_TURN && out.indexOf(turns) === -1) out.push(turns);
    }
    return out.length ? out : [Math.min(MAX_TURN, count)];
  }

  function defaultTurns(count) {
    return count <= 2 ? 4 : Math.min(MAX_TURN, count);
  }

  function toggleParticipant(id) {
    if (!state.agentById[id]) return false;
    var index = state.participants.indexOf(id);
    if (index === -1) {
      state.participants.push(id);
    } else if (state.participants.length > 2) {
      state.participants.splice(index, 1);
    } else {
      toast("회의는 참석자가 2명 이상이어야 합니다.", true);
      return false;
    }
    state.turns = defaultTurns(participantCount());
    applyMode();
    savePrefs();
    return true;
  }

  function renderParticipants() {
    var box = $("participant-pills");
    if (!box) return;
    box.innerHTML = "";
    state.agents.filter(function (a) { return a.meeting; }).forEach(function (agent) {
      var index = state.participants.indexOf(agent.id);
      var btn = el("button", "pill tiny agent-pill" + (index !== -1 ? " active" : ""));
      btn.type = "button";
      btn.setAttribute("data-participant", agent.id);
      btn.setAttribute("aria-pressed", index !== -1 ? "true" : "false");
      btn.title = agent.title + (agent.duty ? " · " + agent.duty : "");
      btn.appendChild(el("span", "pill-emoji", agent.emoji));
      btn.appendChild(el("span", "pill-name", agent.name));
      if (index !== -1) btn.appendChild(el("span", "order-no", String(index + 1)));
      box.appendChild(btn);
    });
  }

  function renderTurns() {
    var box = $("turn-pills");
    if (!box) return;
    var count = participantCount();
    var options = turnOptions(count);
    if (options.indexOf(Number(state.turns)) === -1) state.turns = defaultTurns(count);
    box.innerHTML = "";
    options.forEach(function (turns) {
      var btn = el("button", "pill tiny" + (Number(state.turns) === turns ? " active" : ""), turns + "턴");
      btn.type = "button";
      btn.setAttribute("data-turns", String(turns));
      btn.setAttribute("aria-pressed", Number(state.turns) === turns ? "true" : "false");
      box.appendChild(btn);
    });
  }

  function applyMode() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-mode]"), function (btn) {
      var on = btn.getAttribute("data-mode") === state.mode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var multi = state.mode !== "single";
    $("participant-row").hidden = !multi;
    $("turn-pills").hidden = !multi;
    var pick = $("target-pick");
    if (pick) pick.hidden = multi;
    renderParticipants();
    renderTurns();

    var count = participantCount();
    var hint = $("mode-hint");
    if (state.mode === "single") {
      hint.textContent = "고른 직원에게 한 번 묻습니다 · @이름 으로 받는 사람을 바꿀 수 있어요.";
    } else if (state.mode === "delegate") {
      hint.textContent = "총괄관리자(피클)가 먼저 열고, 고른 팀장들이 이어서 답합니다 · " + count + "명";
    } else {
      hint.textContent = "고른 순서대로 돌아가며 답합니다 · " + count + "명";
    }
    $("chat-input").placeholder = state.mode === "single"
      ? "지시할 내용을 쓰세요…"
      : "회의 주제를 쓰세요 · " + state.turns + "턴 · " + count + "명";
    applyTarget();
  }

  /* ── 카톡형 말풍선 (채팅방 · 사옥 도킹 · 회의록 창이 함께 쓴다) ── */
  var ME_AGENT = { id: "me", name: "대표", emoji: "👑", rank: "ceo", rankLabel: "대표", title: "대표 (CEO)", color: "#fee500", ink: "#191919", border: "#e6d000" };

  function hexA(hex, a) {
    var h = String(hex || "#8fa1ba").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.substr(0, 2), 16), g = parseInt(h.substr(2, 2), 16), b = parseInt(h.substr(4, 2), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return "rgba(140,160,190," + a + ")";
    return "rgba(" + r + "," + g + "," + b + "," + a + ")";
  }
  function dateOf(iso) {
    var t = String(iso || "");
    var m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return "";
    return m[1] + "-" + m[2] + "-" + m[3];
  }
  function dayLabel(date) {
    var today = new Date();
    var y = today.getFullYear(), mo = pad2(today.getMonth() + 1), d = pad2(today.getDate());
    if (date === y + "-" + mo + "-" + d) return "오늘 " + date;
    return date;
  }

  /* ── 말풍선 속 마크다운 ──────────────────────────────────────
     AI 답변은 마크다운을 섞어 보낸다. 먼저 전부 escape 하고, 코드·링크는
     자리표시자로 빼 둔 뒤 볼드·기울임만 적용해 안전하게 되돌린다. */
  var MD_HOLD = "\u0001";
  function mdInline(raw) {
    var hold = [];
    function keep(html) { hold.push(html); return MD_HOLD + (hold.length - 1) + MD_HOLD; }
    var s = esc(raw);
    s = s.replace(/`([^`\n]+)`/g, function (all, code) { return keep('<code class="md-code">' + code + '</code>'); });
    s = s.replace(/\[([^\]\n]{1,140})\]\((https?:[^\s)]+)\)/g, function (all, label, url) {
      return keep('<a class="md-link" href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>');
    });
    s = s.replace(/(^|[\s>])(https?:\/\/[^\s<]*[^\s<.,;:!?)\]])/g, function (all, pre, url) {
      return pre + keep('<a class="md-link" href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>');
    });
    s = s.replace(/\*\*([^*\n]{1,600})\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\n]{1,90})\*(?=[\s).,!?:]|$)/g, "$1<em>$2</em>");
    s = s.replace(/(^|[\s(])_([^_\n]{1,90})_(?=[\s).,!?:]|$)/g, "$1<em>$2</em>");
    return s.replace(/\u0001(\d+)\u0001/g, function (all, i) { return hold[Number(i)]; });
  }

  function mdSplitRow(line) {
    var t = String(line).trim().replace(/^\|/, "").replace(/\|$/, "");
    return t.split("|").map(function (c) { return c.trim(); });
  }
  function mdIsTableSep(line) {
    return /\|/.test(line) && /^[\s|:\-]+$/.test(line) && /-{2,}/.test(line);
  }
  function mdListMatch(line) {
    var m = String(line).match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/);
    if (!m) return null;
    return { ordered: /\d/.test(m[2]), text: m[3] };
  }
  function mdStartsBlock(line) {
    if (/^\s*```/.test(line)) return true;
    if (/^#{1,4}\s+/.test(line)) return true;
    if (/^\s*>\s?/.test(line)) return true;
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) return true;
    if (mdListMatch(line)) return true;
    if (String(line).trim().charAt(0) === "|") return true;
    return false;
  }
  function mdTable(head, rows) {
    var labels = head.map(function (c) { return esc(mdPlain(c)); });
    var h = head.map(function (c) { return "<th>" + mdInline(c) + "</th>"; }).join("");
    var body = rows.map(function (r) {
      var cells = [];
      for (var k = 0; k < head.length; k += 1) {
        cells.push('<td data-h="' + labels[k] + '">' + mdInline(r[k] === undefined ? "" : r[k]) + "</td>");
      }
      return "<tr>" + cells.join("") + "</tr>";
    }).join("");
    return '<div class="md-table-wrap"><table class="md-table"><thead><tr>' + h + "</tr></thead><tbody>" + body + "</tbody></table></div>";
  }
  function mdBlocks(raw) {
    var lines = String(raw == null ? "" : raw).replace(/\r\n?/g, "\n").split("\n");
    var out = [], i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i += 1; continue; }
      var fence = line.match(/^\s*```+\s*([\w+#.-]*)\s*$/);
      if (fence) {
        var lang = fence[1] || "";
        var code = [];
        i += 1;
        while (i < lines.length && !/^\s*```+\s*$/.test(lines[i])) { code.push(lines[i]); i += 1; }
        i += 1;
        out.push('<div class="md-codeblock">' + (lang ? '<span class="md-lang">' + esc(lang) + "</span>" : "") +
          '<pre class="md-pre"><code>' + esc(code.join("\n")) + "</code></pre></div>");
        continue;
      }
      if (line.trim().charAt(0) === "|" && i + 1 < lines.length && mdIsTableSep(lines[i + 1])) {
        var head = mdSplitRow(line);
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].trim() && /\|/.test(lines[i])) { rows.push(mdSplitRow(lines[i])); i += 1; }
        out.push(mdTable(head, rows));
        continue;
      }
      var heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        out.push('<p class="md-h l' + heading[1].length + '">' + mdInline(heading[2]) + "</p>");
        i += 1;
        continue;
      }
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { out.push('<hr class="md-hr" />'); i += 1; continue; }
      if (/^\s*>\s?/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, "")); i += 1; }
        out.push('<blockquote class="md-quote">' + quote.map(mdInline).join("<br />") + "</blockquote>");
        continue;
      }
      var item = mdListMatch(line);
      if (item) {
        var ordered = item.ordered, items = [];
        while (i < lines.length) {
          var cur = mdListMatch(lines[i]);
          if (!cur || cur.ordered !== ordered) break;
          var check = cur.text.match(/^\[( |x|X)\]\s*(.*)$/);
          if (check) items.push({ check: check[1].toLowerCase() === "x", text: check[2] });
          else items.push({ text: cur.text });
          i += 1;
        }
        var lis = items.map(function (it) {
          if (it.check === undefined) return "<li>" + mdInline(it.text) + "</li>";
          return '<li class="md-check' + (it.check ? " on" : "") + '"><span class="md-box"></span>' + mdInline(it.text) + "</li>";
        }).join("");
        out.push(ordered ? '<ol class="md-ol">' + lis + "</ol>" : '<ul class="md-ul">' + lis + "</ul>");
        continue;
      }
      var para = [];
      while (i < lines.length && lines[i].trim() && !mdStartsBlock(lines[i])) { para.push(lines[i]); i += 1; }
      if (!para.length) { para.push(lines[i]); i += 1; }
      out.push('<p class="md-p">' + para.map(mdInline).join("\n") + "</p>");
    }
    return out.join("");
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    } catch (err) { return false; }
  }
  function copyText(text, btn) {
    function done(ok) {
      if (btn) {
        btn.textContent = ok ? "복사됨" : "복사 실패";
        btn.classList.toggle("ok", ok);
        setTimeout(function () { btn.textContent = "복사"; btn.classList.remove("ok"); }, 1600);
      }
      toast(ok ? "복사했습니다." : "복사하지 못했습니다. 길게 눌러 선택해 주세요.", !ok);
    }
    var value = String(text == null ? "" : text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(function () { done(true); }).catch(function () { done(fallbackCopy(value)); });
    } else {
      done(fallbackCopy(value));
    }
  }

  function autoGrow(ta) {
    if (!ta) return;
    var max = Math.max(120, Math.round(window.innerHeight * 0.32));
    ta.style.height = "auto";
    var next = ta.scrollHeight + 2;
    ta.style.height = Math.min(next, max) + "px";
    ta.style.overflowY = next > max ? "auto" : "hidden";
  }

  function kkAvatar(agent, cls) {
    var s = el("span", "kkav" + (cls ? " " + cls : ""));
    s.textContent = (agent && agent.emoji) || "🤖";
    if (agent && agent.color) s.style.background = agent.color;
    if (agent && agent.ink) s.style.color = agent.ink;
    if (agent && agent.border) s.style.borderColor = agent.border;
    s.setAttribute("aria-hidden", "true");
    if (agent && agent.id && agent.id !== "me") s.setAttribute("data-pick-agent", agent.id);
    return s;
  }
  function kkMeta(at, read) {
    var m = el("span", "kkmeta");
    if (at) m.appendChild(el("span", "t", at));
    if (read) m.appendChild(el("span", "rd", read));
    return m;
  }
  /* 응답 엔진 배지 — 피드 항목의 engine_model/engine(provider:model) 중 짧은 모델명만 */
  function engineLabelOf(item) {
    if (!item) return "";
    if (item.backup) return "백업 답변";
    var m = String(item.engine_model || "").trim();
    if (m) return m;
    var e = String(item.engine || "").trim();
    if (!e) return "";
    if (e === "local_backup") return "백업 답변";
    var parts = e.split(":");
    return parts.length > 1 ? parts.slice(1).join(":") : e;
  }
  /* agent = 발신 AI (opts.me 면 나) / opts { me, coo, pending, at, read, turn, total, badge, noCopy, engine, backup } */
  function kkMsg(agent, text, opts) {
    opts = opts || {};
    var right = !!(opts.me || opts.coo);
    var row = el("div", "kkrow" + (opts.me ? " me" : opts.coo ? " coo" : "") + (opts.pending ? " pending" : ""));
    if (agent && agent.id) row.setAttribute("data-msg-agent", agent.id);
    if (!right && agent) row.appendChild(kkAvatar(agent));
    var col = el("div", "kkcol");
    if (!right && agent) {
      var who = el("div", "kkwho");
      who.appendChild(el("span", "nm", agent.name));
      var badgeText = opts.badge || shortTitle(agent);
      if (badgeText && badgeText !== agent.name) {
        var bdg = el("span", "kkbadge" + (agent.rank === "coo" ? " coo" : agent.rank === "ceo" ? " ceo" : ""), badgeText);
        if (agent.ink) bdg.style.color = agent.ink;
        if (agent.border) bdg.style.borderColor = agent.border;
        who.appendChild(bdg);
      }
      if (opts.turn) who.appendChild(el("span", "kkturn", "턴 " + opts.turn + (opts.total ? "/" + opts.total : "")));
      if (opts.engine) {
        var eng = el("span", "kkengine" + (opts.backup ? " backup" : ""), "⚡ " + opts.engine);
        eng.title = opts.backup ? "백업 답변 — 모든 엔진 응답이 막혀 릴레이 백업으로 답했습니다" : "응답 엔진 · " + opts.engine;
        who.appendChild(eng);
      }
      col.appendChild(who);
    } else if (right && agent) {
      var who2 = el("div", "kkwho");
      who2.appendChild(el("span", "nm", agent.name));
      var tag = opts.coo ? "지시" : (agent.rankLabel || "");
      if (tag) {
        var bdg2 = el("span", "kkbadge" + (agent.rank === "ceo" ? " ceo" : ""), tag);
        if (agent.ink) bdg2.style.color = agent.ink;
        if (agent.border) bdg2.style.borderColor = agent.border;
        who2.appendChild(bdg2);
      }
      col.appendChild(who2);
    }
    var line = el("div", "kkline");
    var body = el("div", "kkb md mdbox");
    var plain = String(text == null ? "" : text);
    if (opts.pending) {
      body.classList.add("waiting");
      body.innerHTML = esc(plain || "답변을 작성하고 있어요…") + '<span class="kk-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    } else {
      body.innerHTML = mdBlocks(plain);
      if (!right && agent && agent.color) {
        body.style.background = agent.color;
        body.style.color = agent.ink;
        body.style.borderColor = agent.border;
      }
    }
    var clampable = !opts.pending && plain.length > 1500;
    if (clampable) body.classList.add("clamped");
    line.appendChild(body);
    line.appendChild(kkMeta(opts.at, opts.read));
    col.appendChild(line);
    var acts = el("div", "kkacts");
    if (!opts.noCopy) {
      var copy = el("button", "kkact", "복사");
      copy.type = "button";
      copy.setAttribute("aria-label", (agent && agent.name ? agent.name : "메시지") + " 내용 복사");
      copy.addEventListener("click", function () { copyText(plain, copy); });
      acts.appendChild(copy);
    }
    if (clampable) {
      var more = el("button", "kkact", "전체 보기");
      more.type = "button";
      more.addEventListener("click", function () {
        var off = body.classList.toggle("clamped");
        more.textContent = off ? "전체 보기" : "접기";
      });
      acts.appendChild(more);
    }
    if (acts.children.length) col.appendChild(acts);
    row.appendChild(col);
    if (right && agent) row.appendChild(kkAvatar(agent, opts.me ? "me" : ""));
    return row;
  }
  function kkSys(text, icon) {
    var row = el("div", "kksys");
    if (icon) row.appendChild(el("b", null, icon + " "));
    row.appendChild(document.createTextNode(text));
    return row;
  }
  function kkDay(label) {
    var row = el("div", "kkday");
    row.appendChild(el("span", null, label));
    return row;
  }

  /* ── 직원 명부 · 빠른 지시 · 드로어 ── */
  var QUICK_PRESETS = [
    { icon: "📊", label: "오늘 매출 브리핑", text: "오늘 매출과 전환율 브리핑해줘. 숫자는 표로 정리해줘." },
    { icon: "🧵", label: "스레드·인스타 유입", text: "오늘 스레드·인스타 유입과 댓글 반응 정리해줘." },
    { icon: "🛒", label: "리틀리 상세페이지", text: "리틀리 상품 상세페이지 문구를 다시 다듬어줘." },
    { icon: "💡", label: "신상품 아이디어", text: "이번 주에 팔 만한 신상품 아이디어 3개 제안해줘." },
    { icon: "📅", label: "이번 주 일정", text: "이번 주 일정과 할 일 정리해줘." },
    { icon: "🧾", label: "세무 안전선 점검", text: "올해 매출이 세무 안전선을 넘는지 점검해줘." }
  ];

  function agentByName(key) {
    var k = String(key || "").replace(/^@/, "").trim();
    if (!k) return null;
    var hit = null;
    state.agents.forEach(function (a) {
      if (hit) return;
      if (a.name === k || (a.aliases || []).indexOf(k) !== -1) hit = a;
    });
    if (hit) return hit;
    var lower = k.toLowerCase();
    state.agents.forEach(function (a) {
      if (hit) return;
      if (a.name.toLowerCase().indexOf(lower) === 0) hit = a;
    });
    return hit;
  }

  function renderRail() {
    var box = $("rail-list");
    if (!box) return;
    var count = $("rail-count");
    if (count) count.textContent = String(state.agents.length);
    var q = String(state.railFilter || "").trim().toLowerCase();
    var list = state.agents.filter(function (a) {
      if (!q) return true;
      return (a.name + " " + a.title + " " + a.role + " " + a.rankLabel).toLowerCase().indexOf(q) !== -1;
    });
    box.innerHTML = "";
    if (!list.length) {
      box.appendChild(el("p", "rail-empty", "검색 결과가 없습니다."));
      return;
    }
    var group = "";
    list.forEach(function (agent) {
      var g = agent.rank === "coo" ? "총괄관리자"
        : (agent.rankLabel && agent.rankLabel !== "팀장" ? agent.rankLabel : "팀장");
      if (g !== group) {
        box.appendChild(el("p", "rail-group", g));
        group = g;
      }
      var picked = state.participants.indexOf(agent.id);
      var act = agentActivity(agent.id);
      var btn = el("button", "rail-item" + (agent.id === state.target ? " active" : ""));
      btn.type = "button";
      btn.setAttribute("data-rail", agent.id);
      btn.title = agent.title + (agent.duty ? " · " + agent.duty : "") + (state.mode === "single" ? " — 1회 질문 대상" : " — 회의 참석 넣기/빼기");
      var av = el("span", "rail-av", agent.emoji);
      av.style.background = agent.color;
      av.style.color = agent.ink;
      av.style.borderColor = agent.border;
      btn.appendChild(av);
      var txt = el("span", "rail-txt");
      txt.appendChild(el("span", "rail-name", agent.name));
      txt.appendChild(el("span", "rail-role", shortTitle(agent)));
      btn.appendChild(txt);
      if (state.mode !== "single" && picked !== -1) btn.appendChild(el("span", "rail-no", String(picked + 1)));
      var dot = el("span", "rail-dot " + act.cls);
      dot.title = act.label;
      btn.appendChild(dot);
      box.appendChild(btn);
    });
  }

  function renderTargetSelect() {
    var sel = $("chat-target");
    if (!sel) return;
    sel.innerHTML = "";
    state.agents.forEach(function (agent) {
      var opt = document.createElement("option");
      opt.value = agent.id;
      opt.textContent = agent.emoji + " " + agent.name + " · " + shortTitle(agent);
      sel.appendChild(opt);
    });
    if (state.agentById[state.target]) sel.value = state.target;
    var ico = $("target-pick-emoji");
    var nm = $("target-pick-name");
    var agent = agentOf(state.target);
    if (ico) {
      ico.textContent = agent.emoji;
      ico.style.background = agent.color;
      ico.style.color = agent.ink;
    }
    if (nm) nm.textContent = agent.name;
  }

  function renderQuickChips() {
    var box = $("quick-chips");
    if (!box) return;
    box.innerHTML = "";
    QUICK_PRESETS.forEach(function (preset) {
      var b = el("button", "qc");
      b.type = "button";
      b.setAttribute("data-quick", preset.text);
      b.title = preset.text;
      b.appendChild(el("span", null, preset.icon));
      b.appendChild(el("span", null, preset.label));
      box.appendChild(b);
    });
  }

  function openDrawer(which) {
    closeDrawer();
    var node = $(which === "rail" ? "chat-rail" : "chat-side");
    var back = $("chat-drawer-back");
    if (!node || !back) return;
    state.drawer = which;
    node.classList.add("open");
    back.hidden = false;
    document.body.classList.add("chat-drawer-open");
    if (which === "rail") {
      setTimeout(function () {
        var f = $("rail-filter");
        if (f) { try { f.focus(); } catch (err) { /* noop */ } }
      }, 140);
    }
  }
  function closeDrawer() {
    ["chat-rail", "chat-side"].forEach(function (id) {
      var n = $(id);
      if (n) n.classList.remove("open");
    });
    var back = $("chat-drawer-back");
    if (back) back.hidden = true;
    document.body.classList.remove("chat-drawer-open");
    state.drawer = "";
  }

  function updateJump() {
    var btn = $("jump-latest");
    if (!btn) return;
    var show = !state.atBottom && state.unseen > 0;
    btn.hidden = !show;
    var cnt = $("jump-count");
    if (cnt) cnt.textContent = String(state.unseen);
  }

  /* ── 회의록 데이터 : 피드 → 회의(topic)별 묶음 ── */
  function meetingIndex() {
    var out = [], byId = {};
    state.feed.forEach(function (item) {
      var p = messageOf(item);
      if (!p.meeting) return;
      var key = item.meeting_id || ("auto-" + p.topic);
      var rec = byId[key];
      if (!rec) {
        rec = byId[key] = { id: key, topic: p.topic || item.topic || "회의", total: p.total, count: meetingCount(item), items: [], at: item.created_at };
        out.push(rec);
      }
      rec.items.push(item);
      if (p.total) rec.total = p.total;
      if (p.topic && rec.topic === "회의") rec.topic = p.topic;
    });
    return out;
  }

  function renderTopics() {
    var box = $("chat-topics");
    if (!box) return;
    var meets = meetingIndex();
    box.innerHTML = "";
    var all = el("button", "topic-chip active", "전체");
    all.type = "button";
    all.setAttribute("data-topic", "all");
    box.appendChild(all);
    meets.slice(-4).reverse().forEach(function (m) {
      var b = el("button", "topic-chip", "🤝 " + m.topic);
      b.type = "button";
      b.setAttribute("data-topic", m.id);
      b.title = m.topic;
      if (state.topicFilter === m.id) { b.classList.add("active"); all.classList.remove("active"); }
      box.appendChild(b);
    });
  }

  function feedForChat() {
    var items = state.feed.slice();
    if (state.topicFilter && state.topicFilter !== "all") {
      items = items.filter(function (item) {
        var p = messageOf(item);
        if (!p.meeting) return false;
        return (item.meeting_id || ("auto-" + p.topic)) === state.topicFilter;
      });
    }
    return items;
  }

  function renderChat() {
    var feed = $("chat-feed");
    if (!feed) return;
    bindTopicChips();
    renderTopics();
    renderChatSummary();
    var items = feedForChat();
    if (state.tidy) items = items.slice(-6);
    var gap = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
    var atBottom = gap < 90 || !feed.childElementCount;
    feed.innerHTML = "";
    if (!items.length) {
      feed.appendChild(el("p", "empty", state.topicFilter && state.topicFilter !== "all"
        ? "이 주제의 메시지가 아직 없습니다."
        : "아직 메시지가 없습니다. 아래에 주제를 보내면 회의가 시작됩니다."));
      state.atBottom = true;
      state.unseen = 0;
      updateJump();
      return;
    }
    var lastDay = "";
    items.forEach(function (item) {
      var p = messageOf(item);
      var responder = agentOf(item.source);
      var count = meetingCount(item);
      var day = dateOf(item.created_at) || dateOf(item.replied_at);
      if (day && day !== lastDay) {
        feed.appendChild(kkDay(dayLabel(day)));
        lastDay = day;
      }
      var meetKey = item.meeting_id || ("auto-" + p.topic);
      if (!p.meeting) {
        feed.appendChild(kkMsg(ME_AGENT, item.message, {
          me: true, at: timeOf(item.created_at), read: item.status === "done" ? "읽음" : "1"
        }));
      } else if (p.turn === 1) {
        var sys = kkSys(meetingLabel(count) + " · " + p.topic + " · " + count + "명 참석", meetingIcon(count));
        sys.setAttribute("data-meeting", meetKey);
        sys.style.cursor = "pointer";
        sys.title = "눌러서 회의록 전체 보기";
        feed.appendChild(sys);
        var isCoo = responder.id === state.cooId;
        feed.appendChild(kkMsg(isCoo ? responder : ME_AGENT, p.extra || p.topic, {
          me: !isCoo, coo: isCoo, at: timeOf(item.created_at), read: item.status === "done" ? "읽음" : "1"
        }));
      } else {
        var relay = el("div", "kkrelay");
        relay.appendChild(el("span", null, "↪ " + responder.name + "에게 전달"));
        relay.appendChild(el("span", "turn", p.turn + "/" + p.total));
        feed.appendChild(relay);
      }
      if (item.status === "done" && item.reply) {
        feed.appendChild(kkMsg(responder, item.reply, {
          at: timeOf(item.replied_at),
          turn: p.meeting ? p.turn : 0, total: p.meeting ? p.total : 0,
          engine: engineLabelOf(item), backup: !!item.backup
        }));
      } else {
        feed.appendChild(kkMsg(responder, "답변을 작성하고 있어요…", {
          pending: true, at: timeOf(item.created_at), turn: p.meeting ? p.turn : 0, total: p.meeting ? p.total : 0
        }));
      }
    });
    if (state.tidy) feed.appendChild(el("p", "empty small", "화면만 정리했습니다. 서버 기록은 그대로입니다."));
    if (atBottom) {
      feed.scrollTop = feed.scrollHeight;
      state.unseen = 0;
    } else {
      feed.scrollTop = Math.max(0, feed.scrollHeight - feed.clientHeight - gap);
    }
    state.atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
    updateJump();
  }

  /* ── 회의록 전체 창 (내용이 잘리지 않게 스크롤) ── */
  function meetingPayload(rec) {
    var msgs = [], day = "";
    rec.items.forEach(function (item) {
      var p = messageOf(item);
      var a = agentOf(item.source);
      if (p.turn === 1) {
        msgs.push({ who: "ceo", me: 1, text: p.extra || p.topic, t: timeOf(item.created_at), turn: p.turn, total: p.total });
      }
      if (item.status === "done" && item.reply) {
        msgs.push({
          who: "agent", text: item.reply, t: timeOf(item.replied_at), turn: p.turn, total: p.total,
          name: a.name, ico: a.emoji, title: shortTitle(a), c: a.color,
          engine: engineLabelOf(item), backup: !!item.backup
        });
      } else {
        msgs.push({
          who: "agent", text: "답변을 작성하고 있어요…", t: timeOf(item.created_at), turn: p.turn, total: p.total, pending: 1,
          name: a.name, ico: a.emoji, title: shortTitle(a), c: a.color
        });
      }
    });
    return { id: rec.id, title: rec.topic, day: dateOf(rec.at), at: timeOf(rec.at), total: rec.total, count: rec.count, msgs: msgs };
  }

  /* ── 회의 내용 요약 : 핵심 결론 · 담당자별 배분 · 다음 할 일 ── */
  function mdPlain(t) {
    return String(t || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^\s*#{1,4}\s*/gm, "")
      .replace(/^\s*[-*•]\s+/gm, "")
      .replace(/\*\*|__|[*_|>#]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  function mSentences(t) {
    return mdPlain(t).split(/[.!?。]\s*|\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function mBest(t) {
    var ss = mSentences(t);
    if (!ss.length) return "";
    var best = ss[0];
    for (var i = 1; i < ss.length; i += 1) { if (ss[i].length > best.length) best = ss[i]; }
    return best;
  }
  function mTrim(t, n) {
    var s = mBest(t);
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }
  var M_FUT = /(까지|마감|예정|부탁|올리|제출|공유|준비|진행|하겠|할게요|겁니다|필요|점검|세워|정리해|확인해)/;
  var M_PAST = /(았습니다|었습니다|였습니다|했습니다|됐습니다|봤습니다)/;
  function summarizeMeeting(payload) {
    var out = { conclusion: "", assign: [], next: [] };
    var list = (payload && payload.msgs ? payload.msgs : []).filter(function (m) {
      return m.text && !m.me && !m.pending && !/작성하고 있어요/.test(m.text);
    });
    if (!list.length) return out;
    var coo = list.filter(function (m) { return m.name && m.name.indexOf("피클") >= 0; });
    var last = coo.length ? coo[coo.length - 1] : list[list.length - 1];
    out.conclusion = mTrim(last.text, 120);
    var seen = {}, order = [];
    for (var i = list.length - 1; i >= 0 && order.length < 5; i -= 1) {
      var m = list[i];
      var who = m.name ? (m.name.length > 12 ? m.name.slice(0, 12) : m.name) : "AI";
      if (seen[who]) continue;
      seen[who] = 1;
      var line = mTrim(m.text, 46);
      if (line) order.unshift([who, line]);
    }
    out.assign = order;
    var picked = {};
    for (var j = list.length - 1; j >= 0 && out.next.length < 3; j -= 1) {
      var ss = mSentences(list[j].text);
      for (var k = 0; k < ss.length; k += 1) {
        var sent = ss[k];
        if (!M_FUT.test(sent) || M_PAST.test(sent)) continue;
        if (picked[sent]) continue;
        picked[sent] = 1;
        out.next.push(mTrim(sent, 64));
        if (out.next.length >= 3) break;
      }
    }
    return out;
  }

  function summaryCard(payload, opts) {
    opts = opts || {};
    var s = summarizeMeeting(payload);
    var card = el("div", "meet-summary" + (opts.collapsed ? " collapsed" : ""));
    var head = el("button", "msum-head");
    head.type = "button";
    head.setAttribute("aria-expanded", opts.collapsed ? "false" : "true");
    head.appendChild(el("span", "msum-t", "📌 회의 내용 요약"));
    head.appendChild(el("span", "msum-auto", "자동"));
    head.appendChild(el("b", "msum-toggle", opts.collapsed ? "펼치기" : "접기"));
    card.appendChild(head);
    var body = el("div", "msum-body");
    body.appendChild(el("p", "msum-topic", payload && payload.title ? payload.title : "진행 중인 회의"));
    var sec1 = el("div", "msum-sec");
    sec1.appendChild(el("h5", null, "① 핵심 결론"));
    sec1.appendChild(el("p", s.conclusion ? null : "empty-line", s.conclusion || "회의가 시작되면 자동으로 채워집니다."));
    body.appendChild(sec1);
    var sec2 = el("div", "msum-sec");
    sec2.appendChild(el("h5", null, "② 담당자별 배분"));
    if (s.assign.length) {
      var ul = el("ul");
      s.assign.forEach(function (a) {
        var li = el("li");
        li.appendChild(el("em", null, a[0]));
        li.appendChild(el("span", null, a[1]));
        ul.appendChild(li);
      });
      sec2.appendChild(ul);
    } else sec2.appendChild(el("p", "empty-line", "아직 배분된 담당이 없습니다."));
    body.appendChild(sec2);
    var sec3 = el("div", "msum-sec");
    sec3.appendChild(el("h5", null, "③ 다음 할 일 (Next Action)"));
    if (s.next.length) {
      var ul3 = el("ul");
      s.next.forEach(function (t) {
        var li = el("li");
        li.appendChild(el("em", null, "•"));
        li.appendChild(el("span", null, t));
        ul3.appendChild(li);
      });
      sec3.appendChild(ul3);
    } else sec3.appendChild(el("p", "empty-line", "정해진 다음 할 일이 없습니다."));
    body.appendChild(sec3);
    card.appendChild(body);
    head.addEventListener("click", function () {
      card.classList.toggle("collapsed");
      var on = !card.classList.contains("collapsed");
      head.setAttribute("aria-expanded", on ? "true" : "false");
      card.querySelector(".msum-toggle").textContent = on ? "접기" : "펼치기";
    });
    return card;
  }

  function currentMeetingPayload() {
    var meets = meetingIndex();
    if (!meets.length) return null;
    if (state.topicFilter && state.topicFilter !== "all") {
      var hit = meets.filter(function (m) { return m.id === state.topicFilter; })[0];
      if (hit) return meetingPayload(hit);
    }
    return meetingPayload(meets[meets.length - 1]);
  }

  function renderChatSummary() {
    var box = $("chat-summary");
    if (!box) return;
    var payload = currentMeetingPayload();
    box.innerHTML = "";
    box.hidden = false;
    if (!payload) {
      box.appendChild(el("p", "side-empty", "진행 중인 회의가 없습니다. 자동 회의를 열면 핵심 결론·담당 배분·다음 할 일이 여기에 정리됩니다."));
      return;
    }
    box.appendChild(summaryCard(payload, { collapsed: !!state.summaryCollapsed }));
  }

  function openMeetModal(meetingId) {
    var meets = meetingIndex().filter(function (m) { return m.id === meetingId; });
    if (!meets.length) return;
    var rec = meets[0];
    var payload = meetingPayload(rec);
    var back = $("meet-modal");
    if (!back) {
      back = el("div", "modal-back");
      back.id = "meet-modal";
      back.innerHTML = '<div class="modal-card"><div class="modal-head"><div><h3 id="meet-modal-title"></h3><p id="meet-modal-sub"></p></div><button type="button" class="ghost-btn" id="meet-modal-close">닫기 ✕</button></div><div id="meet-modal-sum" class="meet-sum-wrap"></div><div class="kkfeed" id="meet-modal-feed"></div><div class="modal-foot" id="meet-modal-foot"></div></div>';
      document.body.appendChild(back);
      back.addEventListener("click", function (e) { if (e.target === back) closeMeetModal(); });
      $("meet-modal-close").addEventListener("click", closeMeetModal);
    }
    $("meet-modal-title").textContent = "🤝 " + payload.title;
    $("meet-modal-sub").textContent = payload.count + "명 참석 · " + payload.day + " " + payload.at + " · " + payload.total + "턴";
    var sumBox = $("meet-modal-sum");
    if (sumBox) {
      sumBox.innerHTML = "";
      sumBox.appendChild(summaryCard(payload, { collapsed: window.innerWidth < 900 }));
    }
    var feed = $("meet-modal-feed");
    feed.innerHTML = "";
    feed.appendChild(kkDay(payload.day || "회의"));
    payload.msgs.forEach(function (m) {
      feed.appendChild(pcMeetRow(m, rec));
    });
    $("meet-modal-foot").textContent = "회의 주제: " + payload.title + " · 참석 " + payload.count + "명 · 기록 " + payload.msgs.length + "건";
    back.classList.add("on");
    feed.scrollTop = feed.scrollHeight;
  }
  function closeMeetModal() {
    var back = $("meet-modal");
    if (back) back.classList.remove("on");
  }
  function pcMeetRow(m, rec) {
    var a = m.name ? { name: m.name, emoji: m.ico, title: m.title, color: m.c, ink: "#1f2530", border: m.c } : null;
    if (m.me) return kkMsg(ME_AGENT, m.text, { me: true, at: m.t, turn: m.turn, total: m.total });
    return kkMsg(a, m.text, { at: m.t, turn: m.turn, total: m.total, pending: !!m.pending, engine: m.engine, backup: !!m.backup });
  }

  function bindTopicChips() {
    var box = $("chat-topics");
    if (!box || box.getAttribute("data-bound")) return;
    box.setAttribute("data-bound", "1");
    box.addEventListener("click", function (e) {
      var chip = e.target.closest("[data-topic]");
      if (!chip) return;
      state.topicFilter = chip.getAttribute("data-topic");
      renderChat();
    });
  }
  document.addEventListener("click", function (e) {
    var sys = e.target.closest ? e.target.closest(".kksys[data-meeting]") : null;
    if (sys) openMeetModal(sys.getAttribute("data-meeting"));
  });

  function feedSignature() {
    return state.feed.map(function (i) {
      return i.id + ":" + i.status + ":" + (i.reply ? i.reply.length : 0);
    }).join("|");
  }

  function syncFeed() {
    if (!state.session) return Promise.resolve();
    setDot("busy");
    return api("/api/agent-chat/feed?limit=100").then(function (data) {
      state.feed = (data && data.items) || [];
      var added = state.feed.length - (state.feedCount || 0);
      state.feedCount = state.feed.length;
      var sig = feedSignature();
      if (sig !== state.feedSig) {
        state.feedSig = sig;
        if (state.tab === "chat") {
          if (!state.atBottom && added > 0) state.unseen += added;
          renderChat();
        }
      }
      setDot("on");
      autoAck(state.feed);
      renderOffice();
      if (state.tab === "office") pushFrameReplies();
    }).catch(function (err) {
      setDot("err");
    });
  }

  function sendChat(event) {
    event.preventDefault();
    var input = $("chat-input");
    var message = input.value.trim();
    if (!message) { input.focus(); return; }
    if (state.sending) { toast("이전 지시를 보내는 중이에요. 응답을 잠시만 기다려 주세요."); input.focus(); return; }
    if (state.mode !== "single" && state.participants.length < 2) {
      toast("회의는 참석자가 2명 이상이어야 합니다.", true);
      return;
    }
    /* @이름 으로 받는 사람 바꾸기 (1회 질문 모드) */
    var target = state.target;
    if (state.mode === "single") {
      var mention = message.match(/^@([^\s,]+)[,.]?\s+([\s\S]+)$/);
      if (mention) {
        var found = agentByName(mention[1]);
        if (found) {
          target = found.id;
          message = mention[2].trim();
          state.target = found.id;
          applyTarget();
          savePrefs();
        }
      }
    }
    var body;
    if (state.mode === "single") {
      body = { message: message, source: target, meeting_turns: 1 };
    } else if (state.mode === "delegate") {
      body = { message: message, delegate: true, participants: state.participants.slice(), meeting_turns: state.turns };
    } else {
      body = { message: message, participants: state.participants.slice(), meeting_turns: state.turns, source: "agent-room" };
    }
    state.sending = true;
    var sendBtn = $("chat-form").querySelector("button[type=submit]");
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = "보내는 중…"; }
    api("/api/muse-chat/send", { method: "POST", body: body })
      .then(function () {
        input.value = "";
        autoGrow(input);
        updateCharCount();
        state.atBottom = true;
        state.unseen = 0;
        return syncFeed();
      })
      .catch(function (err) {
        toast(err.message, true);
      })
      .then(function () {
        state.sending = false;
        if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = "보내기"; }
        if (input) input.focus();
      });
  }

  function updateCharCount() {
    var input = $("chat-input");
    var box = $("chat-count");
    if (input && box) box.textContent = input.value.length + "/" + (input.maxLength > 0 ? input.maxLength : 2000);
  }

  /* 화면에 띄운 답변은 확인 처리 (서버 저장소 정리) */
  function autoAck(items) {
    var ids = [];
    items.forEach(function (item) {
      if (item.status === "done" && !item.acked && !state.ackedIds[item.id]) {
        state.ackedIds[item.id] = true;
        ids.push(item.id);
      }
    });
    if (!ids.length) return;
    api("/api/muse-chat/ack", { method: "POST", body: { ids: ids } }).catch(function () {
      ids.forEach(function (id) { delete state.ackedIds[id]; });
    });
  }

  /* ────────────────────────────── ③ 7층 사옥 ────────────────────────────── */
  function agentActivity(id) {
    var pending = null;
    var last = null;
    for (var i = 0; i < state.feed.length; i += 1) {
      var item = state.feed[i];
      if (agentOf(item.source).id !== id) continue;
      if (item.status !== "done") {
        if (!pending) pending = item;
      } else if (!last || String(item.replied_at || "") >= String(last.replied_at || "")) {
        last = item;
      }
    }
    if (pending) {
      var label = Number(pending.turn_index) > 1
        ? "회의 " + pending.turn_index + "/" + pending.max_turns
        : "답변 작성 중";
      return { cls: "busy", label: label };
    }
    if (last && last.replied_at) {
      var at = new Date(last.replied_at).getTime();
      if (!isNaN(at) && Date.now() - at < ACTIVE_WINDOW_MS) {
        return { cls: "ok", label: "최근 응답 " + timeOf(last.replied_at) };
      }
    }
    return { cls: "idle", label: "대기" };
  }

  function floorActivity(floor) {
    var busy = false;
    var ok = false;
    floor.people.forEach(function (id) {
      var stateNow = agentActivity(id);
      if (stateNow.cls === "busy") busy = true;
      if (stateNow.cls === "ok") ok = true;
    });
    if (busy) return { cls: "busy", label: "가동 중" };
    if (ok) return { cls: "ok", label: "최근 응답" };
    return { cls: "idle", label: "대기" };
  }

  function personButton(agent) {
    var activity = agentActivity(agent.id);
    var btn = el("button", "person");
    btn.type = "button";
    btn.setAttribute("data-agent", agent.id);
    btn.style.setProperty("--agent-bg", agent.color);
    btn.style.setProperty("--agent-ink", agent.ink);
    btn.style.setProperty("--agent-line", agent.border);
    btn.appendChild(el("span", "person-avatar", agent.emoji));
    var text = el("span", "person-text");
    text.appendChild(el("span", "person-name", agent.name));
    var badge = el("span", "title-badge" + (agent.rank === "coo" ? " coo" : ""), shortTitle(agent));
    text.appendChild(badge);
    btn.appendChild(text);
    var status = el("span", "person-state " + activity.cls, activity.label);
    btn.appendChild(status);
    btn.title = agent.title + " · " + (agent.duty || agent.role) + " — 눌러서 바로 지시";
    return btn;
  }

  function floorCard(floor) {
    var card = el("article", "floor floor-" + floor.floor);
    card.setAttribute("data-floor", String(floor.floor));
    var no = el("div", "floor-no", floor.floor + "F");
    card.appendChild(no);

    var body = el("div", "floor-body");
    var head = el("div", "floor-head");
    head.appendChild(el("span", "floor-icon", floor.icon));
    head.appendChild(el("span", "floor-name", floor.name));
    if (floor.people.length) {
      var activity = floorActivity(floor);
      head.appendChild(el("span", "floor-status " + activity.cls, activity.label));
    }
    body.appendChild(head);

    var people = el("div", "floor-people");
    if (floor.ceo) {
      var ceo = el("div", "person ceo");
      ceo.appendChild(el("span", "person-avatar", "👑"));
      var ceoText = el("span", "person-text");
      ceoText.appendChild(el("span", "person-name", "대표님"));
      ceoText.appendChild(el("span", "title-badge ceo", "대표 (CEO)"));
      ceo.appendChild(ceoText);
      people.appendChild(ceo);
      var note = el("div", "floor-note", "지시는 총괄관리자(피클)에게 위임하면 팀별로 나뉘어 회의가 열립니다.");
      body.appendChild(people);
      body.appendChild(note);
    } else if (floor.lobby) {
      var lobby = el("div", "floor-note", "🚐 PV5 차박 쇼룸 · 체험단 라운지 · 방문객 안내 데스크 — 대표님 지시로 상세페이지·체험단을 돌립니다.");
      people.appendChild(lobby);
      body.appendChild(people);
    } else {
      floor.people.forEach(function (id) {
        people.appendChild(personButton(agentOf(id)));
      });
      body.appendChild(people);
    }

    var actions = el("div", "floor-actions");
    if (floor.ceo) {
      var delegate = el("button", "mini-btn strong", "👔 피클에게 위임");
      delegate.type = "button";
      delegate.setAttribute("data-floor-delegate", "1");
      actions.appendChild(delegate);
    } else if (floor.people.length === 1) {
      var order = el("button", "mini-btn", "업무 지시");
      order.type = "button";
      order.setAttribute("data-floor-order", floor.people[0]);
      actions.appendChild(order);
    } else if (floor.people.length > 1) {
      var lead = el("button", "mini-btn", "업무 지시");
      lead.type = "button";
      lead.setAttribute("data-floor-order", floor.people[0]);
      actions.appendChild(lead);
      var meet = el("button", "mini-btn strong", "부서 회의");
      meet.type = "button";
      meet.setAttribute("data-floor-meeting", String(floor.floor));
      actions.appendChild(meet);
    }
    if (actions.childNodes.length) body.appendChild(actions);
    card.appendChild(body);
    return card;
  }

  /* ══════════════ 7층 사옥 · 건축 단면 스테이지 ══════════════ */
  var OF = { X0: 200, X1: 900, TOP: 210, FH: 120, BASE: 1050, car: null, vw: 900 };
  var OF_SLOTS = { 7: [470], 6: [180], 5: [204, 398], 4: [300], 3: [318, 432, 546], 2: [176], 1: [] };
  var OF_ACC = { 7: "#ffb648", 6: "#a99bff", 5: "#ffd166", 4: "#ff8f8f", 3: "#7ee3ff", 2: "#b9c6ff", 1: "#ff9ec9" };

  function ofy(n) { return OF.TOP + (7 - n) * OF.FH; }
  function or(cls, x, y, w, h, r, st) { return '<rect class="' + cls + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + r + '"' + (st ? ' style="' + st + '"' : '') + '/>'; }
  function oc(cls, cx, cy, r, st) { return '<circle class="' + cls + '" cx="' + cx + '" cy="' + cy + '" r="' + r + '"' + (st ? ' style="' + st + '"' : '') + '/>'; }
  function oe(cls, cx, cy, rx, ry, st) { return '<ellipse class="' + cls + '" cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '"' + (st ? ' style="' + st + '"' : '') + '/>'; }
  function ol(cls, x1, y1, x2, y2, sw, st) { return '<line class="' + cls + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke-width="' + sw + '"' + (st ? ' style="' + st + '"' : '') + '/>'; }
  function op(cls, d, st) { return '<path class="' + cls + '" d="' + d + '"' + (st ? ' style="' + st + '"' : '') + '/>'; }
  function ot(x, y, size, txt, cls, st, more) {
    var sty = "", at = "";
    if (st) { if (st.indexOf("=") >= 0) at = st; else sty = st; }
    if (more) at = at ? at + " " + more : more;
    return '<text class="' + (cls || "o-lbt") + '" x="' + x + '" y="' + y + '" font-size="' + size + '"' + (sty ? ' style="' + sty + '"' : "") + (at ? " " + at : "") + ">" + esc(txt) + "</text>";
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }

  /* ── 사람 캐릭터 (미니앱과 같은 코드 · 헬퍼 이름만 단축) ── */
  var kr = or, kc = oc, ke = oe, kp = op, kl = ol;
  function kquota() { return null; }

  var HAND_ITEM = {
    pen: '<rect class="k-pen" x="-0.8" y="13.4" width="1.7" height="8.6" rx="0.85" transform="rotate(20)"/>',
    clip: '<rect x="-4.8" y="11.4" width="9.6" height="11.6" rx="1.5" fill="#e9f1ff" stroke="#9fb6cc" stroke-width=".6"/><rect x="-2.8" y="14.2" width="5.6" height="1" fill="#93a9c4"/><rect x="-2.8" y="16.6" width="5.6" height="1" fill="#93a9c4"/><rect x="-2.2" y="10" width="4.4" height="2.2" rx=".7" fill="#6d849f"/>',
    tab: '<rect x="-5.2" y="10.4" width="10.4" height="12" rx="1.7" fill="#20334a" stroke="#7fb2ff" stroke-width=".7"/><rect x="-3.8" y="12.4" width="7.6" height="7.2" rx="1" fill="#4fd8ff" opacity=".45"/>',
    phone: '<rect x="-2.5" y="10.8" width="5.2" height="9" rx="1.3" fill="#1a2534" stroke="#8fa3bd" stroke-width=".6"/><rect x="-1.5" y="12.4" width="3.2" height="5" rx=".7" fill="#8ce1ff" opacity=".6"/>',
    clap: '<rect x="-4.8" y="11.4" width="10.4" height="6.6" rx="1.1" fill="#1c1c22" stroke="#e63946" stroke-width=".8"/><line x1="-4.8" y1="12" x2="5.6" y2="12" stroke="#e6e6e6" stroke-width="1.1" stroke-dasharray="1.5 1.3"/>',
    mag: '<circle cx="1.4" cy="16.6" r="2.8" fill="none" stroke="#cfe0ef" stroke-width="1.2"/><line x1="-.6" y1="18.6" x2="-2.8" y2="20.6" stroke="#cfe0ef" stroke-width="1.3"/>',
    chart: '<rect x="-4.8" y="11.4" width="10" height="9" rx="1.3" fill="#101c2b" stroke="#d8b25a" stroke-width=".6"/><rect x="-3.2" y="15" width="1.5" height="3.4" fill="#57e0a6"/><rect x="-.9" y="13.5" width="1.5" height="4.9" fill="#ffd166"/><rect x="1.4" y="14.4" width="1.5" height="4" fill="#d8b25a"/>',
    radio: '<rect x="-2.4" y="10" width="4.8" height="8.2" rx="1.1" fill="#151b26" stroke="#8fa3bd" stroke-width=".6"/><line x1="1.3" y1="9.8" x2="1.3" y2="5.6" stroke="#8fa3bd" stroke-width=".9"/><circle cx="0" cy="12.4" r="1" fill="#57e0a6"/>'
  };
  var LOOK_ALIAS = { "agent-room": "muse", "trend-hunter": "hunter", "quant-cfo": "quant", "viral-marketer": "viral", "shorts-pd": "shorts" };

/* ═══════════════════════════════════════════════════════════════
   사람 캐릭터 (feet at x,by) — 브랜드 컬러 의상 · 헤어 · 얼굴
   두 사본(폰 미니앱 / PC 웹)이 같은 코드를 쓴다.
   ═══════════════════════════════════════════════════════════════ */
function hxh(c){ c=String(c||'#888').replace('#',''); if(c.length===3) c=c[0]+c[0]+c[1]+c[1]+c[2]+c[2]; return c; }
function hmix(a,b,t){ a=hxh(a); b=hxh(b);
  function m(i){ var v=Math.round(parseInt(a.substr(i,2),16)+(_b(i)-parseInt(a.substr(i,2),16))*t); return (v<0?0:v>255?255:v).toString(16).length<2?'0'+(v<0?0:v>255?255:v).toString(16):(v<0?0:v>255?255:v).toString(16); }
  function _b(i){ return parseInt(b.substr(i,2),16); }
  return '#'+m(0)+m(2)+m(4);
}
function hdark(c,t){ return hmix(c,'#080c13',t===undefined?0.38:t); }
function hlite(c,t){ return hmix(c,'#ffffff',t===undefined?0.3:t); }

/* 의상·헤어 프리셋 (브랜드 컬러) */
var LOOK = {
  ceo:     {c:'#22304a', c2:'#33456a', hair:'#20242e', hs:'dandy', tie:'#ffd166', item:'pen',  pants:'#1b2436'},
  pickle:  {c:'#2fbf8f', c2:'#1d9970', hair:'#2a2230', hs:'short', glasses:'round', item:'clip', pants:'#1f3b34'},
  gemini:  {c:'#6f7ff0', c2:'#9b72f0', hair:'#221d2e', hs:'bob',   item:'tab',  grad:true, pants:'#2b2f55'},
  muse:    {c:'#e86fb8', c2:'#a86cf0', hair:'#3a2334', hs:'beret', hatC:'#f7b3d8', item:'pen', pants:'#3a2a44'},
  viral:   {c:'#ff7a4d', c2:'#e0562b', hair:'#2a2230', hs:'curly', hood:true, item:'phone', shoe:'#f2f4f8', pants:'#2a3040'},
  shorts:  {c:'#e63946', c2:'#1c1c22', hair:'#1e1b24', hs:'short', phones:true, item:'clap', pants:'#1c1f27'},
  claude:  {c:'#c9744e', c2:'#a3562f', hair:'#33281f', hs:'short', glasses:'round', knit:true, item:'pen', pants:'#3a2f26'},
  hunter:  {c:'#2fb8b0', c2:'#1c8b86', hair:'#2a2230', hs:'cap',   hatC:'#173e40', item:'mag', pants:'#243b3a'},
  quant:   {c:'#464f61', c2:'#2c323d', hair:'#20242e', hs:'short', tie:'#d8b25a', item:'chart', pants:'#2c323d'},
  security:{c:'#1f3557', c2:'#16273f', hair:'#20242e', hs:'cap',   hatC:'#101d31', skin:'#e8bd93', radio:true, badge:true, item:'radio', pants:'#141d2c'}
};

/* 사람 1명 SVG (그룹). o = LOOK 항목 + {sit,cls,id,d,hand,job,shirt} */
/* ── 구조 원칙 ────────────────────────────────────────────────
   · 좌표는 발끝(바닥에 닿는 점) = (0,0), 위로 갈수록 음수.
   · CSS 애니메이션이 걸리는 그룹(.khead, .karm)에는 transform 속성을
     절대 주지 않는다 — CSS transform 이 속성값을 덮어써 위치가 날아간다.
     위치는 바깥 래퍼 <g transform="translate(...)"> 가 맡는다.
   · 비율: 서기 키 61 · 머리 12(1/5) · 어깨 -46.8 · 허리 -24.8
           앉기 골반 -16 · 어깨 -38 · 머리 -46.4, 발은 바닥(0)에 붙는다.
   ──────────────────────────────────────────────────────────── */
function personSVG(x, by, o){
  o = o || {};
  var c = o.c || '#5b7290', c2 = o.c2 || hdark(c,.4), c3 = hlite(c,.34);
  var hair = o.hair || '#2a2230', skin = o.skin || '#f0c9a2';
  var shirt = o.shirt || '#eef3fb', pants = o.pants || hdark(c,.55), shoe = o.shoe || '#141a24';
  var sit = !!o.sit;
  var hip = sit ? -16 : -26.4;    /* 골반 */
  var sh  = hip - 21;             /* 어깨선 */
  var hd  = sh - 8.4;             /* 머리 중심 */
  var HS  = 0.78;                 /* 머리 배율 */
  var SX  = 8.1;                  /* 어깨 반폭 */
  var CX  = 7.5;                  /* 가슴 */
  var WX  = 6.6;                  /* 허리 */
  var HX  = 7.2;                  /* 골반 */
  var g = '<g class="kfig kperson ' + (o.cls || '') + '"' + (o.id ? ' data-agent="' + o.id + '"' : '') + (o.d !== undefined ? ' style="animation-delay:' + o.d + 's"' : '') + ' transform="translate(' + x + ',' + by + ')">';

  g += ke('k-sh', 0, 0, 10, 2.2);
  if (sit) { g += kr('k-fur2', -8.2, hip - 7, 16.4, 24, 4); }

  /* 다리 · 신발 (발끝이 정확히 0) */
  if (sit) {
    g += kr('k-ptrouser', -5.4, -13.2, 4.6, 10.4, 2, 'fill:' + pants);
    g += kr('k-ptrouser', 0.8, -13.2, 4.6, 10.4, 2, 'fill:' + pants);
    g += kr('k-ptrouser', -7.4, hip - 2.6, 14.8, 6, 2.6, 'fill:' + pants);   /* 허벅지 */
    g += kr('k-pshoe', -6, -2.8, 6.4, 2.8, 1.1, 'fill:' + shoe);
    g += kr('k-pshoe', -0.4, -2.8, 6.4, 2.8, 1.1, 'fill:' + shoe);
  } else {
    g += kr('k-ptrouser', -5.6, -25.4, 4.7, 22.8, 2.1, 'fill:' + pants);
    g += kr('k-ptrouser', 0.9, -25.4, 4.7, 22.8, 2.1, 'fill:' + pants);
    g += kr('k-pshoe', -6.2, -2.9, 6.6, 2.9, 1.2, 'fill:' + shoe);
    g += kr('k-pshoe', -0.4, -2.9, 6.6, 2.9, 1.2, 'fill:' + shoe);
  }

  /* 목 */
  g += kr('k-pskin', -2.2, sh - 3.6, 4.4, 5.6, 1.5, 'fill:' + hdark(skin, .06));

  /* 골반 (바지) */
  g += kr('k-ptrouser', -HX - 0.3, hip - 2, (HX + 0.3) * 2, 5, 2, 'fill:' + pants);

  /* 몸통 — 어깨 → 가슴 → 허리 → 골반 (재킷·니트·후드) */
  var body = 'M' + (-SX) + ' ' + (sh + 2.4) +
    ' Q' + (-SX - 0.5) + ' ' + (sh - 1.4) + ' ' + (-SX + 2.6) + ' ' + (sh - 1.9) +
    ' Q-4.2 ' + (sh - 2.2) + ' 0 ' + (sh - 2) +
    ' Q4.2 ' + (sh - 2.2) + ' ' + (SX - 2.6) + ' ' + (sh - 1.9) +
    ' Q' + (SX + 0.5) + ' ' + (sh - 1.4) + ' ' + SX + ' ' + (sh + 2.4) +
    ' Q' + (CX + 0.2) + ' ' + (sh + 8.6) + ' ' + (WX + 0.2) + ' ' + (hip - 7) +
    ' Q' + (WX + 0.5) + ' ' + (hip - 2.6) + ' ' + HX + ' ' + (hip + 0.6) +
    ' L' + (-HX) + ' ' + (hip + 0.6) +
    ' Q' + (-WX - 0.5) + ' ' + (hip - 2.6) + ' ' + (-WX - 0.2) + ' ' + (hip - 7) +
    ' Q' + (-CX - 0.2) + ' ' + (sh + 8.6) + ' ' + (-SX) + ' ' + (sh + 2.4) + ' Z';
  g += kp('k-pcoat', body, 'fill:' + c);
  if (o.grad) g += kp('k-pcoat2', 'M0 ' + (sh - 2) + ' Q4.2 ' + (sh - 2.2) + ' ' + (SX - 2.6) + ' ' + (sh - 1.9) + ' Q' + (SX + 0.5) + ' ' + (sh - 1.4) + ' ' + SX + ' ' + (sh + 2.4) + ' Q' + (CX + 0.2) + ' ' + (sh + 8.6) + ' ' + (WX + 0.2) + ' ' + (hip - 7) + ' Q' + (WX + 0.5) + ' ' + (hip - 2.6) + ' ' + HX + ' ' + (hip + 0.6) + ' L0 ' + (hip + 0.6) + ' Z', 'fill:' + c2 + ';opacity:.75');

  if (o.hood) {
    g += kp('k-phood', 'M-6.8 ' + (sh + 2.6) + ' Q-8.2 ' + (sh - 5.2) + ' 0 ' + (sh - 5.8) + ' Q8.2 ' + (sh - 5.2) + ' 6.8 ' + (sh + 2.6) + ' Q3.8 ' + (sh + 0.2) + ' 0 ' + (sh + 0.4) + ' Q-3.8 ' + (sh + 0.2) + ' -6.8 ' + (sh + 2.6) + ' Z', 'fill:' + c2);
    g += kp('k-pstring', 'M-2.6 ' + (sh + 1.6) + ' L-3 ' + (sh + 7.4) + ' M2.6 ' + (sh + 1.6) + ' L3 ' + (sh + 7.4), 'stroke:' + shirt + ';stroke-width:.8;fill:none;opacity:.7');
  }
  if (o.knit) {
    g += kp('k-pneck', 'M-3.6 ' + (sh + 1) + ' Q0 ' + (sh + 4.2) + ' 3.6 ' + (sh + 1), 'stroke:' + c3 + ';stroke-width:1.3;fill:none');
    g += kp('k-pstitch', 'M-6.2 ' + (sh + 8.4) + ' Q0 ' + (sh + 9.9) + ' 6.2 ' + (sh + 8.4) + ' M-6.5 ' + (sh + 12.8) + ' Q0 ' + (sh + 14.2) + ' 6.5 ' + (sh + 12.8), 'stroke:' + c2 + ';stroke-width:.7;fill:none;opacity:.6');
  } else if (!o.hood) {
    /* 셔츠 V + 라펠 */
    g += kp('k-pshirt', 'M-3.2 ' + (sh + 0.6) + ' L0 ' + (sh + 6.8) + ' L3.2 ' + (sh + 0.6) + ' Q0 ' + (sh - 1.5) + ' -3.2 ' + (sh + 0.6) + ' Z', 'fill:' + shirt);
    g += kp('k-plapel', 'M-3.5 ' + (sh + 0.8) + ' L-1 ' + (sh + 6.4) + ' L-3.9 ' + (sh + 9.6) + ' L-6.4 ' + (sh + 2.2) + ' Z', 'fill:' + c2);
    g += kp('k-plapel', 'M3.5 ' + (sh + 0.8) + ' L1 ' + (sh + 6.4) + ' L3.9 ' + (sh + 9.6) + ' L6.4 ' + (sh + 2.2) + ' Z', 'fill:' + c2);
    if (o.tie) {
      g += kr('k-ptie', -1.2, sh + 0.4, 2.4, 2.2, .7, 'fill:' + o.tie);
      g += kp('k-ptie', 'M-1.3 ' + (sh + 2.4) + ' L1.3 ' + (sh + 2.4) + ' L.6 ' + (sh + 7.6) + ' L0 ' + (sh + 9.2) + ' L-.6 ' + (sh + 7.6) + ' Z', 'fill:' + o.tie);
    }
  }
  /* 밑단 라인 */
  g += kp('k-phem', 'M' + (-(HX - 0.5)) + ' ' + (hip - 0.2) + ' L' + (HX - 0.5) + ' ' + (hip - 0.2), 'stroke:' + hdark(c, .28) + ';stroke-width:.9;opacity:.45');
  if (o.badge) g += kr('k-pbadge', -5.4, sh + 4.6, 3.2, 2.4, .5, 'fill:#ffd166') + kc('k-pbadgedot', -3.8, sh + 5.8, .5, 'fill:#7a4a06');
  if (o.radio) {
    g += kr('k-pradio', 3, hip - 6.4, 2.8, 4.4, .8, 'fill:#151b26');
    g += kl('k-pantenna', 4.4, hip - 6.6, 4.4, hip - 12, .8, 'stroke:#8fa3bd');
    g += kc('k-pradled', 5.1, hip - 5, .5, 'fill:#57e0a6');
  }

  /* 팔 — 위치는 래퍼가, 회전은 안쪽 .karm 이 맡는다 (어깨에서 시작) */
  var armL = '<g class="karmwrap" transform="translate(-' + (SX + 0.9) + ',' + (sh + 1.1) + ')"><g class="karm karm-l"><rect class="k-parm" x="-1.9" y="0" width="3.8" height="13.2" rx="1.9" style="fill:' + hlite(c,.1) + ';stroke:' + hdark(c,.42) + ';stroke-width:.45"/><rect class="k-pcuff" x="-1.9" y="11.4" width="3.8" height="1.8" rx=".9" style="fill:' + hdark(c,.28) + '"/><circle class="k-phand" cx="0" cy="14.4" r="2.3"/></g></g>';
  var armR = '<g class="karmwrap" transform="translate(' + (SX + 0.9) + ',' + (sh + 1.1) + ')"><g class="karm karm-r"><rect class="k-parm" x="-1.9" y="0" width="3.8" height="13.2" rx="1.9" style="fill:' + hlite(o.grad ? c2 : c,.1) + ';stroke:' + hdark(o.grad ? c2 : c,.42) + ';stroke-width:.45"/><rect class="k-pcuff" x="-1.9" y="11.4" width="3.8" height="1.8" rx=".9" style="fill:' + hdark(o.grad ? c2 : c,.28) + '"/><circle class="k-phand" cx="0" cy="14.4" r="2.3"/>' + (o.hand || '') + '</g></g>';
  g += armL + armR;

  /* 머리 — 위치·배율은 래퍼, 흔들림은 안쪽 .khead */
  g += '<g transform="translate(0,' + hd + ') scale(' + HS + ')"><g class="khead">';
  g += kc('k-pskin', -7.1, .9, 1.6, 'fill:' + skin) + kc('k-pskin', 7.1, .9, 1.6, 'fill:' + skin);
  g += kc('k-pskin', 0, 0, 7.6, 'fill:' + skin);
  /* 얼굴 */
  g += kc('k-peye', -2.9, -.4, 1.05) + kc('k-peye', 2.9, -.4, 1.05);
  g += kc('k-peyew', -2.6, -.9, .34) + kc('k-peyew', 3.2, -.9, .34);
  g += kp('k-pbrow', 'M-4.4 -3.1 q1.5 -.9 3 -.3 M1.4 -3.4 q1.5 -.6 3 .3', 'stroke:' + hdark(hair,.05) + ';stroke-width:.9;fill:none;stroke-linecap:round');
  g += kp('k-pmouth', 'M-2.2 2.7 Q0 4.3 2.2 2.7', 'stroke:#8d4a3c;stroke-width:.9;fill:none;stroke-linecap:round');
  g += kp('k-pnose', 'M-.2 1 L0 1.8', 'stroke:' + hdark(skin,.22) + ';stroke-width:.6;fill:none;stroke-linecap:round');
  /* 헤어 */
  g += hairSVG(o, hair, c2);
  /* 안경 */
  if (o.glasses === 'round') {
    g += kc('k-pglass', -3, -.4, 2.6, 'fill:none') + kc('k-pglass', 3, -.4, 2.6, 'fill:none');
    g += kl('k-pglass', -.4, -.4, .4, -.4, .8) + kl('k-pglass', -5.6, -.7, -7.3, -1.3, .8) + kl('k-pglass', 5.6, -.7, 7.3, -1.3, .8);
  } else if (o.glasses === 'square') {
    g += kr('k-pglass', -5.6, -2.7, 5.2, 4.6, 1.3, 'fill:none') + kr('k-pglass', .4, -2.7, 5.2, 4.6, 1.3, 'fill:none');
    g += kl('k-pglass', -.4, -.9, .4, -.9, .8) + kl('k-pglass', -5.6, -1, -7.3, -1.4, .8) + kl('k-pglass', 5.6, -1, 7.3, -1.4, .8);
  }
  if (o.phones) {
    g += kp('k-pband', 'M-8.2 -5.4 Q0 -13 8.2 -5.4', 'stroke:#171b24;stroke-width:2.2;fill:none');
    g += kr('k-pcup', -10, -5.2, 3.8, 6.2, 1.7, 'fill:#e63946') + kr('k-pcup', 6.2, -5.2, 3.8, 6.2, 1.7, 'fill:#e63946');
  }
  g += '</g></g>';

  if (o.job) g += '<text class="kjob" x="16.5" y="' + (hd + 2) + '" font-size="12.5" text-anchor="middle">' + o.job + '</text>';
  var q = o.id ? kquota(o.id) : null;
  if (q) {
    var qw = Math.max(30, q.t.length * 6.2 + 12);
    g += '<g class="kq"><rect class="k-qbg" x="' + (-qw / 2) + '" y="' + (sh - 33) + '" width="' + qw + '" height="13" rx="6.5" style="stroke:' + q.c + '"/><text class="k-qtx" x="0" y="' + (sh - 23) + '" font-size="9.5" text-anchor="middle" style="fill:' + q.c + '">' + q.t + '</text></g>';
  }
  g += '</g>';
  return g;
}

function hairSVG(o, hair, c2) {
  var hs = o.hs || 'short', s = '';
  if (hs === 'dandy') {
    s += kp('k-phair', 'M-7.5 -1.4 Q-8.4 -9.2 .4 -9.5 Q8.4 -9.2 7.5 -1.4 Q6.2 -4.6 3.1 -5.9 Q0 -7.1 -3.3 -5.4 Q-6.3 -3.9 -7.5 -1.4 Z', 'fill:' + hair);
    s += kp('k-phair2', 'M-2 -8.8 Q-4.4 -6.4 -3.4 -4.4 Q-1 -6.4 .6 -8.6 Z', 'fill:' + hlite(hair,.18));
  } else if (hs === 'bob') {
    s += kp('k-phair', 'M-7.7 -1 Q-8.7 -9.4 0 -9.6 Q8.7 -9.4 7.7 -1 L7.2 4.4 Q6.4 -1.6 6.2 -3.4 Q3.4 -6.9 0 -7.1 Q-3.4 -6.9 -6.2 -3.4 Q-6.4 -1.6 -7.2 4.4 Z', 'fill:' + hair);
  } else if (hs === 'curly') {
    s += kp('k-phair', 'M-7.3 -1.6 Q-8 -8.6 0 -8.8 Q8 -8.6 7.3 -1.6 Q5.2 -4.6 0 -4.9 Q-5.2 -4.6 -7.3 -1.6 Z', 'fill:' + hair);
    s += kc('k-phair', -4.6, -7.4, 3.6) + kc('k-phair', 4.6, -7.4, 3.6) + kc('k-phair', 0, -9.1, 3.9);
  } else if (hs === 'bun') {
    s += kp('k-phair', 'M-7.4 -1.4 Q-8 -8.8 0 -9 Q8 -8.8 7.4 -1.4 Q5.2 -4.6 0 -4.9 Q-5.2 -4.6 -7.4 -1.4 Z', 'fill:' + hair);
    s += kc('k-phair', 0, -10.4, 2.9);
  } else {
    s += kp('k-phair', 'M-7.4 -1.6 Q-8 -8.8 0 -9 Q8 -8.8 7.4 -1.6 Q5.2 -4.8 0 -5.1 Q-5.2 -4.8 -7.4 -1.6 Z', 'fill:' + hair);
  }
  var hatC = o.hatC || '#1b2330';
  if (hs === 'beret') {
    s += '<ellipse class="k-phat" cx=".6" cy="-7.2" rx="8.5" ry="4.3" fill="' + hatC + '"/>';
    s += kc('k-phat', 1.6, -11.1, 1.2, 'fill:' + hatC) + kp('k-phat', 'M-8 -6.4 Q0 -4.2 8 -6.4 L7.6 -5 Q0 -2.8 -7.6 -5 Z', 'fill:' + hdark(hatC,.22));
  } else if (hs === 'cap') {
    s += kp('k-phat', 'M-7.9 -3 Q-8.6 -9.6 0 -9.8 Q8.6 -9.6 7.9 -3 Z', 'fill:' + hatC);
    s += kr('k-phat', -10.4, -3.8, 12.6, 2.4, 1.2, 'fill:' + hdark(hatC,.18));
    s += kc('k-phat', 0, -9.6, 1.1, 'fill:' + hlite(hatC,.2));
    if (o.badge) s += kr('k-phat', 2.4, -7.6, 3.4, 2.4, .6, 'fill:#ffd166');
  }
  return s;
}


  /* ── 1층 보안팀장 (릴레이 직원이 아니라 화면 전용) ── */
  var SECURITY_AGENT = {
    id: "security", name: "보안팀장", emoji: "🛡️", role: "사옥 출입 통제·계정 보안·자료 감시",
    title: "사옥·계정 보안팀장", rank: "lead", rank_label: "보안", duty: "출입 통제 · 2단계 인증 · 자료 무단복제 감시",
    color: "#d6f0fb", ink: "#0c4a63", border: "#a8dff2", order: 90, mode: "local", meeting: false, aliases: [],
    floor: 1, local: true
  };
  var SEC_ROWS = [
    "출입 통제 · 정문·엘리베이터 잠금 정상, 방문자 확인 중",
    "계정 보안 · 리틀리·인스타·스레드·유튜브 2단계 인증 ON, 금고 키 보관 정상",
    "자료 감시 · 전자책·템플릿 무단 복제·저작권 침해 0건"
  ];
  var SEC_TASK = "보안팀장한테 1층 출입 통제랑 리틀리·인스타·스레드·유튜브 계정 2단계 인증·금고 키·자료 무단복제 감시 상태 점검해서 이상 유무 보고하게 해 줘";

  var PROV_CODE = { groq: "GRQ", github_models: "GHM", openrouter: "OR", anthropic: "CLD", gemini_rest: "GEM" };

  function ofQuota(agent) {
    if (!agent) return null;
    var v = agent.quota_remaining_pct;
    var src = agent.quota_source;
    if (src !== "unavailable" && typeof v === "number" && isFinite(v)) {
      var pct = Math.max(0, Math.min(100, Math.round(v)));
      return { t: pct + "%", c: pct >= 80 ? "#57e0a6" : pct >= 30 ? "#ffd166" : "#ff5f5f", live: true, tone: "live" };
    }
    if (agent.id === "pickle") return { t: "가용", c: "#57e0a6", live: false, tone: "ok" };
    if (agent.id === "agent-room") return { t: "외부", c: "#93a9c4", live: false, tone: "mute" };
    var prov = String(agent.provider || "");
    if (prov && prov !== "polling" && prov !== "human") {
      /* 별도 크레딧 엔진(그록·GitHub Models·OpenRouter·키 없는 Claude) — 제미나이 %를 붙이지 않는다 */
      return { t: (PROV_CODE[prov] || "AI") + " 별도", c: "#93a9c4", live: false, tone: "mute" };
    }
    return null;
  }

  function ofFigure(x, by, agent, opt) {
    opt = opt || {};
    var id = agent ? agent.id : "";
    var key = LOOK_ALIAS[id] || id;
    var st = {}, k;
    if (LOOK[key]) { for (k in LOOK[key]) st[k] = LOOK[key][k]; }
    if (!LOOK[key]) { st.c = (agent && agent.color) || "#5b7290"; st.hs = "short"; }
    if (opt.hs) st.hs = opt.hs;
    st.hand = opt.hand || HAND_ITEM[st.item] || "";
    st.sit = !!opt.sit;
    st.cls = opt.cls || "";
    st.id = "";
    st.job = agent ? agent.emoji : "";
    var s = '<g class="ofig" data-pick="' + id + '">'
      + '<rect class="o-fig-hit" x="' + (x - 15) + '" y="' + (by - 66) + '" width="30" height="68"/>'
      + personSVG(x, by, st);
    var q = ofQuota(agent);
    if (q) {
      var qw = Math.max(30, q.t.length * 6.4 + 12);
      s += '<g class="ofq"><rect class="o-qbg" x="' + (x - qw / 2) + '" y="' + (by - 84) + '" width="' + qw + '" height="13" rx="6.5" style="stroke:' + q.c + '"/><text class="o-qtx" x="' + x + '" y="' + (by - 74) + '" font-size="9.5" text-anchor="middle" style="fill:' + q.c + '">' + q.t + "</text></g>";
    }
    s += "</g>";
    return s;
  }

  function ofDefs() {
    return '<linearGradient id="oSky" x1="0" y1="0" x2="0" y2="1"><stop class="s1" offset="0" stop-color="#050a14"/><stop class="s2" offset=".55" stop-color="#0a1524"/><stop class="s3" offset="1" stop-color="#16263b"/></linearGradient>' +
      '<linearGradient id="oWall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16233a"/><stop offset="1" stop-color="#0a121f"/></linearGradient>' +
      '<linearGradient id="oSlab" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c4260"/><stop offset="1" stop-color="#152238"/></linearGradient>' +
      '<linearGradient id="oGlass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fc6ea" stop-opacity=".2"/><stop offset=".5" stop-color="#6f9cc4" stop-opacity=".08"/><stop offset="1" stop-color="#a8cbe8" stop-opacity=".18"/></linearGradient>' +
      '<radialGradient id="oAura" cx="50%" cy="46%" r="52%"><stop offset="0" stop-color="#5a9bd6" stop-opacity=".22"/><stop offset=".55" stop-color="#3f6d9e" stop-opacity=".09"/><stop offset="1" stop-color="#2f5680" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="oMoon" cx="36%" cy="32%" r="72%"><stop offset="0" stop-color="#fffdf3"/><stop offset=".62" stop-color="#fff0cd"/><stop offset="1" stop-color="#ffdc9a"/></radialGradient>' +
      '<radialGradient id="oGlow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffe6b6" stop-opacity=".26"/><stop offset="1" stop-color="#ffe6b6" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="oCove" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe3b0" stop-opacity=".26"/><stop offset="1" stop-color="#ffe3b0" stop-opacity="0"/></linearGradient>' +
      '<filter id="oNeon" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
  }

  function ofSky() {
    var s = or("o-sky", -700, -60, 2900, 1330, 0), i, seed = 11, st = "", x, y, r;
    for (i = 0; i < 110; i++) {
      seed = (seed * 9301 + 49297) % 233280; x = -260 + (seed / 233280) * 2200;
      seed = (seed * 9301 + 49297) % 233280; y = 10 + (seed / 233280) * 620;
      seed = (seed * 9301 + 49297) % 233280; r = 0.8 + (seed / 233280) * 1.6;
      st += '<circle class="o-star" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(2) + '" style="animation-delay:-' + ((i % 11) * 0.6).toFixed(1) + 's"/>';
    }
    s += "<g>" + st + "</g>";
    s += or("o-aura", -160, -60, 1330, 1290, 0);
    s += '<g class="o-sunlayer" id="ofSun" transform="translate(830,44)">'
      + oc("o-sunglow", 0, 0, 118) + oc("o-sunglow", 0, 0, 66, "opacity:.2") + oc("o-sun", 0, 0, 40) + "</g>";
    s += '<g class="o-moonlayer" id="ofMoon" transform="translate(828,52)">'
      + oc("o-moonglow", 0, 0, 72) + oc("o-moon", 0, 0, 26) + oc("o-moonshade", 10, -7, 23) + "</g>";
    s += '<g class="o-cloudlayer">';
    s += oe("o-cloud", 300, 120, 78, 20) + oe("o-cloud", 348, 110, 54, 17) + oe("o-cloud", 258, 128, 44, 13);
    s += oe("o-cloud", 980, 190, 92, 22) + oe("o-cloud", 1032, 178, 60, 17) + oe("o-cloud", 930, 198, 48, 13);
    s += oe("o-cloud", 60, 230, 84, 19) + oe("o-cloud", 108, 218, 52, 15);
    s += oe("o-cloud", 620, 60, 96, 22) + oe("o-cloud", 672, 48, 62, 18);
    s += oe("o-cloud", 150, 96, 74, 18) + oe("o-cloud", 196, 86, 48, 14);
    s += oe("o-cloud", 1180, 96, 86, 20) + oe("o-cloud", 1236, 86, 54, 15);
    s += "</g>";
    s += or("o-wxdusk", -700, -60, 2900, 1330, 0);
    return s;
  }

  function ofWeather() {
    var s = "", i, sx, sy, r, seed = 7;
    s += '<g class="o-rainlayer">';
    for (i = 0; i < 72; i++) {
      seed = (seed * 1103 + 7919) % 99991; sx = -680 + (seed % 2700);
      seed = (seed * 1103 + 7919) % 99991; sy = -40 + (seed % 1180);
      s += ol("o-rain", sx, sy, sx + 3.2, sy + 12, 1.1, "animation-delay:-" + ((i % 13) * 0.085).toFixed(2) + "s");
    }
    s += "</g>";
    s += '<g class="o-snowlayer">';
    for (i = 0; i < 54; i++) {
      seed = (seed * 1103 + 7919) % 99991; sx = -680 + (seed % 2700);
      seed = (seed * 1103 + 7919) % 99991; sy = -40 + (seed % 1120);
      r = 1.1 + ((seed % 7) * 0.32);
      s += '<circle class="o-flake" cx="' + sx.toFixed(1) + '" cy="' + sy.toFixed(1) + '" r="' + r.toFixed(1) + '" style="animation-delay:-' + ((i % 11) * 0.8).toFixed(2) + 's;animation-duration:' + (7 + (i % 5)) + 's"/>';
    }
    s += "</g>";
    s += '<g class="o-falllayer">';
    for (i = 0; i < 28; i++) {
      seed = (seed * 1103 + 7919) % 99991; sx = -380 + (seed % 1960);
      seed = (seed * 1103 + 7919) % 99991; sy = -30 + (seed % 900);
      s += '<path class="o-petal" d="M' + sx + " " + sy + ' q3.2 -2.2 6.4 0 q-3.2 2.2 -6.4 0 Z" style="animation-delay:-' + ((i % 13) * 0.75).toFixed(2) + 's;animation-duration:' + (9 + (i % 6)) + 's"/>';
    }
    s += "</g>";
    return s;
  }

  function ofCity() {
    var b = [[86, 352], [54, 214], [104, 436], [60, 268], [92, 486], [68, 246], [116, 382], [56, 296], [96, 452], [72, 232], [108, 376], [64, 268], [94, 404], [78, 318], [122, 438], [66, 248], [100, 358], [74, 288], [112, 420], [80, 302], [70, 226], [98, 330], [62, 262], [90, 392]];
    var s = "", x = -360, i, j, k, w, h;
    for (i = 0; i < b.length; i++) {
      w = b[i][0]; h = b[i][1];
      s += or("o-city", x, 1156 - h, w, h, 1);
      for (j = 0; j < Math.floor((h - 16) / 24); j++) {
        for (k = 0; k < 3; k++) {
          if (((i * 7 + j * 5 + k * 3) % 9) < 3) s += or("o-win", x + 9 + k * ((w - 20) / 3), 1156 - h + 12 + j * 24, 7, 9, 1, "animation-delay:-" + ((i + j + k) % 8) + "s");
        }
      }
      x += w + 13;
      if (x > 1980) break;
    }
    return s;
  }

  function ofTree(x, base, h) {
    var s = "", i;
    s += oe("o-sh", x, base + 2, h * 0.42, 4);
    s += oe("o-snowcap", x, base - h * 0.9, h * 0.2, 2.6);
    s += or("o-trunk", x - 2.4, base - h * 0.4, 4.8, h * 0.4, 2);
    for (i = 0; i < 3; i++) s += oc("o-tree", x + ((i % 2) ? 5 : -5), base - h * 0.52 - i * 5, h * 0.2);
    s += oc("o-tree", x, base - h * 0.76, h * 0.22);
    return s;
  }
  function ofLamp(x, base) {
    return or("o-trunk", x - 2.2, base - 150, 4.4, 150, 2) +
      op("o-fur2", "M" + (x - 2) + " " + (base - 148) + " Q" + (x - 16) + " " + (base - 162) + " " + (x - 22) + " " + (base - 152) + " L" + (x - 16) + " " + (base - 146) + " Q" + (x - 8) + " " + (base - 152) + " " + (x - 2) + " " + (base - 144) + " Z") +
      oc("o-lampglow", x - 22, base - 150, 18) + oc("o-lampbulb", x - 22, base - 150, 3.4);
  }

  function ofCarVeh(x, y, color, flip, dur, delay) {
    var s = '<g transform="translate(' + x + "," + y + ')"><g class="o-vcar' + (flip ? " rev" : "") + '" style="animation-duration:' + dur + 's;animation-delay:' + delay + 's">';
    s += "<g" + (flip ? ' transform="scale(-1,1)"' : "") + ">";
    s += or("o-carbody", 0, -13, 46, 10.5, 3.2, "fill:" + color);
    s += or("o-carbody", 11, -20, 24, 9, 2.8, "fill:" + hlite(color, 0.14));
    s += or("o-carglass", 13.4, -18.6, 19, 6.2, 1.6);
    s += or("o-cartire", 8, -4.6, 7.2, 5.4, 2.6) + or("o-cartire", 30.6, -4.6, 7.2, 5.4, 2.6);
    s += oc("o-carhead", 45, -8.6, 1.9) + oc("o-carglow", 49.4, -8.6, 6.4);
    s += oc("o-cartail", 1, -8.6, 1.7) + oc("o-cartailglow", -2.6, -8.6, 5.4);
    s += "</g></g></g>";
    return s;
  }

  function ofGround() {
    var s = "", i, px, py;
    s += or("o-road", -700, 1186, 2900, 140, 0);
    for (i = 0; i < 44; i++) s += or("o-lane", -680 + i * 76, 1218, 40, 5, 2, "animation-delay:-" + (i % 6) + "s");
    s += or("o-pave", -700, 1156, 2900, 32, 0) + or("o-pave2", -700, 1182, 2900, 5, 0);
    s += ofCarVeh(-430, 1214, "#ff6b6b", false, 17, -2) + ofCarVeh(980, 1214, "#4fd8ff", false, 23, -13);
    s += ofCarVeh(1520, 1244, "#ffd166", true, 19, -6) + ofCarVeh(430, 1274, "#b9a6ff", true, 25, -16);
    for (i = 0; i < 7; i++) s += or("o-cross", 330 + i * 40, 1186, 24, 74, 2);
    for (i = 0; i < 3; i++) s += or("o-slab", 258 - i * 14, 1050 + i * 18, 560 + i * 28, 18, 2);
    s += or("o-deck", 210, 1100, 706, 56, 3);
    for (i = 0; i < 23; i++) s += ol("o-deckline", 210 + i * 32, 1102, 210 + i * 32, 1156, 1, "opacity:.26");
    s += or("o-deckedge", 210, 1098, 706, 4, 2) + or("o-deckstep", 300, 1156, 470, 8, 2);
    s += or("o-metal", 220, 1050, 2.2, 54, 1) + or("o-metal", 892, 1050, 2.2, 54, 1);
    s += op("o-wire", "M221 1052 Q556 1086 892 1052", "stroke:#8aa3c0;stroke-width:1;fill:none;opacity:.45");
    for (i = 0; i < 15; i++) {
      px = 236 + i * 44; py = 1052 + Math.sin(i / 14 * Math.PI) * 30;
      s += oc("o-bulb", px, py, 2.4, "animation-delay:-" + (i * 0.33).toFixed(2) + "s") + oc("o-bulbglow", px, py, 5.5, "animation-delay:-" + (i * 0.33).toFixed(2) + "s");
    }
    var cx;
    for (i = 0; i < 2; i++) {
      cx = [300, 640][i];
      s += or("o-trunk", cx - 1.2, 1054, 2.4, 50, 1);
      s += op("o-parasol", "M" + (cx - 38) + " 1058 Q" + cx + " 1032 " + (cx + 38) + " 1058 Z");
      s += op("o-parasol2", "M" + (cx - 38) + " 1058 Q" + cx + " 1051 " + (cx + 38) + " 1058 L" + (cx + 38) + " 1060 Q" + cx + " 1054 " + (cx - 38) + " 1060 Z");
      s += oe("o-fur2", cx, 1094, 15, 3.4) + or("o-metal", cx - 1, 1078, 2, 16, 1);
      s += or("o-fur2", cx - 26, 1086, 9, 10, 2) + or("o-fur2", cx + 17, 1086, 9, 10, 2);
    }
    s += or("o-wood", 396, 1092, 56, 5, 2) + or("o-wood", 398, 1078, 52, 5, 2);
    s += ol("o-metal", 400, 1097, 400, 1104, 1.4) + ol("o-metal", 448, 1097, 448, 1104, 1.4);
    s += oe("o-fur", 512, 1100, 40, 7) + or("o-furbody", 474, 1094, 76, 8, 3) + oe("o-water", 512, 1098, 34, 5);
    s += op("o-jet", "M512 1096 q-6 -20 -14 -24 M512 1096 q0 -26 2 -30 M512 1096 q8 -20 16 -24", "stroke:#8fe6ff;stroke-width:1.6;fill:none;opacity:.85");
    s += oc("o-waterglow", 512, 1080, 18);
    s += op("o-awning2", "M798 1044 L892 1034 L892 1046 L798 1056 Z");
    s += ol("o-metal", 802, 1056, 802, 1104, 1.6) + ol("o-metal", 888, 1046, 888, 1104, 1.6);
    s += or("o-fur2", 812, 1094, 24, 6, 2) + or("o-fur2", 842, 1096, 20, 5, 2);
    s += oc("o-fireglow", 870, 1100, 14) + oc("o-fire", 870, 1098, 4);
    s += or("o-planter", 232, 1094, 24, 10, 2) + oc("o-tree", 244, 1086, 8);
    s += or("o-planter", 694, 1094, 26, 10, 2) + oc("o-tree", 707, 1084, 9);
    s += ofTree(936, 1156, 88) + ofTree(196, 1156, 76);
    s += or("o-grass", 916, 1146, 150, 12, 4) + or("o-grass", 140, 1146, 84, 12, 4);
    s += ofLamp(168, 1156) + ofLamp(960, 1156);
    s += oe("o-bldshadow", 556, 1052, 372, 12);
    s += or("o-plaque", 250, 1114, 110, 20, 3) + ot(257, 1129, 11, "HYEONJANG PASS LAB", "o-lbt", "", 'letter-spacing=".8"');
    return s;
  }

  function ofRoof() {
    var s = "", i, bx, by;
    s += or("o-snowcap", 206, 184, 688, 4, 2);
    s += or("o-roofdeck", 206, 176, 688, 12, 0);
    for (i = 0; i < 23; i++) s += ol("o-deckline", 206 + i * 30, 176, 206 + i * 30, 188, 1, "opacity:.35");
    s += or("o-roofgrass", 206, 188, 688, 10, 0);
    for (i = 0; i < 24; i++) s += or("o-grasstuft", 210 + i * 28, 186, 8, 4, 2);
    s += or("o-metal", 336, 92, 5, 84, 2) + or("o-metal", 686, 92, 5, 84, 2);
    for (i = 0; i < 2; i++) {
      bx = 234 + i * 62;
      s += or("o-fur2", bx, 152, 52, 9, 3) + or("o-fur2", bx + 2, 136, 9, 18, 3) + or("o-linen", bx + 12, 149, 34, 5, 2);
      s += ol("o-metal", bx + 5, 161, bx + 5, 176, 1.6) + ol("o-metal", bx + 44, 161, bx + 44, 176, 1.6);
    }
    s += or("o-fur", 366, 140, 100, 20, 7) + or("o-fur2", 360, 156, 112, 20, 6);
    s += or("o-soft", 370, 134, 44, 14, 5) + or("o-soft2", 420, 134, 42, 14, 5);
    s += or("o-wood", 388, 160, 52, 5, 2);
    s += or("o-trunk", 520, 122, 2.8, 54, 1);
    s += op("o-parasol", "M466 128 Q520 94 574 128 Z") + op("o-parasol2", "M466 128 Q520 118 574 128 L574 131 Q520 122 466 131 Z");
    s += oe("o-fur2", 520, 170, 18, 3.6) + or("o-metal", 519, 152, 2, 18, 1);
    s += or("o-fur2", 484, 158, 11, 12, 2) + or("o-fur2", 546, 158, 11, 12, 2);
    s += or("o-planter", 588, 166, 26, 10, 2) + oc("o-tree", 601, 158, 8);
    s += or("o-planter", 626, 166, 26, 10, 2) + oc("o-tree", 639, 156, 9);
    s += or("o-planter", 770, 166, 30, 10, 2) + oc("o-tree", 785, 152, 11);
    s += oc("o-tree", 826, 158, 12) + or("o-trunk", 824, 166, 4, 10, 2);
    s += or("o-metal", 214, 126, 2.4, 50, 1) + or("o-metal", 884, 126, 2.4, 50, 1);
    s += op("o-wire", "M215 128 Q550 168 884 128", "stroke:#8aa3c0;stroke-width:1;fill:none;opacity:.5");
    for (i = 0; i < 14; i++) {
      bx = 232 + i * 46; by = 128 + Math.sin(i / 13 * Math.PI) * 34;
      s += oc("o-bulb", bx, by, 2.6, "animation-delay:-" + (i * 0.35).toFixed(2) + "s") + oc("o-bulbglow", bx, by, 6, "animation-delay:-" + (i * 0.35).toFixed(2) + "s");
    }
    s += or("o-metal", 862, 60, 2.6, 116, 1) + ol("o-metal", 850, 76, 874, 76, 1.6) + oc("o-beacon", 863, 56, 4.2);
    s += or("o-slab", 192, 196, 716, 18, 2) + or("o-edge", 192, 196, 716, 3, 2);
    s += op("o-sign3d", "M300 22 L712 22 L730 14 L730 88 L712 96 L300 96 Z");
    s += or("o-signface", 300, 22, 412, 74, 3) + or("o-signneon", 304, 26, 404, 66, 3);
    s += ot(317, 58, 24, "HYEONJANG", "o-signT", "", 'letter-spacing="2.4"');
    s += ot(317, 82, 15, "PASS LAB", "o-signT2", "", 'letter-spacing="5.5"');
    s += or("o-signbar", 317, 66, 24, 2.5, 1);
    return s;
  }

  function ofElevator() {
    var s = "", i, X = 116, W = 84, T = 212, B = 1050;
    s += or("o-shaft", X, T, W, B - T, 1) + or("o-shaftglass", X + 5, T + 10, W - 10, B - T - 18, 4);
    for (i = 0; i < 7; i++) s += or("o-liftglow", X + 7, T + 16 + i * OF.FH, W - 14, 92, 3, "animation-delay:-" + (i * 0.5) + "s");
    s += or("o-ledrail", X + W - 11, T + 20, 2.6, B - T - 40, 1) + or("o-ledpulse", X + W - 11, T + 20, 2.6, 26, 1);
    s += or("o-rail2", X + 12, T + 10, 3, B - T - 18, 0) + or("o-rail2", X + W - 18, T + 10, 3, B - T - 18, 0);
    for (i = 0; i < 2; i++) s += ol("o-mull2", X + 5 + (W - 10) / 3 * (i + 1), T + 8, X + 5 + (W - 10) / 3 * (i + 1), B - 8, 1.4);
    s += or("o-edge", X, T, W, 5, 2) + or("o-edge", X, B - 5, W, 5, 2);
    s += or("o-fur2", X + 7, T + 5, W - 14, 19, 4);
    s += ot(X + 12, T + 18, 9, "ELEV", "o-lbs", "", 'letter-spacing="1.2"');
    s += ot(X + W - 14, T + 19, 15, "07", "o-floornum", "", 'text-anchor="end" id="ofFloorNum"');
    s += '<g class="o-car" id="ofCar">';
    s += or("o-carshell", X + 13, T + 28, W - 26, 86, 3) + or("o-carinner", X + 16, T + 31, W - 32, 80, 2);
    s += or("o-carlight", X + 20, T + 34, W - 40, 3, 1.5) + or("o-carglow", X + 18, T + 38, W - 36, 70, 1);
    s += oc("o-carshadow", X + W / 2, T + 60, 4.6) + or("o-carshadow", X + W / 2 - 6, T + 66, 12, 22, 5);
    s += ol("o-cardoor", X + W / 2, T + 38, X + W / 2, T + 108, 1.2);
    s += "</g>";
    s += ol("o-cable", X + 42, T + 24, X + 42, B - 6, 1.2);
    return s;
  }

  function ofHeader(n, name, acc, status) {
    var s = "", y0 = ofy(n), tw = Math.min(566, 44 + String(name).length * 14.5), sw = String(status).length * 8.8 + 18;
    s += or("o-lbl", 218, y0 + 5, tw, 24, 7) + or("o-lblbar", 218, y0 + 5, 3, 24, 1, "fill:" + acc);
    s += ot(230, y0 + 22, 18, pad2(n), "o-lbn", "fill:" + acc);
    s += ot(249, y0 + 21.5, 10, "F", "o-lbn", "fill:" + acc + ";opacity:.75");
    s += ot(262, y0 + 21, 17, name, "o-lbt");
    s += or("o-lbl", 886 - sw, y0 + 5, sw, 24, 7);
    s += ot(878, y0 + 21, 12.5, status, "o-lbs", "", 'text-anchor="end"');
    return s;
  }

  var OF_ROOM = {
7: function (acc, people) {
  var s='', i;
  s += or('o-terr', 4, 32, 168, 78, 3);
  s += or('o-terrdeck', 4, 100, 168, 10, 2);
  for(i=0;i<5;i++) s += ol('o-rail', 12+i*36, 58, 12+i*36, 100, 1.6);
  s += ol('o-rail', 6, 58, 170, 58, 2.4);
  s += ot(14, 48, 11, 'SKY TERRACE', 'o-lbs', '', 'letter-spacing="1.2"');
  s += or('o-fur2', 62, 92, 26, 4, 2) + or('o-metal', 64, 96, 2, 14, 1) + or('o-metal', 84, 96, 2, 14, 1);
  s += oc('o-tree', 158, 90, 8) + or('o-planter', 148, 96, 20, 8, 2);
  s += or('o-fur', 186, 84, 78, 20, 6);
  s += or('o-fur2', 182, 96, 86, 14, 5);
  s += or('o-fur2', 268, 96, 34, 6, 3) + or('o-metal', 284, 102, 2, 8, 1);
  s += oc('o-warm', 232, 78, 26, 'opacity:.1');
  s += or('o-wood', 410, 92, 140, 9, 2);
  s += or('o-fur2', 414, 101, 6, 9, 2) + or('o-fur2', 540, 101, 6, 9, 2);
  s += or('o-scr', 424, 62, 34, 24, 2) + or('o-scrb', 428, 66, 26, 16, 1) + or('o-scr', 462, 62, 34, 24, 2) + or('o-scrb', 466, 66, 26, 16, 1);
  s += or('o-metal', 438, 86, 4, 7, 1) + or('o-metal', 480, 86, 4, 7, 1);
  s += or('o-mug', 528, 84, 9, 8, 2) + op('o-handle', 'M537 86 q5 1 0 5');
  s += op('o-steam', 'M530 80 q-3 -5 1 -9 q3 -4 0 -8');
  s += op('o-steam s2', 'M534 80 q3 -5 -1 -9 q-3 -4 0 -8');
  s += or('o-scr', 590, 38, 80, 44, 3) + or('o-scrb', 594, 42, 72, 36, 2);
  s += or('o-chartbar', 600, 60, 7, 14, 1, 'fill:'+acc) + or('o-chartbar', 612, 54, 7, 20, 1) + or('o-chartbar', 624, 46, 7, 28, 1) + or('o-chartbar', 636, 58, 7, 16, 1);
  s += op('o-chartline', 'M598 66 L628 50 L646 56 L662 42', 'stroke:'+acc);
  s += or('o-fur', 588, 92, 84, 18, 3);
  for(i=0;i<3;i++) s += or('o-book', 594+i*6, 76+i*2, 4, 16-i*2, 1);
  s += or('o-fur2', 640, 96, 26, 14, 2);
  s += oc('o-tree', 668, 82, 9) + or('o-planter', 658, 92, 20, 8, 2);
  s += ofFigure(470, 110, null, {});
  return s;
},
6: function (acc, people) {
  var s='', i, xs=[262,318,436,492];
  s += or('o-scr', 8, 34, 128, 62, 3) + or('o-board', 12, 38, 120, 54, 2);
  s += op('o-chartline', 'M20 82 L44 62 L62 72 L84 50 L106 58 L124 44', 'stroke:'+acc);
  for(i=0;i<4;i++) s += or('o-note', 18+i*12, 44+i*3, 7, 7, 1, 'fill:'+['#ffd166','#57e0a6','#ff9ec9','#7fb2ff'][i]);
  s += ot(18, 90, 9, 'WEEKLY PLAN', 'o-lbs', '', 'letter-spacing="1"');
  s += oe('o-table', 374, 96, 176, 13);
  s += or('o-tablebody', 198, 96, 352, 18, 3);
  s += oe('o-tablesheen', 374, 92, 170, 9);
  for(i=0;i<4;i++) s += or('o-laptop', 246+i*74, 84, 20, 10, 2) + or('o-laptopsrn', 248+i*74, 86, 16, 6, 1);
  s += or('o-mug', 300, 86, 6, 6, 1) + or('o-mug', 424, 86, 6, 6, 1);
  s += or('o-scr', 562, 28, 108, 60, 3) + or('o-scrb', 566, 32, 100, 52, 2);
  s += ot(572, 46, 10, 'ALL HANDS · 8', 'o-lbs', '', 'letter-spacing=".6"');
  for(i=0;i<3;i++) s += or('o-graph', 570+i*32, 52, 28, 26, 2, 'fill:'+['#ff7a6b','#ffd166','#a99bff'][i]+';opacity:.22');
  s += op('o-chartline', 'M572 72 L596 58 L620 64 L644 50 L668 56', 'stroke:'+acc);
  s += or('o-bub', 238, 44, 34, 22, 6) + ot(255, 60, 13, '💬', '', '', 'text-anchor="middle"');
  s += or('o-bub', 348, 36, 34, 22, 6) + ot(365, 52, 13, '💡', '', '', 'text-anchor="middle"');
  s += or('o-bub', 452, 48, 34, 22, 6) + ot(469, 64, 13, '✅', '', '', 'text-anchor="middle"');
  for(i=0;i<3;i++) s += or('o-pendant', 240+i*130, 14, 46, 4, 2) + ol('o-metal', 263+i*130, 4, 263+i*130, 14, 1.2) + oe('o-warm', 263+i*130, 30, 40, 16, 'opacity:.13');
  s += ofFigure(262, 104, null, {}); s += ofFigure(318, 104, null, {});
  s += ofFigure(436, 104, null, {}); s += ofFigure(492, 104, null, {});
  s += ofFigure(180, 110, people[0], { bubble: true });
  if (people[1]) s += ofFigure(596, 110, people[1], {});
  return s;
},
5: function (acc, people) {
  var s='', i;
  /* 릴스 편집 베이 */
  s += or('o-fur2', 10, 34, 96, 74, 4);
  s += or('o-phonebig', 30, 40, 56, 62, 5) + or('o-phonescr', 34, 44, 48, 54, 3);
  s += op('o-play', 'M52 64 L52 80 L66 72 Z');
  s += or('o-scrub', 36, 92, 44, 3, 1.5, 'fill:'+acc);
  s += ot(16, 30, 9, 'REELS · SHORTS', 'o-lbs', '', 'letter-spacing="1"');
  /* 링라이트 */
  s += or('o-metal', 124, 60, 2, 50, 1) + oc('o-ringglow', 125, 58, 20) + oc('o-ring', 125, 58, 13);
  /* 편집 데스크 */
  s += or('o-wood', 176, 88, 200, 8, 2);
  s += or('o-fur2', 180, 96, 5, 14, 2) + or('o-fur2', 366, 96, 5, 14, 2);
  s += or('o-scr', 190, 52, 84, 34, 2) + or('o-scrb', 194, 56, 76, 26, 2);
  for(i=0;i<7;i++) s += or('o-tlbar', 198+i*10, 58+((i*3)%6), 7, 20-((i*3)%6), 1.5, 'fill:'+['#ff9ec9','#7ee3ff','#ffd166','#b49cff'][i%4]);
  s += or('o-scr', 286, 52, 74, 34, 2) + or('o-scrb', 290, 56, 66, 26, 2);
  for(i=0;i<3;i++) s += or('o-feedcell', 294+i*22, 60, 18, 18, 2, 'fill:'+acc+';opacity:'+(0.2+i*0.12));
  /* 카드뉴스 · 썸네일 월 */
  s += or('o-board2', 396, 30, 108, 48, 3);
  for(i=0;i<6;i++) s += or('o-note', 402+(i%3)*34, 36+Math.floor(i/3)*22, 30, 18, 2, 'fill:'+['#ffd8e6','#ffe9b8','#cfe4ff'][i%3]);
  s += ot(396, 88, 9, 'CARD NEWS', 'o-lbs', '', 'letter-spacing="1"');
  /* 스레드 작성 데스크 */
  s += or('o-wood', 512, 90, 156, 6, 2);
  s += or('o-fur2', 516, 96, 4, 14, 2) + or('o-fur2', 660, 96, 4, 14, 2);
  s += or('o-phoneb', 526, 66, 22, 26, 3) + or('o-phonescr', 529, 69, 16, 20, 2);
  for(i=0;i<4;i++) s += or('o-thread', 532, 72+i*4.5, 10-(i%2)*3, 2, 1);
  s += or('o-laptop', 574, 80, 26, 9, 2) + or('o-laptopsrn', 576, 82, 22, 6, 1);
  s += ot(548, 108, 8, 'THREADS', 'o-lbs', '', 'letter-spacing=".8"');
  s += oc('o-tree', 156, 84, 8) + or('o-planter', 146, 92, 20, 7, 2);
  if (people[0]) s += ofFigure(214, 112, people[0], { bubble: true });
  if (people[1]) s += ofFigure(600, 112, people[1], {});
  if (people[2]) s += ofFigure(462, 112, people[2], {});
  return s;
},
4: function (acc, people) {
  var s='', i;
  /* 전자책 서가 */
  s += or('o-fur', 10, 40, 110, 72, 3);
  for(i=0;i<4;i++) s += or('o-bookrow', 14, 46+i*17, 102, 3, 1, 'fill:#2a3f5c');
  for(i=0;i<12;i++) s += or('o-book', 16+(i%6)*17, 48+Math.floor(i/6)*17, 12, 13, 1, 'fill:'+['#c95b5b','#4d7ea8','#c9a227','#57a087','#8f86e8','#ff9ec9'][i%6]);
  s += ot(10, 34, 9, 'E-BOOK 4', 'o-lbs', '', 'letter-spacing="1"');
  /* 대표 원고 패널 */
  s += or('o-scr', 132, 34, 118, 62, 3) + or('o-scrb', 136, 38, 110, 54, 2);
  s += ot(142, 52, 10, '유통관리사 2급', 'o-lbt');
  s += ot(142, 66, 10, '물류관리사', 'o-lbt');
  s += ot(142, 80, 9, '시험요약 + 기출', 'o-lbs');
  s += or('o-underline', 142, 88, 74, 2, 1, 'fill:'+acc);
  /* 엑셀 자동화 데스크 */
  s += or('o-wood', 258, 88, 196, 8, 2);
  s += or('o-fur2', 262, 96, 5, 14, 2) + or('o-fur2', 446, 96, 5, 14, 2);
  s += or('o-scr', 270, 50, 92, 38, 2) + or('o-scrb', 274, 54, 84, 30, 2);
  for(i=0;i<5;i++) s += ol('o-grid', 276, 58+i*6, 356, 58+i*6, 0.6);
  for(i=0;i<7;i++) s += ol('o-grid', 276+i*13, 58, 276+i*13, 80, 0.6);
  s += or('o-cursor', 300, 66, 9, 2, 1);
  s += or('o-scr', 372, 50, 62, 38, 2) + or('o-scrb', 376, 54, 54, 30, 2);
  s += op('o-chartline', 'M380 78 L392 68 L404 72 L416 58 L426 62', 'stroke:'+acc);
  s += or('o-laptop', 440, 78, 26, 10, 2) + or('o-laptopsrn', 442, 80, 22, 6, 1);
  s += oc('o-tree', 486, 84, 8) + or('o-planter', 476, 92, 20, 7, 2);
  /* QA 체크리스트 */
  s += or('o-scr', 540, 30, 124, 54, 3) + or('o-scrb', 544, 34, 116, 46, 2);
  s += ot(550, 46, 9, 'QA CHECK · 12', 'o-lbs', '', 'letter-spacing=".6"');
  for(i=0;i<5;i++) s += oc('o-check', 554, 54+i*5.4, 2, 'fill:'+(i<4?'#57e0a6':'#ffb648')) + or('o-checkline', 560, 53+i*5.4, 88-(i*7)%30, 2, 1);
  s += or('o-mug', 470, 84, 7, 7, 1);
  if (people[0]) s += ofFigure(314, 112, people[0], { bubble: true });
  return s;
},
3: function (acc, people) {
  var s='', i;
  /* 하트토끼 스티커 월 */
  s += or('o-board2', 6, 32, 150, 70, 3);
  for(i=0;i<20;i++){
    var cx=13+(i%5)*28, cy=39+Math.floor(i/5)*15;
    s += or('o-note', cx, cy, 22, 12, 2, 'fill:'+['#ffd8e6','#ffe9b8','#cfe4ff','#d6f5e6'][i%4]);
    if(i%4===0) s += oc('o-heart', cx+7, cy+6, 2.4) + oc('o-heart', cx+15, cy+6, 2.4);
    else if(i%4===1) s += oc('o-heart', cx+11, cy+6, 3.4);
    else if(i%4===2) s += or('o-note2', cx+4, cy+5, 14, 2, 1);
    else s += or('o-note2', cx+6, cy+4, 10, 5, 1);
  }
  s += ot(6, 28, 9, 'HEART-RABBIT 5', 'o-lbs', '', 'letter-spacing="1"');
  /* 달력 · 가계부 스탠드 */
  s += or('o-metal', 168, 60, 2, 52, 1) + or('o-cal', 156, 36, 30, 30, 2);
  s += ot(160, 48, 7, '2027', 'o-lbs');
  for(i=0;i<9;i++) s += or('o-calcell', 160+(i%3)*8, 52+Math.floor(i/3)*4.5, 6, 3, 0.6, 'fill:#7f96b2;opacity:.6');
  s += or('o-planner', 196, 62, 26, 34, 2) + or('o-planner2', 200, 66, 18, 8, 1);
  /* 드로잉 데스크 */
  s += or('o-wood', 196, 88, 110, 7, 2);
  s += or('o-fur2', 200, 95, 4, 14, 2) + or('o-fur2', 298, 95, 4, 14, 2);
  s += or('o-tablet', 280, 74, 30, 16, 3) + or('o-tabletscr', 283, 77, 24, 10, 2);
  s += op('o-chartline', 'M285 84 q5 -4 9 0 q4 4 8 -1', 'stroke:'+acc);
  /* 자동 발송 관제 */
  s += or('o-scr', 330, 28, 190, 62, 3) + or('o-scrb', 334, 32, 182, 54, 2);
  s += ot(340, 44, 9, 'AUTO DELIVERY', 'o-lbs', '', 'letter-spacing=".6"');
  for(i=0;i<3;i++){
    s += or('o-orderrow', 340, 50+i*11, 46, 7, 1, 'fill:'+acc+';opacity:'+(0.25+i*0.14)+';animation-delay:-'+(i*0.5)+'s');
    s += op('o-arrow', 'M392 '+(53+i*11)+' l7 0 m-3 -2 l3 2 l-3 2', 'stroke:#7ee3ff;stroke-width:1.4;fill:none');
    s += or('o-file', 404, 49+i*11, 9, 9, 1.5);
    s += oc('o-led', 420, 53+i*11, 1.8, 'fill:#57e0a6;animation-delay:-'+(i*0.4)+'s');
  }
  s += ot(340, 86, 8, '주문 → 파일 링크 자동 발송', 'o-lbs');
  /* 팬덤 보드 */
  s += or('o-fur', 540, 36, 124, 72, 3);
  s += ot(548, 50, 9, 'FANDOM', 'o-lbs', '', 'letter-spacing="1.4"');
  for(i=0;i<3;i++) s += oc('o-avatar', 560+i*30, 66, 9, 'fill:'+['#ff9ec9','#ffd166','#7ee3ff'][i]+';opacity:.5');
  for(i=0;i<5;i++) s += or('o-likebar', 552+i*22, 84-((i*5)%10), 12, 10+((i*5)%10), 2, 'fill:'+acc+';opacity:.45');
  s += oc('o-tree', 528, 84, 8) + or('o-planter', 518, 92, 20, 7, 2);
  if (people[0]) s += ofFigure(250, 112, people[0], { bubble: true });
  if (people[1]) s += ofFigure(468, 112, people[1], {});
  return s;
},
2: function (acc, people) {
  var s='', i;
  /* 경쟁사 가격 보드 */
  s += or('o-scr', 6, 28, 210, 66, 3) + or('o-scrb', 10, 32, 202, 58, 2);
  s += ot(16, 44, 9.5, 'PRICE TRACKER · 12', 'o-lbs', '', 'letter-spacing=".6"');
  for(i=0;i<4;i++){
    s += or('o-prow', 16, 50+i*9, 188, 6, 1.5, 'fill:#12283c');
    s += or('o-pbar', 16, 50+i*9, 40+((i*37)%92), 6, 1.5, 'fill:'+acc+';opacity:'+(0.3+i*0.14));
  }
  s += ot(16, 92, 8, '리틀리 21건 · 구매 0', 'o-lbs');
  /* 리뷰 · CS 인박스 */
  s += or('o-scr', 232, 28, 150, 66, 3) + or('o-scrb', 236, 32, 142, 58, 2);
  s += ot(242, 44, 9.5, 'REVIEW · CS', 'o-lbs', '', 'letter-spacing=".6"');
  for(i=0;i<4;i++) s += oc('o-dot2', 246, 54+i*10, 2.4, 'fill:'+(i?'#7f96b2':'#ffb648')) + or('o-revline', 252, 53+i*10, 108-(i*11)%40, 3, 1.5);
  s += or('o-metal', 348, 74, 2, 22, 1) + op('o-headset', 'M340 96 q0 -12 12 -12 q12 0 12 12', 'stroke:#8fa8c8;stroke-width:2;fill:none');
  /* 데스크 2석 */
  for(i=0;i<2;i++){
    var dx=282+i*152;
    s += or('o-wood', dx, 84, 88, 6, 2);
    s += or('o-fur2', dx+4, 90, 4, 12, 2) + or('o-fur2', dx+80, 90, 4, 12, 2);
    s += or('o-scr', dx+6, 52, 34, 26, 2) + or('o-scrb', dx+9, 55, 28, 20, 2);
    s += or('o-scr', dx+46, 52, 34, 26, 2) + or('o-scrb', dx+49, 55, 28, 20, 2);
  }
  s += op('o-chartline', 'M291 71 L299 62 L307 67 L315 57', 'stroke:acc');
  /* 정산 대시보드 */
  s += or('o-scr', 400, 26, 128, 22, 2) + or('o-scrb', 403, 29, 122, 16, 1);
  s += ot(408, 40, 8.5, 'SETTLEMENT · 0원', 'o-lbs');
  s += or('o-scr', 400, 52, 128, 32, 2) + or('o-scrb', 403, 55, 122, 26, 1);
  for(i=0;i<6;i++) s += or('o-settle', 408+i*19, 62+((i*4)%8), 12, 14-((i*4)%8), 1.5, 'fill:'+acc+';opacity:.55');
  /* 연 2,000만 세무구간 */
  s += or('o-taxbox', 330, 88, 198, 20, 4);
  s += ot(336, 99, 8, '연 2,000만 세무구간', 'o-lbs');
  s += ot(522, 99, 9, '0%', 'o-lbt', 'fill:#57e0a6;text-anchor:end');
  s += or('o-taxbar', 336, 102, 180, 4, 2, 'fill:#1b2a3e');
  s += or('o-taxfill', 336, 102, 4, 4, 2, 'fill:#57e0a6');
  /* 트렌드 키워드 */
  s += or('o-fur2', 548, 34, 114, 70, 3);
  s += ot(556, 48, 9, 'KEYWORDS', 'o-lbs', '', 'letter-spacing="1"');
  for(i=0;i<8;i++) s += or('o-kw', 554+(i%2)*52, 54+Math.floor(i/2)*12, 44-((i*7)%16), 8, 3, 'fill:'+acc+';opacity:'+(0.16+(i%3)*0.08));
  s += oc('o-tree', 540, 84, 7);
  if (people[0]) s += ofFigure(300, 112, people[0], { bubble: true });
  if (people[1]) s += ofFigure(452, 112, people[1], {});
  return s;
},
1: function (acc, people) {
  var s='', i;
  /* 회전문 */
  s += or('o-glassdoor', 6, 44, 74, 66, 4);
  s += op('o-doorarc', 'M30 110 L30 44 M30 44 A 33 33 0 0 1 63 77', 'stroke:#9dc2e8;stroke-width:1.2;fill:none');
  s += ol('o-mull2', 43, 44, 43, 110, 1.4) + ol('o-mull2', 6, 77, 80, 77, 1.2);
  s += ot(14, 38, 9, 'WELCOME', 'o-lbs', '', 'letter-spacing="1.2"');
  /* 안내 데스크 */
  s += or('o-scr', 96, 30, 150, 30, 3) + or('o-scrb', 100, 34, 142, 22, 2);
  s += ot(108, 50, 14, 'HYEONJANG PASS LAB', 'o-lbt', '', 'letter-spacing="1.2"');
  s += op('o-recept', 'M92 96 L246 96 L236 110 L102 110 Z') + or('o-recepttop', 92, 92, 154, 6, 2);
  s += or('o-scr', 150, 70, 40, 22, 2) + or('o-scrb', 153, 73, 34, 16, 1) + oc('o-led', 182, 76, 2.4, 'fill:#57e0a6');
  /* 하트토끼 굿즈 월 */
  s += or('o-fur', 262, 40, 118, 72, 3);
  for(i=0;i<3;i++) s += or('o-shelf', 266, 62+i*22, 110, 3, 1);
  for(i=0;i<3;i++) s += or('o-note', 270+i*36, 46, 30, 14, 2, 'fill:'+['#ffd8e6','#ffe9b8','#cfe4ff'][i]);
  for(i=0;i<3;i++) s += or('o-note', 270+i*36, 68, 30, 14, 2, 'fill:'+['#d6f5e6','#ffd8e6','#ffe9b8'][i]);
  for(i=0;i<3;i++) s += or('o-book', 272+i*36, 90, 16, 18, 1, 'fill:'+['#c95b5b','#4d7ea8','#c9a227'][i]);
  s += ot(262, 34, 9, 'HEART-RABBIT GOODS', 'o-lbs', '', 'letter-spacing=".8"');
  /* 크리에이터 라운지 */
  s += or('o-fur', 400, 82, 96, 20, 7) + or('o-fur2', 394, 96, 108, 14, 6);
  s += or('o-soft', 404, 76, 42, 14, 5) + or('o-soft2', 452, 76, 40, 14, 5);
  s += or('o-wood', 424, 96, 44, 5, 2) + ol('o-metal', 430, 101, 430, 112, 1.6) + ol('o-metal', 462, 101, 462, 112, 1.6);
  s += or('o-mug', 436, 88, 7, 7, 1);
  s += or('o-fur2', 524, 74, 26, 6, 2) + or('o-fur2', 528, 96, 22, 16, 3);
  s += oc('o-warm', 470, 70, 46, 'opacity:.1');
  /* 카페 바 · 조경 */
  s += or('o-wood', 566, 84, 96, 8, 2);
  s += or('o-fur2', 570, 92, 5, 20, 2) + or('o-fur2', 653, 92, 5, 20, 2);
  s += or('o-coffeem', 590, 66, 18, 20, 2) + oc('o-led', 599, 70, 1.8, 'fill:#57e0a6');
  s += or('o-mug', 620, 78, 6, 6, 1) + or('o-mug', 634, 78, 6, 6, 1);
  s += oc('o-tree', 640, 74, 9) + or('o-planter', 630, 82, 22, 7, 2);
  s += or('o-metal', 40, 96, 2, 16, 1) + or('o-fur2', 30, 104, 22, 8, 3) + oc('o-led', 52, 100, 1.8, 'fill:#57e0a6');
  s += ofFigure(58, 112, state.agentById["security"], { cls: "m-sign" });
  s += ot(24, 88, 8, 'SECURITY', 'o-lbs', '', 'letter-spacing="1"');
  s += ofFigure(310, 112, null, {}); s += ofFigure(452, 112, null, {});
  return s;
}
  };

  function ofRoom(n, acc, people) {
    var fn = OF_ROOM[n];
    return fn ? fn(acc, people || []) : "";
  }

  function ofTower() {
    var s = "", n, y0, i, f, floor, people, acc, status;
    s += or("o-wall", OF.X0, OF.TOP, OF.X1 - OF.X0, OF.BASE - OF.TOP, 0);
    for (n = 7; n >= 1; n--) {
      y0 = ofy(n);
      floor = ofFloor(n);
      people = ofPeople(n);
      acc = OF_ACC[n];
      status = ofStatus(n, floor, people);
      s += '<g class="ofloor" data-floor-n="' + n + '" role="button" tabindex="0">';
      s += or("o-hl", OF.X0 + 2, y0 + 1, OF.X1 - OF.X0 - 4, OF.FH - 2, 3);
      s += or("o-room", 214, y0, 672, OF.FH, 0) + or("o-ceil", 214, y0, 672, 5, 0);
      s += or("o-coveglow", 218, y0 + 6, 668, 20, 4) + or("o-cove", 222, y0 + 6, 660, 2.4, 1.2, "fill:" + acc);
      s += or("o-covefloor", 214, y0 + 106, 672, 8, 0) + or("o-wood", 214, y0 + 112, 672, 8, 0);
      s += '<g transform="translate(214,' + y0 + ')">' + ofRoom(n, acc, people) + "</g>";
      s += ofHeader(n, (floor && floor.name) || (n + "F"), acc, status);
      s += "</g>";
      s += or("o-slab", OF.X0 - 8, y0 + OF.FH - 1, OF.X1 - OF.X0 + 16, 9, 2);
      s += or("o-slabedge", OF.X0 - 8, y0 + OF.FH - 1, OF.X1 - OF.X0 + 16, 2.4, 1);
      s += or("o-neonhalo", 202, y0 + OF.FH - 4, 696, 7, 3, "fill:" + acc);
      s += or("o-neonline", 202, y0 + OF.FH - 1.6, 696, 1.6, 0.8, "fill:" + acc);
    }
    s += or("o-edge", OF.X0, OF.TOP, 14, OF.BASE - OF.TOP, 0) + or("o-edge", OF.X1 - 12, OF.TOP, 12, OF.BASE - OF.TOP, 0);
    for (i = 1; i < 7; i++) s += or("o-mul", OF.X1 - 12, OF.TOP + i * OF.FH, 12, 3, 0);
    for (n = 7; n >= 1; n--) {
      y0 = ofy(n);
      s += '<path class="o-glassspark" d="M888 ' + (y0 + 18) + " L900 " + (y0 + 6) + " L900 " + (y0 + 36) + " L888 " + (y0 + 48) + ' Z" style="animation-delay:-' + (n * 0.42).toFixed(2) + 's"/>';
    }
    s += or("o-slab", OF.X0 - 8, OF.BASE, OF.X1 - OF.X0 + 16, 12, 2);
    return s;
  }

  function ofFloor(n) {
    for (var i = 0; i < OFFICE_FLOORS.length; i++) if (OFFICE_FLOORS[i].floor === n) return OFFICE_FLOORS[i];
    return null;
  }
  function ofPeople(n) {
    var floor = ofFloor(n), out = [];
    if (!floor) return out;
    floor.people.forEach(function (id) { if (state.agentById[id]) out.push(state.agentById[id]); });
    return out;
  }
  function ofStatus(n, floor, people) {
    if (n === 7) return "대표실";
    if (people.length) { var a = floorActivity(floor); return a.cls === "busy" ? "가동 중" : a.cls === "ok" ? "최근 응답" : "대기"; }
    return n === 1 ? "상시 개방" : "대기";
  }

  function buildOfficeSvg() {
    return '<svg class="o-svg" id="ofSvg" viewBox="93 -62 838 1322" preserveAspectRatio="xMidYMid meet" role="img" aria-label="7층 사옥 건축 단면">' +
      "<defs>" + ofDefs() + "</defs>" +
      ofSky() + ofCity() + ofTower() + ofElevator() + ofRoof() + ofGround() + ofWeather() + "</svg>";
  }

  function ofCar(floor, instant) {
    var car = $("ofCar");
    if (!car) return;
    if (instant) car.style.transition = "none";
    car.style.transform = "translateY(" + ((7 - floor) * OF.FH) + "px)";
    if (instant) { void car.getBoundingClientRect(); car.style.transition = ""; }
    var num = $("ofFloorNum");
    if (num) num.textContent = pad2(floor);
    var floors = document.querySelectorAll("#ofSvg .ofloor");
    Array.prototype.forEach.call(floors, function (g) {
      g.classList.toggle("active", Number(g.getAttribute("data-floor-n")) === floor);
    });
  }


  /* ══════════════ 장면 : 계절 × 시간 × 날씨 ══════════════ */
  var TOD_LABEL = { dawn: "🌅 아침", day: "☀️ 낮", sunset: "🌇 노을", night: "🌙 밤" };
  var WX_LABEL = { clear: "맑음", cloud: "흐림", rain: "비", snow: "눈" };
  var SEASON_LABEL = { spring: "🌸 봄", summer: "☀️ 여름", autumn: "🍁 가을", winter: "❄️ 겨울" };
  var TOD_POS = { dawn: { x: 250, y: 30, r: 34 }, day: { x: 830, y: 44, r: 40 }, sunset: { x: 836, y: 66, r: 38 }, night: { x: 828, y: 52, r: 26 } };

  function autoTod() {
    var h = new Date().getHours();
    return (h >= 6 && h < 9) ? "dawn" : (h >= 9 && h < 17) ? "day" : (h >= 17 && h < 19) ? "sunset" : "night";
  }
  function autoSeason() {
    var m = new Date().getMonth() + 1;
    return (m >= 3 && m <= 5) ? "spring" : (m >= 6 && m <= 8) ? "summer" : (m >= 9 && m <= 11) ? "autumn" : "winter";
  }
  function wxFromCode(code) {
    if (code === null || code === undefined || isNaN(Number(code))) return "clear";
    var c = Number(code);
    if (c === 0 || c === 1) return "clear";
    if (c === 2 || c === 3 || c === 45 || c === 48) return "cloud";
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95) return "rain";
    return "cloud";
  }
  function sceneNow() {
    var w = state.weather;
    var autoWx = w && w.code !== null && w.code !== undefined ? wxFromCode(w.code) : "clear";
    var todAuto = (w && typeof w.isDay === "boolean")
      ? (autoTod() === "dawn" || autoTod() === "sunset" ? autoTod() : (w.isDay ? "day" : "night"))
      : autoTod();
    return {
      tod: state.scene.tod === "auto" ? todAuto : state.scene.tod,
      wx: state.scene.wx === "auto" ? autoWx : state.scene.wx,
      season: state.scene.season === "auto" ? autoSeason() : state.scene.season
    };
  }
  function paintSky(tod) {
    var sun = $("ofSun"), moon = $("ofMoon"), pos = TOD_POS[tod] || TOD_POS.night;
    if (sun) {
      sun.setAttribute("transform", "translate(" + pos.x + "," + pos.y + ")");
      var disc = sun.querySelector(".o-sun");
      if (disc) disc.setAttribute("r", String(pos.r));
    }
    if (moon) moon.setAttribute("transform", "translate(" + (tod === "dawn" ? 150 : 828) + "," + (tod === "dawn" ? 96 : 52) + ")");
  }
  function applyScene() {
    var r = sceneNow(), stage = $("ofStage");
    if (stage) {
      stage.setAttribute("data-tod", r.tod);
      stage.setAttribute("data-wx", r.wx);
      stage.setAttribute("data-season", r.season);
    }
    paintSky(r.tod);
    var chips = document.querySelectorAll("#office-scene .chip");
    Array.prototype.forEach.call(chips, function (b) {
      var on = false;
      if (b.hasAttribute("data-season")) on = state.scene.season === b.getAttribute("data-season");
      else if (b.hasAttribute("data-tod")) on = state.scene.tod === b.getAttribute("data-tod");
      else if (b.hasAttribute("data-wx")) on = state.scene.wx === b.getAttribute("data-wx");
      b.classList.toggle("on", on);
    });
    var badge = $("dock-wx");
    if (badge) {
      var t = state.weather && typeof state.weather.temp === "number" ? (" " + Math.round(state.weather.temp) + "°C") : "";
      var ico = r.tod === "night" ? "🌙" : r.tod === "sunset" ? "🌇" : r.tod === "dawn" ? "🌅" : r.wx === "rain" ? "🌧️" : r.wx === "snow" ? "❄️" : "☀️";
      badge.textContent = ico + " " + WX_LABEL[r.wx] + t + " · 시흥시";
      badge.title = (state.weather ? "Open-Meteo 실시간" : "실시간 조회 전 기본값") + " · " + TOD_LABEL[r.tod] + " · " + SEASON_LABEL[r.season];
    }
  }
  function renderSceneBar() {
    var box = $("office-scene");
    if (!box) return;
    var chip = function (axis, val, label) {
      return '<button type="button" class="chip" data-' + axis + '="' + val + '">' + label + "</button>";
    };
    box.innerHTML =
      '<span class="scene-badge" id="office-wx">🌙 맑음 · 시흥시</span>' +
      '<div class="grp"><span class="gl">계절</span>' + chip("season", "auto", "자동") + chip("season", "spring", "🌸 봄") + chip("season", "summer", "☀️ 여름") + chip("season", "autumn", "🍁 가을") + chip("season", "winter", "❄️ 겨울") + "</div>" +
      '<div class="grp"><span class="gl">시간</span>' + chip("tod", "auto", "자동") + chip("tod", "dawn", "🌅 아침") + chip("tod", "day", "☀️ 낮") + chip("tod", "sunset", "🌇 노을") + chip("tod", "night", "🌙 밤") + "</div>" +
      '<div class="grp"><span class="gl">날씨</span>' + chip("wx", "auto", "자동") + chip("wx", "clear", "☀️ 맑음") + chip("wx", "cloud", "☁️ 흐림") + chip("wx", "rain", "🌧️ 비") + chip("wx", "snow", "❄️ 눈") + "</div>";
    Array.prototype.forEach.call(box.querySelectorAll(".chip"), function (b) {
      b.addEventListener("click", function () {
        var axis = b.hasAttribute("data-season") ? "season" : b.hasAttribute("data-tod") ? "tod" : "wx";
        state.scene[axis] = b.getAttribute("data-" + axis);
        if (axis === "wx") {
          if (b.getAttribute("data-wx") === "auto") fetchWeather();
          else state.weather = null;
        }
        applyScene();
        var r = sceneNow();
        toast(TOD_LABEL[r.tod] + " · " + SEASON_LABEL[r.season] + " · " + WX_LABEL[r.wx]);
      });
    });
  }
  function fetchWeather() {
    var url = "https://api.open-meteo.com/v1/forecast?latitude=37.3788&longitude=126.7948&current=temperature_2m,weather_code,is_day&timezone=Asia%2FSeoul";
    if (typeof fetch !== "function") return;
    fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("weather " + r.status);
      return r.json();
    }).then(function (d) {
      var c = d && d.current;
      if (!c) return;
      state.weather = { temp: c.temperature_2m, code: c.weather_code, isDay: c.is_day === 1 };
      applyScene();
    }).catch(function () {
      state.weather = { temp: null, code: null, isDay: null, failed: true };
      applyScene();
    });
  }

  /* ══════════════ 사옥 확대 / 이동 ══════════════ */
  var OFZ = { z: 1, cx: 508, cy: 640, base: null };
  function ofFit() {
    var stage = $("ofStage"), svg = $("ofSvg");
    if (!stage || !svg) return;
    var w = stage.clientWidth || 740, h = stage.clientHeight || 700;
    var BH = 1400, BY = -64;
    var vw = Math.max(838, BH * (w / h));
    OFZ.base = { w: vw, h: BH, x: 508 - vw / 2, y: BY };
    OF.vw = vw;
    if (OFZ.z <= 1.001) { OFZ.cx = 508; OFZ.cy = 640; }
    ofApplyView();
  }
  function ofApplyView() {
    var b = OFZ.base, svg = $("ofSvg");
    if (!b || !svg) return;
    var z = OFZ.z, w = b.w / z, h = b.h / z;
    var minx = b.x + w / 2, maxx = b.x + b.w - w / 2, miny = b.y + h / 2, maxy = b.y + b.h - h / 2;
    if (w >= b.w - 1) OFZ.cx = 508; else OFZ.cx = Math.min(maxx, Math.max(minx, OFZ.cx));
    if (h >= b.h - 1) OFZ.cy = 640; else OFZ.cy = Math.min(maxy, Math.max(miny, OFZ.cy));
    svg.setAttribute("viewBox", (OFZ.cx - w / 2).toFixed(1) + " " + (OFZ.cy - h / 2).toFixed(1) + " " + w.toFixed(1) + " " + h.toFixed(1));
    Array.prototype.forEach.call(document.querySelectorAll("#ofZoom [data-z]"), function (b2) {
      b2.classList.toggle("on", Math.abs(Number(b2.getAttribute("data-z")) - z) < 0.01);
    });
    var stage = $("ofStage");
    if (stage) stage.classList.toggle("zoomed", z > 1.01);
    var ph = $("ofPhint");
    if (ph) ph.classList.toggle("on", z > 1.01);
  }
  function ofSetZoom(z) {
    z = Math.max(1, Math.min(2.5, Math.round(z * 20) / 20));
    if (Math.abs(z - OFZ.z) < 0.001) return;
    OFZ.z = z;
    if (z <= 1.001) { OFZ.cx = 508; OFZ.cy = 640; }
    ofApplyView();
  }
  function bindStage() {
    var stage = $("ofStage");
    if (!stage || stage.getAttribute("data-bound")) return;
    stage.setAttribute("data-bound", "1");
    var drag = null;
    stage.addEventListener("pointerdown", function (e) {
      if (e.target.closest && e.target.closest("#ofZoom")) return;
      if (OFZ.z <= 1.001) return;
      drag = { x: e.clientX, y: e.clientY, cx: OFZ.cx, cy: OFZ.cy, moved: 0 };
      stage.classList.add("dragging");
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });
    stage.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
      var px = (OFZ.base.w / OFZ.z) / Math.max(1, stage.clientWidth);
      var py = (OFZ.base.h / OFZ.z) / Math.max(1, stage.clientHeight);
      OFZ.cx = drag.cx - dx * px; OFZ.cy = drag.cy - dy * py;
      ofApplyView();
    });
    var endDrag = function () {
      if (!drag) return;
      var m = drag.moved; drag = null; stage.classList.remove("dragging");
      if (m > 6) { OF.dragMoved = true; setTimeout(function () { OF.dragMoved = false; }, 80); }
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);
    stage.addEventListener("pointerleave", endDrag);
    stage.addEventListener("wheel", function (e) {
      if (OFZ.z <= 1.001) return;
      e.preventDefault();
      ofSetZoom(OFZ.z + (e.deltaY < 0 ? 0.25 : -0.25));
    }, { passive: false });
    stage.addEventListener("dblclick", function () { ofSetZoom(OFZ.z > 1.01 ? 1 : 2); });
  }
  function bindZoomButtons() {
    Array.prototype.forEach.call(document.querySelectorAll("#ofZoom [data-z]"), function (b) {
      b.addEventListener("click", function () { ofSetZoom(Number(b.getAttribute("data-z"))); });
    });
    var zi = $("ofZoomIn"), zo = $("ofZoomOut");
    if (zi) zi.addEventListener("click", function () { ofSetZoom(OFZ.z + 0.25); });
    if (zo) zo.addEventListener("click", function () { ofSetZoom(OFZ.z - 0.25); });
  }

  function renderOfficeLegacy() {
    var box = $("office-building");
    if (!box) return;
    var sig = state.agents.map(function (a) { return a.id; }).join(",") + "//" +
      state.agents.map(function (a) { return agentActivity(a.id).label; }).join(",") + "//" +
      (state.officeFloor || 7) + "//" + (state.officePick || "");
    if (sig === state.officeSig && box.childNodes.length) { renderOfficeSide(); return; }
    state.officeSig = sig;

    box.innerHTML = '<div class="office-stage" id="ofStage">' + buildOfficeSvg() +
      '<div class="of-zoom" id="ofZoom" role="group" aria-label="사옥 확대·축소">' +
      '<button type="button" id="ofZoomOut" aria-label="축소">−</button>' +
      '<button type="button" data-z="1">100%</button>' +
      '<button type="button" data-z="1.5">150%</button>' +
      '<button type="button" data-z="2">200%</button>' +
      '<button type="button" id="ofZoomIn" aria-label="확대">＋</button>' +
      "</div>" +
      '<div class="of-phint" id="ofPhint">드래그해서 사옥을 둘러보세요</div>' +
      "</div>" +
      '<aside class="office-side" id="ofSide" aria-live="polite"></aside>';
    ofCar(state.officeFloor || 7, true);
    ofFit();
    applyScene();
    bindStage();
    bindZoomButtons();
    ofApplyView();
    renderOfficeSide();
  }

  function officeFloorOf(agentId) {
    var found = 0;
    OFFICE_FLOORS.forEach(function (f) { if (f.people.indexOf(agentId) >= 0 && !found) found = f.floor; });
    return found;
  }

  function selectOfficeFloor(n) {
    state.officeFloor = n;
    state.officePick = null;
    ofCar(n);
    renderOfficeSide();
  }

  function selectOfficeAgent(id) {
    if (!id) return;
    state.officePick = id;
    var f = officeFloorOf(id);
    if (f) state.officeFloor = f;
    ofCar(state.officeFloor || f || 7);
    renderOfficeSide();
  }

  /* ── 사옥 : 직원 상태 (🔥 작업중 / 💬 6층 회의실 대기) ── */
  /* 릴레이 직원 id → 사옥(office.html) 화면 id. 사옥이 모르는 새 직원은
     자기 id 를 그대로 쓰고, 사옥이 자기 id 로 지시를 보내도 아래 FRAME_OF 가 받는다. */
  var FRAME_MAP = {
    "agent-room": "muse", "pickle": "pickle", "gemini": "gemini", "claude": "claude",
    "trend-hunter": "hunter", "quant-cfo": "quant", "viral-marketer": "viral",
    "shorts-pd": "shorts", "security": "security",
    "cs-desk": "cs", "emoticon-pd": "emoticon",
    "tax-mgr": "tax", "idea-lead": "idea", "legal-mgr": "legal",
    "secretary": "secretary", "deputy": "deputy", "kpi": "kpi", "community": "community",
    "excel": "excel", "ebook": "ebook", "kmong": "kmong", "goods": "goods",
    "littly": "littly", "motion": "motion", "qa-ops": "qa-ops"
  };
  var FRAME_OF = {};
  Object.keys(FRAME_MAP).forEach(function (id) { FRAME_OF[FRAME_MAP[id]] = id; });
  function frameAgentId(key) {
    var k = String(key || "");
    if (!k) return "";
    if (FRAME_OF[k] && state.agentById[FRAME_OF[k]]) return FRAME_OF[k];
    if (state.agentById[k]) return k;
    return "";
  }

  function officeStatusOf(id) {
    if (state.officeStatus[id] === "work" || state.officeStatus[id] === "meet") return state.officeStatus[id];
    var act = agentActivity(id);
    if (act.cls === "busy" || act.cls === "ok") return "work";
    return "meet";
  }
  function officeStatusLabel(id) { return officeStatusOf(id) === "work" ? "🔥 작업중" : "💬 회의실 대기"; }
  function officeCounts() {
    var w = 0, m = 0;
    state.agents.forEach(function (a) { if (officeStatusOf(a.id) === "work") w += 1; else m += 1; });
    return { work: w, meet: m };
  }
  function officeToggle(id) {
    state.officeStatus[id] = officeStatusOf(id) === "work" ? "meet" : "work";
    renderOfficeSide();
    pushOfficeState();
    toast(agentOf(id).name + " → " + (state.officeStatus[id] === "work" ? "책상(작업중)" : "6층 회의실"));
  }

  function frameMeeting() {
    var meets = meetingIndex();
    if (!meets.length) return null;
    var rec = meets[meets.length - 1];
    var p = meetingPayload(rec);
    return {
      title: p.title, day: p.day, at: p.at,
      msgs: p.msgs.map(function (m) {
        return {
          who: m.me ? "ceo" : "agent", me: m.me ? 1 : 0, text: m.text, t: m.t,
          turn: m.turn || 0, total: m.total || 0, name: m.name || "", ico: m.ico || "",
          title: m.title || "", c: m.c || "", pending: m.pending ? 1 : 0
        };
      })
    };
  }
  function postToFrame(msg) {
    var f = $("office-frame");
    if (!f || !f.contentWindow) return;
    try { f.contentWindow.postMessage(msg, "*"); } catch (err) { /* noop */ }
  }
  function pushOfficeState() {
    if (state.tab !== "office") return;
    var st = {};
    state.agents.forEach(function (a) { var mid = FRAME_MAP[a.id]; if (mid) st[mid] = officeStatusOf(a.id); });
    var meet = frameMeeting();
    var sig = JSON.stringify(st) + "//" + JSON.stringify(meet);
    if (sig === state.frameSig) return;
    state.frameSig = sig;
    postToFrame({ type: "office:state", statuses: st, meeting: meet });
  }
  function onFrameMessage(e) {
    var d = e.data;
    if (!d || typeof d !== "object" || !d.type) return;
    if (d.type === "office:command") { officeFrameCommand(d); return; }
    if (d.type === "office:hello") { pushOfficeState(); pushFrameReplies(true); return; }
    if (d.type !== "office:select") return;
    if (d.agent && frameAgentId(d.agent)) selectOfficeAgent(frameAgentId(d.agent));
    else if (d.floor) selectOfficeFloor(Number(d.floor));
    postToFrame({ type: "office:focus", floor: state.officeFloor, agent: state.officePick, open: d.agent ? null : Number(d.floor) });
  }
  window.addEventListener("message", onFrameMessage);

  function officeFrameCommand(d) {
    var text = String(d.text || "").trim();
    if (!text) return;
    var agentId = frameAgentId(d.agent) || frameAgentId(d.localId);
    var agent = agentId && state.agentById[agentId] ? state.agentById[agentId] : null;
    if (!state.session) {
      postToFrame({ type: "office:reply", agent: d.agent, localId: d.localId, error: "PC에서 구글 로그인 후 지시할 수 있습니다." });
      return;
    }
    if (!agent) {
      postToFrame({ type: "office:reply", agent: d.agent, localId: d.localId, error: "이 직원은 아직 명부에 없습니다. 새로고침(F5) 후 다시 지시해 주세요." });
      return;
    }
    toast(agent.name + "에게 지시를 보냈습니다. 답변이 오면 사옥 창에 뜹니다.");
    api("/api/muse-chat/send", { method: "POST", body: { message: text, source: agent.id, meeting_turns: 1 } })
      .then(function () { return syncFeed(); })
      .then(function () { pushFrameReplies(); })
      .catch(function (err) {
        postToFrame({ type: "office:reply", agent: d.agent, localId: d.localId, error: err.message || "지시를 보내지 못했습니다." });
      });
  }

  function pushFrameReplies(force) {
    state.framePushed = state.framePushed || {};
    state.feed.forEach(function (i) {
      if (i.status !== "done" || !i.reply) return;
      var key = i.id + ":" + (i.replied_at || "");
      if (!force && state.framePushed[key]) return;
      state.framePushed[key] = 1;
      var a = agentOf(i.source);
      var fid = FRAME_MAP[a.id] || a.id;
      postToFrame({ type: "office:reply", agent: fid, localId: fid, name: a.name, text: i.reply, at: i.replied_at });
    });
  }

  function loadTrafficSummary() {
    if (!state.session) return Promise.resolve();
    return api("/api/traffic-summary").then(function (data) {
      var s = data && (data.summary || data.traffic || data);
      if (s && typeof s === "object" && (s.littly || s.insta || s.kmong)) {
        state.traffic = s;
        if (state.tab === "office") renderOfficeSide();
      }
    }).catch(function () { /* 아직 집계 API가 없으면 화면의 실측값을 그대로 쓴다 */ });
  }

  function bindOfficeFrame() {
    var f = $("office-frame");
    if (!f || f.getAttribute("data-bound")) return;
    f.setAttribute("data-bound", "1");
    f.addEventListener("load", function () { setTimeout(pushOfficeState, 150); });
  }

  /* ── 채널 지표 (12-12 실측) : 담당자·층을 누르면 도킹에 바로 뜬다 ── */
  var CH_STATS = {
    viral: {
      title: "📣 바이럴 채널 지표",
      stamp: "12/12 실측",
      rows: [
        ["인스타 @dailykit.kr", "팔로워 4 · 팔로잉 50 · 게시물 7"],
        ["만다라트 릴스", "게시 완료 · 첫 댓글 게시 완료"],
        ["릴스 링크", '<a href="https://www.instagram.com/reel/Dg2bYtQMhtF/" target="_blank" rel="noopener">instagram.com/reel/Dg2bYtQMhtF</a>'],
        ["스레드 @dailykit.kr", "폰 앱 프로필 생성 대기 중"],
        ["리틀리 유입 · 오늘", "인스타 10회(클릭 2 · 22%) · 페북 6회 · 스레드 1회"]
      ],
      note: "릴스 첫 댓글에 리틀리 링크를 남겨 인스타 → 리틀리 유입을 만들고 있습니다."
    },
    traffic: {
      title: "📊 4대 플랫폼 트래픽 통합 집계",
      stamp: "1시간 자동 갱신",
      role: "4대 플랫폼 트래픽·매출 총괄 책임 (주담당)",
      owner: "바이럴 마케터(CMO) × 퀀트 CFO 공동 전담 · 피클(COO) 총괄"
    },
    littly: {
      title: "🛍️ 리틀리 스토어 지표",
      stamp: "12/12 실측",
      rows: [
        ["리틀리 litt.ly/agudwns779_", "페이지뷰 64회 · 클릭 9회(14%) · 매출 0원"],
        ["상품 클릭", "스티커 2 · 텍티컬달력 2 · 디지털명함 2"],
        ["", "가계부 1 · 하트달력 1 · 만다라트 1"],
        ["카카오 이모티콘", "「하트토끼의 하루」 1탄 심사 대기 · 2탄 시안"]
      ],
      note: "방문은 있지만 결제가 아직 0건 — 상세 첫 화면에 가격·구성을 올리는 A안을 4층·5층이 진행 중입니다."
    }
  };
  function channelKeyFor(id, floor) {
    if (id === "viral-marketer" || id === "quant-cfo") return "traffic";
    if (id === "claude" || id === "pickle") return "littly";
    if (!id) {
      if (floor === 5 || floor === 2) return "traffic";
      if (floor === 3 || floor === 6) return "littly";
    }
    return "";
  }
  function trafficRows() {
    var s = state.traffic || {};
    var L = s.littly || {}, I = s.insta || s.instagram || {}, T = s.threads || s.thread || {}, K = s.kmong || {}, P = s.peak || {};
    var num = function (v, d) { var n = Number(v); return isNaN(n) ? d : n; };
    var today = num(L.today, 64), total = num(L.total, 64), clicks = num(L.clicks, 9);
    var rate = L.rate !== undefined ? num(L.rate, 14) : (today ? Math.round(clicks / today * 100) : 0);
    var sales = num(L.sales, 0);
    var followers = num(I.followers, 4), posts = num(I.posts, 7), reels = num(I.reels, 1);
    var pending = num(K.pending, 6), ksales = num(K.sales, 0);
    return [
      ["리틀리 · litt.ly/agudwns779_", "오늘 누적 " + today + "회 · 총 누적 " + total + "회 · 클릭 " + clicks + "회(" + rate + "%) · 매출 " + (sales ? sales.toLocaleString() + "원" : "0원") + "\n1시간마다 자동 갱신 · 상품 클릭 스티커 2 · 텍티컬달력 2 · 디지털명함 2 · 가계부/하트달력/만다라트 각 1"],
      ["인스타 · @dailykit.kr", "팔로워 " + followers + "명 · 게시물 " + posts + "개 · 릴스 " + reels + "편 게시 완료\n" + '<a href="https://www.instagram.com/reel/Dg2bYtQMhtF/" target="_blank" rel="noopener">만다라트 릴스 · 첫 댓글 게시 완료</a>'],
      ["스레드 · @dailykit.kr", (T.profile || "프로필 개설 완료") + " · " + (T.reels || "릴스 업로드 진행 중")],
      ["카카오 이모티콘 · 데일리킷", "「하트토끼의 하루」 1탄 심사 대기"],
      ["피크 시간대", P.note || "첫 1시간 자동 집계(00:01)부터 시간대별 증가량 자동 산출"]
    ];
  }

  function channelCard(key) {
    var d = CH_STATS[key];
    if (!d) return null;
    var card = el("div", "chstat");
    var head = el("div", "chstat-head");
    head.appendChild(el("b", null, d.title));
    head.appendChild(el("span", "chstat-stamp", d.stamp));
    card.appendChild(head);
    if (d.role) card.appendChild(el("p", "chstat-role", "담당 역할 — " + d.role));
    (d.rows || trafficRows()).forEach(function (r) {
      var row = el("div", "chstat-row");
      row.appendChild(el("span", "chstat-k", r[0]));
      var v = el("span", "chstat-v");
      if (r[1].indexOf("<a ") >= 0) v.innerHTML = r[1]; else v.textContent = r[1];
      row.appendChild(v);
      card.appendChild(row);
    });
    if (d.owner) {
      var owner = el("p", "chstat-owner");
      owner.appendChild(el("b", null, "관리 주체"));
      owner.appendChild(document.createTextNode(" " + d.owner));
      card.appendChild(owner);
    }
    if (d.note) card.appendChild(el("p", "chstat-note", d.note));
    return card;
  }

  function dockKey() {
    return [state.officeFloor, state.officePick || "", officeSig()].join("|");
  }

  function sidePerson(agent, picked) {
    var act = { cls: officeStatusOf(agent.id), label: officeStatusLabel(agent.id) };
    var btn = el("button", "side-person" + (picked ? " picked" : ""));
    btn.type = "button";
    btn.setAttribute("data-pick", agent.id);
    btn.style.setProperty("--agent-bg", agent.color);
    btn.style.setProperty("--agent-ink", agent.ink);
    btn.style.setProperty("--agent-line", agent.border);
    var av = el("span", "side-avatar", agent.emoji);
    av.style.background = agent.color;
    av.style.color = agent.ink;
    btn.appendChild(av);
    var body = el("span", "side-body");
    body.appendChild(el("span", "side-name", agent.name));
    body.appendChild(el("span", "side-role", shortTitle(agent) + " · " + (OF_ROLE[agent.id] || agent.duty || agent.role)));
    btn.appendChild(body);
    btn.appendChild(el("span", "side-state " + act.cls, act.label));
    return btn;
  }

  function dockAgentCard(agent) {
    var card = el("div", "side-picked");
    var head = el("div", "side-picked-head");
    var av = el("span", "side-picked-emoji", agent.emoji);
    av.style.background = agent.color;
    av.style.color = agent.ink;
    head.appendChild(av);
    var txt = el("div", "side-picked-txt");
    txt.appendChild(el("strong", null, agent.name));
    txt.appendChild(el("span", "side-picked-title", agent.title));
    txt.appendChild(el("span", "side-picked-duty", OF_ROLE[agent.id] || agent.duty || agent.role));
    head.appendChild(txt);
    card.appendChild(head);

    var st = officeStatusOf(agent.id);
    var act = agentActivity(agent.id);
    var row = el("div", "side-chips");
    row.appendChild(el("span", "side-state inline " + st, officeStatusLabel(agent.id)));
    row.appendChild(el("span", "side-chip-note", st === "work" ? (act.label || "책상에서 작업 중") : "6층 전략회의실에서 회의 중"));
    card.appendChild(row);

    var toggle = el("button", "side-toggle", st === "work" ? "💬 회의실로 보내기" : "🔥 책상으로 복귀");
    toggle.type = "button";
    toggle.setAttribute("data-status-toggle", agent.id);
    card.appendChild(toggle);

    var q = ofQuota(agent);
    if (q) {
      var qb = el("span", "quota-badge", (q.live ? "🔋 " : "") + q.t);
      if (q.live) {
        var num = parseInt(q.t, 10);
        qb.className = "quota-badge " + (num >= 80 ? "ok" : num >= 30 ? "warn" : "low");
      } else if (q.tone === "ok") qb.className = "quota-badge ok";
      else if (q.tone === "mute") qb.className = "quota-badge mute";
      qb.title = q.live ? "릴레이가 센 오늘 남은 제미나이 한도" : (q.tone === "mute" ? "이 엔진은 별도 크레딧이라 제미나이 잔여 %와 무관" : "릴레이 조회 없이 표시");
      card.appendChild(qb);
    }
    return card;
  }

  function dockMeetingCard() {
    var meets = meetingIndex();
    var card = el("div", "side-meet");
    var head = el("div", "side-meet-head");
    head.appendChild(el("b", null, "💬 6층 전략회의실"));
    var seats = state.agents.filter(function (a) { return officeStatusOf(a.id) === "meet"; });
    head.appendChild(el("span", null, seats.length + "명 대기 · 회의 중"));
    card.appendChild(head);
    if (!meets.length) {
      card.appendChild(el("p", "side-meet-empty", "진행 중인 회의가 없습니다. 6층에 지시를 보내면 회의가 열립니다."));
      return card;
    }
    var rec = meets[meets.length - 1];
    var p = meetingPayload(rec);
    var topic = el("div", "side-meet-topic", p.title);
    topic.title = p.title;
    card.appendChild(topic);
    var sum = summarizeMeeting(p);
    var sumBox = el("div", "side-meet-sum");
    sumBox.appendChild(el("b", null, "📌 회의 요약"));
    sumBox.appendChild(el("p", "sms-c", "핵심 결론 — " + (sum.conclusion || "집계 중")));
    if (sum.next.length) sumBox.appendChild(el("p", "sms-n", "다음 할 일 — " + sum.next[0]));
    card.appendChild(sumBox);
    var body = el("div", "side-meet-feed");
    p.msgs.slice(-4).forEach(function (m) {
      if (m.me) body.appendChild(kkMsg({ name: "나", emoji: "나" }, m.text, { me: true, at: m.t, turn: m.turn, total: m.total }));
      else body.appendChild(kkMsg(m.name ? { name: m.name, emoji: m.ico, title: m.title, color: m.c, ink: "#fff", border: m.c } : { name: "AI", emoji: "🤖" }, m.text, { at: m.t, turn: m.turn, total: m.total, pending: !!m.pending, engine: m.engine, backup: !!m.backup }));
    });
    card.appendChild(body);
    var open = el("button", "side-btn", "📋 회의록 전체 보기 (잘림 없이)");
    open.type = "button";
    open.setAttribute("data-meet-open", rec.id);
    card.appendChild(open);
    return card;
  }

  function dockFeedCard(agent, n) {
    var card = el("div", "side-feed-card");
    var head = el("div", "side-feed-head");
    head.appendChild(el("b", null, "💬 " + (agent ? agent.name + " 답변" : n + "F 답변 피드")));
    head.appendChild(el("span", "side-feed-live", "● 실시간 3초"));
    card.appendChild(head);
    var feed = el("div", "side-feed");
    feed.id = "dock-feed";
    card.appendChild(feed);
    paintDockFeed();
    return card;
  }
  function dockFeedTarget() {
    var n = state.officeFloor || 7;
    var picked = state.officePick && state.agentById[state.officePick] ? state.agentById[state.officePick] : null;
    if (picked) return { agent: picked, n: n };
    var first = ofPeople(n)[0];
    return { agent: first || null, n: n };
  }
  function paintDockFeed() {
    var feed = $("dock-feed");
    if (!feed) return;
    var t = dockFeedTarget();
    var agent = t.agent;
    feed.innerHTML = "";
    if (!agent) {
      feed.appendChild(el("p", "empty small", "이 층에는 상주 AI가 없습니다. 7층에서 피클(COO)에게 위임해 보세요."));
      return;
    }
    var items = state.feed.filter(function (i) { return agentOf(i.source).id === agent.id; }).slice(-5);
    if (!items.length) {
      feed.appendChild(el("p", "empty small", agent.name + "에게 보낸 지시가 아직 없습니다. 아래 입력창에서 바로 지시하면 2~3초 안에 답변이 여기에 뜹니다."));
      return;
    }
    items.forEach(function (item) {
      var p = messageOf(item);
      var at = timeOf(item.created_at);
      feed.appendChild(kkMsg({ name: "나", emoji: "나" }, p.meeting ? (p.extra || p.topic) : item.message, {
        me: true, at: at, read: item.status === "done" ? "읽음" : "1"
      }));
      if (item.status === "done" && item.reply) {
        feed.appendChild(kkMsg(agent, item.reply, { at: timeOf(item.replied_at), turn: p.meeting ? p.turn : 0, total: p.meeting ? p.total : 0 }));
      } else {
        feed.appendChild(kkMsg(agent, "답변을 작성하고 있어요…", { pending: true, at: at }));
      }
    });
    feed.scrollTop = feed.scrollHeight;
  }

  function directForm(n, picked, opts) {
    opts = opts || {};
    var wrap = el("div", "side-direct" + (opts.compact ? " compact" : ""));
    var head = el("div", "sd-head");
    head.appendChild(el("b", null, "🚀 바로 지시"));
    head.appendChild(el("span", null, picked
      ? picked.emoji + " " + picked.name + "에게 바로 전송합니다"
      : n + "F 상주 AI에게 바로 전송합니다"));
    wrap.appendChild(head);

    if (!state.session) {
      wrap.appendChild(el("p", "sd-login", "구글 로그인 후 바로 지시할 수 있습니다."));
      var login = el("button", "sd-send ghost", "🔐 구글 로그인");
      login.type = "button";
      login.setAttribute("data-direct-login", "1");
      wrap.appendChild(login);
    }

    var quick = el("div", "sd-presets");
    if (picked && (picked.id === "quant-cfo" || picked.id === "viral-marketer") && n !== 7) quick.style.display = "none";
    var floor = ofFloor(n);
    var presets = [];
    if (picked && picked.id === "pickle") presets.push("오늘 4대 채널 업무 팀별로 배분해서 진행해 줘");
    if (picked && picked.id === "security") presets.push("보안 점검해서 이상 유무 보고해 줘");
    if (floor && floor.acts) floor.acts.slice(0, 2).forEach(function (a) { if (a.t) presets.push(a.t); });
    presets.slice(0, 3).forEach(function (t, i) {
      var b = el("button", "sd-preset", t.length > 26 ? t.slice(0, 25) + "…" : t);
      b.type = "button";
      b.title = t;
      b.setAttribute("data-preset", t);
      quick.appendChild(b);
    });
    if (quick.childNodes.length) wrap.appendChild(quick);

    var btn = el("button", "sd-send", "🚀 바로 지시 전송");
    btn.type = "button";
    btn.setAttribute("data-direct-send", "1");
    if (!state.session) btn.disabled = true;

    if (opts.compact) {
      var row = el("div", "sd-row");
      var inp = el("input", "sd-line");
      inp.id = "direct-input";
      inp.type = "text";
      inp.maxLength = 600;
      inp.placeholder = picked ? picked.name + "에게 한 줄로 지시" : "이 층에 한 줄로 지시";
      inp.value = state.directDraft || "";
      inp.addEventListener("input", function () { state.directDraft = inp.value; });
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); sendDirect(); } });
      row.appendChild(inp);
      btn.textContent = "전송";
      btn.classList.add("inline");
      row.appendChild(btn);
      wrap.appendChild(row);
    } else {
      var ta = el("textarea", "sd-input");
      ta.id = "direct-input";
      ta.rows = 3;
      ta.maxLength = 600;
      ta.placeholder = picked ? picked.name + "에게 지시할 내용을 적어 주세요. (예: 이번 주 창고 입고 일정 정리해 줘)" : "이 층에 지시할 내용을 적어 주세요";
      ta.value = state.directDraft || "";
      ta.addEventListener("input", function () { state.directDraft = ta.value; });
      wrap.appendChild(ta);
      wrap.appendChild(btn);
    }
    var fallback = ofPeople(n)[0] ? ofPeople(n)[0].id : state.cooId;
    var target = picked ? picked.id : fallback;
    wrap.appendChild(el("p", "sd-hint", state.session
      ? "→ " + (agentOf(target) ? agentOf(target).name : "피클(COO)") + " · 답변은 위 피드에 2~3초마다 새로 뜹니다"
      : "로그인하면 이 창에서 바로 보낼 수 있습니다."));
    state.directTarget = target || "";
    return wrap;
  }

  function sendDirect() {
    if (!state.session) { toast("구글 로그인 후 바로 지시할 수 있습니다.", true); return; }
    var input = $("direct-input");
    var msg = input ? input.value.trim() : "";
    if (!msg) { if (input) input.focus(); toast("지시할 내용을 적어 주세요.", true); return; }
    if (state.sending) return;
    var target = state.directTarget || "";
    if (!target) { toast("지시할 직원이 없습니다. 6층에서 피클(COO)을 골라 주세요.", true); return; }
    var body = { message: msg, source: target, meeting_turns: 1 };
    state.sending = true;
    toast("지시를 보내는 중…");
    api("/api/muse-chat/send", { method: "POST", body: body }).then(function () {
      state.directDraft = "";
      if (input) input.value = "";
      toast(agentOf(target).name + "에게 지시를 보냈습니다. 답변이 오면 피드에 뜹니다.");
      return syncFeed();
    }).then(function () {
      paintDockFeed();
    }).catch(function (err) {
      toast(err.message || "지시를 보내지 못했습니다.", true);
    }).then(function () { state.sending = false; });
  }

  function officeSig() {
    return state.feed.map(function (i) { return i.id + ":" + i.status + ":" + (i.reply ? i.reply.length : 0); }).join(",")
      + "//" + state.agents.map(function (a) { return a.id + ":" + officeStatusOf(a.id); }).join(",");
  }

  function renderOfficeSide() {
    var box = $("ofSide");
    if (!box) return;
    var n = state.officeFloor || 7;
    var floor = ofFloor(n);
    var people = ofPeople(n);
    var acc = OF_ACC[n] || "#ffb648";
    var picked = state.officePick && state.agentById[state.officePick] ? state.agentById[state.officePick] : null;
    var counts = officeCounts();
    var hereWork = people.filter(function (a) { return officeStatusOf(a.id) === "work"; }).length;
    var hereMeet = people.filter(function (a) { return officeStatusOf(a.id) === "meet"; }).length;

    state.officeKey = dockKey();
    box.innerHTML = "";
    box.style.setProperty("--acc", acc);
    var scroll = el("div", "dock-scroll");
    box.appendChild(scroll);

    /* 1. 상태 요약 */
    var top = el("div", "dock-top");
    var live = el("span", "dock-live");
    live.appendChild(el("i", null));
    live.appendChild(document.createTextNode("LIVE"));
    top.appendChild(live);
    var sum = el("span", "dock-sum");
    sum.appendChild(el("b", "w", "🔥 작업중 " + counts.work));
    sum.appendChild(el("b", "m", "💬 회의실 " + counts.meet));
    top.appendChild(sum);
    scroll.appendChild(top);

    /* 2. 층 헤더 (채널 지표가 있으면 카드 안 한 줄로 대체) */
    var chKey = channelKeyFor(picked ? picked.id : "", n);
    var head = el("div", "side-head");
    if (!chKey) {
    head.appendChild(el("div", "side-no", pad2(n) + "F"));
    var titleWrap = el("div", "side-title");
    titleWrap.appendChild(el("h3", null, (floor && floor.name) || n + "F"));
    var meta = el("p", "side-meta");
    meta.textContent = people.length
      ? (people.length + "명 배치 · 여기 작업 " + hereWork + " · 회의실 " + hereMeet)
      : (n === 7 ? "대표님 전용 · 피클(COO) 위임 창구" : n === 1 ? "출입 통제 · 방문객 안내 · 보안" : "이 층은 비어 있습니다");
    titleWrap.appendChild(meta);
    head.appendChild(titleWrap);
    scroll.appendChild(head);
    }

    /* 2-1. 채널 지표 (바이럴 · 리틀리 담당) — 층·직원을 누르면 맨 위에 바로 */
    if (chKey) {
      var ch = channelCard(chKey);
      if (ch) {
        ch.insertBefore(el("p", "chstat-floor", pad2(n) + "F · " + ((floor && floor.name) || n + "F") + (picked ? " · " + picked.name : "")), ch.firstChild);
        scroll.appendChild(ch);
      }
    }

    /* 3~4. 이 층 직원 · 고른 직원 상태 카드 (채널 지표가 있으면 접는다) */
    if (!chKey) {
      var list = el("div", "side-people");
      if (people.length) {
        people.forEach(function (a) { list.appendChild(sidePerson(a, picked && picked.id === a.id)); });
      } else {
        list.appendChild(el("p", "side-empty", n === 7
          ? "대표님이 직접 지시하고, 실행은 피클(COO)이 6개 부서로 나눕니다."
          : "상주 AI가 없는 층입니다. 6층 피클(COO)에게 위임하면 팀별로 배분합니다."));
      }
      scroll.appendChild(list);
      if (picked) scroll.appendChild(dockAgentCard(picked));
    }

    /* 5. 6층 회의실 (6층이거나, 고른 직원이 회의실 대기일 때) */
    if (n === 6 || (picked && officeStatusOf(picked.id) === "meet")) scroll.appendChild(dockMeetingCard());

    /* 6. 실시간 답변 피드 */
    scroll.appendChild(dockFeedCard(picked, n));

    /* 7. 바로 지시 (도킹 하단 고정) */
    box.appendChild(directForm(n, picked, { compact: !!chKey }));

    /* 8. 안내 */
    box.appendChild(el("p", "side-hint", "왼쪽 사옥에서 층이나 직원을 누르면 이 패널이 그 층·직원으로 바뀝니다 · 답변은 3초마다 새로 그립니다"));

    /* 채널 지표 카드가 있으면 도킹 스크롤을 그 카드에 맞춘다 (표가 잘리지 않게) */
    var stCard = box.querySelector(".chstat");
    var sc = box.querySelector(".dock-scroll");
    if (stCard && sc) {
      var sr = sc.getBoundingClientRect(), cr = stCard.getBoundingClientRect();
      sc.scrollTop = Math.max(0, sc.scrollTop + (cr.top - sr.top) - 6);
    }

    /* 이벤트 */
    Array.prototype.forEach.call(box.querySelectorAll("[data-pick]"), function (b) {
      b.addEventListener("click", function () { selectOfficeAgent(b.getAttribute("data-pick")); });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-status-toggle]"), function (b) {
      b.addEventListener("click", function () { officeToggle(b.getAttribute("data-status-toggle")); });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-meet-open]"), function (b) {
      b.addEventListener("click", function () { openMeetModal(b.getAttribute("data-meet-open")); });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-preset]"), function (b) {
      b.addEventListener("click", function () {
        var ta = $("direct-input");
        if (ta) { ta.value = b.getAttribute("data-preset"); state.directDraft = ta.value; ta.focus(); }
      });
    });
    var send = box.querySelector("[data-direct-send]");
    if (send) send.addEventListener("click", sendDirect);
    var login = box.querySelector("[data-direct-login]");
    if (login) login.addEventListener("click", function () { startLogin(); });
  }

  function renderOffice() {
    /* 사옥 화면은 office.html(미니앱과 같은 화면)이 그린다 — 여기서는 도킹 패널만 갱신 */
    if (!$("ofSide")) return;
    var typing = document.activeElement && document.activeElement.id === "direct-input";
    if (!typing && dockKey() !== state.officeKey) renderOfficeSide();
    else paintDockFeed();
  }

  function focusAgent(id) {
    if (id === "security") { startDelegation(); $("order-input").value = SEC_TASK; return; }
    var agent = agentOf(id);
    state.target = agent.id;
    state.delegate = false;
    applyTarget();
    savePrefs();
    switchTab("order");
    var input = $("order-input");
    input.value = agent.name + ", ";
    input.focus();
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) { /* noop */ }
    setOrderStatus(agent.name + "에게 지시", "busy");
    toast(agent.emoji + " " + agent.name + "(" + shortTitle(agent) + ")에게 지시할 내용을 이어서 쓰세요.");
  }

  function startFloorMeeting(floorNumber) {
    var floor = null;
    OFFICE_FLOORS.forEach(function (f) { if (f.floor === floorNumber) floor = f; });
    if (!floor || !floor.people.length) return;
    if (floor.people.length < 2) { focusAgent(floor.people[0]); return; }
    state.mode = "meeting";
    state.participants = floor.people.slice();
    state.turns = defaultTurns(floor.people.length);
    applyMode();
    savePrefs();
    switchTab("chat");
    $("chat-input").focus();
    toast(floor.floor + "F " + floor.name + " 부서 회의를 준비했습니다. 주제를 쓰고 보내세요.");
  }

  function startDelegation() {
    state.delegate = true;
    state.mode = "delegate";
    state.target = state.cooId;
    var roster = (state.defaults && state.defaults.coo_participants) || [];
    var picked = roster.filter(function (id) { return !!state.agentById[id]; });
    if (picked.length >= 2) state.participants = picked;
    state.turns = defaultTurns(participantCount());
    applyMode();
    savePrefs();
    switchTab("order");
    var input = $("order-input");
    input.value = "";
    input.focus();
    setOrderStatus("위임 준비", "busy");
    toast("총괄관리자(피클)에게 위임합니다. 지시를 크게 써 주세요.");
  }

  /* ────────────────────────────── 이벤트 연결 ────────────────────────────── */
  function bind() {
    $("logout").addEventListener("click", logout);
    $("tab-btn-order").addEventListener("click", function () { switchTab("order"); });
    $("tab-btn-chat").addEventListener("click", function () { switchTab("chat"); });
    $("tab-btn-office").addEventListener("click", function () { switchTab("office"); });
    $("tab-btn-ceo").addEventListener("click", function () { switchTab("ceo"); });
    if ($("ceo-go-office")) $("ceo-go-office").addEventListener("click", function () { switchTab("office"); });
    if ($("ceo-go-chat")) $("ceo-go-chat").addEventListener("click", function () { switchTab("chat"); });
    $("order-form").addEventListener("submit", sendOrder);
    $("chat-form").addEventListener("submit", sendChat);

    $("target-pills").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-target]");
      if (!btn) return;
      state.target = btn.getAttribute("data-target");
      state.delegate = false;
      applyTarget();
      savePrefs();
    });

    $("delegate-toggle").addEventListener("change", function (event) {
      state.delegate = !!event.target.checked;
      if (state.delegate) state.mode = "delegate";
      applyTarget();
      savePrefs();
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-mode]"), function (btn) {
      btn.addEventListener("click", function () {
        state.mode = btn.getAttribute("data-mode");
        state.delegate = state.mode === "delegate";
        state.turns = defaultTurns(participantCount());
        applyMode();
        savePrefs();
      });
    });

    $("participant-pills").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-participant]");
      if (!btn) return;
      toggleParticipant(btn.getAttribute("data-participant"));
    });

    $("turn-pills").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-turns]");
      if (!btn) return;
      state.turns = Math.min(MAX_TURN, Number(btn.getAttribute("data-turns")));
      applyMode();
      savePrefs();
    });

    $("office-building").addEventListener("click", function (event) {
      if (event.target.closest && event.target.closest("[data-direct-send]")) { sendDirect(); return; }
      if (event.target.closest && event.target.closest("[data-direct-login]")) {
        if (state.session) { toast("이미 로그인되어 있습니다."); return; }
        toast("구글 로그인으로 이동합니다.");
        logout();
        return;
      }
      if (event.target.closest && event.target.closest("[data-sec-order]")) {
        state.directTarget = "delegate";
        state.directDraft = SEC_TASK;
        var di = $("direct-input");
        if (di) di.value = SEC_TASK;
        var ds = $("direct-target");
        if (ds) ds.value = "delegate";
        toast("보안 점검 지시를 채웠습니다. 🚀 전송을 누르세요.");
        if (di) di.focus();
        return;
      }
      var pickEl = event.target.closest ? event.target.closest("[data-pick]") : null;
      if (pickEl) {
        var pid = pickEl.getAttribute("data-pick");
        if (pid) { selectOfficeAgent(pid); return; }
      }
      var quickEl = event.target.closest ? event.target.closest("[data-quick]") : null;
      if (quickEl) {
        var qtext = quickEl.getAttribute("data-quick");
        switchTab("order");
        var qinput = $("order-input");
        qinput.value = qtext;
        qinput.focus();
        toast("수익관제 최신화 지시를 준비했습니다. 보내기를 누르세요.");
        return;
      }
      var floorEl = event.target.closest ? event.target.closest("[data-floor-n]") : null;
      if (floorEl) {
        selectOfficeFloor(Number(floorEl.getAttribute("data-floor-n")));
        return;
      }
      var agentBtn = event.target.closest("[data-agent]");
      if (agentBtn) { focusAgent(agentBtn.getAttribute("data-agent")); return; }
      var orderBtn = event.target.closest("[data-floor-order]");
      if (orderBtn) { focusAgent(orderBtn.getAttribute("data-floor-order")); return; }
      var meetBtn = event.target.closest("[data-floor-meeting]");
      if (meetBtn) { startFloorMeeting(Number(meetBtn.getAttribute("data-floor-meeting"))); return; }
      if (event.target.closest("[data-floor-delegate]")) { startDelegation(); }
    });

    window.addEventListener("resize", function () { if (state.tab === "office") ofFit(); });
    $("office-delegate").addEventListener("click", startDelegation);
    $("office-refresh").addEventListener("click", function () {
      state.officeSig = "";
      renderOffice();
      syncFeed();
      toast("사옥 상태를 새로 고쳤습니다.");
    });

    $("tidy").addEventListener("click", function () {
      state.tidy = true;
      $("tidy").hidden = true;
      $("untidy").hidden = false;
      renderChat();
      toast("화면만 정리했습니다. 되돌리기로 복구할 수 있어요.");
    });
    $("untidy").addEventListener("click", function () {
      state.tidy = false;
      $("tidy").hidden = false;
      $("untidy").hidden = true;
      renderChat();
    });

    $("order-input").addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      if (event.metaKey || event.ctrlKey) {
        event.preventDefault();
        $("order-form").dispatchEvent(new Event("submit", { cancelable: true }));
        return;
      }
      if (event.shiftKey || event.altKey) return;
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      $("order-form").dispatchEvent(new Event("submit", { cancelable: true }));
    });
    /* ── 채팅방 v3 : 대상 선택 · 직원 명부 · 드로어 · 새 메시지 점프 ── */
    $("chat-target").addEventListener("change", function (event) {
      state.target = event.target.value;
      state.delegate = false;
      applyTarget();
      savePrefs();
      var agent = agentOf(state.target);
      toast(agent.emoji + " " + agent.name + "(" + shortTitle(agent) + ")에게 묻습니다.");
    });

    $("rail-list").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-rail]");
      if (!btn) return;
      var id = btn.getAttribute("data-rail");
      if (state.mode === "single") {
        state.target = id;
        state.delegate = false;
        applyTarget();
        savePrefs();
      } else if (!toggleParticipant(id)) {
        return;
      }
      renderRail();
      closeDrawer();
      var input = $("chat-input");
      if (input) input.focus();
    });

    $("rail-filter").addEventListener("input", function (event) {
      state.railFilter = event.target.value;
      renderRail();
    });

    $("open-rail").addEventListener("click", function () { openDrawer("rail"); });
    $("open-summary").addEventListener("click", function () { openDrawer("side"); });
    $("rail-close").addEventListener("click", closeDrawer);
    $("side-close").addEventListener("click", closeDrawer);
    $("chat-drawer-back").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && state.drawer) closeDrawer();
    });

    $("rail-delegate").addEventListener("click", function () {
      state.mode = "delegate";
      state.delegate = true;
      state.target = state.cooId;
      var roster = (state.defaults && state.defaults.coo_participants) || [];
      var picked = roster.filter(function (id) { return !!state.agentById[id]; });
      if (picked.length >= 2) state.participants = picked;
      applyMode();
      savePrefs();
      closeDrawer();
      var input = $("chat-input");
      if (input) input.focus();
      toast("피클(총괄관리자)에게 위임합니다. 회의 주제를 크게 써 주세요.");
    });

    $("rail-meeting").addEventListener("click", function () {
      state.mode = "meeting";
      state.delegate = false;
      applyMode();
      savePrefs();
      closeDrawer();
      var input = $("chat-input");
      if (input) input.focus();
    });

    $("quick-chips").addEventListener("click", function (event) {
      var chip = event.target.closest("[data-quick]");
      if (!chip) return;
      var input = $("chat-input");
      if (!input) return;
      input.value = chip.getAttribute("data-quick");
      autoGrow(input);
      updateCharCount();
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) { /* noop */ }
    });

    $("jump-latest").addEventListener("click", function () {
      var feed = $("chat-feed");
      if (!feed) return;
      feed.scrollTop = feed.scrollHeight;
      state.atBottom = true;
      state.unseen = 0;
      updateJump();
    });

    $("chat-feed").addEventListener("scroll", function () {
      var feed = $("chat-feed");
      var gap = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
      state.atBottom = gap < 90;
      if (state.atBottom) state.unseen = 0;
      updateJump();
    }, { passive: true });

    $("chat-feed").addEventListener("click", function (event) {
      var pick = event.target.closest("[data-pick-agent]");
      if (!pick) return;
      var id = pick.getAttribute("data-pick-agent");
      if (!id || !state.agentById[id]) return;
      state.target = id;
      if (state.mode !== "single") state.mode = "single";
      state.delegate = false;
      applyMode();
      savePrefs();
      toast(agentOf(id).name + "에게 1회 질문을 준비했습니다.");
    });

    $("chat-input").addEventListener("input", function () {
      autoGrow($("chat-input"));
      updateCharCount();
    });

    /* Enter 전송 · Shift+Enter 줄바꿈 (한글 조합 중에는 보내지 않는다) */
    $("chat-input").addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        $("chat-form").dispatchEvent(new Event("submit", { cancelable: true }));
        return;
      }
      if (event.shiftKey || event.altKey) return;
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      $("chat-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    });
  }

  function boot() {
    if (state.booted) return;
    state.booted = true;
    bindOperatorUi();
    applyOperatorFromUrl();
    bind();
    window.addEventListener("message", function (e) {
      var d = e.data || {};
      /* 사옥 iframe(office.html)이 자기 기본 운영자를 보내 상단 선택을 덮어쓰지 않게 무시한다.
         운영자 선택은 이 화면(상단 전환·?operator=…)이 기준이다. */
      if (d.type === "office:operator" && d.operator) {
        var frame = document.getElementById("office-frame");
        if (frame && frame.contentWindow) {
          try { frame.contentWindow.postMessage({ type: "office:operator:set", operator: OPERATOR, operator_name: operatorName() }, "*"); } catch (e) {}
        }
      }
    });
    renderSceneBar();
    setAgents(FALLBACK_AGENTS, FALLBACK_DEFAULTS);  // 로그인 전에도 칩·사옥 골격을 그린다
    fetchWeather();
    var session = loadSession();
    if (session) {
      state.session = session;
      enterApp();
    } else {
      $("view-app").hidden = true;
      $("view-login").hidden = false;
      startLogin();
      loadAgents();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  /* 테스트/디버깅용 최소 노출 (비밀값 없음) */
  window.AIOffice = {
    state: state,
    debugOperator: function () { return { op: OPERATOR, name: operatorName(), search: location.search }; },
    applyOperatorFromUrl: applyOperatorFromUrl,
    setOperator: setOperator,
    agentOf: agentOf,
    refresh: function () { return state.tab === "order" ? refreshOrderLog() : syncFeed(); },
    focusAgent: focusAgent,
    startDelegation: startDelegation
  };
})();
