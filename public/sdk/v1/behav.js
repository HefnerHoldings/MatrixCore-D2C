/*!
 * MatrixCORE Behavioral Engine — drop-in JS-SDK v1.0
 * Task #302 (F5).
 *
 * Plasser i <head> på checkout-siden:
 *   <script async
 *           src="https://engine.matrixcore.no/sdk/v1/behav.js"
 *           data-tenant-id="invoyo"
 *           data-api-key="pk_invoyo_..."></script>
 *
 * SDK-en initialiserer en visitor-cookie (`eng_v_id`, 365 d), samler
 * lette adferdsmetrikker (paste/dwell/flight/mouse-rytme/submit-tid)
 * uten å sende per-tastetrykk, og eksponerer `window.MatrixEngine.check()`
 * som checkout-skjemaet kaller før submit.
 *
 * Designprinsipper (§6.2 i 13-rapporten):
 *  - Aggreger på klient — aldri per-keystroke til server.
 *  - Sample mousemove til 1/sek.
 *  - Robust mot DNT — slår av visitor-id og adferdsmåling, kjører kun blank check.
 *  - Gracefully degrade — fail-open hvis serveren returnerer 4xx/5xx.
 */
(function () {
  "use strict";

  if (typeof window === "undefined") return;
  if (window.MatrixEngine && window.MatrixEngine.__loaded) return;

  // ---------- Konfig (fra <script data-*>) -------------------------
  var script = document.currentScript || (function () {
    var all = document.getElementsByTagName("script");
    for (var i = all.length - 1; i >= 0; i--) {
      var s = all[i];
      if (s.src && s.src.indexOf("/sdk/v1/behav.js") !== -1) return s;
    }
    return null;
  })();

  var TENANT_ID = (script && script.getAttribute("data-tenant-id")) || "";
  var API_KEY = (script && script.getAttribute("data-api-key")) || "";
  var ENDPOINT_BASE = (script && script.getAttribute("data-endpoint")) ||
    (script && script.src ? script.src.replace(/\/sdk\/v1\/behav\.js.*$/, "") : "");

  if (!TENANT_ID || !API_KEY) {
    console.warn("[MatrixEngine] data-tenant-id og data-api-key må settes på <script>-taggen.");
  }

  // ---------- DNT --------------------------------------------------
  var DNT = (function () {
    try {
      return navigator.doNotTrack === "1" ||
             navigator.doNotTrack === "yes" ||
             window.doNotTrack === "1" ||
             (navigator.msDoNotTrack === "1");
    } catch (e) { return false; }
  })();

  // ---------- Cookie helpers --------------------------------------
  function setCookie(name, value, days) {
    try {
      var d = new Date();
      d.setTime(d.getTime() + days * 24 * 60 * 60 * 1000);
      document.cookie = name + "=" + value + ";expires=" + d.toUTCString() +
        ";path=/;SameSite=Lax" + (location.protocol === "https:" ? ";Secure" : "");
    } catch (e) { /* noop */ }
  }
  function getCookie(name) {
    try {
      var pair = document.cookie.split(";").map(function (s) { return s.trim(); })
        .find(function (s) { return s.indexOf(name + "=") === 0; });
      return pair ? pair.slice(name.length + 1) : null;
    } catch (e) { return null; }
  }

  // ---------- IDs --------------------------------------------------
  function newId(prefix) {
    var rand;
    try {
      var b = new Uint8Array(12);
      (window.crypto || window.msCrypto).getRandomValues(b);
      rand = Array.prototype.map.call(b, function (n) { return ("0" + n.toString(16)).slice(-2); }).join("");
    } catch (e) {
      rand = String(Math.random()).slice(2) + String(Date.now());
    }
    return prefix + "_" + rand;
  }

  var visitorId;
  if (DNT) {
    visitorId = newId("eng_v_anon"); // ikke persistert
  } else {
    visitorId = getCookie("eng_v_id");
    if (!visitorId) {
      visitorId = newId("eng_v");
      setCookie("eng_v_id", visitorId, 365);
    }
  }
  var sessionId = newId("eng_s");

  // ---------- Behavior tracker (aggregert) ------------------------
  var pageLoadAt = Date.now();
  var dwellSamples = [];      // tastetrykk hold-tid
  var flightSamples = [];     // tid mellom siste keyup og neste keydown
  var lastKeyUpAt = 0;
  var keyDownAt = {};         // key -> ts (for dwell-måling)
  var pasteCount = 0;
  var correctionCount = 0;
  var mouseSamples = [];      // siste 10 punkter, 1/sek
  var lastMouseSampleAt = 0;
  var formFocusOrder = [];

  function onKeyDown(e) {
    if (DNT) return;
    var k = e.key;
    if (typeof k !== "string") return;
    keyDownAt[k] = Date.now();
    if (lastKeyUpAt > 0) {
      var flight = keyDownAt[k] - lastKeyUpAt;
      if (flight >= 0 && flight < 5000) flightSamples.push(flight);
    }
    if (k === "Backspace" || k === "Delete") correctionCount++;
  }
  function onKeyUp(e) {
    if (DNT) return;
    var k = e.key;
    if (typeof k !== "string") return;
    var down = keyDownAt[k];
    if (down) {
      var dwell = Date.now() - down;
      if (dwell >= 0 && dwell < 1000) dwellSamples.push(dwell);
      delete keyDownAt[k];
    }
    lastKeyUpAt = Date.now();
  }
  function onPaste() { if (!DNT) pasteCount++; }
  function onMouseMove(e) {
    if (DNT) return;
    var now = Date.now();
    if (now - lastMouseSampleAt < 1000) return; // sample 1/sek
    lastMouseSampleAt = now;
    mouseSamples.push({ x: e.clientX || 0, y: e.clientY || 0, t: now });
    if (mouseSamples.length > 10) mouseSamples.shift();
  }
  function onFocusIn(e) {
    if (DNT) return;
    var t = e.target;
    if (!t || !t.tagName) return;
    var tag = String(t.tagName).toLowerCase();
    if (tag !== "input" && tag !== "textarea" && tag !== "select") return;
    var name = t.name || t.id || tag;
    if (formFocusOrder.length === 0 || formFocusOrder[formFocusOrder.length - 1] !== name) {
      formFocusOrder.push(name);
    }
  }

  function attach() {
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("mousemove", onMouseMove, { passive: true, capture: true });
    document.addEventListener("focusin", onFocusIn, true);
  }
  if (document.readyState === "complete" || document.readyState === "interactive") attach();
  else document.addEventListener("DOMContentLoaded", attach);

  // ---------- Metrikk-aggregering ---------------------------------
  function median(arr) {
    if (!arr.length) return null;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
  }
  function mouseLinearity(samples) {
    if (samples.length < 3) return null;
    // Mål varians i Δx/Δy. Lav varians (rette linjer) → høy linearitet.
    var dxs = [], dys = [];
    for (var i = 1; i < samples.length; i++) {
      dxs.push(samples[i].x - samples[i - 1].x);
      dys.push(samples[i].y - samples[i - 1].y);
    }
    function stddev(a) {
      var m = a.reduce(function (s, v) { return s + v; }, 0) / a.length;
      var v = a.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / a.length;
      return Math.sqrt(v);
    }
    var varSum = stddev(dxs) + stddev(dys);
    // 0 varians = 100 (perfekt rett); 50+ varians = 0.
    var linearity = Math.max(0, Math.min(100, Math.round(100 - varSum * 2)));
    return linearity;
  }

  function buildBehaviorMetrics() {
    // Når DNT er på sender vi en tom payload — kontrakt-match med
    // docs/api/behavioral-engine-v1.md §5.
    if (DNT) return {};
    return {
      median_dwell_ms: median(dwellSamples),
      median_flight_ms: median(flightSamples),
      paste_count: pasteCount,
      correction_count: correctionCount,
      submit_time_ms: Date.now() - pageLoadAt,
      mouse_linearity: mouseLinearity(mouseSamples),
    };
  }

  // ---------- Fingerprint (lett — kun det API-et bruker) ----------
  function getFingerprint() {
    // DNT → kun do_not_track-flagget. Ingen screen/timezone/language/hash.
    if (DNT) return { do_not_track: true };
    var fp = {
      screen_width: screen && screen.width || 0,
      screen_height: screen && screen.height || 0,
      timezone: (Intl && Intl.DateTimeFormat && Intl.DateTimeFormat().resolvedOptions().timeZone) || null,
      language: navigator.language || null,
      do_not_track: false,
    };
    try { fp.canvas_hash = canvasHash(); } catch (e) { /* noop */ }
    try { fp.audio_hash = audioContextHash(); } catch (e) { /* noop */ }
    try { fp.webgl_vendor = webglVendor(); } catch (e) { /* noop */ }
    return fp;
  }
  function canvasHash() {
    if (DNT) return null;
    var c = document.createElement("canvas");
    c.width = 200; c.height = 50;
    var ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.textBaseline = "top";
    ctx.font = "14px Arial";
    ctx.fillStyle = "#f60";
    ctx.fillRect(125, 1, 62, 20);
    ctx.fillStyle = "#069";
    ctx.fillText("matrixcore.engine.v1", 2, 15);
    return djb2(c.toDataURL());
  }
  function audioContextHash() {
    if (DNT) return null;
    if (typeof OfflineAudioContext === "undefined" && typeof window.webkitOfflineAudioContext === "undefined") return null;
    return djb2(String(navigator.hardwareConcurrency || "") + "|" + String(navigator.userAgent || ""));
  }
  function webglVendor() {
    if (DNT) return null;
    var c = document.createElement("canvas");
    var gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    if (!gl) return null;
    var info = gl.getExtension("WEBGL_debug_renderer_info");
    return info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : (gl.getParameter(gl.VENDOR) || null);
  }
  function djb2(str) {
    var hash = 5381;
    for (var i = 0; i < str.length; i++) hash = ((hash << 5) + hash) + str.charCodeAt(i);
    return "djb2_" + (hash >>> 0).toString(16);
  }

  // ---------- Public API ------------------------------------------
  /**
   * Kjør sjekk mot motor.
   * @param {Object} opts
   * @param {Object} opts.contactHashes  { email_sha256?, phone_sha256?, address_sha256? }
   * @param {Object} opts.context        { amount?, currency?, payment_method? }
   * @returns {Promise<Object>} engine-respons (eller fail-open default ved feil)
   */
  // Task #2887 — leser samtykke-snapshot fra MatrixConsent (drop-in
  // `consent.js` eller React-bridgen). Lar motoren se hvilken banner-
  // versjon kunden så og hvilke kategorier som var aktive, slik at
  // tracking-events kan dedupliseres + revisor kan koble en motorscore
  // til samtykket den ble beregnet under. Returnerer null hvis ingen
  // bridge er installert (= fronten har ikke lastet consent.js).
  function readConsentSnapshot() {
    try {
      var mc = window.MatrixConsent;
      if (mc && typeof mc.getSnapshot === "function") {
        var s = mc.getSnapshot();
        return {
          banner_version: typeof s.bannerVersion === "number" ? s.bannerVersion : null,
          config_version: typeof s.configVersion === "string" ? s.configVersion : null,
          categories: s.categories && typeof s.categories === "object" ? s.categories : {},
          choice: typeof s.choice === "string" ? s.choice : null,
        };
      }
    } catch (e) { /* noop */ }
    return null;
  }

  function check(opts) {
    opts = opts || {};
    var consent = readConsentSnapshot();
    var payload = {
      schema_version: "1.0",
      visitor_id: visitorId,
      session_id: sessionId,
      fingerprint: getFingerprint(),
      contact_hashes: opts.contactHashes || {},
      behavior_metrics: buildBehaviorMetrics(),
      context: opts.context || {},
      consent: consent, // null hvis fronten ikke har lastet consent.js
    };

    var url = (opts.endpoint || ENDPOINT_BASE) + "/v1/check";

    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Engine-Tenant-Id": TENANT_ID,
        "X-Engine-Api-Key": API_KEY,
      },
      body: JSON.stringify(payload),
      mode: "cors",
      credentials: "omit",
      keepalive: true,
    }).then(function (res) {
      if (!res.ok) {
        return { risk_band: "approved", should_hold: false, composite_score: 0, error: "engine_unavailable", status: res.status };
      }
      return res.json();
    }).catch(function (err) {
      // Fail-open — vi blokkerer aldri kunden hvis motoren er nede.
      return { risk_band: "approved", should_hold: false, composite_score: 0, error: String(err && err.message || err) };
    });
  }

  /** Sha256-hjelper for klient-siden (lager kontakt-hashes uten å eksponere PII). */
  function sha256Hex(input) {
    var enc = new TextEncoder().encode(String(input == null ? "" : input));
    return crypto.subtle.digest("SHA-256", enc).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var hex = "";
      for (var i = 0; i < bytes.length; i++) hex += ("0" + bytes[i].toString(16)).slice(-2);
      return hex;
    });
  }

  /** Normalisér norsk telefon til E.164 (+47XXXXXXXX). */
  function normalizePhoneNo(p) {
    if (!p) return "";
    var d = String(p).replace(/[^\d+]/g, "");
    if (d.indexOf("+") === 0) return d;
    if (d.length === 8) return "+47" + d;
    if (d.length === 10 && d.indexOf("47") === 0) return "+" + d;
    return d;
  }

  window.MatrixEngine = {
    __loaded: true,
    version: "1.0.0",
    visitorId: visitorId,
    sessionId: sessionId,
    tenantId: TENANT_ID,
    check: check,
    sha256: sha256Hex,
    normalizePhoneNo: normalizePhoneNo,
  };
})();
