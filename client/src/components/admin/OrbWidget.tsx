import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { OrbHighlightOverlay, type HighlightItem } from "./OrbHighlightOverlay";
import {
  OrbControlContext,
  orbControls,
  ORB_SIZE,
  STATE_CFG,
  HUB_PALETTE,
  resolveHubKey,
  severityToHalo,
} from "./OrbWidget-types";
import type { OrbState, OrbMode, ChatMessage, OrbWidgetProps, OrbApiConfirmAction } from "./OrbWidget-types";
import { useDraggableOrb } from "./OrbWidget-draggable";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useOrbTelemetry } from "@/hooks/useOrbTelemetry";
import { useOrbPersona } from "@/hooks/useOrbPersona";
import { useOrbEventVisuals } from "@/hooks/useOrbEventVisuals";
import { useOrbRealtime } from "./OrbWidget-realtime";
import { OrbStyles, OrbChatPanel, OrbMinimizedBar, OrbButton } from "./OrbWidget-panel";
import { useTranslation } from "react-i18next";
import {
  AI_PROMPT_FOR_COMMAND,
  HELP_TEXT,
  SLASH_COMMANDS,
  getRecentCommands,
  getSuggestionsForContext,
  pushRecentCommand,
  readDndUntil,
  writeDndUntil,
} from "./OrbWidget-commands";

export { OrbControlContext, useOrbControls, orbControls } from "./OrbWidget-types";

export function OrbWidget({ activeTab = "dashboard", expandedView, onNavigate, snapToEdge = true, articleContext }: OrbWidgetProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(() => {
    try { return localStorage.getItem("orb_session_id"); } catch { return null; }
  });
  const [voiceMode, setVoiceMode] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [isHoldingSpace, setIsHoldingSpace] = useState(false);
  const [showNotificationDot, setShowNotificationDot] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; message: string; severity: string; metadata?: Record<string, unknown> | null; acknowledged_at?: string | null; acknowledged_by?: string | null }>>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [orbMode, setOrbMode] = useState<OrbMode>("live");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [realtimeConnecting, setRealtimeConnecting] = useState(false);
  const [activeHighlights, setActiveHighlights] = useState<HighlightItem[]>([]);
  const [dndUntil, setDndUntil] = useState<number | null>(() => readDndUntil());
  const [recentCommands, setRecentCommands] = useState<string[]>(() => getRecentCommands());
  const [isDreaming, setIsDreaming] = useState(false);
  const slashMenuOpenRef = useRef(false);
  const lastInteractionRef = useRef<number>(Date.now());

  // Task #2183 — Telemetri & persona kobles inn her, og refs
  // sendes videre til canvas slik at oppdateringer ikke trigger re-mount.
  const telemetry = useOrbTelemetry();
  const persona = useOrbPersona({ activeTab });
  const haloIntensityRef = useRef(0);
  const haloSeverityRef = useRef(0);
  const personaTintRef = useRef<string[]>(persona.idleTint);
  const welcomeBackRef = useRef<number>(0);
  const initialsRef = useRef<string>(persona.userInitials);
  const isHoveringRef = useRef<boolean>(false);

  useEffect(() => {
    const halo = severityToHalo(telemetry.severityLevel);
    haloIntensityRef.current = halo.intensity;
    haloSeverityRef.current = halo.severityNorm;
  }, [telemetry.severityLevel]);

  useEffect(() => {
    personaTintRef.current = persona.idleTint;
  }, [persona.idleTint]);

  useEffect(() => {
    initialsRef.current = persona.userInitials;
  }, [persona.userInitials]);

  useEffect(() => {
    if (persona.welcomeBack) {
      welcomeBackRef.current = Date.now();
    }
  }, [persona.welcomeBack]);

  // Task #2183 — Per-event visuelle refs (transient halo + ring-in pulse).
  // `useOrbEventVisuals` lytter på bus og setter refs som canvas leser
  // direkte. Alert-state (orbState="alert") er en React-state-ting fordi
  // den påvirker hint-pillen over orben — vi serierer den via en lokal
  // timer-tracker som ryddes ved unmount så vi ikke lekker setState.
  // Vi sporer aktiv alert-timer + planlagt utløp slik at overlappende
  // alert-events FORLENGER alert-vinduet i stedet for at en eldre timer
  // klipper en nyere alert. Hvis ny utløp er senere enn nåværende:
  // erstatt timeren; ellers ignorer (for ikke å skrumpe vinduet).
  const alertTimerRef = useRef<{ tid: ReturnType<typeof setTimeout>; expiresAt: number } | null>(null);
  const triggerAlertFlash = useCallback((durationMs: number) => {
    setOrbState((prev) => (prev === "idle" || prev === "dreaming" || prev === "alert" ? "alert" : prev));
    const expiresAt = Date.now() + durationMs;
    const cur = alertTimerRef.current;
    if (cur && cur.expiresAt >= expiresAt) return;
    if (cur) clearTimeout(cur.tid);
    const tid = setTimeout(() => {
      alertTimerRef.current = null;
      setOrbState((prev) => (prev === "alert" ? "idle" : prev));
    }, durationMs);
    alertTimerRef.current = { tid, expiresAt };
  }, []);
  useEffect(() => {
    return () => {
      const cur = alertTimerRef.current;
      if (cur) clearTimeout(cur.tid);
      alertTimerRef.current = null;
    };
  }, []);
  const visualRefs = useOrbEventVisuals({ onAlertFlash: triggerAlertFlash });
  const transientHaloRef = visualRefs.transientHalo;
  const ringInPulseRef = visualRefs.ringInPulse;

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastTapTimeRef = useRef<number>(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoldingRef = useRef(false);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioLevelRef = useRef(0);
  const audioSourceCreatedRef = useRef(false);

  const { position, isDragging, isDraggingRef, dragDeltaRef, startDragTracking, handlePointerMove, finishDrag, moveOrbTo } = useDraggableOrb(snapToEdge);

  const {
    realtimeWsRef,
    audioContextRef,
    stopPlayback,
    connectRealtime,
    disconnectRealtime,
    toggleOrbMode,
  } = useOrbRealtime({
    orbMode,
    setOrbMode,
    setOrbState,
    setTranscript,
    setMessages,
    setRealtimeConnected,
    setRealtimeConnecting,
    onNavigate,
  });

  useEffect(() => {
    orbControls.moveOrbTo = moveOrbTo;
    return () => { orbControls.moveOrbTo = () => {}; };
  }, [moveOrbTo]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const handlePlay = () => {
      if (audioSourceCreatedRef.current) return;
      try {
        if (!audioContextRef.current) {
          audioContextRef.current = new AudioContext();
        }
        const source = audioContextRef.current.createMediaElementSource(audio);
        analyserRef.current = audioContextRef.current.createAnalyser();
        analyserRef.current.fftSize = 256;
        source.connect(analyserRef.current);
        analyserRef.current.connect(audioContextRef.current.destination);
        audioSourceCreatedRef.current = true;
      } catch {}
    };
    audio.addEventListener("play", handlePlay);
    return () => audio.removeEventListener("play", handlePlay);
  }, []);

  const analyserBufferRef = useRef<Uint8Array | null>(null);

  useEffect(() => {
    let frame: number;
    const poll = () => {
      if (analyserRef.current && orbState === "speaking") {
        if (!analyserBufferRef.current || analyserBufferRef.current.length !== analyserRef.current.frequencyBinCount) {
          analyserBufferRef.current = new Uint8Array(analyserRef.current.frequencyBinCount);
        }
        analyserRef.current.getByteFrequencyData(analyserBufferRef.current);
        audioLevelRef.current = analyserBufferRef.current.reduce((a, b) => a + b, 0) / analyserBufferRef.current.length / 255;
      } else {
        audioLevelRef.current *= 0.9;
      }
      frame = requestAnimationFrame(poll);
    };
    frame = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frame);
  }, [orbState]);

  const queryClient = useQueryClient();

  const fetchNotifications = useCallback(async () => {
    const dnd = readDndUntil();
    if (dnd !== null && dnd > Date.now()) return;
    try {
      const res = await fetch("/api/orb/notifications", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data?.notifications) ? data.notifications : [];
        // Task #1640 — Sett alltid listen, slik at ack-oppdateringer fra
        // andre admins (via `quality_alert:ack` ws-event) speiles i header-
        // dropdownen som "Kvittert ut av X kl. Y" i stedet for å henge igjen
        // som en aktiv rad.
        setNotifications(list);
        // Vis "uleste"-prikken kun hvis det finnes ukvitterte rader,
        // og fjern den når alle er kvittert ut slik at vi ikke står
        // igjen med en gammel prikk etter ack-oppdatering.
        const hasUnacked = list.some(
          (n: { acknowledged_at?: string | null }) => !n.acknowledged_at,
        );
        setShowNotificationDot(hasUnacked);
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  // Task #1640 — Når en annen admin kvitterer ut et kvalitets-varsel,
  // re-fetcher vi orb-feeden umiddelbart slik at header-dropdownen viser
  // "Kvittert ut av X kl. Y" i sanntid (samme mønster som
  // QualityAlertsWidget i Article Hub).
  const { on: onWsEvent } = useWebSocket();
  useEffect(() => {
    const off = onWsEvent("quality_alert:ack", () => {
      fetchNotifications();
    });
    return off;
  }, [onWsEvent, fetchNotifications]);

  useEffect(() => {
    if (!dndUntil) return;
    const ms = Math.max(1000, dndUntil - Date.now());
    const timer = setTimeout(() => setDndUntil(null), ms);
    return () => clearTimeout(timer);
  }, [dndUntil]);

  const setDnd = useCallback((hours: number | null) => {
    if (hours === null) {
      writeDndUntil(null);
      setDndUntil(null);
    } else {
      const ts = Date.now() + hours * 3600_000;
      writeDndUntil(ts);
      setDndUntil(ts);
      setShowNotificationDot(false);
      setNotifications([]);
    }
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (isOpen && messages.length === 0) {
      const greeting = getGreeting();
      setMessages([{ role: "assistant", content: greeting }]);
    }
  }, [isOpen]);

  function getGreeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return "God morgen! Jeg er Orb — din AI-assistent. Hva kan jeg hjelpe deg med i dag?";
    if (hour < 17) return "God ettermiddag! Jeg er Orb. Hva trenger du hjelp med?";
    return "God kveld! Jeg er Orb. Hva kan jeg gjøre for deg?";
  }

  useEffect(() => {
    if (isOpen && orbMode === "live" && voiceMode && !realtimeConnected && !realtimeConnecting) {
      connectRealtime();
    }
    if ((!isOpen || orbMode !== "live" || !voiceMode) && realtimeConnected) {
      disconnectRealtime();
    }
  }, [isOpen, orbMode, voiceMode, realtimeConnected, realtimeConnecting, connectRealtime, disconnectRealtime]);

  useEffect(() => {
    return () => {
      disconnectRealtime();
    };
  }, [disconnectRealtime]);

  const chatMutation = useMutation({
    mutationFn: async ({ message, voice }: { message: string; voice?: boolean }) => {
      const res = await fetch("/api/orb/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          message,
          activeTab,
          expandedView,
          sessionId,
          voiceMode: voice || voiceMode,
          ...(articleContext ? { articleContext } : {}),
        }),
      });
      if (!res.ok) throw new Error("Chat feilet");
      return res.json();
    },
    onMutate: () => {
      setOrbState("thinking");
    },
    onSuccess: async (data) => {
      const newMsg: ChatMessage = {
        role: "assistant",
        content: data.message || "",
        navigation: data.navigation,
        confirmActions: (data.confirmActions as OrbApiConfirmAction[] | undefined)?.map(a => ({ ...a, status: "pending" as const })),
        toolsUsed: data.toolsUsed,
      };

      setMessages(prev => [...prev, newMsg]);

      if (data.sessionId && !sessionId) {
        setSessionId(data.sessionId);
        try { localStorage.setItem("orb_session_id", data.sessionId); } catch {}
      }

      if (data.navigation?.length > 0 && onNavigate) {
        const nav = data.navigation[0];
        onNavigate(nav.tab, nav.filter, nav.briefData);
      }

      if (data.orbPosition && typeof data.orbPosition.x === "number" && typeof data.orbPosition.y === "number") {
        moveOrbTo(data.orbPosition.x, data.orbPosition.y);
      }

      if (data.highlights && Array.isArray(data.highlights) && data.highlights.length > 0) {
        setActiveHighlights(data.highlights);
      }

      if (voiceMode && !isMuted && data.message && orbMode === "text") {
        await speakText(data.message);
      } else {
        setOrbState("idle");
      }
    },
    onError: () => {
      setOrbState("idle");
      setMessages(prev => [...prev, { role: "assistant", content: "Beklager, noe gikk galt. Prøv igjen." }]);
    },
  });

  const speakText = async (text: string) => {
    if (isMuted) return;
    try {
      setOrbState("speaking");
      const plainText = text.replace(/#{1,6}\s/g, "").replace(/\*{1,2}([^*]+)\*{1,2}/g, "$1").replace(/`[^`]+`/g, "").substring(0, 600);
      const res = await fetch("/api/orb/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text: plainText, voice: "onyx" }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        if (audioRef.current) {
          audioRef.current.src = url;
          audioRef.current.onended = () => {
            setOrbState("idle");
            URL.revokeObjectURL(url);
          };
          await audioRef.current.play();
        }
      } else {
        setOrbState("idle");
      }
    } catch {
      setOrbState("idle");
    }
  };

  const startWebSpeech = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return false;

    const recognition = new SpeechRecognition();
    recognition.lang = "nb-NO";
    recognition.continuous = false;
    recognition.interimResults = true;
    let resultReceived = false;

    recognition.onstart = () => {
      setOrbState("listening");
      setTranscript("");
    };

    recognition.onresult = (event: any) => {
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) final += event.results[i][0].transcript;
        else interim += event.results[i][0].transcript;
      }
      setTranscript(interim || final);
      if (final) {
        resultReceived = true;
        setTranscript("");
        setMessages(prev => [...prev, { role: "user", content: final }]);
        chatMutation.mutate({ message: final, voice: true });
      }
    };

    recognition.onerror = () => { setOrbState("idle"); setTranscript(""); };
    recognition.onend = () => { if (!resultReceived) { setOrbState("idle"); setTranscript(""); } };

    recognitionRef.current = recognition;
    recognition.start();
    return true;
  }, [chatMutation]);

  const startWhisperRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        if (blob.size < 1000) { setOrbState("idle"); return; }
        const formData = new FormData();
        formData.append("audio", blob, "audio.webm");
        try {
          const res = await fetch("/api/orb/transcribe", {
            method: "POST",
            credentials: "include",
            body: formData,
          });
          if (res.ok) {
            const data = await res.json();
            if (data.text) {
              setMessages(prev => [...prev, { role: "user", content: data.text }]);
              chatMutation.mutate({ message: data.text, voice: true });
            } else { setOrbState("idle"); }
          } else { setOrbState("idle"); }
        } catch { setOrbState("idle"); }
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setOrbState("listening");
    } catch { setOrbState("idle"); }
  };

  const handleVoiceStart = useCallback(() => {
    if (orbState !== "idle") return;
    if (orbMode === "live" && realtimeConnected) return;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    const usedWebSpeech = startWebSpeech();
    if (!usedWebSpeech) {
      startWhisperRecording();
    }
  }, [orbState, orbMode, realtimeConnected, startWebSpeech]);

  const handleVoiceStop = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
      setOrbState("thinking");
    }
  }, []);

  const handleOrbPointerDown = useCallback((e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    startDragTracking(e);

    if (orbState === "speaking") {
      if (orbMode === "live") {
        stopPlayback();
        if (realtimeWsRef.current?.readyState === WebSocket.OPEN) {
          realtimeWsRef.current.send(JSON.stringify({ type: "response.cancel" }));
        }
      } else {
        if (audioRef.current) { audioRef.current.pause(); }
      }
      setOrbState("idle");
      return;
    }
    if (orbMode === "live" && realtimeConnected) return;
    isHoldingRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      if (isDraggingRef.current) return;
      isHoldingRef.current = true;
      startWhisperRecording();
    }, 380);
  }, [orbState, orbMode, realtimeConnected, stopPlayback, startDragTracking]);

  const handleOrbPointerMoveWrapper = useCallback((e: React.PointerEvent) => {
    const wasDraggingBefore = isDraggingRef.current;
    handlePointerMove(e);
    if (!wasDraggingBefore && isDraggingRef.current && holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, [handlePointerMove, isDraggingRef]);

  const handleOrbPointerCancel = useCallback((e: React.PointerEvent) => {
    if (e.type === "lostpointercapture" && !isDraggingRef.current && !isHoldingRef.current) {
      return;
    }
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (isHoldingRef.current) {
      handleVoiceStop();
    }
    isHoldingRef.current = false;
    finishDrag();
  }, [finishDrag, isDraggingRef, handleVoiceStop]);

  const handleOrbPointerUp = useCallback(() => {
    const wasDragging = finishDrag();

    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    if (wasDragging) return;

    const wasHold = isHoldingRef.current;
    isHoldingRef.current = false;

    if (wasHold) {
      handleVoiceStop();
      return;
    }

    if (orbMode === "live" && realtimeConnected) {
      if (!isOpen) {
        setIsOpen(true);
        setIsMinimized(false);
      }
      return;
    }


    const now = Date.now();
    const timeSinceLast = now - lastTapTimeRef.current;
    if (timeSinceLast < 320 && timeSinceLast > 0) {
      lastTapTimeRef.current = 0;
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (!isOpen) {
        setIsOpen(true);
        setIsMinimized(false);
      } else if (isMinimized) {
        setIsMinimized(false);
      } else {
        setIsOpen(false);
      }
      return;
    }
    lastTapTimeRef.current = now;

    if (orbState === "idle") {
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        const usedWeb = startWebSpeech();
        if (!usedWeb) startWhisperRecording();
      }, 330);
    }
  }, [orbState, isOpen, isMinimized, orbMode, realtimeConnected, handleVoiceStop, startWebSpeech, finishDrag, isDragging]);

  const isTypingInExternalField = useCallback(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    if (tag !== "TEXTAREA" && tag !== "INPUT" && !el.isContentEditable) return false;
    const orbPanel = document.querySelector('[data-testid="orb-panel"]');
    if (orbPanel && orbPanel.contains(el)) return false;
    return true;
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;

      if (isMod && e.shiftKey && (e.key === "K" || e.key === "k")) {
        e.preventDefault();
        lastInteractionRef.current = Date.now();
        setIsDreaming(false);
        if (orbState === "idle") {
          handleVoiceStart();
        }
        return;
      }

      if (isMod && (e.key === "K" || e.key === "k") && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        lastInteractionRef.current = Date.now();
        setIsDreaming(false);
        if (isOpen && !isMinimized) {
          setIsOpen(false);
          if (orbMode === "live") disconnectRealtime();
        } else {
          setIsOpen(true);
          setIsMinimized(false);
        }
        return;
      }

      if (e.key === "Escape" && isOpen && !slashMenuOpenRef.current) {
        const orbPanel = document.querySelector('[data-testid="orb-panel"]');
        const dndMenu = document.querySelector('[data-testid="orb-dnd-menu"]');
        if (orbPanel && (!document.activeElement || orbPanel.contains(document.activeElement) || document.activeElement === document.body)) {
          if (dndMenu && document.activeElement && dndMenu.contains(document.activeElement)) return;
          e.preventDefault();
          setIsOpen(false);
          if (orbMode === "live") disconnectRealtime();
          return;
        }
      }

      if (e.code === "Space" && !isHoldingSpace && !isTypingInExternalField() && document.activeElement?.tagName !== "TEXTAREA" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        lastInteractionRef.current = Date.now();
        setIsDreaming(false);
        setIsHoldingSpace(true);
        if (orbMode === "live" && realtimeConnected) {
          return;
        }
        handleVoiceStart();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && isHoldingSpace) {
        e.preventDefault();
        setIsHoldingSpace(false);
        if (orbMode === "live" && realtimeConnected) {
          return;
        }
        handleVoiceStop();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [isHoldingSpace, orbMode, realtimeConnected, handleVoiceStart, handleVoiceStop, isOpen, isMinimized, orbState, disconnectRealtime, isTypingInExternalField]);

  useEffect(() => {
    const onAnyInteraction = () => {
      lastInteractionRef.current = Date.now();
      if (isDreaming) setIsDreaming(false);
    };
    window.addEventListener("pointerdown", onAnyInteraction, true);
    window.addEventListener("keydown", onAnyInteraction, true);
    window.addEventListener("wheel", onAnyInteraction, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onAnyInteraction, true);
      window.removeEventListener("keydown", onAnyInteraction, true);
      window.removeEventListener("wheel", onAnyInteraction);
    };
  }, [isDreaming]);

  useEffect(() => {
    const interval = setInterval(() => {
      const elapsed = Date.now() - lastInteractionRef.current;
      const audioPlaying = audioRef.current ? !audioRef.current.paused : false;
      const shouldDream =
        elapsed >= 2 * 60 * 1000 &&
        !isOpen &&
        orbState === "idle" &&
        !audioPlaying &&
        !realtimeConnected;
      if (shouldDream && !isDreaming) setIsDreaming(true);
      if (!shouldDream && isDreaming) setIsDreaming(false);
    }, 5000);
    return () => clearInterval(interval);
  }, [isOpen, orbState, realtimeConnected, isDreaming]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  const sendChatText = useCallback((text: string) => {
    setMessages(prev => [...prev, { role: "user", content: text }]);
    if (orbMode === "live" && realtimeConnected && realtimeWsRef.current?.readyState === WebSocket.OPEN) {
      realtimeWsRef.current.send(JSON.stringify({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text }],
        },
      }));
      realtimeWsRef.current.send(JSON.stringify({ type: "response.create" }));
      setOrbState("thinking");
    } else {
      chatMutation.mutate({ message: text });
    }
  }, [chatMutation, orbMode, realtimeConnected, realtimeWsRef]);

  const executeSlashCommand = useCallback((rawCmd: string): boolean => {
    const cmd = rawCmd.trim().toLowerCase();
    const def = SLASH_COMMANDS.find(c => c.cmd === cmd);
    if (!def) return false;

    setRecentCommands(pushRecentCommand(def.cmd));

    if (def.category === "navigation" && def.navTab) {
      onNavigate?.(def.navTab);
      setMessages(prev => [...prev, { role: "user", content: def.cmd }, { role: "assistant", content: t("orbWidget.navigererTil", { label: def.label.replace(/^Gå til /, "") }) }]);
      return true;
    }

    if (def.cmd === "/clear") {
      setMessages([]);
      setSessionId(null);
      try { localStorage.removeItem("orb_session_id"); } catch {}
      return true;
    }

    if (def.cmd === "/hjelp") {
      setMessages(prev => [...prev, { role: "user", content: def.cmd }, { role: "assistant", content: HELP_TEXT }]);
      return true;
    }

    if (def.cmd === "/dnd1") {
      setDnd(1);
      setMessages(prev => [...prev, { role: "user", content: def.cmd }, { role: "assistant", content: "Ikke forstyrr aktivert i 1 time. Proaktive varsler er dempet." }]);
      return true;
    }
    if (def.cmd === "/dnd4") {
      setDnd(4);
      setMessages(prev => [...prev, { role: "user", content: def.cmd }, { role: "assistant", content: "Ikke forstyrr aktivert i 4 timer. Proaktive varsler er dempet." }]);
      return true;
    }
    if (def.cmd === "/dndoff") {
      setDnd(null);
      setMessages(prev => [...prev, { role: "user", content: def.cmd }, { role: "assistant", content: "Ikke forstyrr er slått av." }]);
      return true;
    }

    const aiPrompt = AI_PROMPT_FOR_COMMAND[def.cmd];
    if (aiPrompt) {
      sendChatText(aiPrompt);
      return true;
    }

    return false;
  }, [onNavigate, setDnd, sendChatText]);

  const handleSend = () => {
    const text = input.trim();
    if (!text || chatMutation.isPending) return;
    setInput("");
    if (text.startsWith("/")) {
      const handled = executeSlashCommand(text);
      if (handled) return;
    }
    sendChatText(text);
  };

  const handleSelectSuggestion = useCallback((prompt: string) => {
    setInput("");
    sendChatText(prompt);
  }, [sendChatText]);

  const handleSelectRecentCommand = useCallback((cmd: string) => {
    setInput("");
    executeSlashCommand(cmd);
  }, [executeSlashCommand]);

  const handleConfirmAction = async (msgIdx: number, actionIdx: number, approved: boolean) => {
    setMessages(prev => prev.map((msg, i) => {
      if (i !== msgIdx) return msg;
      const updatedConfirm = (msg.confirmActions || []).map((a, j) =>
        j === actionIdx ? { ...a, status: approved ? "approved" as const : "rejected" as const } : a
      );
      return { ...msg, confirmActions: updatedConfirm };
    }));
    if (!approved) return;
    const action = messages[msgIdx]?.confirmActions?.[actionIdx];
    if (!action) return;
    try {
      await fetch("/api/orb/execute-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type: action.type, payload: action.payload }),
      });
    } catch {}
  };

  const handleNotificationsClick = async () => {
    const opening = !showNotifications;
    setShowNotifications(opening);
    if (showNotificationDot) {
      setShowNotificationDot(false);
      try {
        await fetch("/api/orb/notifications/mark-read", { method: "POST", credentials: "include" });
      } catch {}
    }
    if (opening && voiceMode && !isMuted && notifications.length > 0 && orbMode === "text") {
      const highSeverity = notifications.filter(n => n.severity === "error" || n.severity === "warning");
      if (highSeverity.length > 0) {
        const summary = highSeverity.length === 1
          ? `Proaktivt varsel: ${highSeverity[0].title}. ${highSeverity[0].message}`
          : `${highSeverity.length} proaktive varsler: ${highSeverity.map(n => n.title).join(", ")}`;
        await speakText(summary);
      }
    }
  };

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const isRightSide = position.x > vw / 2;
  const isBottomHalf = position.y > vh / 2;
  const PANEL_W = 400;
  const PANEL_H = 560;
  const GAP = 14;

  const panelStyle: React.CSSProperties = {
    position: "fixed",
    zIndex: 9998,
    width: PANEL_W,
    height: PANEL_H,
    left: isRightSide
      ? Math.max(8, position.x - ORB_SIZE / 2 - GAP - PANEL_W)
      : Math.min(vw - PANEL_W - 8, position.x + ORB_SIZE / 2 + GAP),
    top: isBottomHalf
      ? Math.max(8, position.y - PANEL_H + ORB_SIZE / 2)
      : Math.min(vh - PANEL_H - 8, position.y - ORB_SIZE / 2),
    transition: isDragging ? "none" : "left 0.3s ease, top 0.3s ease",
  };

  const minimizedStyle: React.CSSProperties = {
    position: "fixed",
    zIndex: 9998,
    left: isRightSide
      ? position.x - ORB_SIZE / 2 - GAP - 180
      : position.x + ORB_SIZE / 2 + GAP,
    top: position.y - 18,
    transition: isDragging ? "none" : "left 0.3s ease, top 0.3s ease",
  };

  const isDnd = dndUntil !== null && dndUntil > Date.now();
  const displayState: OrbState = isDreaming && orbState === "idle" ? "dreaming" : orbState;
  // Hub-bevisst farging: idle/dreaming bruker hub-glød + hub-palett.
  // Andre tilstander beholder semantiske farger (lytter/tenker/snakker).
  const hubKey = resolveHubKey(activeTab);
  const hubPalette = HUB_PALETTE[hubKey] ?? HUB_PALETTE.matrixcore;
  const isIdleLike = displayState === "idle" || displayState === "dreaming";
  const glowColor = isIdleLike ? hubPalette.glow : STATE_CFG[displayState].glow;

  const suggestions = useMemo(
    () => getSuggestionsForContext(activeTab, expandedView),
    [activeTab, expandedView]
  );

  const orbControlValue = { moveOrbTo };

  const wakeFromDream = useCallback(() => {
    lastInteractionRef.current = Date.now();
    if (isDreaming) setIsDreaming(false);
  }, [isDreaming]);

  return (
    <OrbControlContext.Provider value={orbControlValue}>
      <OrbStyles />

      <audio ref={audioRef} style={{ display: "none" }} crossOrigin="anonymous" />

      {activeHighlights.length > 0 && (
        <OrbHighlightOverlay
          highlights={activeHighlights}
          onHighlightElement={(_orbId, rect) => {
            const targetX = rect.left + rect.width / 2;
            const targetY = rect.top + rect.height / 2;
            moveOrbTo(
              Math.max(ORB_SIZE / 2, Math.min(window.innerWidth - ORB_SIZE / 2, targetX)),
              Math.max(ORB_SIZE / 2, Math.min(window.innerHeight - ORB_SIZE / 2, targetY - 60))
            );
          }}
          onAllDone={() => setActiveHighlights([])}
        />
      )}

      {isOpen && !isMinimized && (
        <OrbChatPanel
          orbState={displayState}
          orbMode={orbMode}
          realtimeConnected={realtimeConnected}
          realtimeConnecting={realtimeConnecting}
          isMinimized={isMinimized}
          messages={messages}
          input={input}
          setInput={setInput}
          transcript={transcript}
          voiceMode={voiceMode}
          setVoiceMode={setVoiceMode}
          showNotifications={showNotifications}
          notifications={notifications}
          showNotificationDot={showNotificationDot}
          isPending={chatMutation.isPending}
          panelStyle={panelStyle}
          messagesEndRef={messagesEndRef as React.RefObject<HTMLDivElement>}
          inputRef={inputRef as React.RefObject<HTMLTextAreaElement>}
          onSend={handleSend}
          onClose={() => { setIsOpen(false); if (orbMode === "live") disconnectRealtime(); }}
          onMinimize={() => setIsMinimized(true)}
          onToggleMode={toggleOrbMode}
          onNotificationsClick={handleNotificationsClick}
          onVoiceStart={handleVoiceStart}
          onVoiceStop={handleVoiceStop}
          onConfirmAction={handleConfirmAction}
          disconnectRealtime={disconnectRealtime}
          dndUntil={dndUntil}
          onToggleDnd={setDnd}
          suggestions={suggestions}
          recentCommands={recentCommands}
          onSelectSuggestion={handleSelectSuggestion}
          onSelectRecentCommand={handleSelectRecentCommand}
          onSlashMenuVisibilityChange={(v) => { slashMenuOpenRef.current = v; }}
        />
      )}

      {isOpen && isMinimized && (
        <OrbMinimizedBar
          orbState={displayState}
          orbMode={orbMode}
          realtimeConnected={realtimeConnected}
          minimizedStyle={minimizedStyle}
          onExpand={() => setIsMinimized(false)}
        />
      )}

      <OrbButton
        orbState={displayState}
        orbMode={orbMode}
        realtimeConnected={realtimeConnected}
        isOpen={isOpen}
        position={position}
        isDragging={isDragging}
        showNotificationDot={false}
        glowColor={glowColor}
        hubIdleColors={hubPalette.idle}
        audioLevelRef={audioLevelRef}
        dragDeltaRef={dragDeltaRef}
        onPointerDown={handleOrbPointerDown}
        onPointerMove={handleOrbPointerMoveWrapper}
        onPointerUp={handleOrbPointerUp}
        onPointerCancel={handleOrbPointerCancel}
        onPointerEnter={() => { isHoveringRef.current = true; wakeFromDream(); }}
        onPointerLeave={() => { isHoveringRef.current = false; }}
        isDnd={isDnd}
        haloIntensityRef={haloIntensityRef}
        haloSeverityRef={haloSeverityRef}
        pulseQueueRef={telemetry.refs.pulseQueue}
        tempoBpmRef={telemetry.refs.tempoBpm}
        personaTintRef={personaTintRef}
        welcomeBackRef={welcomeBackRef}
        initialsRef={initialsRef}
        isHoveringRef={isHoveringRef}
        transientHaloRef={transientHaloRef}
        ringInPulseRef={ringInPulseRef}
      />
    </OrbControlContext.Provider>
  );
}
