import { useState, useCallback } from "react";
import { Search, Download, Camera, Film, Loader2, ImageOff, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { useTranslation } from "react-i18next";
interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer: string;
  alt: string;
  src: {
    original: string;
    large2x: string;
    large: string;
    medium: string;
    small: string;
    tiny: string;
  };
}

interface PexelsVideoFile {
  id: number;
  quality: string;
  width: number;
  height: number;
  link: string;
  fileType: string;
}

interface PexelsVideo {
  id: number;
  width: number;
  height: number;
  url: string;
  duration: number;
  user: string;
  image: string;
  videoFiles: PexelsVideoFile[];
}

interface PexelsPanelProps {
  onSelectImage?: (url: string, alt: string) => void;
  onSelectVideo?: (url: string, posterUrl?: string) => void;
  mode?: "photo" | "video" | "both";
}

export function PexelsPanel({ onSelectImage, onSelectVideo, mode = "both" }: PexelsPanelProps) {
  const [activeTab, setActiveTab] = useState<"photo" | "video">(mode === "video" ? "video" : "photo");
  const [query, setQuery] = useState("");
  const [orientation, setOrientation] = useState<string>("landscape");

  const [photos, setPhotos] = useState<PexelsPhoto[]>([]);
  const [videos, setVideos] = useState<PexelsVideo[]>([]);
  const [photoPage, setPhotoPage] = useState(1);
  const [videoPage, setVideoPage] = useState(1);
  const [hasMorePhotos, setHasMorePhotos] = useState(false);
  const [hasMoreVideos, setHasMoreVideos] = useState(false);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [totalVideos, setTotalVideos] = useState(0);

  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const searchPhotos = useCallback(async (searchQuery: string, page: number, append: boolean) => {
    const params = new URLSearchParams({
      query: searchQuery,
      page: String(page),
      per_page: "15",
      orientation,
    });
    const res = await fetch(`/api/admin/pexels/photos?${params}`, { credentials: "include" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({ error: "Ukjent feil" }));
      throw new Error(data.error ||  t("pexelsPanel:feilResstatus", { resstatus: res.status }));
    }
    const data = await res.json();
    setPhotos(prev => append ? [...prev, ...data.photos] : data.photos);
    setHasMorePhotos(data.hasMore);
    setTotalPhotos(data.totalResults);
    setPhotoPage(page);
  }, [orientation]);

  const searchVideos = useCallback(async (searchQuery: string, page: number, append: boolean) => {
    const params = new URLSearchParams({
      query: searchQuery,
      page: String(page),
      per_page: "15",
    });
    const res = await fetch(`/api/admin/pexels/videos?${params}`, { credentials: "include" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({ error: "Ukjent feil" }));
      throw new Error(data.error ||  t("pexelsPanel:feilResstatus", { resstatus: res.status }));
    }
    const data = await res.json();
    setVideos(prev => append ? [...prev, ...data.videos] : data.videos);
    setHasMoreVideos(data.hasMore);
    setTotalVideos(data.totalResults);
    setVideoPage(page);
  }, []);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setError(null);
    setIsSearching(true);
    setHasSearched(true);
    try {
      if (activeTab === "photo") {
        await searchPhotos(query, 1, false);
      } else {
        await searchVideos(query, 1, false);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSearching(false);
    }
  };

  const handleLoadMore = async () => {
    setIsLoadingMore(true);
    try {
      if (activeTab === "photo") {
        await searchPhotos(query, photoPage + 1, true);
      } else {
        await searchVideos(query, videoPage + 1, true);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleSelectPhoto = async (photo: PexelsPhoto) => {
    if (!onSelectImage) return;
    setDownloadingId(photo.id);
    try {
      const ext = "jpg";
      const filename = `pexels-${photo.id}-${Date.now()}.${ext}`;
      const res = await fetch("/api/admin/pexels/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          url: photo.src.large2x || photo.src.large,
          filename,
          type: "photo",
          alt: photo.alt || `Foto av ${photo.photographer}`,
          photographer: photo.photographer,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Kunne ikke laste ned bildet");
      }
      const data = await res.json();
      onSelectImage(data.publicUrl, photo.alt || `Foto av ${photo.photographer}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleSelectVideo = async (video: PexelsVideo) => {
    if (!onSelectVideo) return;
    setDownloadingId(video.id);
    try {
      const bestFile = video.videoFiles.find(f => f.quality === "hd") || video.videoFiles[0];
      if (!bestFile) throw new Error("Ingen videofil tilgjengelig");
      const filename = `pexels-video-${video.id}-${Date.now()}.mp4`;
      const res = await fetch("/api/admin/pexels/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ url: bestFile.link, filename, type: "video", photographer: video.user }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Kunne ikke laste ned videoen");
      }
      const data = await res.json();
      onSelectVideo(data.publicUrl, video.image || undefined);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleTabSwitch = (tab: "photo" | "video") => {
    setActiveTab(tab);
    if (query.trim() && hasSearched) {
      setError(null);
      setIsSearching(true);
      (tab === "photo" ? searchPhotos(query, 1, false) : searchVideos(query, 1, false))
        .catch((err: any) => setError(err.message))
        .finally(() => setIsSearching(false));
    }
  };

  const showPhotoTab = mode === "photo" || mode === "both";
  const showVideoTab = mode === "video" || mode === "both";

  return (
    <div className="space-y-4" data-testid="pexels-panel">
      {(showPhotoTab && showVideoTab) && (
        <div className="flex gap-1 border-b border-stone-200">
          <button
            className={`px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === "photo"
                ? "text-[#D4AF37] border-b-2 border-[#D4AF37]"
                : "text-stone-500 hover:text-stone-700"
            }`}
            onClick={() => handleTabSwitch("photo")}
            data-testid="tab-pexels-photos"
          >
            <Camera size={14} className="inline mr-1.5" />
            Bilder
          </button>
          <button
            className={`px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === "video"
                ? "text-[#D4AF37] border-b-2 border-[#D4AF37]"
                : "text-stone-500 hover:text-stone-700"
            }`}
            onClick={() => handleTabSwitch("video")}
            data-testid="tab-pexels-videos"
          >
            <Film size={14} className="inline mr-1.5" />
            Videoer
          </button>
        </div>
      )}

      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={activeTab === "photo" ? t("pexelsPanel:soekEtterBilder") : t("pexelsPanel:soekEtterVideoer")}
            className="pl-9 text-sm"
            data-testid="input-pexels-search"
          />
        </div>
        {activeTab === "photo" && (
          <select
            value={orientation}
            onChange={(e) => setOrientation(e.target.value)}
            className="text-xs border border-stone-200 px-2 py-1 bg-white text-stone-700"
            data-testid="select-pexels-orientation"
          >
            <option value="landscape">Liggende</option>
            <option value="portrait">{t("pexelsPanel:staaende")}</option>
            <option value="square">Kvadratisk</option>
          </select>
        )}
        <Button
          type="submit"
          size="sm"
          disabled={isSearching || !query.trim()}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-white text-xs"
          data-testid="button-pexels-search"
        >
          {isSearching ? <Loader2 size={14} className="animate-spin" /> : t("pexelsPanel:soek")}
        </Button>
      </form>

      {error && (
        <div className="text-sm text-stone-500 bg-stone-50 border border-stone-200 px-3 py-2" data-testid="pexels-error">
          {error}
        </div>
      )}

      {activeTab === "photo" && (
        <div>
          {isSearching ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={24} className="animate-spin text-stone-400" />
              <span className="ml-2 text-sm text-stone-500">{t("pexelsPanel:soekerEtterBilder")}</span>
            </div>
          ) : photos.length > 0 ? (
            <>
              <p className="text-xs text-stone-500 mb-2">{totalPhotos.toLocaleString("nb-NO")} resultater</p>
              <div className="grid grid-cols-3 gap-2 max-h-[400px] overflow-y-auto pr-1">
                {photos.map((photo) => (
                  <div key={photo.id} className="group relative border border-stone-200 overflow-hidden" data-testid={`pexels-photo-${photo.id}`}>
                    <img
                      src={photo.src.medium}
                      alt={photo.alt}
                      className="w-full aspect-[4/3] object-cover"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5">
                      <Button
                        size="sm"
                        className="bg-[#D4AF37] hover:bg-[#C4A030] text-white text-xs"
                        disabled={downloadingId === photo.id}
                        onClick={() => handleSelectPhoto(photo)}
                        data-testid={`button-use-photo-${photo.id}`}
                      >
                        {downloadingId === photo.id ? (
                          <Loader2 size={12} className="animate-spin mr-1" />
                        ) : (
                          <Download size={12} className="mr-1" />
                        )}
                        Bruk bilde
                      </Button>
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5">
                      <p className="text-[10px] text-white/90 truncate flex items-center gap-1">
                        <User size={10} />
                        {photo.photographer}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              {hasMorePhotos && (
                <div className="text-center mt-3">
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs border-stone-300"
                    disabled={isLoadingMore}
                    onClick={handleLoadMore}
                    data-testid="button-load-more-photos"
                  >
                    {isLoadingMore ? <Loader2 size={12} className="animate-spin mr-1" /> : null}
                    Last inn flere
                  </Button>
                </div>
              )}
            </>
          ) : hasSearched ? (
            <div className="flex flex-col items-center py-12 text-stone-400">
              <ImageOff size={32} className="mb-2" />
              <p className="text-sm">Ingen bilder funnet for «{query}»</p>
            </div>
          ) : (
            <div className="flex flex-col items-center py-12 text-stone-400">
              <Camera size={32} className="mb-2" />
              <p className="text-sm">{t("pexelsPanel:soekEtterGratisBilderFra")}</p>
            </div>
          )}
        </div>
      )}

      {activeTab === "video" && (
        <div>
          {isSearching ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={24} className="animate-spin text-stone-400" />
              <span className="ml-2 text-sm text-stone-500">{t("pexelsPanel:soekerEtterVideoer")}</span>
            </div>
          ) : videos.length > 0 ? (
            <>
              <p className="text-xs text-stone-500 mb-2">{totalVideos.toLocaleString("nb-NO")} resultater</p>
              <div className="grid grid-cols-2 gap-2 max-h-[400px] overflow-y-auto pr-1">
                {videos.map((video) => (
                  <div key={video.id} className="group relative border border-stone-200 overflow-hidden" data-testid={`pexels-video-${video.id}`}>
                    <img
                      src={video.image}
                      alt={`Video av ${video.user}`}
                      className="w-full aspect-video object-cover"
                      loading="lazy"
                    />
                    <div className="absolute top-2 right-2 bg-black/70 text-white text-[10px] px-1.5 py-0.5">
                      {video.duration}s
                    </div>
                    <div className="absolute top-2 left-2 bg-black/70 text-white text-[10px] px-1.5 py-0.5">
                      {video.videoFiles[0]?.quality?.toUpperCase() || "SD"}
                    </div>
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5">
                      <Button
                        size="sm"
                        className="bg-[#D4AF37] hover:bg-[#C4A030] text-white text-xs"
                        disabled={downloadingId === video.id}
                        onClick={() => handleSelectVideo(video)}
                        data-testid={`button-use-video-${video.id}`}
                      >
                        {downloadingId === video.id ? (
                          <Loader2 size={12} className="animate-spin mr-1" />
                        ) : (
                          <Download size={12} className="mr-1" />
                        )}
                        Bruk video
                      </Button>
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5">
                      <p className="text-[10px] text-white/90 truncate flex items-center gap-1">
                        <User size={10} />
                        {video.user}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              {hasMoreVideos && (
                <div className="text-center mt-3">
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs border-stone-300"
                    disabled={isLoadingMore}
                    onClick={handleLoadMore}
                    data-testid="button-load-more-videos"
                  >
                    {isLoadingMore ? <Loader2 size={12} className="animate-spin mr-1" /> : null}
                    Last inn flere
                  </Button>
                </div>
              )}
            </>
          ) : hasSearched ? (
            <div className="flex flex-col items-center py-12 text-stone-400">
              <ImageOff size={32} className="mb-2" />
              <p className="text-sm">Ingen videoer funnet for «{query}»</p>
            </div>
          ) : (
            <div className="flex flex-col items-center py-12 text-stone-400">
              <Film size={32} className="mb-2" />
              <p className="text-sm">{t("pexelsPanel:soekEtterGratisVideoerFra")}</p>
            </div>
          )}
        </div>
      )}

      <p className="text-[10px] text-stone-400 text-center">
        Bilder og videoer fra <a href="https://www.pexels.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-stone-600">Pexels</a> — gratis å bruke
      </p>
    </div>
  );
}
