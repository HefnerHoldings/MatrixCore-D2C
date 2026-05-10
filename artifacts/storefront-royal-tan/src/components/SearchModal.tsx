// Task #2012 (SS-2) — Royal Tan: header-søk med live autocomplete.
//
// Åpnes fra header-knappen, debouncer input ~200 ms, henter top-5
// forslag fra `sdk.searchSuggest` og lar brukeren navigere til
// /sok?q=… ved Enter eller forslag-klikk.

import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import type { SearchSuggestion } from "@matrixcore/storefront-sdk";

const DEBOUNCE_MS = 200;

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
}

export default function SearchModal({ open, onClose }: SearchModalProps) {
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Reset og fokus når modalen åpnes.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setDebounced("");
    setSuggestions([]);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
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

  function go(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    onClose();
    navigate(`/sok?q=${encodeURIComponent(trimmed)}`);
  }

  function pickSuggestion(s: SearchSuggestion) {
    if (s.kind === "product" && s.slug) {
      onClose();
      navigate(`/bestill?produkt=${s.slug}`);
      return;
    }
    go(s.text);
  }

  if (!open) return null;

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
