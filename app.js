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

  /* ── /api/agents 를 못 받아도 화면이 서도록 두는 사본 ── */
  var FALLBACK_AGENTS = [
    { id: "agent-room", name: "메타 뮤즈", emoji: "🎭", role: "상품 기획·디자인·콘텐츠", title: "크리에이티브 디렉터 (CD)", rank: "lead", rank_label: "팀장", duty: "인스타 캐러셀·하트토끼 디자인", color: "#e6e0fb", ink: "#453a86", border: "#d3c9f6", order: 10, mode: "polling", meeting: true, aliases: ["web"] },
    { id: "pickle", name: "피클", emoji: "🥒", role: "업무 배분·조율·취합", title: "총괄 관리자 (COO)", rank: "coo", rank_label: "총괄관리자", duty: "부서 배분·일정·크몽/리틀리 총괄", color: "#d5f3e4", ink: "#0f5c41", border: "#b9e6d1", order: 20, mode: "polling", meeting: true, aliases: [] },
    { id: "gemini", name: "제미나이", emoji: "✨", role: "시장분석·데이터 검증", title: "전략기획실장 (CSO)", rank: "lead", rank_label: "팀장", duty: "사업 전략·시장 데이터 검증", color: "#dbe9fd", ink: "#23407d", border: "#bcd4f5", order: 30, mode: "auto", meeting: true, aliases: [] },
    { id: "claude", name: "클로드", emoji: "✍️", role: "카피·문서·코드 검수", title: "수석 카피·품질팀장 (QA)", rank: "lead", rank_label: "팀장", duty: "전자책·엑셀 QA 검수·CS 응대 매뉴얼", color: "#fdebc8", ink: "#7a4a06", border: "#f6d79b", order: 40, mode: "auto", meeting: true, aliases: [] },
    { id: "trend-hunter", name: "트렌드 헌터", emoji: "🔍", role: "실시간 이슈·공모전", title: "리서치 팀장", rank: "lead", rank_label: "팀장", duty: "경쟁가·숏츠/스레드 트렌드 조사", color: "#cdf3fa", ink: "#05505f", border: "#a5e7f2", order: 50, mode: "auto", meeting: true, aliases: [] },
    { id: "quant-cfo", name: "퀀트 재무이사", emoji: "📈", role: "정산·세무 검산", title: "재무·정산 본부장 (CFO)", rank: "lead", rank_label: "팀장", duty: "수수료·실수령액·세무·월 100만 목표 검산", color: "#cdefe0", ink: "#065f46", border: "#6ee7b7", order: 60, mode: "auto", meeting: true, aliases: [] },
    { id: "viral-marketer", name: "바이럴 마케터", emoji: "📣", role: "훅·전환율", title: "그로스 마케팅 팀장 (CMO)", rank: "lead", rank_label: "팀장", duty: "숏츠·릴스 대본·첫 줄 훅 제작", color: "#fbdceb", ink: "#8a1352", border: "#f6bcd8", order: 70, mode: "auto", meeting: true, aliases: [] }
  ];
  var FALLBACK_DEFAULTS = {
    target: "agent-room",
    participants: ["agent-room", "pickle"],
    coo: "pickle",
    coo_participants: ["pickle", "agent-room", "gemini", "claude", "trend-hunter", "quant-cfo", "viral-marketer"]
  };

  /* ── 사옥 도면 (층 → 부서 → 직원). 목록에 없는 신규 직원은 '신규 입주 데스크' 로 자동 표시 ── */
  var OFFICE_FLOORS = [
    { floor: 7, name: "대표실 & 스카이 라운지", icon: "👑", people: [], ceo: true, role: "4대 사업 최종 의사결정" },
    { floor: 6, name: "총괄관리본부 · 전략회의실", icon: "👔", people: ["pickle", "gemini"], role: "배분·일정·전략 검증" },
    { floor: 5, name: "인스타 · 스레드 바이럴 스튜디오", icon: "🎨", people: ["agent-room", "viral-marketer", "shorts-pd"], role: "릴스·카드뉴스·컷편집" },
    { floor: 4, name: "크몽 전자책 · 템플릿 개발실", icon: "✍️", people: ["claude"], role: "전자책·엑셀 QA" },
    { floor: 3, name: "리틀리 굿즈 · 팬덤 연구소", icon: "🐇", people: ["agent-room", "claude"], role: "굿즈·자동발송 데스크" },
    { floor: 2, name: "시장 리서치 & 정산실", icon: "🔍", people: ["trend-hunter", "quant-cfo"], role: "경쟁가·CS·정산" },
    { floor: 1, name: "웰컴 로비 & 야외 테라스 카페", icon: "🚪", people: [], lobby: true }
  ];
  var OF_ROLE = {
    "pickle": "부서 배분·일정·크몽/리틀리 총괄",
    "gemini": "사업 전략·시장 데이터 검증",
    "agent-room": "인스타 캐러셀·하트토끼 디자인",
    "viral-marketer": "숏츠·릴스 대본·첫 줄 훅",
    "shorts-pd": "컷리스트·자막·CapCut/Vrew 제작",
    "claude": "전자책·엑셀 QA 검수·CS 매뉴얼",
    "trend-hunter": "경쟁가·숏츠/스레드 트렌드 조사",
    "quant-cfo": "수수료·실수령액·세무·월 100만 검산"
  };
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
    officeFloor: 7,
    officePick: null,
    ackedIds: {},
    orderTimer: null,
    feedTimer: null,
    tidy: false,
    sending: false,
    booted: false,
    agentsLoaded: false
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
    return title.split("(")[0].trim() || (agent && agent.role) || "";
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
    renderParticipants();
    renderTurns();
    renderOffice();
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

    return fetch(base + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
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
          throw new HttpError(res.status, detail || ("요청을 처리하지 못했습니다 (" + res.status + ")"));
        }
        return data;
      });
    }).catch(function (err) {
      if (err && err.name === "AbortError") {
        throw new Error("응답이 늦습니다. 무료 플랜은 첫 접속에 1분쯤 걸릴 수 있어요.");
      }
      if (err instanceof HttpError) throw err;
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
    state.agents.slice(0, 7).forEach(function (agent) {
      var chip = el("span", "chip chip-agent", agent.emoji + " " + agent.name);
      chip.style.background = agent.color;
      chip.style.color = agent.ink;
      chip.style.borderColor = agent.border;
      box.appendChild(chip);
    });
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
    [["tab-btn-order", "order"], ["tab-btn-chat", "chat"], ["tab-btn-office", "office"]].forEach(function (pair) {
      var btn = $(pair[0]);
      var on = pair[1] === tab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    stopTimers();
    if (tab === "office") {
      renderOffice();
      setTimeout(ofFit, 20);
    }
    if (tab === "order") {
      refreshOrderLog();
      state.orderTimer = setInterval(refreshOrderLog, ORDER_POLL_MS);
    } else {
      syncFeed();
      state.feedTimer = setInterval(syncFeed, FEED_SYNC_MS);
    }
  }

  function stopTimers() {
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
    if (state.sending) return;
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
      })
      .then(function () {
        state.sending = false;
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
        var answer = el("div", "a", item.reply);
        answer.style.background = agent.color;
        answer.style.color = agent.ink;
        answer.style.borderColor = agent.border;
        card.appendChild(answer);
        card.appendChild(el("div", "meta", agent.emoji + " " + shortTitle(agent) + " · 답변 " + timeOf(item.replied_at)));
      } else {
        card.appendChild(el("div", "waiting", "다음 답변을 기다려요…"));
      }
      log.appendChild(card);
    });
  }

  function refreshOrderLog() {
    if (!state.session) return Promise.resolve();
    setDot("busy");
    return api("/api/agent-chat/feed?limit=100").then(function (data) {
      state.feed = (data && data.items) || [];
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
    }).catch(function (err) {
      setDot("err");
      setOrderStatus("연결 문제", "err");
      toast(err.message, true);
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
    return count <= 2 ? 4 : count;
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
    renderParticipants();
    renderTurns();

    var count = participantCount();
    var hint = $("mode-hint");
    if (state.mode === "single") {
      hint.textContent = "고른 대상 한 명에게 한 번 묻습니다.";
    } else if (state.mode === "delegate") {
      hint.textContent = "총괄관리자(피클)가 먼저 열고, 고른 팀장들이 이어서 답합니다 · " + count + "명";
    } else {
      hint.textContent = "고른 순서대로 돌아가며 답합니다 · " + count + "명";
    }
    $("chat-input").placeholder = state.mode === "single"
      ? "한 번만 묻습니다. 답이 오면 알려드릴게요."
      : "주제를 던지면 " + state.turns + "턴 동안 " + count + "명이 이어서 답합니다.";
    applyTarget();
  }

  function bubble(agent, text, opts) {
    opts = opts || {};
    var row = el("div", "msg " + (opts.me ? "me" : "agent-" + agent.id));
    if (!opts.me) {
      var avatar = el("div", "avatar", agent.emoji);
      avatar.style.background = agent.color;
      avatar.style.color = agent.ink;
      avatar.style.borderColor = agent.border;
      row.appendChild(avatar);
    }
    var col = el("div", "col");
    if (!opts.me) col.appendChild(el("div", "who", opts.whoText || agent.name));
    var body = el("div", "bubble" + (opts.pending ? " pending" : ""), text);
    if (!opts.pending) {
      body.style.background = agent.color;
      body.style.color = agent.ink;
      body.style.borderColor = agent.border;
    }
    if (opts.stamp) body.appendChild(el("span", "stamp", opts.stamp));
    col.appendChild(body);
    row.appendChild(col);
    return row;
  }

  function renderChat() {
    var feed = $("chat-feed");
    var items = state.feed.slice();
    if (!items.length) {
      feed.innerHTML = "";
      feed.appendChild(el("p", "empty", "아직 메시지가 없습니다. 아래에 주제를 보내면 회의가 시작됩니다."));
      return;
    }
    if (state.tidy) items = items.slice(-4);
    feed.innerHTML = "";
    items.forEach(function (item) {
      var parsed = messageOf(item);
      var responder = agentOf(item.source);
      var count = meetingCount(item);
      var icon = meetingIcon(count);
      var kind = meetingLabel(count);
      var meetingLabelText = parsed.meeting ? (kind + " " + parsed.turn + "/" + parsed.total) : "";

      if (parsed.meeting && parsed.turn === 1) {
        var card = el("div", "meeting-card");
        var head = el("div", "head");
        head.appendChild(el("span", "tag strong", icon + " " + kind + " " + parsed.turn + "/" + parsed.total));
        head.appendChild(el("span", "tag", "주제"));
        if (count >= 3) head.appendChild(el("span", "tag", count + "명 참석"));
        card.appendChild(head);
        card.appendChild(el("div", "topic", parsed.topic));
        if (parsed.extra && parsed.extra !== parsed.topic) {
          card.appendChild(el("div", "body", parsed.extra));
        }
        feed.appendChild(card);
      } else if (parsed.meeting) {
        var badgeRow = el("div", "msg relay");
        var badge = el("button", "relay-badge", icon + " 회의 " + parsed.turn + "/" + parsed.total + " · " + responder.name + "에게 전달 중");
        badge.type = "button";
        badge.title = "중계 메시지 자세히 보기";
        var detail = el("div", "meeting-card");
        detail.hidden = true;
        var detailHead = el("div", "head");
        detailHead.appendChild(el("span", "tag", icon + " 회의 " + parsed.turn + "/" + parsed.total));
        var seat = el("span", "tag tag-agent", responder.name + "에게");
        seat.style.background = responder.color;
        seat.style.color = responder.ink;
        seat.style.borderColor = responder.border;
        detailHead.appendChild(seat);
        detail.appendChild(detailHead);
        detail.appendChild(el("div", "detail", parsed.extra || parsed.topic));
        badge.addEventListener("click", function () { detail.hidden = !detail.hidden; });
        badgeRow.appendChild(badge);
        feed.appendChild(badgeRow);
        feed.appendChild(detail);
      } else {
        feed.appendChild(bubble({ name: "나", emoji: "나" }, parsed.text, { me: true, stamp: timeOf(item.created_at) }));
      }

      if (item.status === "done" && item.reply) {
        var who = responder.emoji + " " + responder.name + " · " + shortTitle(responder) +
          (meetingLabelText ? " · " + meetingLabelText : "") + " · " + timeOf(item.replied_at);
        feed.appendChild(bubble(responder, item.reply, { whoText: who }));
      } else {
        var waitWho = responder.emoji + " " + responder.name + " · " + shortTitle(responder) + " · " + (meetingLabelText || "1회 질문");
        feed.appendChild(bubble(responder, "다음 답변을 기다려요…", { pending: true, whoText: waitWho }));
      }
    });
    if (state.tidy) feed.appendChild(el("p", "empty", "화면만 정리했습니다. 서버 기록은 그대로입니다."));
    feed.scrollTop = feed.scrollHeight;
  }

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
      var sig = feedSignature();
      if (sig !== state.feedSig) {
        state.feedSig = sig;
        if (state.tab === "chat") renderChat();
      }
      setDot("on");
      autoAck(state.feed);
      renderOffice();
    }).catch(function (err) {
      setDot("err");
      toast(err.message, true);
    });
  }

  function sendChat(event) {
    event.preventDefault();
    var input = $("chat-input");
    var message = input.value.trim();
    if (!message) { input.focus(); return; }
    if (state.sending) return;
    if (state.mode !== "single" && state.participants.length < 2) {
      toast("회의는 참석자가 2명 이상이어야 합니다.", true);
      return;
    }
    var body;
    if (state.mode === "single") {
      body = { message: message, source: state.target, meeting_turns: 1 };
    } else if (state.mode === "delegate") {
      body = { message: message, delegate: true, participants: state.participants.slice(), meeting_turns: state.turns };
    } else {
      body = { message: message, participants: state.participants.slice(), meeting_turns: state.turns, source: "agent-room" };
    }
    state.sending = true;
    api("/api/muse-chat/send", { method: "POST", body: body })
      .then(function () {
        input.value = "";
        return syncFeed();
      })
      .catch(function (err) {
        toast(err.message, true);
      })
      .then(function () {
        state.sending = false;
      });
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
      ceoText.appendChild(el("span", "person-name", "손형준 대표님"));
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
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }

  function ofQuota(agent) {
    if (!agent) return null;
    var v = agent.quota_remaining_pct;
    if (typeof v === "number" && isFinite(v)) {
      var pct = Math.max(0, Math.min(100, Math.round(v)));
      return { t: pct + "%", c: pct >= 80 ? "#57e0a6" : pct >= 30 ? "#ffd166" : "#ff5f5f", live: true };
    }
    if (agent.id === "pickle") return { t: "가용", c: "#57e0a6", live: false };
    if (agent.id === "agent-room") return { t: "외부", c: "#93a9c4", live: false };
    return null;
  }

  function ofFigure(x, by, agent, opt) {
    opt = opt || {};
    var c = (agent && agent.color) || "#5b7290";
    var ink = (agent && agent.ink) || "#0f2438";
    var emoji = (agent && agent.emoji) || "👑";
    var act = agent ? agentActivity(agent.id) : { cls: "idle", label: "대표" };
    var s = '<g class="ofig ' + (opt.cls || "") + '" data-pick="' + (agent ? agent.id : "") + '">';
    s += oe("o-sh", x, by + 1, 13, 3.2);
    s += or("o-leg", x - 7.4, by - 25, 5.4, 25, 2.4);
    s += or("o-leg", x + 2, by - 25, 5.4, 25, 2.4);
    s += or("o-torso", x - 11, by - 50, 22, 25, 6, "fill:" + c + ";stroke:" + ink + ";stroke-opacity:.25");
    s += or("o-shine", x - 7.6, by - 46, 6, 11, 3);
    s += '<g transform="translate(' + (x - 10.6) + "," + (by - 45) + ')"><g class="oarm oarm-l"><rect class="o-arm" x="-2.4" y="0" width="4.8" height="16" rx="2.4" style="fill:' + c + '"/><circle class="o-hand" cx="0" cy="16.6" r="2.9"/></g></g>';
    s += '<g transform="translate(' + (x + 10.6) + "," + (by - 45) + ')"><g class="oarm oarm-r"><rect class="o-arm" x="-2.4" y="0" width="4.8" height="16" rx="2.4" style="fill:' + c + '"/><circle class="o-hand" cx="0" cy="16.6" r="2.9"/></g></g>';
    s += '<g class="ohead" transform="translate(' + x + "," + (by - 59) + ')">';
    s += oc("o-head", 0, 0, 8.2) + op("o-hair", "M-8.3 -0.6 Q-7.4 -9.8 0 -10 Q7.4 -9.8 8.3 -0.6 Q5.2 -5.6 0 -5.8 Q-5.2 -5.6 -8.3 -0.6 Z");
    s += "</g>";
    if (agent) s += '<text class="o-job" x="' + (x + 17) + '" y="' + (by - 57) + '" font-size="15" text-anchor="middle">' + emoji + "</text>";
    var q = ofQuota(agent);
    if (q) {
      var qw = Math.max(30, q.t.length * 6.4 + 12);
      s += '<g class="ofq"><rect class="o-qbg" x="' + (x - qw / 2) + '" y="' + (by - 84) + '" width="' + qw + '" height="13" rx="6.5" style="stroke:' + q.c + '"/><text class="o-qtx" x="' + x + '" y="' + (by - 74) + '" font-size="9.5" text-anchor="middle" style="fill:' + q.c + '">' + q.t + "</text></g>";
    }
    if (opt.bubble && act.cls !== "idle") s += '<text class="o-bubtx" x="' + x + '" y="' + (by - 84) + '" font-size="9.5" text-anchor="middle">' + esc(act.label) + "</text>";
    s += "</g>";
    return s;
  }

  function ofDefs() {
    return '<linearGradient id="oSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050a14"/><stop offset=".55" stop-color="#0a1524"/><stop offset="1" stop-color="#16263b"/></linearGradient>' +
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
    s += oc("o-moonglow", 1216, 132, 78) + oc("o-moon", 1216, 132, 30) + oc("o-moonshade", 1228, 124, 26);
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

  function ofGround() {
    var s = "", i, px, py;
    s += or("o-road", -700, 1186, 2900, 140, 0);
    for (i = 0; i < 44; i++) s += or("o-lane", -680 + i * 76, 1218, 40, 5, 2, "animation-delay:-" + (i % 6) + "s");
    s += or("o-pave", -700, 1156, 2900, 32, 0) + or("o-pave2", -700, 1182, 2900, 5, 0);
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
  s += ot(16, 92, 8, '크몽 6 · 리틀리 6', 'o-lbs');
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
      ofSky() + ofCity() + ofTower() + ofElevator() + ofRoof() + ofGround() + "</svg>";
  }

  function ofFit() {
    var stage = $("ofStage"), svg = $("ofSvg");
    if (!stage || !svg) return;
    var w = stage.clientWidth || 740, h = stage.clientHeight || 700;
    var vw = Math.max(838, 1320 * (w / h));
    svg.setAttribute("viewBox", (508 - vw / 2).toFixed(1) + " -62 " + vw.toFixed(1) + " 1322");
    OF.vw = vw;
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

  function renderOffice() {
    var box = $("office-building");
    if (!box) return;
    var sig = state.agents.map(function (a) { return a.id; }).join(",") + "//" +
      state.agents.map(function (a) { return agentActivity(a.id).label; }).join(",") + "//" +
      (state.officeFloor || 7) + "//" + (state.officePick || "");
    if (sig === state.officeSig && box.childNodes.length) { renderOfficeSide(); return; }
    state.officeSig = sig;

    box.innerHTML = '<div class="office-stage" id="ofStage">' + buildOfficeSvg() + "</div>" +
      '<aside class="office-side" id="ofSide" aria-live="polite"></aside>';
    ofCar(state.officeFloor || 7, true);
    ofFit();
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

  function sidePerson(agent, picked) {
    var act = agentActivity(agent.id);
    var btn = el("button", "side-person" + (picked ? " picked" : ""));
    btn.type = "button";
    btn.setAttribute("data-pick", agent.id);
    btn.style.setProperty("--agent-bg", agent.color);
    btn.style.setProperty("--agent-ink", agent.ink);
    btn.style.setProperty("--agent-line", agent.border);
    var av = el("span", "side-avatar", agent.emoji);
    btn.appendChild(av);
    var body = el("span", "side-body");
    body.appendChild(el("span", "side-name", agent.name));
    body.appendChild(el("span", "side-role", shortTitle(agent) + " · " + (OF_ROLE[agent.id] || agent.duty || agent.role)));
    btn.appendChild(body);
    var badge = el("span", "side-state " + act.cls, act.label);
    btn.appendChild(badge);
    var q = ofQuota(agent);
    if (q) {
      var qb = el("span", "quota-badge " + (q.live ? "" : (q.t === "가용" ? "ok" : "")), (q.live ? "🔋 " : "") + q.t);
      if (q.live) { var num = parseInt(q.t, 10); qb.className = "quota-badge " + (num >= 80 ? "ok" : num >= 30 ? "warn" : "low"); }
      btn.appendChild(qb);
    }
    return btn;
  }

  function renderOfficeSide() {
    var box = $("ofSide");
    if (!box) return;
    var n = state.officeFloor || 7;
    var floor = ofFloor(n);
    var people = ofPeople(n);
    var acc = OF_ACC[n];
    var picked = state.officePick && state.agentById[state.officePick] ? state.agentById[state.officePick] : null;
    var busy = people.filter(function (a) { return agentActivity(a.id).cls === "busy"; }).length;
    var ok = people.filter(function (a) { return agentActivity(a.id).cls === "ok"; }).length;

    box.innerHTML = "";
    box.style.setProperty("--acc", acc);

    var head = el("div", "side-head");
    var num = el("div", "side-no", pad2(n) + "F");
    head.appendChild(num);
    var titleWrap = el("div", "side-title");
    titleWrap.appendChild(el("h3", "", (floor && floor.name) || n + "F"));
    var meta = el("p", "side-meta");
    meta.textContent = people.length ? (people.length + "명 배치 · 가동 " + busy + " · 최근 응답 " + ok) : (n === 7 ? "대표님 전용 · 피클 위임 창구" : n === 1 ? "PV5 쇼룸 · 방문객 안내" : "이 층은 비어 있습니다");
    titleWrap.appendChild(meta);
    head.appendChild(titleWrap);
    box.appendChild(head);

    if (picked) {
      var card = el("div", "side-picked");
      var pHead = el("div", "side-picked-head");
      pHead.appendChild(el("span", "side-picked-emoji", picked.emoji));
      var pt = el("div", "side-picked-txt");
      pt.appendChild(el("strong", "", picked.name));
      pt.appendChild(el("span", "side-picked-title", picked.title));
      pt.appendChild(el("span", "side-picked-duty", OF_ROLE[picked.id] || picked.duty || picked.role));
      pHead.appendChild(pt);
      card.appendChild(pHead);
      var act = agentActivity(picked.id);
      var row = el("div", "side-chips");
      row.appendChild(el("span", "side-state inline " + act.cls, act.label));
      var q = ofQuota(picked);
      if (q) {
        var qb = el("span", "quota-badge " + (q.live ? (q.t.indexOf("80") === 0 ? "ok" : "") : (q.t === "가용" ? "ok" : "")) , (q.live ? "🔋 " : "") + q.t);
        if (q.live) {
          var num = parseInt(q.t, 10);
          qb.className = "quota-badge " + (num >= 80 ? "ok" : num >= 30 ? "warn" : "low");
        }
        row.appendChild(qb);
      }
      card.appendChild(row);
      if (q && !q.live) card.appendChild(el("p", "side-quota-note", q.t === "외부" ? "외부 엔진으로 도는 직원이라 실시간 크레딧 % 자동 조회 미지원" : "실시간 크레딧 % 자동 조회 미지원 · 가용 상태로 응답"));
      var note = el("p", "side-note", "이 사람에게 바로 업무를 맡기면 비서실 지시 화면으로 넘어가 내용을 이어서 쓸 수 있습니다.");
      card.appendChild(note);
      box.appendChild(card);
    }

    var list = el("div", "side-people");
    if (people.length) {
      people.forEach(function (a) {
        list.appendChild(sidePerson(a, picked && picked.id === a.id));
      });
    } else {
      list.appendChild(el("p", "side-empty", n === 7 ? "대표님이 직접 지시하고, 실행은 피클(COO)이 6개 부서로 나눕니다." : "방문객·차량 안내 데스크가 상시 열려 있습니다."));
    }
    box.appendChild(list);

    if (n === 2) {
      var tax = el("div", "side-tax");
      var th = el("div", "tax-head");
      th.appendChild(el("span", "", "연 2,000만 세무구간"));
      th.appendChild(el("b", "", "0%"));
      tax.appendChild(th);
      var bar = el("div", "tax-bar"); var fill = el("i"); fill.style.width = "0%"; bar.appendChild(fill);
      tax.appendChild(bar);
      tax.appendChild(el("p", "tax-now", "현재 누적 0원 / 20,000,000원 · 안전 구간"));
      var ul = el("ul", "tax-list");
      ul.appendChild(el("li", "", "0~2,000만원: 건보료 추가 없음 · 5월 종소세 합산 신고(수수료·경비 차감)"));
      ul.appendChild(el("li", "", "2,000만원 초과분: 건강보험 소득월액보험료 추가 부과"));
      ul.appendChild(el("li", "", "부가세: 계속·반복 판매 시 사업자등록 필요 (연 4,800만원 미만 간이과세 납부 면제)"));
      tax.appendChild(ul);
      box.appendChild(tax);
    }

    var actions = el("div", "side-actions");
    if (n === 4 || n === 2) {
      var rev = el("button", "side-btn", "📊 크몽·리틀리 수익관제 최신화");
      rev.type = "button";
      rev.setAttribute("data-quick", "크몽·리틀리 수익관제 최신화해 줘");
      actions.appendChild(rev);
    }
    var target = picked ? picked.id : (people.length ? people[0].id : "");
    if (target) {
      var order = el("button", "side-btn strong", "📝 " + (picked ? picked.name + "에게 지시" : "이 층에 업무 지시"));
      order.type = "button";
      order.setAttribute("data-agent", target);
      actions.appendChild(order);
    }
    if (people.length > 1) {
      var meet = el("button", "side-btn", "🤝 이 층 부서 회의");
      meet.type = "button";
      meet.setAttribute("data-floor-meeting", String(n));
      actions.appendChild(meet);
    }
    var dele = el("button", "side-btn" + (n === 7 ? " strong" : ""), "👔 피클(COO)에게 위임");
    dele.type = "button";
    dele.setAttribute("data-floor-delegate", "1");
    actions.appendChild(dele);
    box.appendChild(actions);

    var hint = el("p", "side-hint", "층을 누르면 엘리베이터가 그 층으로 이동합니다 · 사람을 누르면 지시 창구가 바뀝니다");
    box.appendChild(hint);
  }

  function focusAgent(id) {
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
      var id = btn.getAttribute("data-participant");
      var index = state.participants.indexOf(id);
      if (index === -1) {
        state.participants.push(id);
      } else if (state.participants.length > 2) {
        state.participants.splice(index, 1);
      } else {
        toast("회의는 참석자가 2명 이상이어야 합니다.", true);
        return;
      }
      state.turns = defaultTurns(participantCount());
      applyMode();
      savePrefs();
    });

    $("turn-pills").addEventListener("click", function (event) {
      var btn = event.target.closest("[data-turns]");
      if (!btn) return;
      state.turns = Math.min(MAX_TURN, Number(btn.getAttribute("data-turns")));
      applyMode();
      savePrefs();
    });

    $("office-building").addEventListener("click", function (event) {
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
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        $("order-form").dispatchEvent(new Event("submit", { cancelable: true }));
      }
    });
    $("chat-input").addEventListener("keydown", function (event) {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        $("chat-form").dispatchEvent(new Event("submit", { cancelable: true }));
      }
    });
  }

  function boot() {
    if (state.booted) return;
    state.booted = true;
    bind();
    setAgents(FALLBACK_AGENTS, FALLBACK_DEFAULTS);  // 로그인 전에도 칩·사옥 골격을 그린다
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
    agentOf: agentOf,
    refresh: function () { return state.tab === "order" ? refreshOrderLog() : syncFeed(); },
    focusAgent: focusAgent,
    startDelegation: startDelegation
  };
})();
