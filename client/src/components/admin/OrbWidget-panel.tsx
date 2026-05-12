import React, { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Send, X, Minimize2, Maximize2, Volume2, VolumeX, Check, XCircle, Loader2, Bell, Radio, MessageSquare, Moon, BellOff } from "lucide-react";
import { OrbCanvas, type OrbPulseRef } from "./OrbWidget-canvas";
import type { OrbState, OrbMode, ChatMessage } from "./OrbWidget-types";
import { ORB_SIZE, STATE_CFG, getViewport } from "./OrbWidget-types";
import {
  SLASH_COMMANDS,
  filterSlashCommands,
  isSlashInput,
  formatDndRemaining,
  type SlashCommand,
  type PageSuggestion,
} from "./OrbWidget-commands";

import { useTranslation } from "react-i18next";
export const OrbStyles = () => (
  <style>{`
    @keyframes orbPulse {
      0%, 100% { opacity: 0.85; }
      50% { opacity: 1; }
    }
    @keyframes orbListenPulse {
      0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.6); }
      50% { transform: scale(1.12); box-shadow: 0 0 0 12px rgba(59, 130, 246, 0); }
    }
    @keyframes spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes liveGlow {
      0%, 100% { box-shadow: 0 0 4px rgba(34, 197, 94, 0.4); }
      50% { box-shadow: 0 0 8px rgba(34, 197, 94, 0.7); }
    }
    @keyframes moonGlow {
      0%, 100% { opacity: 0.75; }
      50% { opacity: 1; }
    }

    .orb-container { position: relative; display: flex; align-items: center; justify-content: center; }

    .orb-panel {
      background: rgba(15, 15, 20, 0.96); backdrop-filter: blur(20px);
      border: 1px solid rgba(245, 200, 66, 0.2); border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05);
    }
    .orb-message-user {
      background: rgba(245, 200, 66, 0.12); border: 1px solid rgba(245, 200, 66, 0.2);
      border-radius: 12px 12px 4px 12px; color: #f5e8c0; padding: 10px 14px; max-width: 85%; align-self: flex-end;
    }
    .orb-message-assistant {
      background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1);
      border-radius: 4px 12px 12px 12px; color: #e2e8f0; padding: 10px 14px; max-width: 90%; align-self: flex-start;
    }
    .orb-transcript {
      background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.3);
      border-radius: 8px; color: #93c5fd; font-style: italic;
    }
    .orb-input {
      background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15);
      border-radius: 10px; color: #e2e8f0; resize: none; outline: none;
      transition: border-color 0.2s;
    }
    .orb-input:focus { border-color: rgba(245, 200, 66, 0.4); }
    .orb-input::placeholder { color: rgba(255,255,255,0.3); }
    .orb-btn {
      border-radius: 8px; border: none; cursor: pointer; transition: all 0.2s;
      display: flex; align-items: center; justify-content: center;
    }
    .orb-btn-gold {
      background: linear-gradient(135deg, #f5c842, #c8a200);
      color: #1a0f00; font-weight: 600;
    }
    .orb-btn-gold:hover { background: linear-gradient(135deg, #ffd44d, #dbb300); }
    .orb-btn-ghost {
      background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.7);
    }
    .orb-btn-ghost:hover { background: rgba(255,255,255,0.15); color: #fff; }
    .orb-btn-voice-active {
      background: rgba(59, 130, 246, 0.25); color: #60a5fa;
      border: 1px solid rgba(59, 130, 246, 0.4);
      animation: orbListenPulse 1s ease-in-out infinite;
    }
    .orb-btn-dnd-active {
      background: rgba(148, 163, 184, 0.18); color: #cbd5e1;
      border: 1px solid rgba(148, 163, 184, 0.35);
    }
    .orb-mode-live {
      background: rgba(34, 197, 94, 0.15); color: #22c55e;
      border: 1px solid rgba(34, 197, 94, 0.35);
      animation: liveGlow 2s ease-in-out infinite;
    }
    .orb-mode-text {
      background: rgba(148, 163, 184, 0.15); color: #94a3b8;
      border: 1px solid rgba(148, 163, 184, 0.25);
    }
    .notification-dot {
      position: absolute; top: -3px; right: -3px; width: 14px; height: 14px;
      background: #ef4444; border-radius: 50%; border: 2px solid #0f0f14;
      animation: orbPulse 2s ease-in-out infinite;
    }
    .live-indicator {
      position: absolute; top: -2px; left: -2px; width: 10px; height: 10px;
      background: #22c55e; border-radius: 50%; border: 2px solid #0f0f14;
      animation: orbPulse 1.5s ease-in-out infinite;
    }
    .moon-indicator {
      position: absolute; bottom: -2px; right: -2px;
      width: 16px; height: 16px;
      background: rgba(15, 23, 42, 0.95); border-radius: 50%;
      border: 1.5px solid rgba(203, 213, 225, 0.6);
      display: flex; align-items: center; justify-content: center;
      color: #cbd5e1;
      animation: moonGlow 3s ease-in-out infinite;
      pointer-events: none;
    }
    .orb-slash-menu {
      position: absolute; bottom: 100%; left: 0; right: 0;
      margin-bottom: 6px;
      background: rgba(20, 20, 28, 0.98); backdrop-filter: blur(20px);
      border: 1px solid rgba(245, 200, 66, 0.25); border-radius: 12px;
      box-shadow: 0 10px 32px rgba(0,0,0,0.55);
      max-height: 240px; overflow-y: auto; padding: 6px;
      z-index: 10;
    }
    .orb-slash-item {
      display: flex; align-items: baseline; gap: 8px;
      padding: 7px 10px; border-radius: 8px;
      cursor: pointer; font-size: 12px; color: #e2e8f0;
      transition: background 0.12s;
    }
    .orb-slash-item:hover { background: rgba(255,255,255,0.06); }
    .orb-slash-item.is-active { background: rgba(245, 200, 66, 0.16); color: #fef3c7; }
    .orb-slash-cmd { font-family: ui-monospace, "SF Mono", Menlo, monospace; color: #f5c842; font-weight: 600; min-width: 110px; }
    .orb-slash-item.is-active .orb-slash-cmd { color: #ffd97a; }
    .orb-slash-desc { color: rgba(255,255,255,0.5); font-size: 11px; }
    .orb-slash-item.is-active .orb-slash-desc { color: rgba(255,255,255,0.78); }
    .orb-suggestion-chip {
      background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12);
      color: #e2e8f0; border-radius: 999px; padding: 6px 12px;
      font-size: 12px; cursor: pointer; transition: all 0.15s;
    }
    .orb-suggestion-chip:hover { background: rgba(245, 200, 66, 0.12); border-color: rgba(245, 200, 66, 0.35); color: #fef3c7; }
    .orb-suggestion-chip-cmd {
      background: rgba(245, 200, 66, 0.08); border-color: rgba(245, 200, 66, 0.22);
      color: #f5c842; font-family: ui-monospace, "SF Mono", Menlo, monospace;
    }
    .orb-suggestion-chip-cmd:hover { background: rgba(245, 200, 66, 0.18); color: #fff5d6; }
    .orb-dnd-banner {
      background: rgba(148, 163, 184, 0.1); border: 1px solid rgba(148, 163, 184, 0.25);
      color: #cbd5e1; border-radius: 8px;
      padding: 6px 10px; font-size: 11px; display: flex; align-items: center; gap: 6px;
    }
  `}</style>
);

export interface OrbChatPanelProps {
  orbState: OrbState;
  orbMode: OrbMode;
  realtimeConnected: boolean;
  realtimeConnecting: boolean;
  isMinimized: boolean;
  messages: ChatMessage[];
  input: string;
  setInput: (v: string) => void;
  transcript: string;
  voiceMode: boolean;
  setVoiceMode: (v: boolean) => void;
  showNotifications: boolean;
  notifications: Array<{ id: string; title: string; message: string; severity: string; metadata?: Record<string, unknown> | null; acknowledged_at?: string | null; acknowledged_by?: string | null }>;
  showNotificationDot: boolean;
  isPending: boolean;
  panelStyle: React.CSSProperties;
  messagesEndRef: React.RefObject<HTMLDivElement>;
  inputRef: React.RefObject<HTMLTextAreaElement>;
  onSend: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onToggleMode: () => void;
  onNotificationsClick: () => void;
  onVoiceStart: () => void;
  onVoiceStop: () => void;
  onConfirmAction: (msgIdx: number, actionIdx: number, approved: boolean) => void;
  disconnectRealtime: () => void;
  dndUntil: number | null;
  onToggleDnd: (hours: number | null) => void;
  suggestions: PageSuggestion[];
  recentCommands: string[];
  onSelectSuggestion: (prompt: string) => void;
  onSelectRecentCommand: (cmd: string) => void;
  onSlashMenuVisibilityChange?: (visible: boolean) => void;
}

export function OrbChatPanel({
  orbState,
  orbMode,
  realtimeConnected,
  realtimeConnecting,
  isMinimized,
  messages,
  input,
  setInput,
  transcript,
  voiceMode,
  setVoiceMode,
  showNotifications,
  notifications,
  showNotificationDot,
  isPending,
  panelStyle,
  messagesEndRef,
  inputRef,
  onSend,
  onClose,
  onMinimize,
  onToggleMode,
  onNotificationsClick,
  onVoiceStart,
  onVoiceStop,
  onConfirmAction,
  disconnectRealtime,
  dndUntil,
  onToggleDnd,
  suggestions,
  recentCommands,
  onSelectSuggestion,
  onSelectRecentCommand,
  onSlashMenuVisibilityChange,
}: OrbChatPanelProps) {
  const showSlashMenu = isSlashInput(input);
  const filteredCommands = useMemo<SlashCommand[]>(
    () => (showSlashMenu ? filterSlashCommands(input) : []),
    [showSlashMenu, input]
  );
  const [activeIdx, setActiveIdx] = useState(0);
  const [dndRemainingTick, setDndRemainingTick] = useState(0);
  const [showDndMenu, setShowDndMenu] = useState(false);
  const dndButtonRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeIdx >= filteredCommands.length) setActiveIdx(0);
  }, [filteredCommands.length, activeIdx]);

  useEffect(() => {
    onSlashMenuVisibilityChange?.(showSlashMenu && filteredCommands.length > 0);
  }, [showSlashMenu, filteredCommands.length, onSlashMenuVisibilityChange]);

  useEffect(() => {
    if (!dndUntil) return;
    const id = setInterval(() => setDndRemainingTick(t => t + 1), 30000);
    return () => clearInterval(id);
  }, [dndUntil]);

  useEffect(() => {
    if (!showDndMenu) return;
    const onClick = (e: MouseEvent) => {
      if (dndButtonRef.current && !dndButtonRef.current.contains(e.target as Node)) {
        setShowDndMenu(false);
      }
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [showDndMenu]);

  const isDnd = dndUntil !== null && dndUntil > Date.now();
  const dndRemainingLabel = isDnd ? formatDndRemaining(dndUntil!) : null;
  void dndRemainingTick;

  const selectSlashCommand = (cmd: SlashCommand) => {
    setInput("");
    onSelectRecentCommand(cmd.cmd);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlashMenu && filteredCommands.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx(i => (i + 1) % filteredCommands.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx(i => (i - 1 + filteredCommands.length) % filteredCommands.length);
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const sel = filteredCommands[activeIdx];
        if (sel) setInput(sel.cmd);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const sel = filteredCommands[activeIdx];
        if (sel) selectSlashCommand(sel);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setInput("");
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  };

  const isEmptyConversation =
    messages.length === 0 ||
    (messages.length === 1 && messages[0].role === "assistant");

  const recentCommandObjects = useMemo(
    () => recentCommands.map(c => SLASH_COMMANDS.find(x => x.cmd === c)).filter(Boolean) as SlashCommand[],
    [recentCommands]
  );

  return (
    <div
      className="orb-panel"
      style={{ ...panelStyle, display: "flex", flexDirection: "column", overflow: "hidden" }}
      data-testid="orb-panel"
    >
      <div style={{ padding: "14px 16px", borderBottom: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", gap: 10 }}>
        <div className="orb-container" style={{ position: "relative" }}>
          <OrbCanvas state={orbState} size={32} />
          {orbMode === "live" && realtimeConnected && <div className="live-indicator" />}
          {isDnd && (
            <div className="moon-indicator" style={{ width: 12, height: 12, bottom: -1, right: -1 }}>
              <Moon size={7} />
            </div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ color: "#f5c842", fontWeight: 700, fontSize: 14, letterSpacing: 0.5 }}>Orb AI</div>
          <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {isDnd ? `Ikke forstyrr · ${dndRemainingLabel} igjen` : (
              orbMode === "live" && realtimeConnected
                ? (orbState === "idle" ? "Live — klar" : orbState === "listening" ? "Live — lytter..." : orbState === "thinking" ? "Live — tenker..." : orbState === "dreaming" ? "Live — drømmer" : "Live — snakker...")
                : orbMode === "live" && realtimeConnecting
                ? "Kobler til..."
                : (orbState === "idle" ? "Tekst — klar" : orbState === "listening" ? "Lytter..." : orbState === "thinking" ? "Tenker..." : orbState === "dreaming" ? "Drømmer..." : "Snakker...")
            )}
          </div>
        </div>
        <div ref={dndButtonRef} style={{ position: "relative" }}>
          <button
            className={`orb-btn ${isDnd ? "orb-btn-dnd-active" : "orb-btn-ghost"}`}
            style={{ width: 28, height: 28 }}
            onClick={() => setShowDndMenu(v => !v)}
            title={isDnd ? `Ikke forstyrr aktiv (${dndRemainingLabel} igjen)` : "Ikke forstyrr"}
            data-testid="orb-dnd-toggle"
          >
            {isDnd ? <Moon size={14} /> : <BellOff size={14} />}
          </button>
          {showDndMenu && (
            <div
              className="orb-panel"
              style={{ position: "absolute", top: 34, right: 0, padding: 6, minWidth: 180, zIndex: 20 }}
              data-testid="orb-dnd-menu"
            >
              <button
                className="orb-slash-item"
                style={{ width: "100%", textAlign: "left", background: "transparent", border: "none" }}
                onClick={() => { onToggleDnd(1); setShowDndMenu(false); }}
                data-testid="orb-dnd-1h"
              >
                <span className="orb-slash-cmd" style={{ minWidth: 60 }}>1 time</span>
                <span className="orb-slash-desc">Demp varsler i 1 t</span>
              </button>
              <button
                className="orb-slash-item"
                style={{ width: "100%", textAlign: "left", background: "transparent", border: "none" }}
                onClick={() => { onToggleDnd(4); setShowDndMenu(false); }}
                data-testid="orb-dnd-4h"
              >
                <span className="orb-slash-cmd" style={{ minWidth: 60 }}>4 timer</span>
                <span className="orb-slash-desc">Demp varsler i 4 t</span>
              </button>
              {isDnd && (
                <button
                  className="orb-slash-item"
                  style={{ width: "100%", textAlign: "left", background: "transparent", border: "none" }}
                  onClick={() => { onToggleDnd(null); setShowDndMenu(false); }}
                  data-testid="orb-dnd-off"
                >
                  <span className="orb-slash-cmd" style={{ minWidth: 60 }}>Av</span>
                  <span className="orb-slash-desc">{"Slå av Ikke forstyrr"}</span>
                </button>
              )}
            </div>
          )}
        </div>
        <button
          className="orb-btn orb-btn-ghost"
          style={{ width: 28, height: 28 }}
          onClick={onNotificationsClick}
          data-testid="orb-notifications-btn"
          title="Varsler"
        >
          <div style={{ position: "relative" }}>
            <Bell size={14} />
            {showNotificationDot && <div className="notification-dot" />}
          </div>
        </button>
        <button
          className={`orb-btn ${orbMode === "live" ? "orb-mode-live" : "orb-mode-text"}`}
          style={{ width: 28, height: 28 }}
          onClick={onToggleMode}
          title={orbMode === "live" ? "Bytt til tekst-modus" : "Bytt til live-modus"}
          data-testid="orb-mode-toggle"
        >
          {orbMode === "live" ? <Radio size={14} /> : <MessageSquare size={14} />}
        </button>
        <button
          className="orb-btn orb-btn-ghost"
          style={{ width: 28, height: 28 }}
          onClick={() => setVoiceMode(!voiceMode)}
          title={voiceMode ? "Demp stemme" : "Aktiver stemme"}
          data-testid="orb-voice-toggle"
        >
          {voiceMode ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>
        <button className="orb-btn orb-btn-ghost" style={{ width: 28, height: 28 }} onClick={onMinimize} title="Minimer">
          <Minimize2 size={14} />
        </button>
        <button className="orb-btn orb-btn-ghost" style={{ width: 28, height: 28 }} onClick={onClose} title="Lukk" data-testid="orb-close-btn">
          <X size={14} />
        </button>
      </div>

      {showNotifications && notifications.length > 0 && (
        <div style={{ padding: "10px 14px", borderBottom: "1px solid rgba(255,255,255,0.08)", maxHeight: 140, overflowY: "auto" }}>
          <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 }}>Proaktive varsler</div>
          {notifications.map((n, i) => {
            // Task #1538 — Hvis varselet har en lenke i metadata, gjør hele
            // kortet klikkbart slik at redaktøren hopper rett til hub-en.
            const link = n.metadata && typeof (n.metadata as Record<string, unknown>).link === "string"
              ? String((n.metadata as Record<string, unknown>).link)
              : null;
            const cardStyle: React.CSSProperties = {
              marginBottom: 6,
              padding: "8px 10px",
              background: n.severity === "error" ? "rgba(239,68,68,0.1)" : n.severity === "warning" ? "rgba(245,158,11,0.1)" : "rgba(59,130,246,0.1)",
              border: `1px solid ${n.severity === "error" ? "rgba(239,68,68,0.3)" : n.severity === "warning" ? "rgba(245,158,11,0.3)" : "rgba(59,130,246,0.3)"}`,
              borderRadius: 8,
              cursor: link ? "pointer" : "default",
              textAlign: "left" as const,
              width: "100%",
              display: "block",
            };
            // Task #1640 — Hvis varselet er kvittert ut av en annen admin,
            // viser vi "Kvittert ut av X kl. Y" i raden i stedet for å bare
            // skjule den, slik at hele teamet får samme situasjonsforståelse
            // uansett hvor de står.
            const ackBy = n.acknowledged_by ? String(n.acknowledged_by) : null;
            const ackAtRaw = n.acknowledged_at ? String(n.acknowledged_at) : null;
            let ackTimeLabel: string | null = null;
            if (ackAtRaw) {
              const d = new Date(ackAtRaw);
              if (!isNaN(d.getTime())) {
                ackTimeLabel = d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
              }
            }
            const isAcknowledged = Boolean(ackAtRaw);
            const finalCardStyle: React.CSSProperties = isAcknowledged
              ? { ...cardStyle, opacity: 0.6 }
              : cardStyle;
            const inner = (
              <>
                <div style={{ color: "#f1f5f9", fontSize: 12, fontWeight: 600 }}>{n.title}</div>
                <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 11 }}>{n.message}</div>
                {isAcknowledged && (
                  <div
                    style={{ color: "rgba(148,163,184,0.85)", fontSize: 10, marginTop: 4, fontStyle: "italic" }}
                    data-testid={`orb-notification-ack-${n.id || i}`}
                  >
                    Kvittert ut{ackBy ? ` av ${ackBy}` : ""}{ackTimeLabel ? ` kl. ${ackTimeLabel}` : ""}
                  </div>
                )}
              </>
            );
            if (link) {
              return (
                <a
                  key={n.id || i}
                  href={link}
                  style={{ ...finalCardStyle, textDecoration: "none" }}
                  data-testid={`orb-notification-link-${n.id || i}`}
                >
                  {inner}
                </a>
              );
            }
            return (
              <div key={n.id || i} style={finalCardStyle} data-testid={`orb-notification-${n.id || i}`}>
                {inner}
              </div>
            );
          })}
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
        {messages.map((msg, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: msg.role === "user" ? "flex-end" : "flex-start" }}>
            <div className={msg.role === "user" ? "orb-message-user" : "orb-message-assistant"} style={{ fontSize: 13, lineHeight: 1.55 }}>
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>{msg.content}</pre>
            </div>

            {msg.toolsUsed && msg.toolsUsed.length > 0 && (
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                {msg.toolsUsed.slice(0, 4).map((t, j) => (
                  <span key={j} style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", background: "rgba(255,255,255,0.06)", padding: "2px 6px", borderRadius: 4 }}>
                    {t.replace(/_/g, " ")}
                  </span>
                ))}
              </div>
            )}

            {msg.confirmActions?.map((action, j) => (
              <div key={j} style={{ marginTop: 8, padding: "10px 12px", background: "rgba(245,200,66,0.08)", border: "1px solid rgba(245,200,66,0.25)", borderRadius: 10, maxWidth: "90%" }}>
                <div style={{ color: "#f5e8c0", fontSize: 12, marginBottom: 8 }}>{action.message}</div>
                {action.status === "pending" && (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button className="orb-btn orb-btn-gold" style={{ padding: "4px 12px", fontSize: 12, gap: 4 }} onClick={() => onConfirmAction(i, j, true)} data-testid={`orb-confirm-approve-${i}-${j}`}>
                      <Check size={12} /> Bekreft
                    </button>
                    <button className="orb-btn orb-btn-ghost" style={{ padding: "4px 12px", fontSize: 12, gap: 4 }} onClick={() => onConfirmAction(i, j, false)} data-testid={`orb-confirm-reject-${i}-${j}`}>
                      <XCircle size={12} /> Avbryt
                    </button>
                  </div>
                )}
                {action.status === "approved" && <span style={{ color: "#22c55e", fontSize: 12 }}>{"Utført"}</span>}
                {action.status === "rejected" && <span style={{ color: "rgba(255,255,255,0.4)", fontSize: 12 }}>Avbrutt</span>}
              </div>
            ))}
          </div>
        ))}

        {isEmptyConversation && (suggestions.length > 0 || recentCommandObjects.length > 0) && (
          <div style={{ marginTop: 4 }} data-testid="orb-suggestions">
            {suggestions.length > 0 && (
              <>
                <div style={{ color: "rgba(255,255,255,0.45)", fontSize: 11, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 }}>
                  Forslag for denne siden
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: recentCommandObjects.length > 0 ? 14 : 0 }}>
                  {suggestions.map((s, i) => (
                    <button
                      key={i}
                      className="orb-suggestion-chip"
                      onClick={() => onSelectSuggestion(s.prompt)}
                      data-testid={`orb-suggestion-${i}`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            {recentCommandObjects.length > 0 && (
              <>
                <div style={{ color: "rgba(255,255,255,0.45)", fontSize: 11, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 }}>
                  Nylig brukt
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {recentCommandObjects.map((c, i) => (
                    <button
                      key={i}
                      className="orb-suggestion-chip orb-suggestion-chip-cmd"
                      onClick={() => onSelectRecentCommand(c.cmd)}
                      title={c.desc}
                      data-testid={`orb-recent-${i}`}
                    >
                      {c.cmd}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {orbMode === "live" && realtimeConnected && (
          <div style={{ padding: "6px 14px", background: "rgba(34, 197, 94, 0.06)", borderBottom: "1px solid rgba(34, 197, 94, 0.15)", display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#22c55e", animation: "orbPulse 1.5s ease-in-out infinite" }} />
            <span style={{ color: "#22c55e", fontSize: 11, fontWeight: 500 }}>Sanntids voice-to-voice aktiv</span>
            <span style={{ color: "rgba(255,255,255,0.3)", fontSize: 10, marginLeft: "auto" }}>Snakk fritt — Orb lytter</span>
          </div>
        )}

        {isPending && (
          <div className="orb-message-assistant" style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6, color: "rgba(255,255,255,0.5)" }}>
            <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> Tenker...
          </div>
        )}

        {transcript && (
          <div className="orb-transcript" style={{ padding: "8px 12px", fontSize: 13, alignSelf: orbMode === "live" ? "flex-start" : "flex-end" }}>
            {orbMode === "live" && orbState === "speaking" ? "🔊 " : "🎤 "}{transcript}
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div style={{ padding: "12px 14px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        {orbMode === "live" && realtimeConnected && (
          <div style={{ marginBottom: 8, textAlign: "center", color: "rgba(34,197,94,0.6)", fontSize: 11 }}>
            Sanntidsmodus — snakk direkte med Orb
          </div>
        )}
        {orbMode === "text" && voiceMode && !showSlashMenu && (
          <div style={{ marginBottom: 8, textAlign: "center", color: "rgba(255,255,255,0.3)", fontSize: 11 }}>
            {"Hold mellomrom for å snakke · ⌘K for å åpne · skriv «/» for kommandoer"}
          </div>
        )}
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end", position: "relative" }}>
          <div style={{ flex: 1, position: "relative" }}>
            {showSlashMenu && filteredCommands.length > 0 && (
              <div className="orb-slash-menu" data-testid="orb-slash-menu">
                {filteredCommands.map((c, i) => (
                  <div
                    key={c.cmd}
                    className={`orb-slash-item ${i === activeIdx ? "is-active" : ""}`}
                    onMouseEnter={() => setActiveIdx(i)}
                    onMouseDown={(e) => { e.preventDefault(); selectSlashCommand(c); }}
                    data-testid={`orb-slash-item-${c.cmd.slice(1)}`}
                  >
                    <span className="orb-slash-cmd">{c.cmd}</span>
                    <span className="orb-slash-desc">{c.desc}</span>
                  </div>
                ))}
              </div>
            )}
            <textarea
              ref={inputRef}
              className="orb-input"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={orbMode === "live" && realtimeConnected ? "Skriv eller snakk... («/» for kommandoer)" : "Skriv til Orb... («/» for kommandoer)"}
              style={{ width: "100%", padding: "9px 12px", fontSize: 13, minHeight: 40, maxHeight: 100 }}
              rows={1}
              data-testid="orb-input"
            />
          </div>
          {orbMode === "text" && voiceMode && (
            <button
              className={`orb-btn ${orbState === "listening" ? "orb-btn-voice-active" : "orb-btn-ghost"}`}
              style={{ width: 40, height: 40, flexShrink: 0 }}
              onMouseDown={onVoiceStart}
              onMouseUp={onVoiceStop}
              onTouchStart={onVoiceStart}
              onTouchEnd={onVoiceStop}
              disabled={orbState === "thinking" || orbState === "speaking"}
              title={"Hold for å snakke"}
              data-testid="orb-voice-btn"
            >
              {orbState === "listening" ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
          )}
          <button
            className="orb-btn orb-btn-gold"
            style={{ width: 40, height: 40, flexShrink: 0 }}
            onClick={onSend}
            disabled={isPending || !input.trim()}
            data-testid="orb-send-btn"
          >
            {isPending ? <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> : <Send size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface OrbMinimizedBarProps {
  orbState: OrbState;
  orbMode: OrbMode;
  realtimeConnected: boolean;
  minimizedStyle: React.CSSProperties;
  onExpand: () => void;
}

export function OrbMinimizedBar({ orbState, orbMode, realtimeConnected, minimizedStyle, onExpand }: OrbMinimizedBarProps) {
  return (
    <div
      style={{ ...minimizedStyle, padding: "8px 14px", display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}
      className="orb-panel"
      onClick={onExpand}
      data-testid="orb-minimized-bar"
    >
      <OrbCanvas state={orbState} size={24} />
      <span style={{ color: "#f5c842", fontSize: 13, fontWeight: 600 }}>Orb AI</span>
      {orbMode === "live" && realtimeConnected && (
        <span style={{ color: "#22c55e", fontSize: 10, fontWeight: 500 }}>LIVE</span>
      )}
      <Maximize2 size={13} style={{ color: "rgba(255,255,255,0.4)" }} />
    </div>
  );
}

export interface OrbButtonProps {
  orbState: OrbState;
  orbMode: OrbMode;
  realtimeConnected: boolean;
  isOpen: boolean;
  position: { x: number; y: number };
  isDragging: boolean;
  showNotificationDot: boolean;
  glowColor: string;
  hubIdleColors?: string[];
  audioLevelRef: React.MutableRefObject<number>;
  dragDeltaRef: React.MutableRefObject<{ x: number; y: number }>;
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: (e: React.PointerEvent) => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  isDnd?: boolean;
  // Task #2183 — refs videresendt til OrbCanvas for telemetri/persona
  haloIntensityRef?: React.MutableRefObject<number>;
  haloSeverityRef?: React.MutableRefObject<number>;
  pulseQueueRef?: React.MutableRefObject<OrbPulseRef[]>;
  tempoBpmRef?: React.MutableRefObject<number>;
  personaTintRef?: React.MutableRefObject<string[]>;
  welcomeBackRef?: React.MutableRefObject<number>;
  initialsRef?: React.MutableRefObject<string>;
  isHoveringRef?: React.MutableRefObject<boolean>;
  transientHaloRef?: React.MutableRefObject<{ color: string; intensityBoost: number; until: number } | null>;
  ringInPulseRef?: React.MutableRefObject<{ color: string; until: number } | null>;
}

export function OrbButton({
  orbState,
  orbMode,
  realtimeConnected,
  isOpen,
  position,
  isDragging,
  showNotificationDot,
  glowColor,
  hubIdleColors,
  audioLevelRef,
  dragDeltaRef,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerEnter,
  onPointerLeave,
  isDnd,
  haloIntensityRef,
  haloSeverityRef,
  pulseQueueRef,
  tempoBpmRef,
  personaTintRef,
  welcomeBackRef,
  initialsRef,
  isHoveringRef,
  transientHaloRef,
  ringInPulseRef,
}: OrbButtonProps) {
  // Plasser hjelpetekst-pillen over orben, men forskyv den horisontalt
  // mot midten av skjermen så den ikke kuttes av kanten når orben snappes
  // til høyre eller venstre side. Pilen er absolutt-posisjonert relativt
  // til container-en og påvirker derfor IKKE container-bredden / orbens
  // logiske posisjon.
  const isNearRight = position.x > getViewport().w / 2;
  const hintHorizontalAlign: { left?: string | number; right?: string | number; transform: string } = isNearRight
    ? { right: 0, transform: "translateY(-100%)" }
    : { left: 0, transform: "translateY(-100%)" };

  return (
    <div
      style={{
        position: "fixed",
        left: position.x - ORB_SIZE / 2,
        top: position.y - ORB_SIZE / 2,
        width: ORB_SIZE,
        height: ORB_SIZE,
        zIndex: 9999,
        cursor: isDragging ? "grabbing" : "grab",
        touchAction: "none",
        userSelect: "none",
        transition: isDragging ? "none" : "left 0.05s, top 0.05s",
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      data-testid="orb-widget-container"
    >
      {orbState !== "idle" && orbState !== "dreaming" && (
        <div style={{
          position: "absolute",
          top: -8,
          ...hintHorizontalAlign,
          background: "rgba(10,10,15,0.85)",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: 6,
          padding: "3px 10px",
          fontSize: 11,
          color: orbState === "listening" ? "#60a5fa" : orbState === "thinking" ? "#c084fc" : "#34d399",
          letterSpacing: 0.5,
          whiteSpace: "nowrap",
          pointerEvents: "none",
        }}>
          {orbMode === "live" && realtimeConnected
            ? (orbState === "listening" ? "Live — lytter..." : orbState === "thinking" ? "Live — tenker..." : "Live — snakker...")
            : (orbState === "listening" ? "Lytter..." : orbState === "thinking" ? "Tenker..." : "Snakker...")
          }
        </div>
      )}
      {orbState === "idle" && !isOpen && (
        <div style={{
          position: "absolute",
          top: -8,
          ...hintHorizontalAlign,
          background: "rgba(10,10,15,0.92)",
          border: `1px solid ${glowColor}59`,
          borderRadius: 8,
          padding: "4px 10px",
          fontSize: 11,
          color: glowColor,
          letterSpacing: 0.4,
          whiteSpace: "nowrap",
          boxShadow: `0 4px 14px rgba(0,0,0,0.45), 0 0 18px ${glowColor}33`,
          fontWeight: 500,
          pointerEvents: "none",
          opacity: 0.95,
        }}>
          {"AI-assistent — trykk for å snakke"}
        </div>
      )}
      <div style={{ position: "relative", width: ORB_SIZE, height: ORB_SIZE }} className="orb-container">
        {showNotificationDot && !isOpen && (
          <div className="notification-dot" />
        )}
        {orbMode === "live" && realtimeConnected && (
          <div className="live-indicator" />
        )}
        {isDnd && (
          <div className="moon-indicator" data-testid="orb-moon-badge">
            <Moon size={9} />
          </div>
        )}
        <div style={{
          borderRadius: "50%",
          boxShadow: `0 0 ${28 + (audioLevelRef.current ?? 0) * 30}px ${glowColor}77, 0 0 ${56 + (audioLevelRef.current ?? 0) * 50}px ${glowColor}44, 0 0 ${90 + (audioLevelRef.current ?? 0) * 70}px ${glowColor}22`,
          transition: "box-shadow 0.5s ease",
        }}>
          <OrbCanvas
            state={orbState}
            size={ORB_SIZE}
            dragDeltaRef={dragDeltaRef}
            audioLevelRef={audioLevelRef}
            idleColors={hubIdleColors}
            haloIntensityRef={haloIntensityRef}
            haloSeverityRef={haloSeverityRef}
            pulseQueueRef={pulseQueueRef}
            tempoBpmRef={tempoBpmRef}
            personaTintRef={personaTintRef}
            welcomeBackRef={welcomeBackRef}
            initialsRef={initialsRef}
            isHoveringRef={isHoveringRef}
            transientHaloRef={transientHaloRef}
            ringInPulseRef={ringInPulseRef}
            title={orbMode === "live" && realtimeConnected ? "Live voice-to-voice aktiv" : "Trykk: tale | Hold: ta opp til du slipper | Dobbelklikk: tekstchat | ⌘K: åpne chat"}
            data-testid="orb-sphere"
          />
        </div>
      </div>
    </div>
  );
}
