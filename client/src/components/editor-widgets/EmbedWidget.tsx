import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { useState } from "react";
import { Play, ExternalLink, X, Video } from "lucide-react";

function getEmbedUrl(url: string): { embedUrl: string; provider: string } | null {
  const youtubeMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  if (youtubeMatch) {
    return {
      embedUrl: `https://www.youtube-nocookie.com/embed/${youtubeMatch[1]}`,
      provider: "youtube",
    };
  }

  const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
  if (vimeoMatch) {
    return {
      embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
      provider: "vimeo",
    };
  }

  if (url.match(/\.(mp4|webm|ogg)(\?.*)?$/i) || url.includes("videos.pexels.com") || url.includes("storage.googleapis.com")) {
    return { embedUrl: url, provider: "video" };
  }

  return null;
}

function EmbedNodeView({ node, updateAttributes, deleteNode, editor }: any) {
  const [inputUrl, setInputUrl] = useState("");
  const [error, setError] = useState("");
  const url = node.attrs.src;
  const provider = node.attrs.provider;
  const poster = node.attrs.poster;
  const isEditable = editor?.isEditable;

  const handleInsert = () => {
    const result = getEmbedUrl(inputUrl);
    if (result) {
      updateAttributes({ src: result.embedUrl, provider: result.provider, originalUrl: inputUrl });
      setError("");
    } else {
      setError("Ugyldig URL. Støtter YouTube, Vimeo og direkte MP4-lenker.");
    }
  };

  if (!url) {
    if (!isEditable) return null;
    return (
      <NodeViewWrapper className="my-6">
        <div className="border-2 border-dashed border-stone-300 rounded-xl p-6 text-center bg-stone-50" data-testid="embed-url-input">
          <Play size={32} className="mx-auto text-stone-400 mb-3" />
          <p className="text-sm text-stone-600 mb-3">Lim inn en YouTube-, Vimeo- eller MP4-videolenke</p>
          <div className="flex gap-2 max-w-md mx-auto">
            <input
              type="url"
              value={inputUrl}
              onChange={(e) => { setInputUrl(e.target.value); setError(""); }}
              placeholder="https://youtube.com/watch?v=... eller https://…/video.mp4"
              className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-lg focus:outline-none focus:border-[#D4AF37]"
              onKeyDown={(e) => { if (e.key === "Enter") handleInsert(); }}
            />
            <button
              onClick={handleInsert}
              className="px-4 py-2 bg-[#D4AF37] text-black text-sm rounded-lg font-medium hover:bg-[#C4A030]"
            >
              Sett inn
            </button>
          </div>
          {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
        </div>
      </NodeViewWrapper>
    );
  }

  const isDirectVideo = provider === "video";

  return (
    <NodeViewWrapper className="my-6">
      <div className="relative group rounded-xl overflow-hidden shadow-lg">
        <div className="aspect-video">
          {isDirectVideo ? (
            <video
              src={url}
              className="w-full h-full object-cover"
              controls
              preload="metadata"
              {...(poster ? { poster } : {})}
              data-testid="video-embed-element"
            />
          ) : (
            <iframe
              src={url}
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              title={`${provider} video`}
            />
          )}
        </div>
        {isEditable && (
          <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
            {node.attrs.originalUrl && !isDirectVideo && (
              <a
                href={node.attrs.originalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 bg-black/60 text-white rounded-lg hover:bg-black/80"
              >
                <ExternalLink size={14} />
              </a>
            )}
            <button
              onClick={deleteNode}
              className="p-1.5 bg-black/60 text-white rounded-lg hover:bg-red-600"
            >
              <X size={14} />
            </button>
          </div>
        )}
        {isDirectVideo && isEditable && (
          <div className="absolute bottom-2 left-2 opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="flex items-center gap-1 px-2 py-0.5 text-[10px] bg-black/60 text-white rounded">
              <Video size={10} />
              MP4-video
            </span>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const EmbedExtension = Node.create({
  name: "embedWidget",
  group: "block",
  atom: false,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null },
      provider: { default: null },
      originalUrl: { default: null },
      poster: { default: null },
    };
  },

  parseHTML() {
    return [
      { tag: 'div[data-widget="embed"]' },
      {
        tag: "iframe",
        getAttrs(dom) {
          const src = (dom as HTMLElement).getAttribute("src") || "";
          if (src.includes("youtube") || src.includes("vimeo")) {
            return { src, provider: src.includes("youtube") ? "youtube" : "vimeo" };
          }
          return false;
        },
      },
      {
        tag: "video[data-widget-type='pexels']",
        getAttrs(dom) {
          const src = (dom as HTMLElement).getAttribute("src") || "";
          return { src, provider: "video" };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    if (!HTMLAttributes.src) {
      return ["div", mergeAttributes({ "data-widget": "embed" }), 0];
    }
    if (HTMLAttributes.provider === "video") {
      const videoAttrs: Record<string, any> = {
        src: HTMLAttributes.src,
        class: "w-full h-full object-cover",
        controls: "true",
        preload: "metadata",
        "data-widget-type": "pexels",
      };
      if (HTMLAttributes.poster) videoAttrs.poster = HTMLAttributes.poster;
      return [
        "div",
        mergeAttributes({ "data-widget": "embed", class: "embed-wrapper video-wrapper" }),
        [
          "div",
          { class: "aspect-video rounded-xl overflow-hidden shadow-lg my-6" },
          ["video", videoAttrs],
        ],
      ];
    }
    return [
      "div",
      mergeAttributes({ "data-widget": "embed", class: "embed-wrapper" }),
      [
        "div",
        { class: "aspect-video rounded-xl overflow-hidden shadow-lg my-6" },
        [
          "iframe",
          {
            src: HTMLAttributes.src,
            class: "w-full h-full",
            allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture",
            allowfullscreen: "true",
            frameborder: "0",
          },
        ],
      ],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EmbedNodeView);
  },
});

export function renderEmbedHTML(attrs: any): string {
  if (!attrs.src) return "";
  if (attrs.provider === "video") {
    const posterAttr = attrs.poster ? ` poster="${attrs.poster}"` : "";
    return `<div data-widget="embed" class="embed-wrapper video-wrapper"><div class="aspect-video rounded-xl overflow-hidden shadow-lg my-6"><video src="${attrs.src}"${posterAttr} class="w-full h-full object-cover" controls preload="metadata" data-widget-type="pexels"></video></div></div>`;
  }
  return `<div data-widget="embed" class="embed-wrapper"><div class="aspect-video rounded-xl overflow-hidden shadow-lg my-6"><iframe src="${attrs.src}" class="w-full h-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen frameborder="0"></iframe></div></div>`;
}
