import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Wand2, LayoutTemplate, Palette, Globe } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export function AiWebsiteBuilder() {
  const { toast } = useToast();
  const [prompt, setPrompt] = useState("");
  const [previewData, setPreviewData] = useState<any>(null);

  const generateMutation = useMutation({
    mutationFn: async (p: string) => {
      // Vi simulerer et API kall som bare returnerer JSON preview-en.
      // Egentlig vil dette gå til /api/admin/ai/generate-site
      const res = await apiRequest("POST", "/api/admin/waas/build", { 
        domain: "preview.local", 
        prompt: p,
        hubs: [],
        tier: "starter"
      });
      return res.json();
    },
    onSuccess: (data) => {
      setPreviewData({
        hero: "Velkommen til preview",
        // Her ville vi satt preview data fra responsen
      });
      toast({ title: "Design Generert", description: "Sjekk forhåndsvisningen til høyre." });
    }
  });

  return (
    <div className="p-8 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8">
      <div className="lg:col-span-1 space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">AI Site Builder</h1>
          <p className="text-muted-foreground mt-2">
            Beskriv hva slags nettside du vil ha, så bygger MatrixCore den for deg med innhold, farger og bilder.
          </p>
        </div>

        <Card className="p-4 space-y-4">
          <label className="text-sm font-medium">Prompt</label>
          <textarea 
            rows={6}
            className="w-full p-3 border rounded-md"
            placeholder="f.eks. 'Lag en nettbutikk for eksklusiv hundemat. Bruk varme farger og legg vekt på økologisk.'"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <Button 
            className="w-full gap-2" 
            onClick={() => generateMutation.mutate(prompt)}
            disabled={!prompt || generateMutation.isPending}
          >
            {generateMutation.isPending ? 'Genererer...' : <><Wand2 className="h-4 w-4" /> Bygg Siden</>}
          </Button>
        </Card>

        <div className="grid grid-cols-2 gap-4">
          <div className="border p-4 rounded-md text-center bg-white shadow-sm flex flex-col items-center">
            <Palette className="h-6 w-6 text-slate-400 mb-2" />
            <span className="text-xs font-medium">Farger & Tema</span>
          </div>
          <div className="border p-4 rounded-md text-center bg-white shadow-sm flex flex-col items-center">
            <LayoutTemplate className="h-6 w-6 text-slate-400 mb-2" />
            <span className="text-xs font-medium">Struktur</span>
          </div>
        </div>
      </div>

      <div className="lg:col-span-2 border rounded-xl overflow-hidden bg-slate-50 flex items-center justify-center relative min-h-[600px]">
        {!previewData ? (
          <div className="text-center text-slate-400">
            <Globe className="h-16 w-16 mx-auto mb-4 opacity-20" />
            <p>Forhåndsvisning vises her</p>
          </div>
        ) : (
          <div className="absolute inset-0 bg-white p-8">
            <div className="border-b pb-4 mb-8 flex justify-between items-center">
              <div className="font-bold text-xl">Preview.local</div>
              <div className="space-x-4 text-sm font-medium">
                <span>Hjem</span>
                <span>Produkter</span>
                <span>Om Oss</span>
              </div>
            </div>
            <div className="bg-slate-100 rounded-xl h-64 flex items-center justify-center mb-8">
              <h1 className="text-4xl font-bold text-center">Hero Seksjon Generert</h1>
            </div>
            <div className="grid grid-cols-3 gap-6">
              <div className="h-32 bg-slate-100 rounded-md"></div>
              <div className="h-32 bg-slate-100 rounded-md"></div>
              <div className="h-32 bg-slate-100 rounded-md"></div>
            </div>
            
            <div className="absolute bottom-4 right-4 space-x-2">
              <Button variant="outline">Forkast</Button>
              <Button>Lagre Design</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
