import { useState, useRef, useCallback, useEffect } from "react";
import { apiRequest } from "@/lib/queryClient";

export type VoiceError = {
  type: "mic_denied" | "mic_unavailable" | "transcribe_failed" | "ai_failed" | "tts_failed";
  message: string;
};

export interface StopRecordingResult {
  text: string | null;
  error?: VoiceError;
}

interface UseCoreVoiceReturn {
  isRecording: boolean;
  amplitude: number;
  freqDataRef: React.MutableRefObject<Uint8Array | null>;
  startRecording: () => Promise<{ success: boolean; error?: VoiceError }>;
  stopRecording: () => Promise<StopRecordingResult>;
  speak: (text: string) => Promise<void>;
  isSpeaking: boolean;
  stopSpeaking: () => void;
  lastError: VoiceError | null;
  clearError: () => void;
}

export function useCoreVoice(): UseCoreVoiceReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [amplitude, setAmplitude] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastError, setLastError] = useState<VoiceError | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number>(0);
  const streamRef = useRef<MediaStream | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const startInFlightRef = useRef(false);
  const freqDataRef = useRef<Uint8Array | null>(null);

  const updateAmplitude = useCallback(() => {
    if (!analyserRef.current) return;
    const bins = analyserRef.current.frequencyBinCount;
    if (!freqDataRef.current || freqDataRef.current.length !== bins) {
      freqDataRef.current = new Uint8Array(bins);
    }
    const data = freqDataRef.current;
    analyserRef.current.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      sum += data[i];
    }
    const avg = sum / data.length / 255;
    setAmplitude(avg);
    animFrameRef.current = requestAnimationFrame(updateAmplitude);
  }, []);

  const clearError = useCallback(() => setLastError(null), []);

  const startRecording = useCallback(async (): Promise<{ success: boolean; error?: VoiceError }> => {
    if (startInFlightRef.current || mediaRecorderRef.current?.state === "recording") {
      return { success: false, error: { type: "mic_unavailable", message: "Opptak er allerede aktivt." } };
    }
    startInFlightRef.current = true;
    setLastError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        const error: VoiceError = { type: "mic_unavailable", message: "Mikrofon er ikke tilgjengelig i denne nettleseren." };
        setLastError(error);
        startInFlightRef.current = false;
        return { success: false, error };
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioContextRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mediaRecorderRef.current = recorder;
      recorder.start(100);
      setIsRecording(true);
      animFrameRef.current = requestAnimationFrame(updateAmplitude);
      startInFlightRef.current = false;
      return { success: true };
    } catch (err: unknown) {
      console.error("[CORE Voice] Microphone access denied:", err);
      startInFlightRef.current = false;
      const errName = err instanceof DOMException ? err.name : (err instanceof Error ? err.name : "");
      const isDenied = errName === "NotAllowedError" || errName === "PermissionDeniedError";
      const error: VoiceError = {
        type: isDenied ? "mic_denied" : "mic_unavailable",
        message: isDenied
          ? "Mikrofontilgang ble avslatt. Vennligst gi tilgang i nettleserinnstillingene."
          : "Kunne ikke starte mikrofonen. Sjekk at en mikrofon er tilkoblet.",
      };
      setLastError(error);
      return { success: false, error };
    }
  }, [updateAmplitude]);

  const stopRecording = useCallback(async (): Promise<StopRecordingResult> => {
    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === "inactive") {
        setIsRecording(false);
        setAmplitude(0);
        resolve({ text: null });
        return;
      }

      recorder.onstop = async () => {
        cancelAnimationFrame(animFrameRef.current);
        setIsRecording(false);
        setAmplitude(0);

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        if (audioContextRef.current) {
          audioContextRef.current.close();
          audioContextRef.current = null;
        }

        if (chunksRef.current.length === 0) {
          resolve({ text: null });
          return;
        }

        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const formData = new FormData();
        formData.append("audio", blob, "recording.webm");

        try {
          const resp = await fetch("/api/core/transcribe", {
            method: "POST",
            body: formData,
            credentials: "include",
          });
          if (!resp.ok) throw new Error("Transcription failed");
          const data = await resp.json();
          resolve({ text: data.text || null });
        } catch (err) {
          console.error("[CORE Voice] Transcription error:", err);
          const error: VoiceError = {
            type: "transcribe_failed",
            message: "Kunne ikke transkribere opptaket. Vennligst prov igjen.",
          };
          setLastError(error);
          resolve({ text: null, error });
        }
      };

      recorder.stop();
    });
  }, []);

  const speakWithBrowserTTS = useCallback((text: string) => {
    if (!("speechSynthesis" in window)) {
      setIsSpeaking(false);
      setAmplitude(0);
      return;
    }
    speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "nb-NO";
    utter.rate = 1.0;
    utter.pitch = 1.0;
    utter.onstart = () => setAmplitude(0.3);
    utter.onend = () => { setIsSpeaking(false); setAmplitude(0); };
    utter.onerror = () => { setIsSpeaking(false); setAmplitude(0); };
    speechSynthesis.speak(utter);
  }, []);

  const speak = useCallback(async (text: string) => {
    if (!text) return;
    setIsSpeaking(true);

    try {
      const resp = await fetch("/api/core/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text, voice: "coral" }),
      });

      if (!resp.ok) {
        setLastError({
          type: "tts_failed",
          message: "Talesyntese feilet. Bruker nettleserens tale som reserve.",
        });
        speakWithBrowserTTS(text);
        return;
      }

      const audioBlob = await resp.blob();
      if (audioBlob.size < 100) {
        setLastError({
          type: "tts_failed",
          message: "Talesyntese returnerte tomt svar. Bruker nettleserens tale som reserve.",
        });
        speakWithBrowserTTS(text);
        return;
      }

      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);
      currentAudioRef.current = audio;

      audio.onended = () => {
        setIsSpeaking(false);
        setAmplitude(0);
        URL.revokeObjectURL(audioUrl);
        currentAudioRef.current = null;
      };

      audio.onerror = () => {
        URL.revokeObjectURL(audioUrl);
        currentAudioRef.current = null;
        speakWithBrowserTTS(text);
      };

      try {
        const audioCtx = new AudioContext();
        if (audioCtx.state === "suspended") await audioCtx.resume();
        const source = audioCtx.createMediaElementSource(audio);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        source.connect(audioCtx.destination);

        const trackAmplitude = () => {
          const data = new Uint8Array(analyser.frequencyBinCount);
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          setAmplitude(sum / data.length / 255);
          if (!audio.paused && !audio.ended) requestAnimationFrame(trackAmplitude);
        };

        audio.onplay = () => requestAnimationFrame(trackAmplitude);
        const origOnEnded = audio.onended;
        audio.onended = () => {
          audioCtx.close().catch(() => {});
          if (origOnEnded) origOnEnded.call(audio, new Event("ended"));
        };

        await audio.play();
      } catch (audioCtxErr) {
        audio.onplay = null;
        audio.onended = () => {
          setIsSpeaking(false);
          setAmplitude(0);
          URL.revokeObjectURL(audioUrl);
          currentAudioRef.current = null;
        };
        try {
          await audio.play();
          setAmplitude(0.3);
        } catch {
          URL.revokeObjectURL(audioUrl);
          speakWithBrowserTTS(text);
        }
      }
    } catch (err) {
      console.error("[CORE Voice] TTS error:", err);
      setLastError({
        type: "tts_failed",
        message: "Talesyntese feilet. Bruker nettleserens tale som reserve.",
      });
      speakWithBrowserTTS(text);
    }
  }, [speakWithBrowserTTS]);

  const stopSpeaking = useCallback(() => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if ("speechSynthesis" in window) {
      speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setAmplitude(0);
  }, []);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(animFrameRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (audioContextRef.current) audioContextRef.current.close();
    };
  }, []);

  return { isRecording, amplitude, freqDataRef, startRecording, stopRecording, speak, isSpeaking, stopSpeaking, lastError, clearError };
}
