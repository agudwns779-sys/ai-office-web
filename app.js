/* AI 비서실 대시보드
   - Google 로그인 게이트 (세션 토큰은 sessionStorage 에만 보관)
   - 탭 ① 비서실 지시: 대상 선택 → 1회 질문 → 25초 폴링 → 화면에 뜨면 자동 확인
   - 탭 ② 에이전트 채팅방: 28초 동기화, 말풍선, 정리/되돌리기(화면 전용)
   - 회의: 1턴 머리말은 주제만, 2턴 이후 중계문은 한 줄 배지
*/
(function () {
  "use strict";

  var CFG = window.AI_OFFICE_CONFIG || {};
  var SESSION_KEY = "ai_office_session_v1";
  var PREFS_KEY = "ai_office_prefs_v1";
  var ORDER_POLL_MS = 25000;
  var FEED_SYNC_MS = 28000;
  var REQUEST_TIMEOUT_MS = 75000;
  var MAX_TURN = 10;

  var SPEAKER = {
    "pickle": { name: "피클", badge: "피클AI", cls: "pickle", avatar: "피" },
    "agent-room": { name: "메타 뮤즈", badge: "메타 뮤즈", cls: "muse", avatar: "뮤" },
    "web": { name: "메타 뮤즈", badge: "메타 뮤즈", cls: "muse", avatar: "뮤" },
  };

  var state = {
    session: null,
    tab: "order",
    target: "agent-room",
    mode: "single",
    turns: 4,
    feed: [],
    feedSig: "",
    orderSig: "",
    ackedIds: {},
    orderTimer: null,
    feedTimer: null,
    tidy: false,
    sending: false,
    booted: false,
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
      extra: rest,
    };
  }

  function speakerOf(item) {
    return SPEAKER[item && item.source] || SPEAKER["agent-room"];
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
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

  function loadPrefs() {
    try {
      var raw = sessionStorage.getItem(PREFS_KEY);
      if (!raw) return;
      var prefs = JSON.parse(raw);
      if (prefs && (prefs.mode === "single" || prefs.mode === "meeting")) state.mode = prefs.mode;
      if (prefs && [4, 6, 8].indexOf(Number(prefs.turns)) !== -1) state.turns = Number(prefs.turns);
      if (prefs && (prefs.target === "pickle" || prefs.target === "agent-room")) state.target = prefs.target;
    } catch (err) { /* noop */ }
  }

  function savePrefs() {
    try {
      sessionStorage.setItem(PREFS_KEY, JSON.stringify({ mode: state.mode, turns: state.turns, target: state.target }));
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
      cache: "no-store",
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
      state.session = {
        token: data.token,
        email: data.email,
        name: data.name || "",
        exp: data.expires_at,
      };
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
          ux_mode: "popup",
        });
        window.google.accounts.id.renderButton(target, {
          theme: "outline",
          size: "large",
          shape: "rectangular",
          text: "signin_with",
          logo_alignment: "left",
          locale: "ko",
          width: 320,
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

  /* ────────────────────────────── 앱 진입 ────────────────────────────── */
  function enterApp() {
    $("view-login").hidden = true;
    $("view-app").hidden = false;
    $("user-email").textContent = state.session.email || "";
    loadPrefs();
    applyMode();
    applyTarget();
    switchTab("order");
    setHint("");
  }

  function logout() {
    clearSession();
    stopTimers();
    state.feed = [];
    state.feedSig = "";
    state.orderSig = "";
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
    var orderBtn = $("tab-btn-order");
    var chatBtn = $("tab-btn-chat");
    orderBtn.classList.toggle("active", tab === "order");
    chatBtn.classList.toggle("active", tab === "chat");
    orderBtn.setAttribute("aria-selected", tab === "order" ? "true" : "false");
    chatBtn.setAttribute("aria-selected", tab === "chat" ? "true" : "false");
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
  function applyTarget() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-target]"), function (btn) {
      var on = btn.getAttribute("data-target") === state.target;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-checked", on ? "true" : "false");
    });
    $("order-mode-hint").textContent = state.target === "pickle"
      ? "피클에게 한 번 묻습니다. 답이 오면 알려드릴게요."
      : "메타 뮤즈에게 한 번 묻습니다. 25초마다 확인해요.";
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
    state.sending = true;
    setOrderStatus("보내는 중…", "busy");
    api("/api/muse-chat/send", { method: "POST", body: { message: message, source: state.target, meeting_turns: 1 } })
      .then(function () {
        input.value = "";
        renderOrderLog();
        setOrderStatus("답변 대기", "busy");
      })
      .catch(function (err) {
        setOrderStatus("실패", "err");
        toast(err.message, true);
      })
      .then(function () {
        state.sending = false;
        refreshOrderLog();
      });
  }

  function orderItems() {
    return state.feed.filter(function (item) {
      return !item.meeting_id && Number(item.max_turns || 1) <= 1;
    });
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
      var card = el("div", "order-card");
      var meta = el("div", "meta");
      var tag = el("span", "tag " + (item.source === "pickle" ? "mint" : "lav"), speakerOf(item).name);
      meta.appendChild(tag);
      meta.appendChild(el("span", "tag " + (item.status === "done" ? "" : "pending"), item.status === "done" ? "답변 완료" : "대기 중"));
      meta.appendChild(el("span", null, timeOf(item.created_at)));
      card.appendChild(meta);
      var parsed = messageOf(item);
      card.appendChild(el("div", "q", parsed.text));
      if (item.status === "done" && item.reply) {
        var answer = el("div", "a" + (item.source === "pickle" ? " pickle" : ""), item.reply);
        card.appendChild(answer);
        card.appendChild(el("div", "meta", "답변 " + timeOf(item.replied_at)));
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
      var sig = state.feed.map(function (i) { return i.id + ":" + i.status + ":" + (i.reply ? i.reply.length : 0); }).join("|");
      if (sig !== state.orderSig) {
        state.orderSig = sig;
        renderOrderLog();
      }
      var pending = orderItems().filter(function (i) { return i.status !== "done"; }).length;
      setOrderStatus(pending ? "답변 대기 " + pending : "확인됨", pending ? "busy" : "ok");
      setDot("on");
      autoAck(state.feed);
    }).catch(function (err) {
      setDot("err");
      setOrderStatus("연결 문제", "err");
      toast(err.message, true);
    });
  }

  /* ────────────────────────────── ② 채팅방 ────────────────────────────── */
  function applyMode() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-mode]"), function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-mode") === state.mode);
    });
    $("turn-pills").hidden = state.mode !== "meeting";
    Array.prototype.forEach.call(document.querySelectorAll("[data-turns]"), function (btn) {
      btn.classList.toggle("active", Number(btn.getAttribute("data-turns")) === state.turns);
    });
    $("chat-input").placeholder = state.mode === "meeting"
      ? "주제를 던지면 " + state.turns + "턴 동안 두 AI가 이어서 답합니다."
      : "한 번만 묻습니다. 답이 오면 알려드릴게요.";
  }

  function bubble(speaker, text, opts) {
    opts = opts || {};
    var row = el("div", "msg " + (opts.me ? "me" : speaker.cls));
    if (!opts.me) row.appendChild(el("div", "avatar " + speaker.cls, speaker.avatar));
    var col = el("div", "col");
    if (!opts.me) col.appendChild(el("div", "who", opts.whoText || speaker.name));
    var body = el("div", "bubble" + (opts.pending ? " pending" : ""), text);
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
      var responder = speakerOf(item);
      var meetingLabel = parsed.meeting ? "회의 " + parsed.turn + "/" + parsed.total : "";

      if (parsed.meeting && parsed.turn === 1) {
        var card = el("div", "meeting-card");
        var head = el("div", "head");
        head.appendChild(el("span", "tag", "🤝 자동 회의 " + parsed.turn + "/" + parsed.total));
        head.appendChild(el("span", "tag", "주제"));
        card.appendChild(head);
        card.appendChild(el("div", "topic", parsed.topic));
        if (parsed.extra && parsed.extra !== parsed.topic) {
          card.appendChild(el("div", "body", parsed.extra));
        }
        feed.appendChild(card);
      } else if (parsed.meeting) {
        var badgeRow = el("div", "msg relay");
        var badge = el("button", "relay-badge", "🤝 회의 " + parsed.turn + "/" + parsed.total + " · " + responder.badge + "에게 전달 중");
        badge.type = "button";
        badge.title = "중계 메시지 자세히 보기";
        var detail = el("div", "meeting-card");
        detail.hidden = true;
        var detailHead = el("div", "head");
        detailHead.appendChild(el("span", "tag", "🤝 회의 " + parsed.turn + "/" + parsed.total));
        detailHead.appendChild(el("span", "tag", responder.cls === "pickle" ? "mint" : "lav", responder.name + "에게"));
        detail.appendChild(detailHead);
        detail.appendChild(el("div", "detail", parsed.extra || parsed.topic));
        badge.addEventListener("click", function () { detail.hidden = !detail.hidden; });
        badgeRow.appendChild(badge);
        feed.appendChild(badgeRow);
        feed.appendChild(detail);
      } else {
        feed.appendChild(bubble({ name: "나", cls: "me", avatar: "나" }, parsed.text, { me: true, stamp: timeOf(item.created_at) }));
      }

      if (item.status === "done" && item.reply) {
        var who = responder.name + (meetingLabel ? " · " + meetingLabel : "") + " · " + timeOf(item.replied_at);
        feed.appendChild(bubble(responder, item.reply, { whoText: who }));
      } else {
        var waitWho = responder.name + " · " + (meetingLabel || "1회 질문");
        feed.appendChild(bubble(responder, "다음 답변을 기다려요…", { pending: true, whoText: waitWho }));
      }
    });
    if (state.tidy) feed.appendChild(el("p", "empty", "화면만 정리했습니다. 서버 기록은 그대로입니다."));
    feed.scrollTop = feed.scrollHeight;
  }

  function syncFeed() {
    if (!state.session) return Promise.resolve();
    setDot("busy");
    return api("/api/agent-chat/feed?limit=100").then(function (data) {
      state.feed = (data && data.items) || [];
      var sig = state.feed.map(function (i) { return i.id + ":" + i.status + ":" + (i.reply ? i.reply.length : 0); }).join("|");
      if (sig !== state.feedSig) {
        state.feedSig = sig;
        renderChat();
      }
      setDot("on");
      autoAck(state.feed);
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
    state.sending = true;
    var turns = state.mode === "meeting" ? state.turns : 1;
    api("/api/muse-chat/send", { method: "POST", body: { message: message, source: "web", meeting_turns: turns } })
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

  /* ────────────────────────────── 이벤트 연결 ────────────────────────────── */
  function bind() {
    $("logout").addEventListener("click", logout);
    $("tab-btn-order").addEventListener("click", function () { switchTab("order"); });
    $("tab-btn-chat").addEventListener("click", function () { switchTab("chat"); });
    $("order-form").addEventListener("submit", sendOrder);
    $("chat-form").addEventListener("submit", sendChat);

    Array.prototype.forEach.call(document.querySelectorAll("[data-target]"), function (btn) {
      btn.addEventListener("click", function () {
        state.target = btn.getAttribute("data-target");
        applyTarget();
        savePrefs();
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-mode]"), function (btn) {
      btn.addEventListener("click", function () {
        state.mode = btn.getAttribute("data-mode");
        applyMode();
        savePrefs();
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-turns]"), function (btn) {
      btn.addEventListener("click", function () {
        state.turns = Math.min(MAX_TURN, Number(btn.getAttribute("data-turns")));
        applyMode();
        savePrefs();
      });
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
    var session = loadSession();
    if (session) {
      state.session = session;
      enterApp();
    } else {
      $("view-app").hidden = true;
      $("view-login").hidden = false;
      startLogin();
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
    refresh: function () { return state.tab === "chat" ? syncFeed() : refreshOrderLog(); },
  };
})();
