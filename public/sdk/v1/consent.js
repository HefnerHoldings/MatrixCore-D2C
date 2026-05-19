/*!
 * MatrixCORE Consent — drop-in JS-modul for tracking-pixels.
 * Task #2887.
 *
 * Plasser i <head> FØR Meta/GA/TikTok-pixel-snippetene:
 *   <script async src="https://engine.matrixcore.no/sdk/v1/consent.js"></script>
 *
 * Modulen leser samtykket storefront-template har lagret i localStorage
 * (`matrixcore.cookieConsent.v1`) og eksponerer et stabilt globalt API:
 *
 *   window.MatrixConsent.hasConsent("marketing")  // true/false
 *   window.MatrixConsent.getVersion()             // banner-versjon (number|null)
 *   window.MatrixConsent.getCategories()          // { marketing: true, ... }
 *   window.MatrixConsent.getSnapshot()            // full snapshot (se under)
 *
 * Pixels kan early-returne uten samtykke:
 *
 *   if (!window.MatrixConsent || !window.MatrixConsent.hasConsent("marketing")) return;
 *   fbq("track", "PageView");
 *
 * Modulen lytter på `matrixcore:consentchange` slik at pixels skrudd av
 * tidligere blir skrudd på umiddelbart når kunden gir samtykke i ettertid
 * (og motsatt). Storage-event-en plukker også opp endringer fra andre
 * tabs i samme origin.
 *
 * Hvis React-komponenten allerede har installert et rikere
 * `window.MatrixConsent` (med required-kategori-håndtering) lar vi den
 * vinne — modulen brukes da kun som fallback for sider hvor React ikke
 * er montert (statiske takke-sider, e-post-pixels osv).
 */
(function () {
  "use strict";

  if (typeof window === "undefined") return;

  var STORAGE_KEY = "matrixcore.cookieConsent.v1";
  var REACT_BRIDGE_FLAG = "__matrixcoreReactBridge";

  function safeParse(raw) {
    if (!raw || typeof raw !== "string") return null;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      if (typeof parsed.expiresAt === "number" && parsed.expiresAt <= Date.now()) {
        return null;
      }
      if (!parsed.categories || typeof parsed.categories !== "object") return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function readStored() {
    try {
      return safeParse(window.localStorage.getItem(STORAGE_KEY));
    } catch (e) {
      return null;
    }
  }

  function buildSnapshot() {
    var stored = readStored();
    return {
      categories: (stored && stored.categories) ? Object.assign({}, stored.categories) : {},
      bannerVersion: stored && typeof stored.bannerVersion === "number" ? stored.bannerVersion : null,
      configVersion: stored && typeof stored.version === "string" ? stored.version : "",
      choice: stored && typeof stored.choice === "string" ? stored.choice : null,
      savedAt: stored && typeof stored.savedAt === "number" ? stored.savedAt : null,
    };
  }

  // Hvis React-komponenten allerede har installert en rikere bridge
  // (med required-kategori-håndtering fra config), lar vi den vinne.
  var existing = window.MatrixConsent;
  if (existing && existing[REACT_BRIDGE_FLAG]) {
    return;
  }

  var snapshot = buildSnapshot();

  function refresh() {
    snapshot = buildSnapshot();
  }

  window.MatrixConsent = {
    /** True hvis kunden har samtykket til kategorien. Pixels skal
     *  early-returne hvis dette er false. Conservative-by-default: hvis
     *  ingenting er lagret returnerer vi false (= ikke samtykket). */
    hasConsent: function (category) {
      if (!category || typeof category !== "string") return false;
      return snapshot.categories[category] === true;
    },
    getVersion: function () { return snapshot.bannerVersion; },
    getCategories: function () { return Object.assign({}, snapshot.categories); },
    getSnapshot: function () {
      return {
        categories: Object.assign({}, snapshot.categories),
        bannerVersion: snapshot.bannerVersion,
        configVersion: snapshot.configVersion,
        choice: snapshot.choice,
        savedAt: snapshot.savedAt,
      };
    },
    __dropInVersion: "1.0.0",
  };

  // Lytt på endringer fra React-komponenten i samme tab.
  try {
    window.addEventListener("matrixcore:consentchange", function (ev) {
      if (ev && ev.detail && typeof ev.detail === "object") {
        var d = ev.detail;
        snapshot = {
          categories: (d.categories && typeof d.categories === "object")
            ? Object.assign({}, d.categories) : {},
          bannerVersion: typeof d.bannerVersion === "number" ? d.bannerVersion : null,
          configVersion: typeof d.configVersion === "string" ? d.configVersion : "",
          choice: typeof d.choice === "string" ? d.choice : null,
          savedAt: typeof d.savedAt === "number" ? d.savedAt : null,
        };
      } else {
        refresh();
      }
    });
  } catch (e) { /* noop */ }

  // Plukk opp endringer fra andre tabs.
  try {
    window.addEventListener("storage", function (ev) {
      if (!ev || ev.key !== STORAGE_KEY) return;
      refresh();
    });
  } catch (e) { /* noop */ }
})();
