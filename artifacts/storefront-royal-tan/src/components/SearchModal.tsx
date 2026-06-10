// Task #2012 (SS-2) — Ditt Produkt: header-søk med live autocomplete.
//
// Åpnes fra header-knappen, debouncer input ~200 ms, henter top-5
// forslag fra `sdk.searchSuggest` og lar brukeren navigere til
// /sok?q=… ved Enter eller forslag-klikk.
//
// Task #2067 — Når input-prefiks er tomt eller < 2 tegn viser dropdown
// trending-søk i stedet for prefiks-forslag. Klikk på et trending-
// forslag fyrer `search_performed` med `source: "trending_suggest"`
// (skiller seg fra Home-widgetens `source: "trending"` så SS-4 kan
// måle modal-flaten separat).
//
// Task #2070 — Husk brukerens siste 5 unike søk i localStorage og vis
// dem som "Nylige søk" øverst i dropdown (over trending) når input er
// tomt. Klikk på et nylig søk fyrer `search_performed` med
// `source: "recent_suggest"`. Brukeren kan tømme historikken via en
// "Tøm"-knapp.

import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import type { SearchSuggestion, TrendingSearchResponse } from "@matrixcore/storefront-sdk";

const DEBOUNCE_MS = 200;
const RECENT_STORAGE_KEY = "royaltan:recent-searches";
const RECENT_MAX = 5;

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
}

function loadRecent(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((q): q is string => typeof q === "string" && q.length > 0).slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

function saveRecent(list: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    /* quota / private mode — ignorer */
  }
}

export default function SearchModal({ open, onClose }: SearchModalProps) {
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [trending, setTrending] = useState<TrendingSearchResponse["queries"]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Reset og fokus når modalen åpnes.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setDebounced("");
    setSuggestions([]);
    setRecent(loadRecent());
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  // Hent trending når modalen åpnes — bakgrunns-fetch så det er klart
  // når brukeren ser tomt input.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    sdk.fetchTrending({ limit: 5 })
      .then((r) => { if (!cancelled) setTrending(r.queries); })
      .catch(() => { /* nice-to-have */ });
    return () => { cancelled = true; };
  }, [open]);

  // Lukk på Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    if (debounced.length < 2) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    sdk.searchSuggest({ q: debounced, limit: 5 })
      .then((r) => !cancelled && setSuggestions(r.suggestions))
      .catch(() => !cancelled && setSuggestions([]));
    return () => { cancelled = true; };
  }, [debounced, open]);

  function rememberQuery(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setRecent((prev) => {
      const next = [trimmed, ...prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())].slice(0, RECENT_MAX);
      saveRecent(next);
      return next;
    });
  }

  function go(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    rememberQuery(trimmed);
    onClose();
    navigate(`/sok?q=${encodeURIComponent(trimmed)}`);
  }

  function pickSuggestion(s: SearchSuggestion) {
    if (s.kind === "product" && s.slug) {
      rememberQuery(s.text);
      onClose();
      navigate(`/bestill?produkt=${s.slug}`);
      return;
    }
    go(s.text);
  }

  function pickTrending(q: string) {
    void sdk.trackEvent({
      eventName: "search_performed",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: { query: q, source: "trending_suggest" },
    }).catch(() => undefined);
    go(q);
  }

  function pickRecent(q: string) {
    void sdk.trackEvent({
      eventName: "search_performed",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: { query: q, source: "recent_suggest" },
    }).catch(() => undefined);
    go(q);
  }

  function clearRecent() {
    setRecent([]);
    saveRecent([]);
  }

  if (!open) return null;

  const showEmptyState = debounced.length < 2;
  const showRecent = showEmptyState && recent.length > 0;
  const showTrending = showEmptyState && trending.length > 0;

  return (
    <div
      data-testid="modal-search"
      role="dialog"
      aria-modal="true"
      aria-label="Søk"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15,10,5,0.6)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "10vh 16px 16px",
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#1c130a",
          color: "#f5e9d6",
          width: "100%",
          maxWidth: 560,
          padding: 16,
          borderRadius: 8,
          boxShadow: "0 24px 48px rgba(0,0,0,0.4)",
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go(query);
          }}
        >
          <input
            ref={inputRef}
            data-testid="input-search-modal"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Søk etter produkter eller artikler …"
            style={{
              width: "100%",
              padding: "12px 14px",
              fontSize: 16,
              border: "1px solid #4a3522",
              borderRadius: 6,
              background: "#2a1c0f",
              color: "#f5e9d6",
            }}
            aria-label="Søkefelt"
          />
        </form>

        {showRecent && (
          <div data-testid="region-search-recent" style={{ marginTop: 12 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                margin: "0 0 6px",
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 11,
                  color: "#8a7a64",
                  textTransform: "uppercase",
                  letterSpacing: 0.5,
                }}
              >
                Nylige søk
              </p>
              <button
                type="button"
                data-testid="button-recent-clear"
                onClick={clearRecent}
                style={{
                  background: "transparent",
                  color: "#b89c75",
                  border: "none",
                  padding: "2px 4px",
                  cursor: "pointer",
                  fontSize: 11,
                  textTransform: "uppercase",
                  letterSpacing: 0.5,
                }}
              >
                Tøm
              </button>
            </div>
            <ul
              data-testid="list-search-recent"
              style={{ listStyle: "none", padding: 0, margin: 0 }}
            >
              {recent.map((rq, idx) => (
                <li key={`recent-${rq}`}>
                  <button
                    type="button"
                    data-testid={`button-recent-suggestion-${idx}`}
                    onClick={() => pickRecent(rq)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      background: "transparent",
                      color: "#f5e9d6",
                      border: "none",
                      borderBottom: "1px solid #3a2a1a",
                      cursor: "pointer",
                      fontSize: 14,
                    }}
                  >
                    <span style={{ marginRight: 8, fontSize: 11, color: "#8a7a64" }}>
                      Nylig
                    </span>
                    {rq}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {showTrending && (
          <div data-testid="region-search-trending" style={{ marginTop: 12 }}>
            <p
              style={{
                margin: "0 0 6px",
                fontSize: 11,
                color: "#8a7a64",
                textTransform: "uppercase",
                letterSpacing: 0.5,
              }}
            >
              Trending nå
            </p>
            <ul
              data-testid="list-search-trending"
              style={{ listStyle: "none", padding: 0, margin: 0 }}
            >
              {trending.map((tq, idx) => (
                <li key={`trending-${tq.query}`}>
                  <button
                    type="button"
                    data-testid={`button-trending-suggestion-${idx}`}
                    onClick={() => pickTrending(tq.query)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      background: "transparent",
                      color: "#f5e9d6",
                      border: "none",
                      borderBottom: "1px solid #3a2a1a",
                      cursor: "pointer",
                      fontSize: 14,
                    }}
                  >
                    <span style={{ marginRight: 8, fontSize: 11, color: "#8a7a64" }}>
                      Trending
                    </span>
                    {tq.query}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {debounced.length >= 2 && (
          <ul
            data-testid="list-search-suggestions"
            style={{ listStyle: "none", padding: 0, margin: "12px 0 0" }}
          >
            {suggestions.length === 0 && (
              <li
                data-testid="text-search-suggestions-empty"
                style={{ padding: "8px 4px", color: "#b89c75", fontSize: 13 }}
              >
                Ingen forslag — trykk Enter for å se alle treff.
              </li>
            )}
            {suggestions.map((s, idx) => (
              <li key={`${s.kind}-${s.text}-${idx}`}>
                <button
                  type="button"
                  data-testid={`button-suggestion-${idx}`}
                  onClick={() => pickSuggestion(s)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "10px 12px",
                    background: "transparent",
                    color: "#f5e9d6",
                    border: "none",
                    borderBottom: "1px solid #3a2a1a",
                    cursor: "pointer",
                    fontSize: 14,
                  }}
                >
                  <span style={{ marginRight: 8, fontSize: 11, color: "#8a7a64" }}>
                    {s.kind === "product" ? "Produkt" : "Søk"}
                  </span>
                  {s.text}
                </button>
              </li>
            ))}
          </ul>
        )}

        <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            data-testid="button-search-close"
            onClick={onClose}
            style={{
              background: "transparent",
              color: "#b89c75",
              border: "1px solid #4a3522",
              padding: "6px 14px",
              borderRadius: 4,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            Lukk
          </button>
          <button
            type="button"
            data-testid="button-search-submit"
            onClick={() => go(query)}
            disabled={query.trim().length < 2}
            style={{
              background: "#c8a36a",
              color: "#1c130a",
              border: "none",
              padding: "6px 14px",
              borderRadius: 4,
              cursor: query.trim().length < 2 ? "not-allowed" : "pointer",
              fontSize: 13,
              opacity: query.trim().length < 2 ? 0.5 : 1,
            }}
          >
            Søk
          </button>
        </div>
      </div>
    </div>
  );
}
