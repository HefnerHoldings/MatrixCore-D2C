/* MatrixCORE single-pixel — Task #3033.
 *
 * Erstatter per-front klient-pixels (fbq/ttq/gtag/GA4). Ett script-tag i
 * <head> på storefronten:
 *
 *   <script src="https://admin.example.no/sdk/v1/matrixcore-pixel.js"
 *           data-front="royal-tan" async></script>
 *
 * Pixelen:
 *   1. Henter /api/storefront/v1/tracking/config (med ?front=<slug>).
 *   2. Lagrer en anonymousId i localStorage så server-relayet kan
 *      identifisere brukeren på tvers av sesjoner.
 *   3. Skriver Google Consent Mode v2 default = DENIED, oppdaterer ved
 *      hver matrixcore:consent-event.
 *   4. Sender events til /tracking/event-ingest. Server-relayet fan-er
 *      ut til Meta CAPI, TikTok Events, Google Enhanced, GA4 MP og
 *      Klaviyo (avhengig av aktive cdp_destinations for tenanten).
 *   5. Auto-page_view ved load + ved history.pushState (SPA-vennlig).
 *
 * Public API på window.MatrixCORE:
 *   .track(name, props)            generelt event
 *   .identify(props)               oppdaterer customerId/email/phone
 *   .consent(state)                {marketing, tracking, personalization}
 *   .ready(fn)                     callback når config er hentet
 *
 * Eksterne integrasjoner kan også fyre CustomEvents på document:
 *   document.dispatchEvent(new CustomEvent('matrixcore:track',
 *     { detail: { name: 'add_to_cart', payload: {...} } }));
 */
(function () {
  'use strict';
  if (window.MatrixCORE && window.MatrixCORE.__loaded) return;

  var script = document.currentScript ||
    (function () {
      var s = document.getElementsByTagName('script');
      return s[s.length - 1];
    })();

  var frontSlug = script.getAttribute('data-front') || '';
  var apiBase = script.getAttribute('data-api-base') || originFromScript(script);
  var debug = script.getAttribute('data-debug') === 'true';

  function originFromScript(s) {
    try { return new URL(s.src).origin; } catch (e) { return ''; }
  }

  function log() {
    if (!debug) return;
    try { console.log.apply(console, ['[MatrixCORE]'].concat([].slice.call(arguments))); }
    catch (e) { /* no-op */ }
  }

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'aid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  // ---------------- state ----------------
  var config = null;
  var configReady = false;
  var readyCallbacks = [];
  var queue = [];
  var consentState = { marketing: false, tracking: false, personalization: false };
  var identity = { customerId: null, email: null, phone: null };

  function aid() {
    var key = (config && config.anonymousIdCookie) || 'mc_aid';
    try {
      var v = window.localStorage.getItem(key);
      if (!v) { v = uuid(); window.localStorage.setItem(key, v); }
      return v;
    } catch (e) {
      return 'session-' + uuid();
    }
  }

  // ---------------- Consent Mode v2 ----------------
  function pushConsent(mode, state) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    var m = state.marketing ? 'granted' : 'denied';
    var p = state.personalization ? 'granted' : 'denied';
    var t = state.tracking ? 'granted' : 'denied';
    window.gtag('consent', mode, {
      ad_storage: m,
      ad_user_data: m,
      ad_personalization: p,
      analytics_storage: t,
      personalization_storage: p,
      functionality_storage: 'granted',
      security_storage: 'granted'
    });
  }

  // Default = DENIED — kjøres umiddelbart for å være på plass før noen
  // GA4-/Ads-tag (hvis dual-mode) initialiserer.
  pushConsent('default', consentState);

  // ---------------- transport ----------------
  function consentSatisfied() {
    var required = (config && config.consentPurposes) || ['tracking'];
    for (var i = 0; i < required.length; i++) {
      if (!consentState[required[i]]) return false;
    }
    return true;
  }

  function postEvent(payload) {
    // 1) Config ikke hentet enda — buffrer.
    if (!config) { queue.push(payload); return; }
    // 2) Legacy-modus = rollback til klient-pixels alene; server-relay
    //    skal IKKE motta events i denne modusen, uansett om consent er
    //    gitt. Vi dropper også fra køen for å unngå å fyre dem ved
    //    senere modus-bytte.
    if (config.trackingMode === 'legacy') {
      log('drop (legacy mode):', payload.eventName);
      return;
    }
    // 3) Consent ikke gitt ennå — buffrer og dren ved consent-grant.
    if (!consentSatisfied()) {
      log('queue (consent pending):', payload.eventName);
      queue.push(payload);
      return;
    }
    var url = apiBase.replace(/\/$/, '') + config.ingestEndpoint +
      '?front=' + encodeURIComponent(config.frontSlug);
    var body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(url,
          new Blob([body], { type: 'application/json' }))) {
        return;
      }
    } catch (e) { /* fallback under */ }
    try {
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body,
        credentials: 'omit',
        keepalive: true
      }).catch(function () { /* svelg */ });
    } catch (e) { /* svelg */ }
  }

  function buildPayload(name, props) {
    return {
      eventName: name,
      eventId: uuid(),
      url: location.href,
      customerId: identity.customerId,
      payload: extend({
        anonymousId: aid(),
        title: document.title,
        referrer: document.referrer || null,
        email: identity.email,
        phone: identity.phone
      }, props || {})
    };
  }

  function extend(a, b) {
    var o = {}; var k;
    for (k in a) if (Object.prototype.hasOwnProperty.call(a, k)) o[k] = a[k];
    for (k in b) if (Object.prototype.hasOwnProperty.call(b, k)) o[k] = b[k];
    return o;
  }

  // ---------------- public API ----------------
  var api = {
    __loaded: true,
    track: function (name, props) {
      if (!name) return;
      var p = buildPayload(String(name), props);
      log('track', p);
      postEvent(p);
    },
    identify: function (props) {
      if (!props || typeof props !== 'object') return;
      if (props.customerId) identity.customerId = String(props.customerId);
      if (props.email) identity.email = String(props.email);
      if (props.phone) identity.phone = String(props.phone);
    },
    consent: function (state) {
      if (!state || typeof state !== 'object') return;
      consentState = {
        marketing: !!state.marketing,
        tracking: !!state.tracking,
        personalization: !!state.personalization
      };
      pushConsent('update', consentState);
      // Drain queue når consent nettopp ble OK.
      if (configReady && consentSatisfied()) drainQueue();
    },
    ready: function (fn) {
      if (typeof fn !== 'function') return;
      if (configReady) fn(config); else readyCallbacks.push(fn);
    },
    getConfig: function () { return config; }
  };
  window.MatrixCORE = api;

  // CustomEvent-bridge — lar tema-utviklere fyre events uten å
  // referere window.MatrixCORE direkte.
  document.addEventListener('matrixcore:track', function (e) {
    var d = (e && e.detail) || {};
    api.track(d.name || d.eventName, d.payload || d.props);
  });
  document.addEventListener('matrixcore:consent', function (e) {
    api.consent((e && e.detail) || {});
  });
  document.addEventListener('matrixcore:identify', function (e) {
    api.identify((e && e.detail) || {});
  });

  // ---------------- bootstrap ----------------
  function drainQueue() {
    var q = queue.slice(); queue.length = 0;
    for (var i = 0; i < q.length; i++) postEvent(q[i]);
  }

  function autoPageView() {
    api.track('page_view', { path: location.pathname + location.search });
  }

  function patchHistoryForSpa() {
    var push = history.pushState;
    var replace = history.replaceState;
    function fire() { setTimeout(autoPageView, 0); }
    history.pushState = function () { var r = push.apply(this, arguments); fire(); return r; };
    history.replaceState = function () { var r = replace.apply(this, arguments); fire(); return r; };
    window.addEventListener('popstate', fire);
  }

  function fetchConfig() {
    if (!frontSlug) { log('mangler data-front'); return; }
    var url = apiBase.replace(/\/$/, '') +
      '/api/storefront/v1/tracking/config?front=' + encodeURIComponent(frontSlug);
    fetch(url, { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (!cfg) { log('config-feil'); return; }
        config = cfg;
        configReady = true;
        log('config loaded', cfg);
        for (var i = 0; i < readyCallbacks.length; i++) {
          try { readyCallbacks[i](cfg); } catch (e) { /* svelg */ }
        }
        readyCallbacks.length = 0;
        if (cfg.trackingMode === 'legacy') return; // server-relay av
        autoPageView();
        patchHistoryForSpa();
        if (consentSatisfied()) drainQueue();
      })
      .catch(function (err) { log('config-fetch feilet', err); });
  }

  fetchConfig();
})();
