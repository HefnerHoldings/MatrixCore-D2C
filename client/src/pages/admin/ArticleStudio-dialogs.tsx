import { RefObject } from "react";
import { Play, Clock, Keyboard, Sparkles, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PexelsPanel } from "@/components/admin/PexelsPanel";
import type { RichTextEditorHandle } from "@/components/RichTextEditor";

interface ImageModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  featuredImageUrl: string;
  featuredImageAlt: string;
  setFeaturedImageUrl: (v: string) => void;
  setFeaturedImageAlt: (v: string) => void;
  imageModalTab: "library" | "pexels";
  setImageModalTab: (v: "library" | "pexels") => void;
  mediaAssets: Array<{ id: string; url: string; altText?: string | null }>;
}

export function ImageModal({
  open, onOpenChange, featuredImageUrl, featuredImageAlt,
  setFeaturedImageUrl, setFeaturedImageAlt,
  imageModalTab, setImageModalTab, mediaAssets,
}: ImageModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Velg hovedbilde</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {featuredImageUrl && (
            <div className="space-y-2">
              <Label>Alt-tekst for bildet</Label>
              <Input
                value={featuredImageAlt}
                onChange={(e) => setFeaturedImageAlt(e.target.value)}
                placeholder="Beskriv bildet for skjermlesere..."
                data-testid="input-image-alt"
              />
            </div>
          )}

          <div className="flex gap-1 border-b border-stone-200 mb-2">
            <button
              className={`px-4 py-2 text-sm font-medium transition-colors ${
                imageModalTab === "library"
                  ? "text-[#D4AF37] border-b-2 border-[#D4AF37]"
                  : "text-stone-500 hover:text-stone-700"
              }`}
              onClick={() => setImageModalTab("library")}
              data-testid="tab-image-library"
            >
              Mediebibliotek
            </button>
            <button
              className={`px-4 py-2 text-sm font-medium transition-colors ${
                imageModalTab === "pexels"
                  ? "text-[#D4AF37] border-b-2 border-[#D4AF37]"
                  : "text-stone-500 hover:text-stone-700"
              }`}
              onClick={() => setImageModalTab("pexels")}
              data-testid="tab-image-pexels"
            >
              Pexels-arkiv
            </button>
          </div>

          {imageModalTab === "library" ? (
            <div className="grid grid-cols-4 gap-3 max-h-96 overflow-y-auto">
              {mediaAssets.map((asset) => (
                <button
                  key={asset.id}
                  className={`aspect-square rounded border-2 overflow-hidden transition-colors ${
                    featuredImageUrl === asset.url ? "border-[#D4AF37]" : "border-stone-200 hover:border-stone-400"
                  }`}
                  onClick={() => {
                    setFeaturedImageUrl(asset.url);
                    setFeaturedImageAlt(asset.altText || "");
                  }}
                  data-testid={`button-modal-media-${asset.id}`}
                >
                  <img src={asset.url} alt={asset.altText || ""} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          ) : (
            <PexelsPanel
              mode="photo"
              onSelectImage={(url, alt) => {
                setFeaturedImageUrl(url);
                setFeaturedImageAlt(alt);
              }}
            />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Avbryt</Button>
          <Button onClick={() => onOpenChange(false)} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black">Velg</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface VideoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editorRef: RefObject<RichTextEditorHandle | null>;
}

export function VideoModal({ open, onOpenChange, editorRef }: VideoModalProps) {
  const handleInsertVideo = (url: string) => {
    if (!url) return;
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
    let src = url, provider = "video";
    if (ytMatch) { src = `https://www.youtube-nocookie.com/embed/${ytMatch[1]}`; provider = "youtube"; }
    else if (vimeoMatch) { src = `https://player.vimeo.com/video/${vimeoMatch[1]}`; provider = "vimeo"; }
    editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "embedWidget", attrs: { src, provider, originalUrl: url } }).run();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Play size={18} />
            Sett inn video
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <Label className="text-xs font-medium text-stone-600 mb-2 block">Lim inn URL (YouTube, Vimeo eller direkte MP4)</Label>
            <div className="flex gap-2">
              <Input
                type="url"
                placeholder="https://youtube.com/watch?v=... eller https://…/video.mp4"
                id="video-url-input"
                className="flex-1"
                data-testid="input-video-url"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const input = document.getElementById("video-url-input") as HTMLInputElement;
                    handleInsertVideo(input?.value?.trim());
                  }
                }}
              />
              <Button
                variant="default"
                className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                data-testid="button-insert-video-url"
                onClick={() => {
                  const input = document.getElementById("video-url-input") as HTMLInputElement;
                  handleInsertVideo(input?.value?.trim());
                }}
              >
                Sett inn
              </Button>
            </div>
          </div>
          <div className="border-t border-stone-200 pt-4">
            <Label className="text-xs font-medium text-stone-600 mb-2 block">Eller velg fra Pexels</Label>
            <PexelsPanel
              mode="video"
              onSelectVideo={(url, posterUrl) => {
                editorRef.current?.getEditor()?.chain().focus().insertContent({
                  type: "embedWidget",
                  attrs: { src: url, provider: "video", originalUrl: url, poster: posterUrl || null },
                }).run();
                onOpenChange(false);
              }}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Avbryt</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ScheduleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scheduledAt: string;
  setScheduledAt: (v: string) => void;
  unpublishAt: string;
  setUnpublishAt: (v: string) => void;
  handleSchedule: () => void;
}

export function ScheduleDialog({
  open, onOpenChange, scheduledAt, setScheduledAt,
  unpublishAt, setUnpublishAt, handleSchedule,
}: ScheduleDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Planlegg publisering</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div>
            <Label>Dato og tid for publisering</Label>
            <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} min={new Date().toISOString().slice(0, 16)} data-testid="input-scheduled-at" />
          </div>
          <div>
            <Label>Automatisk avpublisering (valgfritt)</Label>
            <Input type="datetime-local" value={unpublishAt} onChange={(e) => setUnpublishAt(e.target.value)} min={scheduledAt || new Date().toISOString().slice(0, 16)} data-testid="input-unpublish-at" />
            <p className="text-xs text-stone-500 mt-1">Artikkelen arkiveres automatisk på dette tidspunktet</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Avbryt</Button>
          <Button onClick={handleSchedule} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black">
            <Clock size={16} className="mr-2" />
            Planlegg
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function KeyboardHelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard size={18} />
            Tastatursnarveier
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {[
            { group: "Redigering", shortcuts: [
              { keys: "Ctrl + B", label: "Fet skrift" },
              { keys: "Ctrl + I", label: "Kursiv" },
              { keys: "Ctrl + U", label: "Understreking" },
              { keys: "Ctrl + K", label: "Sett inn lenke" },
              { keys: "Ctrl + Z", label: "Angre" },
              { keys: "Ctrl + Y", label: "Gjør om" },
            ]},
            { group: "Overskrifter", shortcuts: [
              { keys: "Ctrl + Shift + 1", label: "Overskrift 1" },
              { keys: "Ctrl + Shift + 2", label: "Overskrift 2" },
              { keys: "Ctrl + Shift + 3", label: "Overskrift 3" },
            ]},
            { group: "Blokker", shortcuts: [
              { keys: "/", label: "Åpne slash-meny" },
              { keys: "Ctrl + Shift + 8", label: "Punktliste" },
              { keys: "Ctrl + Shift + 9", label: "Nummerert liste" },
              { keys: "Ctrl + Shift + B", label: "Sitat" },
            ]},
            { group: "Studio", shortcuts: [
              { keys: "Ctrl + S", label: "Lagre utkast" },
              { keys: "Ctrl + Enter", label: "Publiser" },
              { keys: "Ctrl + Shift + F", label: "Fokus-modus" },
              { keys: "Esc", label: "Avslutt fokus-modus" },
            ]},
          ].map((group) => (
            <div key={group.group}>
              <h4 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">{group.group}</h4>
              <div className="space-y-1">
                {group.shortcuts.map((s) => (
                  <div key={s.keys} className="flex items-center justify-between py-1">
                    <span className="text-sm text-stone-700">{s.label}</span>
                    <div className="flex gap-1">
                      {s.keys.split(" + ").map((k, i) => (
                        <kbd key={i} className="px-1.5 py-0.5 text-[10px] font-mono bg-stone-100 border border-stone-200 rounded text-stone-600">{k}</kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDialog({
  open, onOpenChange, handleDelete,
}: { open: boolean; onOpenChange: (open: boolean) => void; handleDelete: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Slette artikkel?</AlertDialogTitle>
          <AlertDialogDescription>
            Er du sikker på at du vil slette denne artikkelen? Denne handlingen kan ikke angres.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Avbryt</AlertDialogCancel>
          <AlertDialogAction onClick={handleDelete} className="bg-stone-600 hover:bg-stone-700">
            Slett
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
