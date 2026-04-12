import { useState, useEffect, useRef, useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { OrbHighlightOverlay, type HighlightItem } from "./OrbHighlightOverlay";
import {
  OrbControlContext,
  orbControls,
  ORB_SIZE,
  STATE_CFG,
} from "./OrbWidget-types";
import type { OrbState, OrbMode, ChatMessage, OrbWidgetProps, OrbApiConfirmAction } from "./OrbWidget-types";
import { useDraggableOrb } from "./OrbWidget-draggable";
import { useOrbRealtime } from "./OrbWidget-realtime";
import { OrbStyles, OrbChatPanel, OrbMinimizedBar, OrbButton } from "./OrbWidget-panel";

export { OrbControlContext, useOrbControls, orbControls } from "./OrbWidget-types";

export function OrbWidget({ activeTab = "dashboard", expandedView, onNavigate, snapToEdge = true, articleContext }: OrbWidgetProps) {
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
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; message: string; severity: string }>>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [orbMode, setOrbMode] = useState<OrbMode>("live");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [realtimeConnecting, setRealtimeConnecting] = useState(false);
  const [activeHighlights, setActiveHighlights] = useState<HighlightItem[]>([]);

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

  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const res = await fetch("/api/orb/notifications", { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (data.count > 0) {
            setNotifications(data.notifications);
            setShowNotificationDot(true);
          }
        }
      } catch {}
    };
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 5 * 60 * 1000);
    return () => clearInterval(interval);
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

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isHoldingSpace && document.activeElement?.tagName !== "TEXTAREA" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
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
  }, [isHoldingSpace, orbMode, realtimeConnected, handleVoiceStart, handleVoiceStop]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  const handleSend = () => {
    const text = input.trim();
    if (!text || chatMutation.isPending) return;
    setInput("");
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
  };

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

  const glowColor = STATE_CFG[orbState].glow;

  const orbControlValue = { moveOrbTo };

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
          orbState={orbState}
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
        />
      )}

      {isOpen && isMinimized && (
        <OrbMinimizedBar
          orbState={orbState}
          orbMode={orbMode}
          realtimeConnected={realtimeConnected}
          minimizedStyle={minimizedStyle}
          onExpand={() => setIsMinimized(false)}
        />
      )}

      <OrbButton
        orbState={orbState}
        orbMode={orbMode}
        realtimeConnected={realtimeConnected}
        isOpen={isOpen}
        position={position}
        isDragging={isDragging}
        showNotificationDot={showNotificationDot}
        glowColor={glowColor}
        audioLevelRef={audioLevelRef}
        dragDeltaRef={dragDeltaRef}
        onPointerDown={handleOrbPointerDown}
        onPointerMove={handleOrbPointerMoveWrapper}
        onPointerUp={handleOrbPointerUp}
        onPointerCancel={handleOrbPointerCancel}
      />
    </OrbControlContext.Provider>
  );
}
