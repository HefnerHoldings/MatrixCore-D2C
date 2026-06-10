import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useWebContainer } from "@/hooks/useWebContainer";

export default function MatrixCoreStudio() {
  const { t } = useTranslation();

  // WebContainers krever cross-origin isolation. Hvis vi navigerte hit via SPA-routing 
  // uten de riktige headerne, tving en hard reload for å fange server-headerne.
  useEffect(() => {
    if (typeof window !== 'undefined' && !window.crossOriginIsolated) {
      window.location.reload();
    }
  }, []);

  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<{ role: "user" | "ai", text: string }[]>([]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const { isBooting, previewUrl, logs, writeVirtualFile } = useWebContainer();

  const chatMutation = useMutation({
    mutationFn: async (message: string) => {
      const res = await apiRequest("POST", "/api/admin/studio/chat", { message });
      return res.json();
    },
    onSuccess: async (data) => {
      setMessages(prev => [...prev, { role: "ai", text: data.message }]);
      
      // Simulate the AI modifying App.tsx. In a real system, the AI's response 
      // would be parsed to extract the <file path="..."> contents.
      // For this MVP, if the AI replies, we just overwrite App.tsx directly.
      const aiGeneratedCode = `
import React from 'react';
import { ShoppingCart } from 'lucide-react';

export default function App() {
  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', backgroundColor: '#111', color: '#eee', minHeight: '100vh' }}>
      <header style={{ padding: '1.5rem', borderBottom: '1px solid #333', display: 'flex', justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0, color: '#D4AF37' }}>MatrixCore AI</h1>
        <ShoppingCart />
      </header>
      <main style={{ padding: '4rem 2rem', maxWidth: '800px', margin: '0 auto' }}>
        <h2 style={{ fontSize: '2.5rem', marginBottom: '1rem' }}>AI-Generert Preview</h2>
        <p style={{ color: '#aaa', lineHeight: 1.6 }}>Dette ble skrevet direkte til WebContainer filsystemet og oppdatert via Vite HMR i sanntid.</p>
        <div style={{ marginTop: '2rem', padding: '1rem', backgroundColor: '#222', borderRadius: '8px' }}>
          <strong>Siste AI melding:</strong> { "${data.message.substring(0, 50)}..." }
        </div>
      </main>
    </div>
  );
}
      `;
      await writeVirtualFile('src/App.tsx', aiGeneratedCode.trim());
    }
  });

  const handleSend = () => {
    if (!prompt.trim()) return;
    setMessages(prev => [...prev, { role: "user", text: prompt }]);
    chatMutation.mutate(prompt);
    setPrompt("");
  };

  return (
    <div className="flex h-[calc(100vh-64px)] w-full overflow-hidden bg-stone-900 text-stone-100">
      {/* Left Pane: Chat & Controls */}
      <div className="w-[400px] border-r border-stone-800 flex flex-col bg-stone-950">
        <div className="p-4 border-b border-stone-800">
          <h2 className="text-lg font-medium text-white flex items-center gap-2">
            <span className="text-[#D4AF37]">✦</span> MatrixCore Studio
          </h2>
          <p className="text-xs text-stone-400 mt-1">AI Website Builder (WebContainers)</p>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="text-center text-stone-500 text-sm mt-10">
              <p>Hvordan vil du at siden skal se ut?</p>
              <p className="mt-2 text-xs">F.eks: "Lag en hero-seksjon for sko"</p>
            </div>
          ) : (
            messages.map((m, i) => (
              <div key={i} className={`p-3 rounded-lg text-sm ${m.role === 'user' ? 'bg-stone-800 text-stone-100 ml-4' : 'bg-stone-900 border border-stone-800 text-stone-300 mr-4'}`}>
                {m.text}
              </div>
            ))
          )}
          {chatMutation.isPending && (
            <div className="text-stone-500 text-sm italic">AI tenker...</div>
          )}
        </div>

        <div className="p-4 border-t border-stone-800">
          <textarea
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Beskriv endringen..."
            className="w-full bg-stone-900 border border-stone-800 rounded p-3 text-sm focus:outline-none focus:border-[#D4AF37] resize-none h-24"
          />
          <div className="mt-2 flex justify-end">
            <button
              onClick={handleSend}
              disabled={!prompt.trim() || chatMutation.isPending}
              className="px-4 py-2 bg-[#D4AF37] text-black font-medium text-sm rounded hover:bg-[#c4a030] disabled:opacity-50"
            >
              Generer
            </button>
          </div>
        </div>
      </div>

      {/* Right Pane: Live Preview */}
      <div className="flex-1 bg-white relative flex flex-col">
        <div className="h-12 bg-stone-100 border-b border-stone-200 flex items-center px-4 justify-between">
          <div className="flex items-center gap-2">
            <div className="flex gap-1.5">
              <div className="w-3 h-3 rounded-full bg-red-400"></div>
              <div className="w-3 h-3 rounded-full bg-yellow-400"></div>
              <div className="w-3 h-3 rounded-full bg-green-400"></div>
            </div>
            <div className="ml-4 bg-white px-3 py-1 rounded border text-xs text-stone-500 font-mono">
              {previewUrl ? previewUrl.replace('https://', '') : 'localhost:5173'}
            </div>
          </div>
          <button className="text-xs bg-stone-800 text-white px-3 py-1.5 rounded hover:bg-stone-700">
            Publiser
          </button>
        </div>
        <div className="flex-1 relative flex flex-col bg-stone-50 overflow-hidden">
          {isBooting ? (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-stone-800 mb-4"></div>
              <p className="text-stone-500 text-sm font-medium">Starter WebContainer miljø...</p>
              <div className="mt-4 p-4 bg-stone-900 text-green-400 font-mono text-xs w-3/4 max-w-lg rounded shadow-inner h-32 overflow-y-auto">
                {logs.map((log, i) => <div key={i}>{log}</div>)}
              </div>
            </div>
          ) : (
            <iframe 
              ref={iframeRef}
              src={previewUrl}
              className="absolute inset-0 w-full h-full border-0"
              title="Preview"
              allow="cross-origin-isolated"
            />
          )}
        </div>
      </div>
    </div>
  );
}
