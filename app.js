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
    { id: "agent-room", name: "메타 뮤즈", emoji: "🎭", role: "상품 기획·디자인·콘텐츠", title: "크리에이티브 디렉터 (CD)", rank: "lead", rank_label: "팀장", duty: "상품 기획·디자인·콘텐츠 제작", color: "#e6e0fb", ink: "#453a86", border: "#d3c9f6", order: 10, mode: "polling", meeting: true, aliases: ["web"] },
    { id: "pickle", name: "피클", emoji: "🥒", role: "업무 배분·조율·취합", title: "총괄 관리자 (COO)", rank: "coo", rank_label: "총괄관리자", duty: "대표 직속 관리자 — 업무 배분·조율·취합", color: "#d5f3e4", ink: "#0f5c41", border: "#b9e6d1", order: 20, mode: "polling", meeting: true, aliases: [] },
    { id: "gemini", name: "제미나이", emoji: "✨", role: "시장분석·데이터 검증", title: "전략기획실장 (CSO)", rank: "lead", rank_label: "팀장", duty: "시장분석·데이터 검증·경쟁사 리서치", color: "#dbe9fd", ink: "#23407d", border: "#bcd4f5", order: 30, mode: "auto", meeting: true, aliases: [] },
    { id: "claude", name: "클로드", emoji: "✍️", role: "카피·문서·코드 검수", title: "수석 카피·품질팀장 (QA)", rank: "lead", rank_label: "팀장", duty: "상세페이지 카피·공식 문서·코드 검수", color: "#fdebc8", ink: "#7a4a06", border: "#f6d79b", order: 40, mode: "auto", meeting: true, aliases: [] },
    { id: "trend-hunter", name: "트렌드 헌터", emoji: "🔍", role: "실시간 이슈·공모전", title: "리서치 팀장", rank: "lead", rank_label: "팀장", duty: "스레드 키워드·공모전·체험단·실시간 이슈 발굴", color: "#cdf3fa", ink: "#05505f", border: "#a5e7f2", order: 50, mode: "auto", meeting: true, aliases: [] },
    { id: "quant-cfo", name: "퀀트 재무이사", emoji: "📈", role: "재무·숫자 검산", title: "재무·투자 본부장 (CFO)", rank: "lead", rank_label: "팀장", duty: "주식·자산/부채·크몽 정산·세무 검산", color: "#cdefe0", ink: "#065f46", border: "#6ee7b7", order: 60, mode: "auto", meeting: true, aliases: [] },
    { id: "viral-marketer", name: "바이럴 마케터", emoji: "📣", role: "훅·전환율", title: "그로스 마케팅 팀장 (CMO)", rank: "lead", rank_label: "팀장", duty: "인스타/스레드 훅·크몽/리틀리 전환율", color: "#fbdceb", ink: "#8a1352", border: "#f6bcd8", order: 70, mode: "auto", meeting: true, aliases: [] }
  ];
  var FALLBACK_DEFAULTS = {
    target: "agent-room",
    participants: ["agent-room", "pickle"],
    coo: "pickle",
    coo_participants: ["pickle", "agent-room", "gemini", "claude", "trend-hunter", "quant-cfo", "viral-marketer"]
  };

  /* ── 사옥 도면 (층 → 부서 → 직원). 목록에 없는 신규 직원은 '신규 입주 데스크' 로 자동 표시 ── */
  var OFFICE_FLOORS = [
    { floor: 7, name: "대표실 & 스카이 라운지", icon: "👑", people: [], ceo: true },
    { floor: 6, name: "총괄관리본부 · 대회의실", icon: "👔", people: ["pickle"], role: "업무 배분·지휘" },
    { floor: 5, name: "콘텐츠 · 디자인 스튜디오", icon: "🎨", people: ["agent-room", "claude"] },
    { floor: 4, name: "크몽 · 리틀리 커머스 본부", icon: "📣", people: ["viral-marketer"] },
    { floor: 3, name: "퀀트 · 주식 · 리서치 센터", icon: "✨", people: ["gemini", "quant-cfo", "trend-hunter"] },
    { floor: 2, name: "현장 · 펌프 · 물류 엔지니어링실", icon: "🔧", people: ["pickle"], role: "현장지원팀" },
    { floor: 1, name: "로비 · PV5 차박 쇼룸", icon: "🚐", people: [], lobby: true }
  ];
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

  function renderOffice() {
    var box = $("office-building");
    if (!box) return;
    var sig = state.agents.map(function (a) { return a.id; }).join(",") + "//" +
      state.agents.map(function (a) { return agentActivity(a.id).label; }).join(",");
    if (sig === state.officeSig && box.childNodes.length) return;
    state.officeSig = sig;

    box.innerHTML = "";
    var assigned = {};
    OFFICE_FLOORS.forEach(function (floor) { floor.people.forEach(function (id) { assigned[id] = true; }); });

    var roof = el("div", "roof");
    roof.appendChild(el("span", "roof-light", "🏢"));
    roof.appendChild(el("span", "roof-text", "AI 비서실 사옥 · 대표 1 + AI 7"));
    box.appendChild(roof);

    OFFICE_FLOORS.forEach(function (floor) { box.appendChild(floorCard(floor)); });

    var extra = state.agents.filter(function (a) { return !assigned[a.id]; });
    if (extra.length) {
      var card = el("article", "floor floor-new");
      card.appendChild(el("div", "floor-no", "NEW"));
      var body = el("div", "floor-body");
      var head = el("div", "floor-head");
      head.appendChild(el("span", "floor-icon", "🏗️"));
      head.appendChild(el("span", "floor-name", "신규 입주 데스크"));
      body.appendChild(head);
      var people = el("div", "floor-people");
      extra.forEach(function (agent) { people.appendChild(personButton(agent)); });
      body.appendChild(people);
      card.appendChild(body);
      box.appendChild(card);
    }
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
      var agentBtn = event.target.closest("[data-agent]");
      if (agentBtn) { focusAgent(agentBtn.getAttribute("data-agent")); return; }
      var orderBtn = event.target.closest("[data-floor-order]");
      if (orderBtn) { focusAgent(orderBtn.getAttribute("data-floor-order")); return; }
      var meetBtn = event.target.closest("[data-floor-meeting]");
      if (meetBtn) { startFloorMeeting(Number(meetBtn.getAttribute("data-floor-meeting"))); return; }
      if (event.target.closest("[data-floor-delegate]")) { startDelegation(); }
    });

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
