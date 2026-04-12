import { useRef, useCallback } from "react";
import {
  floatTo16BitPCM,
  arrayBufferToBase64,
  base64ToInt16Array,
} from "./OrbWidget-types";
import type { OrbState, OrbMode, ChatMessage, OrbApiConfirmAction } from "./OrbWidget-types";

interface UseOrbRealtimeArgs {
  orbMode: OrbMode;
  setOrbMode: (m: OrbMode) => void;
  setOrbState: (s: OrbState) => void;
  setTranscript: (fn: string | ((prev: string) => string)) => void;
  setMessages: (fn: (prev: ChatMessage[]) => ChatMessage[]) => void;
  setRealtimeConnected: (v: boolean) => void;
  setRealtimeConnecting: (v: boolean) => void;
  onNavigate?: (tab: string, filter?: unknown, briefData?: unknown) => void;
}

export function useOrbRealtime({
  orbMode,
  setOrbMode,
  setOrbState,
  setTranscript,
  setMessages,
  setRealtimeConnected,
  setRealtimeConnecting,
  onNavigate,
}: UseOrbRealtimeArgs) {
  const realtimeWsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const playbackQueueRef = useRef<Int16Array[]>([]);
  const isPlayingRef = useRef(false);
  const playbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const realtimeActiveRef = useRef(false);
  const disconnectRealtimeRef = useRef<() => void>(() => {});
  const startMicrophoneRef = useRef<() => void>(() => {});
  const stopMicrophoneRef = useRef<() => void>(() => {});
  const handleRealtimeEventRef = useRef<(event: any) => void>(() => {});

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current || audioContextRef.current.state === "closed") {
      audioContextRef.current = new AudioContext({ sampleRate: 24000 });
    }
    return audioContextRef.current;
  }, []);

  const playAudioQueue = useCallback(() => {
    if (isPlayingRef.current || playbackQueueRef.current.length === 0) return;

    isPlayingRef.current = true;
    const ctx = getAudioContext();
    if (ctx.state === "suspended") ctx.resume();

    const chunks = playbackQueueRef.current.splice(0, playbackQueueRef.current.length);
    let totalLength = 0;
    for (const c of chunks) totalLength += c.length;
    const merged = new Int16Array(totalLength);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const float32 = new Float32Array(merged.length);
    for (let i = 0; i < merged.length; i++) {
      float32[i] = merged[i] / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    playbackSourceRef.current = source;

    source.onended = () => {
      isPlayingRef.current = false;
      playbackSourceRef.current = null;
      if (playbackQueueRef.current.length > 0) {
        playAudioQueue();
      } else if (realtimeActiveRef.current) {
        setOrbState("idle");
      }
    };

    source.start();
  }, [getAudioContext, setOrbState]);

  const stopPlayback = useCallback(() => {
    playbackQueueRef.current = [];
    if (playbackSourceRef.current) {
      try { playbackSourceRef.current.stop(); } catch {}
      playbackSourceRef.current = null;
    }
    isPlayingRef.current = false;
  }, []);

  const connectRealtime = useCallback(async () => {
    if (realtimeWsRef.current) return;
    setRealtimeConnecting(true);

    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/orb-realtime`);
      realtimeWsRef.current = ws;

      ws.onopen = () => {
        realtimeActiveRef.current = true;
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          handleRealtimeEventRef.current(msg);
        } catch {}
      };

      ws.onclose = () => {
        realtimeWsRef.current = null;
        realtimeActiveRef.current = false;
        setRealtimeConnected(false);
        setRealtimeConnecting(false);
        stopMicrophoneRef.current();
        stopPlayback();
        if (orbMode === "live") {
          setOrbMode("text");
        }
      };

      ws.onerror = () => {
        realtimeWsRef.current = null;
        realtimeActiveRef.current = false;
        setRealtimeConnected(false);
        setRealtimeConnecting(false);
        stopMicrophoneRef.current();
        stopPlayback();
        setOrbMode("text");
      };
    } catch {
      setRealtimeConnecting(false);
      setOrbMode("text");
    }
  }, [orbMode, stopPlayback, setRealtimeConnected, setRealtimeConnecting, setOrbMode]);

  const handleRealtimeEvent = useCallback((event: any) => {
    switch (event.type) {
      case "realtime.connected":
        setRealtimeConnected(true);
        setRealtimeConnecting(false);
        startMicrophoneRef.current();
        break;

      case "realtime.disconnected":
      case "realtime.error":
        setRealtimeConnected(false);
        setRealtimeConnecting(false);
        setOrbMode("text");
        break;

      case "session.created":
      case "session.updated":
        break;

      case "input_audio_buffer.speech_started":
        stopPlayback();
        if (realtimeWsRef.current?.readyState === WebSocket.OPEN) {
          realtimeWsRef.current.send(JSON.stringify({ type: "response.cancel" }));
        }
        setOrbState("listening");
        setTranscript("");
        break;

      case "input_audio_buffer.speech_stopped":
        setOrbState("thinking");
        break;

      case "conversation.item.input_audio_transcription.completed":
        if (event.transcript) {
          setTranscript("");
          setMessages(prev => [...prev, { role: "user", content: event.transcript }]);
        }
        break;

      case "response.created":
        setOrbState("thinking");
        break;

      case "response.audio.delta":
        if (event.delta) {
          setOrbState("speaking");
          const pcmData = base64ToInt16Array(event.delta);
          playbackQueueRef.current.push(pcmData);
          playAudioQueue();
        }
        break;

      case "response.audio_transcript.delta":
        if (event.delta) {
          setTranscript((prev: string) => prev + event.delta);
        }
        break;

      case "response.audio_transcript.done":
        if (event.transcript) {
          setTranscript("");
          setMessages(prev => [...prev, { role: "assistant", content: event.transcript }]);
        }
        break;

      case "response.text.delta":
        if (event.delta) {
          setTranscript((prev: string) => prev + event.delta);
        }
        break;

      case "response.text.done":
        if (event.text) {
          setTranscript("");
          setMessages(prev => [...prev, { role: "assistant", content: event.text }]);
        }
        break;

      case "response.done":
        if (!isPlayingRef.current) {
          setOrbState("idle");
        }
        setTranscript("");
        break;

      case "realtime.function_call":
        setOrbState("thinking");
        if (event.name) {
          setMessages(prev => {
            const last = prev[prev.length - 1];
            if (last?.role === "assistant") {
              return [...prev.slice(0, -1), { ...last, toolsUsed: [...(last.toolsUsed || []), event.name] }];
            }
            return prev;
          });
        }
        break;

      case "realtime.confirm_action":
        if (event.action) {
          const action = event.action;
          setMessages(prev => [...prev, {
            role: "assistant",
            content: action.message || "Handling krever bekreftelse.",
            confirmActions: [{ type: action.type, message: action.message, payload: action.payload, status: "pending" as const }],
          }]);
        }
        break;

      case "realtime.navigate":
        if (event.tab && onNavigate) {
          onNavigate(event.tab, event.filter, event.briefData);
        }
        break;

      case "error":
        console.warn("[Orb Realtime] Error:", event.error);
        if (event.error?.type === "invalid_request_error" || event.error?.type === "server_error" || event.error?.code === "model_not_found") {
          disconnectRealtimeRef.current();
          setOrbMode("text");
          setOrbState("idle");
        }
        break;
    }
  }, [onNavigate, playAudioQueue, stopPlayback, setOrbState, setTranscript, setMessages, setRealtimeConnected, setRealtimeConnecting, setOrbMode]);

  const startMicrophone = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 24000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const ctx = getAudioContext();
      if (ctx.state === "suspended") await ctx.resume();

      const source = ctx.createMediaStreamSource(stream);
      micSourceRef.current = source;

      const processor = ctx.createScriptProcessor(4096, 1, 1);
      micProcessorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (!realtimeWsRef.current || realtimeWsRef.current.readyState !== WebSocket.OPEN) return;

        const inputData = e.inputBuffer.getChannelData(0);

        const inputSampleRate = ctx.sampleRate;
        const outputSampleRate = 24000;
        const ratio = inputSampleRate / outputSampleRate;
        const outputLength = Math.floor(inputData.length / ratio);
        const resampled = new Float32Array(outputLength);
        for (let i = 0; i < outputLength; i++) {
          resampled[i] = inputData[Math.floor(i * ratio)];
        }

        const pcm16 = floatTo16BitPCM(resampled);
        const base64 = arrayBufferToBase64(pcm16);

        realtimeWsRef.current.send(JSON.stringify({
          type: "input_audio_buffer.append",
          audio: base64,
        }));
      };

      source.connect(processor);
      processor.connect(ctx.destination);
    } catch (err) {
      console.warn("[Orb] Microphone access failed:", err);
      setOrbMode("text");
      setRealtimeConnected(false);
    }
  }, [getAudioContext, setOrbMode, setRealtimeConnected]);

  startMicrophoneRef.current = startMicrophone;

  const stopMicrophone = useCallback(() => {
    if (micProcessorRef.current) {
      try { micProcessorRef.current.disconnect(); } catch {}
      micProcessorRef.current = null;
    }
    if (micSourceRef.current) {
      try { micSourceRef.current.disconnect(); } catch {}
      micSourceRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
  }, []);

  stopMicrophoneRef.current = stopMicrophone;
  handleRealtimeEventRef.current = handleRealtimeEvent;

  const disconnectRealtime = useCallback(() => {
    stopMicrophone();
    stopPlayback();
    if (realtimeWsRef.current) {
      try { realtimeWsRef.current.close(); } catch {}
      realtimeWsRef.current = null;
    }
    realtimeActiveRef.current = false;
    setRealtimeConnected(false);
    setRealtimeConnecting(false);
  }, [stopMicrophone, stopPlayback, setRealtimeConnected, setRealtimeConnecting]);

  disconnectRealtimeRef.current = disconnectRealtime;

  const toggleOrbMode = useCallback(() => {
    if (orbMode === "live") {
      disconnectRealtime();
      setOrbMode("text");
      setOrbState("idle");
    } else {
      setOrbMode("live");
    }
  }, [orbMode, disconnectRealtime, setOrbMode, setOrbState]);

  return {
    realtimeWsRef,
    audioContextRef,
    isPlayingRef,
    getAudioContext,
    playAudioQueue,
    stopPlayback,
    connectRealtime,
    disconnectRealtime,
    toggleOrbMode,
  };
}
