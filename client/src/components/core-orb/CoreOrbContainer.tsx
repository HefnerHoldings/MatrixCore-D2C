import { useState, useRef, useCallback, useEffect } from "react";
import { type OrbState } from "./CoreOrbCanvas";
import { LexiVoiceOrb } from "./LexiVoiceOrb";
import { type ChatMessage } from "./CoreChatPanel";
import { LexiWorkspace } from "./LexiWorkspace";
import type { LexiOrbInferResponse, LexiOrbState } from "@shared/lexi-orb/types";
import { useCoreVoice, type StopRecordingResult } from "./useCoreVoice";
import { useCoreActions, type CoreAction, isSkillAction, SKILL_ACTIONS } from "./useCoreActions";
import { useLexiObjectContext } from "./useLexiObjectContext";
import { useCoreElementRegistry } from "./useCoreElementRegistry";
import { CoreHighlight } from "./CoreHighlight";
import { useProactiveAlerts } from "./useProactiveAlerts";
import { useLocation } from "wouter";
import { Mic, Bell } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useNavigationContext } from "@/hooks/useNavigationContext";
import { useTheme } from "@/components/ThemeProvider";

// Defensiv tema-lesing — hvis providere mangler eller kaster, fall tilbake til "dark"
// slik at den globale orben aldri kan ta ned hele appen.
function useResolvedThemeSafe(): "dark" | "light" {
  try {
    return useTheme().resolvedTheme;
  } catch {
    return "dark";
  }
}

const ORB_SIZE = 48;
const ORB_SIZE_ACTIVE = 60;
const DRAG_THRESHOLD = 6;
const STORAGE_KEY = "core-orb-position";
const AUTONOMOUS_DURATION = 2000;
const HOME_MARGIN = 24;
const SNAP_RADIUS = 110;

const vibrateKeyframes = `
@keyframes orb-vibrate {
  0% { transform: translate(0, 0) scale(1); }
  10% { transform: translate(0.4px, -0.3px) scale(1.003); }
  20% { transform: translate(-0.3px, 0.5px) scale(0.997); }
  30% { transform: translate(0.5px, 0.2px) scale(1.002); }
  40% { transform: translate(-0.2px, -0.4px) scale(0.998); }
  50% { transform: translate(0.3px, 0.3px) scale(1.004); }
  60% { transform: translate(-0.4px, 0.1px) scale(0.997); }
  70% { transform: translate(0.2px, -0.5px) scale(1.003); }
  80% { transform: translate(-0.3px, 0.4px) scale(0.998); }
  90% { transform: translate(0.4px, -0.2px) scale(1.002); }
  100% { transform: translate(0, 0) scale(1); }
}
@keyframes orb-vibrate-intense {
  0% { transform: translate(0, 0) scale(1); }
  8% { transform: translate(0.7px, -0.5px) scale(1.006); }
  16% { transform: translate(-0.6px, 0.8px) scale(0.994); }
  24% { transform: translate(0.8px, 0.3px) scale(1.005); }
  32% { transform: translate(-0.4px, -0.7px) scale(0.995); }
  40% { transform: translate(0.5px, 0.6px) scale(1.007); }
  48% { transform: translate(-0.7px, -0.2px) scale(0.993); }
  56% { transform: translate(0.3px, -0.8px) scale(1.004); }
  64% { transform: translate(-0.5px, 0.5px) scale(0.996); }
  72% { transform: translate(0.6px, -0.4px) scale(1.006); }
  80% { transform: translate(-0.3px, 0.7px) scale(0.994); }
  88% { transform: translate(0.7px, 0.2px) scale(1.003); }
  100% { transform: translate(0, 0) scale(1); }
}`;

let vibrateStyleInjected = false;
function injectVibrateStyle() {
  if (vibrateStyleInjected) return;
  const style = document.createElement("style");
  style.textContent = vibrateKeyframes;
  document.head.appendChild(style);
  vibrateStyleInjected = true;
}

interface OrbPosition {
  x: number;
  y: number;
}

interface HighlightTarget {
  id: string;
  rect: DOMRect;
}

function clampPosition(pos: OrbPosition, orbSize: number): OrbPosition {
  const margin = 8;
  const maxX = window.innerWidth - orbSize - margin;
  const maxY = window.innerHeight - orbSize - margin;
  return {
    x: Math.max(margin, Math.min(pos.x, maxX)),
    y: Math.max(margin, Math.min(pos.y, maxY)),
  };
}

function getHomePosition(): OrbPosition {
  return {
    x: window.innerWidth - ORB_SIZE - HOME_MARGIN,
    y: window.innerHeight - ORB_SIZE - HOME_MARGIN,
  };
}

function loadPosition(): OrbPosition {
  // Always start fixed at home position on a new session.
  // (We deliberately ignore any previously saved position so the orb
  //  has a predictable, fixed location each time the app loads.)
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  return getHomePosition();
}

function distanceTo(a: OrbPosition, b: OrbPosition): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

let messageIdCounter = 0;
function nextId(): string {
  return `msg-${++messageIdCounter}-${Date.now()}`;
}

export function CoreOrbContainer() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const resolvedTheme = useResolvedThemeSafe();
  const isLightTheme = resolvedTheme === "light";
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [holdMode, setHoldMode] = useState(false);
  const [conversationMode, setConversationMode] = useState(false);
  const [lexiState, setLexiState] = useState<LexiOrbState | null>(null);
  const lexiInferAbortRef = useRef<AbortController | null>(null);
  const lexiResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { injectVibrateStyle(); }, []);

  const [position, setPosition] = useState<OrbPosition>(loadPosition);
  const [isDragging, setIsDragging] = useState(false);
  const [autoMoving, setAutoMoving] = useState(false);
  const [highlightTargets, setHighlightTargets] = useState<HighlightTarget[]>([]);

  const positionRef = useRef(position);
  const dragStartRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const wasDraggingRef = useRef(false);
  const autoMoveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const homePositionRef = useRef<OrbPosition>(position);
  const autoAnimRef = useRef<number>(0);

  const { isRecording, amplitude, freqDataRef, startRecording, stopRecording, speak, isSpeaking, stopSpeaking, clearError } =
    useCoreVoice();
  const { executeAction } = useCoreActions();
  const lexiObjectContext = useLexiObjectContext();
  const { locateElement, findElement, getElementsForAIContext } = useCoreElementRegistry();
  const [location] = useLocation();
  const navContext = useNavigationContext();
  const { alerts: proactiveAlerts, alertCount: proactiveAlertCount, dismissAll: dismissAllAlerts, mute: muteAlerts } = useProactiveAlerts(isAuthenticated && !authLoading);
  const [hasProactiveAlert, setHasProactiveAlert] = useState(false);
  const proactiveAlertActiveRef = useRef(false);

  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickCountRef = useRef(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoldingRef = useRef(false);
  const conversationModeRef = useRef(false);

  useEffect(() => {
    positionRef.current = position;
  }, [position]);

  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => clampPosition(prev, ORB_SIZE));
      homePositionRef.current = getHomePosition();
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (isRecording) setOrbState("listening");
    else if (isSpeaking) setOrbState("speaking");
    else if (isLoading) setOrbState("thinking");
    else if (hasProactiveAlert && proactiveAlertCount > 0) setOrbState("alert");
    else setOrbState("idle");
  }, [isRecording, isSpeaking, isLoading, hasProactiveAlert, proactiveAlertCount]);

  useEffect(() => {
    if (proactiveAlertCount > 0 && !isRecording && !isSpeaking && !isLoading) {
      setHasProactiveAlert(true);
      proactiveAlertActiveRef.current = true;
    } else if (proactiveAlertCount === 0) {
      setHasProactiveAlert(false);
      proactiveAlertActiveRef.current = false;
    }
  }, [proactiveAlertCount, isRecording, isSpeaking, isLoading]);

  useEffect(() => {
    conversationModeRef.current = conversationMode;
  }, [conversationMode]);


  const animateToPosition = useCallback((target: OrbPosition, duration: number, onComplete?: () => void) => {
    const start = { ...positionRef.current };
    const startTime = performance.now();
    setAutoMoving(true);

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);

      const newPos = {
        x: start.x + (target.x - start.x) * eased,
        y: start.y + (target.y - start.y) * eased,
      };
      setPosition(newPos);
      positionRef.current = newPos;

      if (progress < 1) {
        autoAnimRef.current = requestAnimationFrame(animate);
      } else {
        setAutoMoving(false);
        onComplete?.();
      }
    };

    cancelAnimationFrame(autoAnimRef.current);
    autoAnimRef.current = requestAnimationFrame(animate);
  }, []);

  // Snap orb back to its default home position whenever the user
  // navigates to a new admin page. This gives the orb a predictable
  // location after every "page load" within the SPA, matching the
  // fresh-mount behaviour from loadPosition().
  const lastResetLocationRef = useRef<string | null>(null);
  useEffect(() => {
    if (isDragging) return;
    // Only react to pathname-level changes — ignore query/hash churn from
    // filters, tabs and drawer params so we don't snap on every chip click.
    const pathnameKey = location.split("?")[0].split("#")[0];
    if (lastResetLocationRef.current === pathnameKey) return;
    lastResetLocationRef.current = pathnameKey;
    if (autoMoveTimerRef.current) {
      clearTimeout(autoMoveTimerRef.current);
      autoMoveTimerRef.current = null;
    }
    const home = getHomePosition();
    homePositionRef.current = home;
    const current = positionRef.current;
    if (Math.abs(current.x - home.x) < 1 && Math.abs(current.y - home.y) < 1) {
      return;
    }
    animateToPosition(home, 500);
  }, [location, isDragging, animateToPosition]);

  const flyToElement = useCallback(
    (targetId: string) => {
      const el = findElement(targetId);
      if (!el) return;

      const pos = locateElement(el.id);
      if (!pos || !pos.visible) return;

      const orbTarget = clampPosition(
        { x: pos.centerX - ORB_SIZE / 2, y: pos.centerY - ORB_SIZE / 2 - 40 },
        ORB_SIZE
      );

      if (autoMoveTimerRef.current) clearTimeout(autoMoveTimerRef.current);
      animateToPosition(orbTarget, 800, () => {
        setHighlightTargets([{ id: el.id, rect: pos.rect }]);

        if (autoMoveTimerRef.current) clearTimeout(autoMoveTimerRef.current);
        autoMoveTimerRef.current = setTimeout(() => {
          animateToPosition(homePositionRef.current, 600);
        }, 3500);
      });
    },
    [findElement, locateElement, animateToPosition]
  );

  const highlightElements = useCallback(
    (targetIds: string[]) => {
      const resolved: HighlightTarget[] = [];
      for (const tid of targetIds) {
        const el = findElement(tid);
        if (!el) continue;
        const pos = locateElement(el.id);
        if (pos && pos.visible) {
          resolved.push({ id: el.id, rect: pos.rect });
        }
      }
      if (resolved.length > 0) {
        setHighlightTargets(resolved);
        const firstTarget = resolved[0];
        const orbTarget = clampPosition(
          { x: firstTarget.rect.left + firstTarget.rect.width / 2 - ORB_SIZE / 2, y: firstTarget.rect.top - ORB_SIZE - 20 },
          ORB_SIZE
        );
        if (autoMoveTimerRef.current) clearTimeout(autoMoveTimerRef.current);
        animateToPosition(orbTarget, 600, () => {
          if (autoMoveTimerRef.current) clearTimeout(autoMoveTimerRef.current);
          autoMoveTimerRef.current = setTimeout(() => {
            animateToPosition(homePositionRef.current, 600);
          }, 3500);
        });
      }
    },
    [findElement, locateElement, animateToPosition]
  );

  useEffect(() => {
    const handleHighlight = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.targets) {
        highlightElements(detail.targets);
      }
    };
    const handleFlyTo = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.target) {
        flyToElement(detail.target);
      }
    };
    window.addEventListener("core-highlight", handleHighlight);
    window.addEventListener("core-flyto", handleFlyTo);
    return () => {
      window.removeEventListener("core-highlight", handleHighlight);
      window.removeEventListener("core-flyto", handleFlyTo);
    };
  }, [highlightElements, flyToElement]);

  const doAutonomousMove = useCallback(
    (type: "nudge" | "bounce" | "returnHome") => {
      const current = positionRef.current;

      if (type === "returnHome") {
        animateToPosition(homePositionRef.current, 600);
        return;
      }

      if (type === "bounce") {
        const bounceY = Math.max(8, current.y - 30);
        animateToPosition({ x: current.x, y: bounceY }, 300, () => {
          setTimeout(() => {
            animateToPosition(current, 300);
          }, 100);
        });
        return;
      }

      if (type === "nudge") {
        const nudgeX = current.x + (Math.random() > 0.5 ? 15 : -15);
        const nudgeY = current.y + (Math.random() > 0.5 ? 10 : -10);
        const target = clampPosition({ x: nudgeX, y: nudgeY }, ORB_SIZE);
        animateToPosition(target, 500, () => {
          autoMoveTimerRef.current = setTimeout(() => {
            animateToPosition(current, 500);
          }, AUTONOMOUS_DURATION);
        });
        return;
      }
    },
    [animateToPosition]
  );

  useEffect(() => {
    if (orbState === "alert") {
      doAutonomousMove("bounce");
    } else if (orbState === "happy") {
      doAutonomousMove("nudge");
    } else if (orbState === "thinking") {
      doAutonomousMove("nudge");
    }
  }, [orbState, doAutonomousMove]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (autoMoving) {
        cancelAnimationFrame(autoAnimRef.current);
        setAutoMoving(false);
      }

      dragStartRef.current = {
        px: e.clientX,
        py: e.clientY,
        ox: positionRef.current.x,
        oy: positionRef.current.y,
      };
      wasDraggingRef.current = false;

      isHoldingRef.current = false;
      holdTimerRef.current = setTimeout(async () => {
        if (wasDraggingRef.current) return;
        isHoldingRef.current = true;
        setHoldMode(true);
        if (isSpeaking) stopSpeaking();
        const result = await startRecording();
        if (!result.success) {
          setHoldMode(false);
          isHoldingRef.current = false;
          if (result.error) speak(result.error.message);
        }
      }, 400);

      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [autoMoving, startRecording, isSpeaking, stopSpeaking, speak]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragStartRef.current) return;

      const dx = e.clientX - dragStartRef.current.px;
      const dy = e.clientY - dragStartRef.current.py;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > DRAG_THRESHOLD) {
        if (!wasDraggingRef.current) {
          wasDraggingRef.current = true;
          setIsDragging(true);
          if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
        }

        const newPos = clampPosition(
          { x: dragStartRef.current.ox + dx, y: dragStartRef.current.oy + dy },
          ORB_SIZE
        );
        setPosition(newPos);
        positionRef.current = newPos;
      }
    },
    []
  );

  const inferLexiState = useCallback(
    async (input: string, speaker: "ansatt" | "system" = "ansatt") => {
      if (!input.trim()) return;
      lexiInferAbortRef.current?.abort();
      const ctrl = new AbortController();
      lexiInferAbortRef.current = ctrl;
      try {
        const resp = await fetch("/api/lexi-orb/infer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          signal: ctrl.signal,
          body: JSON.stringify({
            input,
            context: {
              speaker,
              activeProgram: navContext.programLabel || navContext.programSlug || undefined,
            },
          }),
        });
        if (!resp.ok) return;
        const data: LexiOrbInferResponse = await resp.json();
        if (!ctrl.signal.aborted) {
          setLexiState(data.state);
          // Fall tilbake til hvilemodus etter en kort periode så orben ikke
          // henger igjen i f.eks. "executing/searching" lenge etter at samtalen er ferdig.
          if (lexiResetTimerRef.current) clearTimeout(lexiResetTimerRef.current);
          lexiResetTimerRef.current = setTimeout(() => setLexiState(null), 6000);
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          console.warn("[CORE] Lexi inferens feilet:", err);
        }
      }
    },
    [navContext.programLabel, navContext.programSlug],
  );

  const sendToCore = useCallback(
    async (text: string, isVoice: boolean = false) => {
      const userMsg: ChatMessage = {
        id: nextId(),
        role: "user",
        content: text,
        timestamp: new Date(),
        isVoice,
      };
      setMessages((prev) => [...prev, userMsg]);
      setIsLoading(true);
      // Tolk i parallell — orben skifter modus/emosjon mens chat-svaret hentes
      void inferLexiState(text, "ansatt");

      try {
        const history = messages.slice(-10).map((m) => ({
          role: m.role,
          content: m.content,
        }));
        history.push({ role: "user", content: text });

        const endpoint = chatOpen ? "/api/core/workspace/chat" : "/api/core/chat";
        const body: any = {
          messages: history,
        };
        if (lexiObjectContext.type !== "unknown" && lexiObjectContext.data) {
          body.objectContext = {
            type: lexiObjectContext.type,
            id: lexiObjectContext.id,
            data: lexiObjectContext.data,
            routePath: lexiObjectContext.routePath,
          };
        }

        if (chatOpen) {
          body.workspaceContext = {
            currentPath: location,
            hub: navContext.hubSlug,
            program: navContext.programSlug,
            programLabel: navContext.programLabel,
            menuItem: navContext.menuItemLabel,
            mode: "deep_analysis",
          };
        } else {
          body.context = {
            currentPath: location,
            hub: navContext.hubSlug,
            program: navContext.programSlug,
            programLabel: navContext.programLabel,
            menuItem: navContext.menuItemLabel,
            elementRegistry: getElementsForAIContext(),
          };
        }

        const resp = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        });

        if (!resp.ok) throw new Error("Chat failed");
        const data = await resp.json();

        const actions: CoreAction[] = data.actions || [];

        const moodAction = actions.find((a: CoreAction) => a.action === "mood");
        if (moodAction?.state) {
          const moodMap: Record<string, OrbState> = {
            happy: "happy",
            thinking: "thinking",
            alert: "alert",
            calm: "idle",
            excited: "happy",
            concerned: "alert",
          };
          const mapped = moodMap[moodAction.state];
          if (mapped) setOrbState(mapped);
        }

        const highlightAction = actions.find((a: CoreAction) => a.action === "highlight");
        if (highlightAction) {
          executeAction(highlightAction);
        }

        const flyAction = actions.find((a: CoreAction) => a.action === "flyTo");
        if (flyAction) {
          executeAction(flyAction);
        }

        const navActions = actions.filter((a: CoreAction) => a.action === "navigate");
        for (const nav of navActions) {
          executeAction(nav);
        }

        const actionableActions = actions.filter(
          (a: CoreAction) => a.action === "approve" || isSkillAction(a)
        );

        if (chatOpen && data.researchActions) {
          for (const ra of data.researchActions) {
            if (ra.topic) {
              try {
                const resResp = await fetch("/api/core/workspace/research", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  credentials: "include",
                  body: JSON.stringify({
                    topic: ra.topic,
                    agentType: ra.agentType || "market_trend",
                    background: true,
                  }),
                });
                if (resResp.ok) {
                  const resData = await resResp.json();
                  window.dispatchEvent(new CustomEvent("workspace-task-started", {
                    detail: {
                      taskId: resData.taskId,
                      topic: ra.topic,
                      agentType: ra.agentType || "market_trend",
                    },
                  }));
                }
              } catch (resErr) {
                console.warn("[CORE] Research dispatch failed:", resErr);
              }
            }
          }
        }

        const assistantMsg: ChatMessage = {
          id: nextId(),
          role: "assistant",
          content: data.message || "...",
          timestamp: new Date(),
          actions: actionableActions.length > 0 ? actionableActions : undefined,
          isVoice,
        };
        setMessages((prev) => [...prev, assistantMsg]);

        if (chatOpen && data.structuredData && data.structuredData.length > 0) {
          window.dispatchEvent(new CustomEvent("workspace-structured-data", {
            detail: { data: data.structuredData },
          }));
        }

        if (isVoice && data.message) {
          speak(data.message);
        }
      } catch (err) {
        console.error("[CORE] Chat error:", err);
        const errorText = "Beklager, jeg klarte ikke a behandle foresporselen din akkurat na.";
        const errorMsg: ChatMessage = {
          id: nextId(),
          role: "assistant",
          content: errorText,
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, errorMsg]);
        if (isVoice) {
          speak(errorText);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [messages, location, chatOpen, executeAction, speak, getElementsForAIContext, inferLexiState]
  );

  const handleVoiceResult = useCallback(
    async (result: StopRecordingResult) => {
      if (result.text && result.text.trim().length > 0) {
        const text = result.text.trim().toLowerCase();
        const isMuteCommand = text.includes("ver stille") || text.includes("vær stille") || text.includes("mute") || text.includes("dempe");
        if (isMuteCommand) {
          let minutes = 60;
          const hourMatch = text.match(/(\d+)\s*time/i);
          const minMatch = text.match(/(\d+)\s*minutt/i);
          if (hourMatch) {
            minutes = parseInt(hourMatch[1]) * 60;
          } else if (minMatch) {
            minutes = parseInt(minMatch[1]);
          }
          minutes = Math.max(1, Math.min(1440, minutes));
          await muteAlerts(minutes);
          const displayTime = minutes >= 60 ? Math.round(minutes / 60) + " time" + (minutes >= 120 ? "r" : "") : minutes + " minutter";
          speak(`Forsta. Jeg demper proaktive varsler i ${displayTime}.`);
          return;
        }
        await sendToCore(result.text.trim(), true);
      } else if (result.error?.type === "transcribe_failed") {
        speak("Beklager, jeg klarte ikke a oppfatte hva du sa. Kan du prove igjen?");
      }
    },
    [sendToCore, speak, muteAlerts]
  );

  const handleProactiveAlertClick = useCallback(async () => {
    if (proactiveAlertCount === 0) return;

    setIsLoading(true);
    try {
      const resp = await fetch("/api/core/proactive-alerts/voice-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      if (!resp.ok) throw new Error("Voice summary failed");
      const data = await resp.json();

      const actions: CoreAction[] = data.actions || [];
      const moodAction = actions.find((a: CoreAction) => a.action === "mood");
      if (moodAction?.state) {
        const moodMap: Record<string, OrbState> = { happy: "happy", thinking: "thinking", alert: "alert", calm: "idle", excited: "happy", concerned: "alert" };
        const mapped = moodMap[moodAction.state];
        if (mapped) setOrbState(mapped);
      }

      const navOffer = actions.find((a: any) => a.action === "navigate_offer");

      const assistantMsg: ChatMessage = {
        id: nextId(),
        role: "assistant",
        content: data.message || "Ingen ventende varsler.",
        timestamp: new Date(),
        actions: navOffer ? [{
          action: "navigate",
          path: navOffer.path,
          description: navOffer.description,
        }] : undefined,
        isVoice: true,
      };
      setMessages(prev => [...prev, assistantMsg]);

      if (data.message) {
        speak(data.message);
      }

      await dismissAllAlerts();
      setHasProactiveAlert(false);
      proactiveAlertActiveRef.current = false;
    } catch (err) {
      console.error("[CORE] Proactive alert voice summary error:", err);
      speak("Beklager, jeg klarte ikke a oppsummere varslene akkurat na.");
    } finally {
      setIsLoading(false);
    }
  }, [proactiveAlertCount, speak, dismissAllAlerts]);

  const handlePointerUp = useCallback(
    async (e: React.PointerEvent) => {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);

      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }

      if (wasDraggingRef.current) {
        setIsDragging(false);
        dragStartRef.current = null;
        wasDraggingRef.current = false;

        // Snap-back to fixed home position when released near it.
        const home = getHomePosition();
        if (distanceTo(positionRef.current, home) < SNAP_RADIUS) {
          animateToPosition(home, 220);
          homePositionRef.current = home;
        } else {
          homePositionRef.current = positionRef.current;
        }
        return;
      }

      dragStartRef.current = null;

      if (isHoldingRef.current && isRecording) {
        setHoldMode(false);
        isHoldingRef.current = false;
        const result = await stopRecording();
        await handleVoiceResult(result);
        return;
      }

      clickCountRef.current++;
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);

      clickTimerRef.current = setTimeout(async () => {
        const clicks = clickCountRef.current;
        clickCountRef.current = 0;

        if (clicks >= 2) {
          if (isRecording && conversationModeRef.current) {
            conversationModeRef.current = false;
            setConversationMode(false);
            const result = await stopRecording();
            await handleVoiceResult(result);
          }
          setChatOpen(true);
        } else if (clicks === 1) {
          if (proactiveAlertActiveRef.current && proactiveAlertCount > 0 && !isRecording && !isSpeaking && !isLoading) {
            await handleProactiveAlertClick();
          } else if (isSpeaking) {
            stopSpeaking();
            if (!isRecording && !isLoading) {
              conversationModeRef.current = true;
              setConversationMode(true);
              clearError();
              const result = await startRecording();
              if (!result.success && result.error) {
                conversationModeRef.current = false;
                setConversationMode(false);
                speak(result.error.message);
              }
            }
          } else if (isRecording && conversationModeRef.current) {
            conversationModeRef.current = false;
            setConversationMode(false);
            const result = await stopRecording();
            await handleVoiceResult(result);
          } else if (!isRecording && !isLoading) {
            conversationModeRef.current = true;
            setConversationMode(true);
            clearError();
            const result = await startRecording();
            if (!result.success && result.error) {
              conversationModeRef.current = false;
              setConversationMode(false);
              speak(result.error.message);
            }
          }
        }
      }, 250);
    },
    [isRecording, isSpeaking, isLoading, stopRecording, stopSpeaking, startRecording, handleVoiceResult, speak, clearError, proactiveAlertCount, handleProactiveAlertClick]
  );


  const executeSkillAction = useCallback(
    async (action: CoreAction) => {
      try {
        if (action.action === "invoke_skill" && action.skillId) {
          const prep = await fetch("/api/core/skills/prepare", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ skillId: action.skillId, params: action.params ?? {} }),
          });
          const prepData = await prep.json();
          if (!prep.ok || !prepData.ok) {
            const why = prepData?.error ?? "Kunne ikke forberede handlingen";
            setMessages((prev) => [...prev, { id: nextId(), role: "assistant", content: why, timestamp: new Date() }]);
            speak(why);
            return;
          }
          // Eksplisitt bekreftelse: bruker MÅ skrive "bekreft" (eller si det
          // — voice-loopen sender den transkriberte teksten her). Tom/feil
          // frase ⇒ avbryt.
          const phrase = window.prompt(
            `${prepData.preview}\n\nSkriv "bekreft" for å gjennomføre, eller la være tom for å avbryte.`,
            ""
          );
          const wantsToConfirm = !!phrase && /^bekreft/i.test(phrase.trim());
          if (!wantsToConfirm) {
            await fetch("/api/core/skills/cancel", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ token: prepData.token }),
            }).catch(() => {});
            setMessages((prev) => [...prev, { id: nextId(), role: "assistant", content: "Avbrutt.", timestamp: new Date() }]);
            return;
          }
          const conf = await fetch("/api/core/skills/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ token: prepData.token, confirmation: phrase!.trim() }),
          });
          const confData = await conf.json();
          const msg = confData?.result?.message ?? confData?.error ?? "Handlingen er utført.";
          setMessages((prev) => [...prev, { id: nextId(), role: "assistant", content: msg, timestamp: new Date() }]);
          if (conf.ok && confData.ok) {
            speak(msg);
            const nav = confData?.result?.navigatePath;
            if (nav) setTimeout(() => executeAction({ action: "navigate", path: nav }), 1200);
          } else {
            speak(msg);
          }
          return;
        }
        const skillTypeMap: Record<string, string> = {
          create_document: "document",
          create_email_draft: "email",
          create_task: "task",
          create_content: "content",
        };
        const resolvedSkillType = action.skillType || skillTypeMap[action.action] || "document";

        const resp = await fetch("/api/core/execute-skill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            skillType: resolvedSkillType,
            title: action.title,
            content: action.content,
            docType: action.docType,
            summary: action.summary,
            to: action.to,
            subject: action.subject,
            body: action.body,
            taskDescription: action.taskDescription,
            assignee: action.assignee,
            dueDate: action.dueDate,
            priority: action.priority,
            contentType: action.contentType,
            channel: action.channel,
            publishDate: action.publishDate,
          }),
        });

        if (!resp.ok) throw new Error("Skill execution failed");
        const data = await resp.json();

        const confirmMsg: ChatMessage = {
          id: nextId(),
          role: "assistant",
          content: data.message || `Handlingen er utfort.`,
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, confirmMsg]);

        if (data.success) {
          speak(action.summary || data.message || "Handlingen er utfort.");
          if (data.result?.navigateTo) {
            setTimeout(() => {
              executeAction({ action: "navigate", path: data.result.navigateTo });
            }, 1500);
          }
        } else {
          speak(data.message || "Handlingen kunne ikke utfores.");
        }
      } catch (err) {
        console.error("[CORE] Skill execution error:", err);
        const errorMsg: ChatMessage = {
          id: nextId(),
          role: "assistant",
          content: "Beklager, handlingen kunne ikke utfores. Vennligst prov igjen.",
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, errorMsg]);
        speak("Beklager, handlingen kunne ikke utfores.");
      }
    },
    [speak, executeAction]
  );

  const handleApprove = useCallback(
    (action: CoreAction) => {
      if (isSkillAction(action)) {
        executeSkillAction(action);
      } else {
        executeAction(action);
        const msg: ChatMessage = {
          id: nextId(),
          role: "assistant",
          content: `Handlingen er godkjent og utfort: ${action.description}`,
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, msg]);
      }
    },
    [executeAction, executeSkillAction]
  );

  const handleReject = useCallback((_action: CoreAction) => {
    const msg: ChatMessage = {
      id: nextId(),
      role: "assistant",
      content: "Forstatt. Handlingen ble avbrutt.",
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, msg]);
  }, []);

  const handleHighlightComplete = useCallback(() => {
    setHighlightTargets([]);
  }, []);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(autoAnimRef.current);
      if (autoMoveTimerRef.current) clearTimeout(autoMoveTimerRef.current);
      lexiInferAbortRef.current?.abort();
      if (lexiResetTimerRef.current) clearTimeout(lexiResetTimerRef.current);
    };
  }, []);

  const currentSize = isRecording || isSpeaking ? ORB_SIZE_ACTIVE : ORB_SIZE;

  if (!isAuthenticated || authLoading) {
    return null;
  }

  return (
    <>
      <CoreHighlight targets={highlightTargets} onComplete={handleHighlightComplete} />

      <div
        className="fixed z-[9999] select-none"
        style={{
          left: position.x,
          top: position.y,
          width: currentSize + 16,
          height: currentSize + 16,
          cursor: isDragging ? "grabbing" : "grab",
          touchAction: "none",
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        data-testid="core-orb-container"
      >
        <div
          className="relative"
          style={{
            width: currentSize,
            height: currentSize,
            transition: isDragging ? "none" : "width 0.3s ease, height 0.3s ease",
            animation: isDragging
              ? "none"
              : orbState === "speaking" || orbState === "alert"
              ? "orb-vibrate-intense 0.6s ease-in-out infinite"
              : orbState === "thinking" || orbState === "processing" || orbState === "listening"
              ? "orb-vibrate 0.8s ease-in-out infinite"
              : "none",
          }}
          data-testid="core-orb-trigger"
        >
          <div
            className="absolute inset-0 rounded-full"
            style={{
              transform:
                !isDragging && (isSpeaking || isRecording)
                  ? `scale(${1 + amplitude * 0.18})`
                  : undefined,
              transition: "transform 60ms linear",
              willChange: "transform",
            }}
          >
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background: isLightTheme
                  ? "radial-gradient(circle, rgba(245,248,255,0.55) 0%, rgba(225,232,245,0.45) 50%, rgba(205,215,235,0.40) 100%)"
                  : "radial-gradient(circle, rgba(15,10,40,0.25) 0%, rgba(10,5,30,0.4) 50%, rgba(5,2,20,0.55) 100%)",
                backdropFilter: "blur(8px)",
                WebkitBackdropFilter: "blur(8px)",
                border: isLightTheme
                  ? "1px solid rgba(80,110,180,0.18)"
                  : "1px solid rgba(120,160,255,0.12)",
                boxShadow: isDragging
                  ? "0 0 40px rgba(100,200,255,0.5), 0 0 80px rgba(100,200,255,0.25), inset 0 0 30px rgba(100,180,255,0.15)"
                  : isRecording
                  ? `0 0 ${30 + amplitude * 40}px rgba(80,200,255,${0.4 + amplitude * 0.4}), 0 0 ${60 + amplitude * 60}px rgba(80,200,255,${0.2 + amplitude * 0.3}), inset 0 0 25px rgba(80,200,255,0.1)`
                  : isSpeaking
                  ? `0 0 ${30 + amplitude * 50}px rgba(100,180,255,${0.3 + amplitude * 0.5}), 0 0 ${60 + amplitude * 80}px rgba(180,140,255,${0.15 + amplitude * 0.35}), inset 0 0 ${20 + amplitude * 20}px rgba(140,120,255,${0.1 + amplitude * 0.3})`
                  : "0 0 20px rgba(100,140,255,0.2), inset 0 0 15px rgba(100,140,255,0.08)",
                transition: isDragging || isSpeaking || isRecording ? "none" : "box-shadow 0.5s ease, background 0.5s ease",
              }}
            />
            <LexiVoiceOrb
              orbState={orbState}
              isRecording={isRecording}
              isSpeaking={isSpeaking}
              isLoading={isLoading}
              inferredState={lexiState}
              size={currentSize}
              theme={resolvedTheme}
              className="absolute inset-0 rounded-full overflow-hidden"
            />
          </div>
          {isRecording && !isDragging && (
            <div className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 flex items-center justify-center shadow-lg animate-pulse dark:bg-red-500">
              <Mic className="w-3 h-3 text-white" />
            </div>
          )}
          {!isRecording && proactiveAlertCount > 0 && !isDragging && (
            <div
              className="absolute -top-1 -right-1 min-w-5 h-5 rounded-full bg-amber-500 flex items-center justify-center shadow-lg animate-pulse px-1 dark:bg-amber-500"
              data-testid="badge-proactive-alert-count"
            >
              {proactiveAlertCount > 1 ? (
                <span className="text-[10px] font-bold text-white leading-none">{proactiveAlertCount > 9 ? "9+" : proactiveAlertCount}</span>
              ) : (
                <Bell className="w-3 h-3 text-white" />
              )}
            </div>
          )}
          {holdMode && !isDragging && (
            <div className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs bg-background/90 border border-border rounded-md px-2 py-1 shadow">
              Slipp for a sende
            </div>
          )}
          {isRecording && conversationMode && !holdMode && !isDragging && (
            <div className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs bg-background/90 border border-border rounded-md px-2 py-1 shadow">
              Klikk for a stoppe
            </div>
          )}
          {hasProactiveAlert && proactiveAlertCount > 0 && !isRecording && !isSpeaking && !isLoading && !isDragging && (
            <div
              className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs bg-amber-500/90 text-white rounded-md px-2 py-1 shadow dark:bg-amber-500/90"
              data-testid="text-proactive-alert-hint"
            >
              {proactiveAlertCount === 1 ? "Nytt varsel" : `${proactiveAlertCount} varsler`} — klikk for a hore
            </div>
          )}
        </div>
      </div>

      <LexiWorkspace
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        messages={messages}
        onApprove={handleApprove}
        onReject={handleReject}
        isLoading={isLoading}
        orbState={orbState}
        amplitude={amplitude}
        isRecording={isRecording}
        isSpeaking={isSpeaking}
        onStartRecording={startRecording}
        onStopRecording={stopRecording}
        onVoiceResult={handleVoiceResult}
        onStopSpeaking={stopSpeaking}
      />
    </>
  );
}
