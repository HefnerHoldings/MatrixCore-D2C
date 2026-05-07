import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  BookOpen, Palette, Type, Eye, MessageSquare, Target,
  Sparkles, Shield, Monitor, Users, Crown, Loader2,
  RefreshCw, Download, ChevronDown, ChevronRight, Check,
  AlertTriangle, Zap, Globe, Volume2, Layers, Hash,
} from "lucide-react";
import { toast } from "@/hooks/use-toast";

interface BrandbookData {
  brandbook: { id: string; name: string; version: number; productId: string | null; createdAt: string; updatedAt: string };
  sections: Record<string, { id: string; category: string; value: any; priority: number; platformException: string | null }>;
  totalRules: number;
}

interface ScrapedResult {
  pagesScraped: number;
  pages: Array<{ url: string; title: string; metaDescription: string }>;
  extractedData: {
    colors: string[];
    fonts: string[];
    headings: string[];
    ctaTexts: string[];
    bodyTextSamples: string[];
    linkTexts: string[];
    imageAlts: string[];
  };
  themeConfig: any;
}

const SECTION_CONFIG = [
  { key: "identity", label: "Merkevare-DNA", icon: Crown, desc: "Misjon, verdier, posisjonering, arketyp" },
  { key: "distinctive_assets", label: "Distinctive Brand Assets", icon: Sparkles, desc: t("brandbookPage:logoFargerLyderMoenstreMed") },
  { key: "color_system", label: "Fargesystem", icon: Palette, desc: "Merkevarefarger + konverteringsfarger med WCAG" },
  { key: "typography", label: "Typografi", icon: Type, desc: t("brandbookPage:overskriftBroedtekstCtaMedHierarki") },
  { key: "visual_style", label: "Visuell stil", icon: Eye, desc: "Foto, illustrasjon, ikon-retningslinjer" },
  { key: "brand_voice", label: "Merkevare-stemme", icon: MessageSquare, desc: "Tonekort per kanal, ordbruk, grammatikk" },
  { key: "content_framework", label: "Innholdsrammeverk", icon: Layers, desc: t("brandbookPage:verdiforslagNoekkelbudskapSlagord") },
  { key: "creative_matrix", label: "Kreativ-matrise", icon: Zap, desc: "Hook × Vinkel × Format × Persona" },
  { key: "fatigue_prevention", label: "Fatigue-forebygging", icon: Shield, desc: "Refresh-kadence, frekvensgrenser" },
  { key: "platform_guidelines", label: "Plattformretningslinjer", icon: Monitor, desc: "Per kanal med safe zones og format" },
  { key: "audience_definitions", label: t("brandbookPage:maalgrupperIcp"), icon: Users, desc: t("brandbookPage:demografiPsykografiKjoepstriggere") },
];

function ColorSwatch({ hex, name, usage }: { hex: string; name: string; usage?: string }) {
  return (
    <div className="flex items-center gap-3 p-2 border border-stone-200 bg-white" data-testid={`color-swatch-${hex}`}>
      <div className="w-10 h-10 border border-stone-300 flex-shrink-0" style={{ backgroundColor: hex }} />
      <div className="min-w-0">
        <div className="text-xs font-mono font-medium text-stone-800">{hex}</div>
        <div className="text-[10px] text-stone-500">{name}</div>
        {usage && <div className="text-[10px] text-stone-400">{usage}</div>}
      </div>
    </div>
  );
}

function ScoreBar({ label, score, max = 5 }: { label: string; score: number; max?: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-stone-500 w-20 flex-shrink-0">{label}</span>
      <div className="flex-1 h-1.5 bg-stone-100">
        <div className="h-full bg-[#D4AF37]" style={{ width: `${(score / max) * 100}%` }} />
      </div>
      <span className="text-[10px] font-mono text-stone-600 w-6 text-right">{score}/{max}</span>
    </div>
  );
}

function ToneSpectrum({ label, value, leftLabel, rightLabel }: { label: string; value: number; leftLabel: string; rightLabel: string }) {
  return (
    <div className="space-y-0.5">
      <div className="text-[10px] text-stone-500">{label}</div>
      <div className="flex items-center gap-2">
        <span className="text-[9px] text-stone-400 w-16 text-right">{leftLabel}</span>
        <div className="flex-1 h-2 bg-stone-100 relative">
          <div className="absolute top-0 h-full bg-[#D4AF37]/30" style={{ width: `${(value / 10) * 100}%` }} />
          <div className="absolute top-0 w-2 h-2 bg-[#D4AF37]" style={{ left: `calc(${(value / 10) * 100}% - 4px)` }} />
        </div>
        <span className="text-[9px] text-stone-400 w-16">{rightLabel}</span>
      </div>
    </div>
  );
}

function IdentitySection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-identity">
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Misjon</div>
          <p className="text-sm text-stone-800">{data.mission}</p>
        </div>
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Visjon</div>
          <p className="text-sm text-stone-800">{data.vision}</p>
        </div>
      </div>
      <div className="bg-white border border-stone-200 p-4">
        <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Posisjonering</div>
        <p className="text-sm text-stone-800 font-medium">{data.positioning}</p>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Arketyp</div>
          <p className="text-sm text-stone-800">{data.archetype}</p>
        </div>
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Tagline</div>
          <p className="text-sm text-stone-800 italic">{data.tagline}</p>
        </div>
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Elevator Pitch</div>
          <p className="text-xs text-stone-700">{data.elevator_pitch}</p>
        </div>
      </div>
      {data.values && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Verdier</div>
          <div className="flex flex-wrap gap-2">
            {data.values.map((v: string, i: number) => (
              <span key={i} className="px-2 py-1 text-xs bg-[#D4AF37]/10 text-stone-700 border border-[#D4AF37]/20">{v}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function DistinctiveAssetsSection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-distinctive-assets">
      <div className="bg-white border border-stone-200 p-4">
        <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Logo</div>
        <p className="text-sm text-stone-800">{data.logo_description}</p>
      </div>
      {data.primary_assets && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-3">Asset Grid (Romaniuk)</div>
          <div className="space-y-2">
            {data.primary_assets.map((asset: any, i: number) => (
              <div key={i} className="flex items-center gap-3 p-2 border border-stone-100">
                <span className="text-xs text-stone-700 flex-1">{asset.asset}</span>
                <div className="flex gap-4">
                  <ScoreBar label={t("brandbookPage:beroemmelse")} score={asset.fame_score} />
                  <ScoreBar label="Unikhet" score={asset.uniqueness_score} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.sonic_assets && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Lyd-assets</div>
          <p className="text-xs text-stone-700">{data.sonic_assets}</p>
        </div>
      )}
      {data.patterns_textures && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">{t("brandbookPage:moenstreTeksturer")}</div>
          <p className="text-xs text-stone-700">{data.patterns_textures}</p>
        </div>
      )}
    </div>
  );
}

function ColorSystemSection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-colors">
      {data.brand_colors && (
        <div>
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Merkevarefarger</div>
          <div className="grid grid-cols-4 gap-2">
            {data.brand_colors.map((c: any, i: number) => (
              <ColorSwatch key={i} hex={c.hex} name={c.name} usage={c.usage} />
            ))}
          </div>
        </div>
      )}
      {data.conversion_colors && (
        <div>
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Konverteringsfarger (CTA)</div>
          <div className="grid grid-cols-3 gap-2">
            {data.conversion_colors.map((c: any, i: number) => (
              <div key={i} className="flex items-center gap-3 p-2 border border-stone-200 bg-white">
                <div className="w-10 h-10 border border-stone-300 flex-shrink-0" style={{ backgroundColor: c.hex }} />
                <div>
                  <div className="text-xs font-mono font-medium text-stone-800">{c.hex}</div>
                  <div className="text-[10px] text-stone-500">{c.name}</div>
                  {c.contrast_ratio && <div className="text-[10px] text-stone-400">Kontrast: {c.contrast_ratio} ({c.wcag_level})</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.forbidden_colors && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Forbudte farger</div>
          <div className="flex flex-wrap gap-1">
            {data.forbidden_colors.map((c: string, i: number) => (
              <span key={i} className="px-2 py-0.5 text-[10px] bg-red-50 text-red-600 border border-red-200">{c}</span>
            ))}
          </div>
        </div>
      )}
      {data.gradient_rules && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Gradient-regler</div>
          <p className="text-xs text-stone-700">{data.gradient_rules}</p>
        </div>
      )}
    </div>
  );
}

function TypographySection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-typography">
      <div className="grid grid-cols-3 gap-4">
        {data.heading_font && (
          <div className="bg-white border border-stone-200 p-4">
            <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Overskrift</div>
            <p className="text-lg font-serif text-stone-800">{data.heading_font.family}</p>
            <p className="text-[10px] text-stone-500 mt-1">Vekter: {data.heading_font.weights?.join(", ")}</p>
            <p className="text-[10px] text-stone-400">{data.heading_font.usage}</p>
          </div>
        )}
        {data.body_font && (
          <div className="bg-white border border-stone-200 p-4">
            <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">{t("brandbookPage:broedtekst")}</div>
            <p className="text-lg text-stone-800">{data.body_font.family}</p>
            <p className="text-[10px] text-stone-500 mt-1">Vekter: {data.body_font.weights?.join(", ")}</p>
            <p className="text-[10px] text-stone-400">{data.body_font.usage}</p>
          </div>
        )}
        {data.cta_font && (
          <div className="bg-white border border-stone-200 p-4">
            <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">CTA</div>
            <p className="text-lg font-semibold text-stone-800">{data.cta_font.family}</p>
            <p className="text-[10px] text-stone-500 mt-1">Vekt: {data.cta_font.weight}</p>
            <p className="text-[10px] text-stone-400">{data.cta_font.size_rules}</p>
          </div>
        )}
      </div>
      {data.hierarchy && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Typografisk hierarki</div>
          <div className="space-y-1">
            {data.hierarchy.map((h: any, i: number) => (
              <div key={i} className="flex items-center gap-3 py-1 border-b border-stone-50 last:border-0">
                <span className="text-xs font-mono font-medium text-[#D4AF37] w-8">{h.level}</span>
                <span className="text-xs text-stone-700 flex-1">{h.font}</span>
                <span className="text-[10px] text-stone-500">{h.size}</span>
                <span className="text-[10px] text-stone-400">{h.weight}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function VisualStyleSection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-visual">
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Foto-retningslinjer</div>
          <p className="text-xs text-stone-700">{data.photo_guidelines}</p>
        </div>
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Illustrasjonsstil</div>
          <p className="text-xs text-stone-700">{data.illustration_style}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Ikonstil</div>
          <p className="text-xs text-stone-700">{data.icon_style}</p>
        </div>
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Modell-direktiv</div>
          <p className="text-xs text-stone-700">{data.model_directive}</p>
        </div>
      </div>
      <div className="bg-white border border-stone-200 p-4">
        <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Belysning</div>
        <p className="text-xs text-stone-700">{data.lighting}</p>
      </div>
      {data.mood_keywords && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Stemning</div>
          <div className="flex flex-wrap gap-1">
            {data.mood_keywords.map((k: string, i: number) => (
              <span key={i} className="px-2 py-0.5 text-[10px] bg-[#D4AF37]/10 text-stone-700 border border-[#D4AF37]/20">{k}</span>
            ))}
          </div>
        </div>
      )}
      {data.composition_rules && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Komposisjonsregler</div>
          <ul className="space-y-1">
            {data.composition_rules.map((r: string, i: number) => (
              <li key={i} className="text-xs text-stone-700 flex items-start gap-1.5">
                <Check size={10} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function BrandVoiceSection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-voice">
      {data.personality_traits && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Personlighets-trekk</div>
          <div className="flex flex-wrap gap-2">
            {data.personality_traits.map((t: string, i: number) => (
              <span key={i} className="px-3 py-1 text-xs bg-stone-50 text-stone-700 border border-stone-200">{t}</span>
            ))}
          </div>
        </div>
      )}
      {data.tone_spectrum && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-3">Tone-spekter</div>
          <div className="space-y-3">
            <ToneSpectrum label="Formalitet" value={data.tone_spectrum.formal_casual} leftLabel="Formelt" rightLabel="Avslappet" />
            <ToneSpectrum label={t("brandbookPage:serioesitet")} value={data.tone_spectrum.serious_playful} leftLabel=t("brandbookPage:serioest") rightLabel="Lekent" />
            <ToneSpectrum label="Respekt" value={data.tone_spectrum.respectful_irreverent} leftLabel="Respektfullt" rightLabel=t("brandbookPage:uaerboedig") />
            <ToneSpectrum label="Entusiasme" value={data.tone_spectrum.matter_of_fact_enthusiastic} leftLabel="Saklig" rightLabel="Entusiastisk" />
          </div>
        </div>
      )}
      {data.tone_cards && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-3">Tonekort per kanal</div>
          <div className="grid grid-cols-2 gap-3">
            {data.tone_cards.map((card: any, i: number) => (
              <div key={i} className="border border-stone-100 p-3">
                <div className="text-xs font-medium text-stone-800 mb-1">{card.channel}</div>
                <div className="text-[10px] text-stone-500 mb-1">Tone: {card.tone}</div>
                <div className="text-[10px] text-stone-400 italic">«{card.example}»</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.vocabulary && (
        <div className="grid grid-cols-2 gap-4">
          <div className="bg-white border border-stone-200 p-3">
            <div className="text-[10px] text-[#D4AF37] uppercase tracking-wide mb-2 flex items-center gap-1"><Check size={10} /> Foretrukne ord</div>
            <div className="flex flex-wrap gap-1">
              {data.vocabulary.preferred_words?.map((w: string, i: number) => (
                <span key={i} className="px-2 py-0.5 text-[10px] bg-green-50 text-green-700 border border-green-200">{w}</span>
              ))}
            </div>
          </div>
          <div className="bg-white border border-stone-200 p-3">
            <div className="text-[10px] text-red-500 uppercase tracking-wide mb-2 flex items-center gap-1"><AlertTriangle size={10} /> Forbudte ord</div>
            <div className="flex flex-wrap gap-1">
              {data.vocabulary.forbidden_words?.map((w: string, i: number) => (
                <span key={i} className="px-2 py-0.5 text-[10px] bg-red-50 text-red-600 border border-red-200">{w}</span>
              ))}
            </div>
          </div>
        </div>
      )}
      {data.grammar_rules && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Grammatikk-regler</div>
          <ul className="space-y-1">
            {data.grammar_rules.map((r: string, i: number) => (
              <li key={i} className="text-xs text-stone-700 flex items-start gap-1.5"><Check size={10} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />{r}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ContentFrameworkSection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-content">
      <div className="bg-white border border-[#D4AF37]/30 p-4">
        <div className="text-[10px] text-[#D4AF37] uppercase tracking-wide mb-1">Verdiforslag</div>
        <p className="text-sm text-stone-800 font-medium">{data.value_proposition}</p>
      </div>
      {data.key_messages && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">{t("brandbookPage:noekkelbudskap")}</div>
          <div className="space-y-2">
            {data.key_messages.map((msg: string, i: number) => (
              <div key={i} className="flex items-start gap-2 text-xs text-stone-700">
                <span className="text-[10px] font-mono text-[#D4AF37] mt-0.5">{i + 1}.</span>
                {msg}
              </div>
            ))}
          </div>
        </div>
      )}
      {data.messaging_hierarchy && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Budskapshierarki</div>
          <div className="space-y-2">
            {data.messaging_hierarchy.map((m: any, i: number) => (
              <div key={i} className="border border-stone-100 p-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-mono font-medium text-[#D4AF37]">P{m.priority}</span>
                  <span className="text-xs font-medium text-stone-800">{m.message}</span>
                </div>
                <p className="text-[10px] text-stone-500 ml-6">{m.supporting_evidence}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4">
        {data.slogans && (
          <div className="bg-white border border-stone-200 p-3">
            <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Slagord</div>
            <div className="space-y-1">
              {data.slogans.map((s: string, i: number) => (
                <p key={i} className="text-xs text-stone-700 italic">«{s}»</p>
              ))}
            </div>
          </div>
        )}
        {data.hashtags && (
          <div className="bg-white border border-stone-200 p-3">
            <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Hashtags</div>
            <div className="flex flex-wrap gap-1">
              {data.hashtags.map((h: string, i: number) => (
                <span key={i} className="px-2 py-0.5 text-[10px] bg-stone-50 text-stone-600 border border-stone-200">{h}</span>
              ))}
            </div>
          </div>
        )}
      </div>
      {data.proof_points && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Bevispunkter</div>
          <ul className="space-y-1">
            {data.proof_points.map((p: string, i: number) => (
              <li key={i} className="text-xs text-stone-700 flex items-start gap-1.5"><Check size={10} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />{p}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CreativeMatrixSection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-creative-matrix">
      {data.hooks && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-3">Hook-kategorier</div>
          <div className="grid grid-cols-2 gap-3">
            {data.hooks.map((hook: any, i: number) => (
              <div key={i} className="border border-stone-100 p-3">
                <div className="text-xs font-medium text-stone-800 mb-1">{hook.category}</div>
                <div className="space-y-0.5">
                  {hook.examples?.map((ex: string, j: number) => (
                    <p key={j} className="text-[10px] text-stone-600">• {ex}</p>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.angles && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-3">Vinkler</div>
          <div className="space-y-2">
            {data.angles.map((angle: any, i: number) => (
              <div key={i} className="flex items-start gap-3 p-2 border border-stone-100">
                <span className="text-[10px] font-mono font-medium text-[#D4AF37] w-20 flex-shrink-0">{angle.type}</span>
                <div>
                  <p className="text-xs text-stone-700">{angle.description}</p>
                  <p className="text-[10px] text-stone-400 italic mt-0.5">«{angle.example}»</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.formats && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-3">Formater</div>
          <div className="grid grid-cols-3 gap-2">
            {data.formats.map((fmt: any, i: number) => (
              <div key={i} className="border border-stone-100 p-3">
                <div className="text-xs font-medium text-stone-800">{fmt.type}</div>
                <div className="text-[10px] text-stone-500 mt-1">{fmt.specs}</div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {fmt.platforms?.map((p: string, j: number) => (
                    <span key={j} className="text-[9px] px-1.5 py-0.5 bg-stone-50 text-stone-500">{p}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.persona_matrix && (
        <div className="bg-white border border-stone-200 p-4">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-3">Persona × Kreativ-matrise</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left text-[10px] text-stone-500 font-medium p-2">Persona</th>
                  <th className="text-left text-[10px] text-stone-500 font-medium p-2">Beste hooks</th>
                  <th className="text-left text-[10px] text-stone-500 font-medium p-2">Beste vinkler</th>
                  <th className="text-left text-[10px] text-stone-500 font-medium p-2">Beste formater</th>
                </tr>
              </thead>
              <tbody>
                {data.persona_matrix.map((row: any, i: number) => (
                  <tr key={i} className="border-b border-stone-50">
                    <td className="p-2 font-medium text-stone-800">{row.persona}</td>
                    <td className="p-2 text-stone-600">{row.best_hooks?.join(", ")}</td>
                    <td className="p-2 text-stone-600">{row.best_angles?.join(", ")}</td>
                    <td className="p-2 text-stone-600">{row.best_formats?.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function FatiguePreventionSection({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="space-y-4" data-testid="section-fatigue">
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-white border border-stone-200 p-4 text-center">
          <div className="text-2xl font-mono font-semibold text-stone-800">{data.refresh_cadence_days}</div>
          <div className="text-[10px] text-stone-500 uppercase mt-1">Refresh-kadence (dager)</div>
        </div>
        <div className="bg-white border border-stone-200 p-4 text-center">
          <div className="text-2xl font-mono font-semibold text-stone-800">{data.max_frequency_per_user}</div>
          <div className="text-[10px] text-stone-500 uppercase mt-1">Maks frekvens/bruker</div>
        </div>
        <div className="bg-white border border-stone-200 p-4 text-center">
          <div className="text-2xl font-mono font-semibold text-stone-800">{data.variation_minimum}</div>
          <div className="text-[10px] text-stone-500 uppercase mt-1">Min. variasjoner aktive</div>
        </div>
      </div>
      {data.rotation_rules && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Rotasjonsregler</div>
          <ul className="space-y-1">
            {data.rotation_rules.map((r: string, i: number) => (
              <li key={i} className="text-xs text-stone-700 flex items-start gap-1.5"><Shield size={10} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />{r}</li>
            ))}
          </ul>
        </div>
      )}
      {data.diversity_requirements && (
        <div className="bg-white border border-stone-200 p-3">
          <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-2">Diversitetskrav</div>
          <ul className="space-y-1">
            {data.diversity_requirements.map((r: string, i: number) => (
              <li key={i} className="text-xs text-stone-700 flex items-start gap-1.5"><Zap size={10} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />{r}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PlatformGuidelinesSection({ data }: { data: any }) {
  if (!data || !Array.isArray(data)) return null;
  const [expanded, setExpanded] = useState<number | null>(0);
  return (
    <div className="space-y-2" data-testid="section-platforms">
      {data.map((platform: any, i: number) => (
        <div key={i} className="bg-white border border-stone-200">
          <button
            onClick={() => setExpanded(expanded === i ? null : i)}
            className="w-full flex items-center gap-2 p-3 text-left hover:bg-stone-50 transition-colors"
            data-testid={`platform-toggle-${i}`}
          >
            {expanded === i ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <Monitor size={14} className="text-[#D4AF37]" />
            <span className="text-xs font-medium text-stone-800">{platform.platform}</span>
          </button>
          {expanded === i && (
            <div className="px-3 pb-3 space-y-3">
              {platform.formats && (
                <div>
                  <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Formater</div>
                  <div className="grid grid-cols-3 gap-2">
                    {platform.formats.map((fmt: any, j: number) => (
                      <div key={j} className="border border-stone-100 p-2">
                        <div className="text-xs font-medium text-stone-700">{fmt.type}</div>
                        <div className="text-[10px] text-stone-500">{fmt.dimensions}</div>
                        {fmt.max_text && <div className="text-[10px] text-stone-400">Maks tekst: {fmt.max_text}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {platform.safe_zones && (
                <div>
                  <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Safe zones</div>
                  <p className="text-xs text-stone-700">{platform.safe_zones}</p>
                </div>
              )}
              {platform.cta_placement && (
                <div>
                  <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">CTA-plassering</div>
                  <p className="text-xs text-stone-700">{platform.cta_placement}</p>
                </div>
              )}
              {platform.best_practices && (
                <div>
                  <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Best practices</div>
                  <ul className="space-y-1">
                    {platform.best_practices.map((bp: string, j: number) => (
                      <li key={j} className="text-xs text-stone-700 flex items-start gap-1.5"><Check size={10} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />{bp}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function AudienceSection({ data }: { data: any }) {
  if (!data || !Array.isArray(data)) return null;
  return (
    <div className="space-y-3" data-testid="section-audience">
      {data.map((icp: any, i: number) => (
        <div key={i} className="bg-white border border-stone-200 p-4">
          <div className="flex items-center gap-2 mb-3">
            <Users size={14} className="text-[#D4AF37]" />
            <span className="text-sm font-medium text-stone-800">{icp.name}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Demografi</div>
              <p className="text-xs text-stone-700">{icp.demographics}</p>
            </div>
            <div>
              <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Psykografi</div>
              <p className="text-xs text-stone-700">{icp.psychographics}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {icp.pain_points && (
              <div>
                <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">Smertepunkter</div>
                <ul className="space-y-0.5">
                  {icp.pain_points.map((p: string, j: number) => (
                    <li key={j} className="text-[10px] text-stone-600">• {p}</li>
                  ))}
                </ul>
              </div>
            )}
            {icp.purchase_triggers && (
              <div>
                <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">{t("brandbookPage:kjoepstriggere")}</div>
                <ul className="space-y-0.5">
                  {icp.purchase_triggers.map((t: string, j: number) => (
                    <li key={j} className="text-[10px] text-stone-600">• {t}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="mt-3 pt-2 border-t border-stone-100">
            <div className="text-[10px] text-stone-400 uppercase tracking-wide mb-1">{t("brandbookPage:budskapsTilnaerming")}</div>
            <p className="text-xs text-stone-700">{icp.messaging_approach}</p>
          </div>
          {icp.preferred_channels && (
            <div className="flex flex-wrap gap-1 mt-2">
              {icp.preferred_channels.map((ch: string, j: number) => (
                <span key={j} className="px-2 py-0.5 text-[10px] bg-stone-50 text-stone-600 border border-stone-200">{ch}</span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function renderSection(key: string, data: any) {
  if (!data?.value) return <p className="text-xs text-stone-400 italic">{t("brandbookPage:ingenDataEnnaaKlikkGenerer")}</p>;
  const val = data.value;
  switch (key) {
    case "identity": return <IdentitySection data={val} />;
    case "distinctive_assets": return <DistinctiveAssetsSection data={val} />;
    case "color_system": return <ColorSystemSection data={val} />;
    case "typography": return <TypographySection data={val} />;
    case "visual_style": return <VisualStyleSection data={val} />;
    case "brand_voice": return <BrandVoiceSection data={val} />;
    case "content_framework": return <ContentFrameworkSection data={val} />;
    case "creative_matrix": return <CreativeMatrixSection data={val} />;
    case "fatigue_prevention": return <FatiguePreventionSection data={val} />;
    case "platform_guidelines": return <PlatformGuidelinesSection data={val} />;
    case "audience_definitions": return <AudienceSection data={val} />;
    default:
      return <pre className="text-[10px] text-stone-600 bg-stone-50 p-3 overflow-x-auto border border-stone-200">{JSON.stringify(val, null, 2)}</pre>;
  }
}

export default function BrandbookPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const SECTION_LABELS: Record<string, { label: string; desc: string }> = {
    identity: { label: t("content.brandbook.sections.identity.label", "Merkevare-DNA"), desc: t("content.brandbook.sections.identity.desc", "Misjon, verdier, posisjonering, arketyp") },
    distinctive_assets: { label: t("content.brandbook.sections.distinctive_assets.label", "Distinctive Brand Assets"), desc: t("content.brandbook.sections.distinctive_assets.desc", t("brandbookPage:logoFargerLyderMoenstreMed")) },
    color_system: { label: t("content.brandbook.sections.color_system.label", "Fargesystem"), desc: t("content.brandbook.sections.color_system.desc", "Merkevarefarger + konverteringsfarger med WCAG") },
    typography: { label: t("content.brandbook.sections.typography.label", "Typografi"), desc: t("content.brandbook.sections.typography.desc", t("brandbookPage:overskriftBroedtekstCtaMedHierarki")) },
    visual_style: { label: t("content.brandbook.sections.visual_style.label", "Visuell stil"), desc: t("content.brandbook.sections.visual_style.desc", "Foto, illustrasjon, ikon-retningslinjer") },
    brand_voice: { label: t("content.brandbook.sections.brand_voice.label", "Merkevare-stemme"), desc: t("content.brandbook.sections.brand_voice.desc", "Tonekort per kanal, ordbruk, grammatikk") },
    content_framework: { label: t("content.brandbook.sections.content_framework.label", "Innholdsrammeverk"), desc: t("content.brandbook.sections.content_framework.desc", t("brandbookPage:verdiforslagNoekkelbudskapSlagord")) },
    creative_matrix: { label: t("content.brandbook.sections.creative_matrix.label", "Kreativ-matrise"), desc: t("content.brandbook.sections.creative_matrix.desc", "Hook × Vinkel × Format × Persona") },
    fatigue_prevention: { label: t("content.brandbook.sections.fatigue_prevention.label", "Fatigue-forebygging"), desc: t("content.brandbook.sections.fatigue_prevention.desc", "Refresh-kadence, frekvensgrenser") },
    platform_guidelines: { label: t("content.brandbook.sections.platform_guidelines.label", "Plattformretningslinjer"), desc: t("content.brandbook.sections.platform_guidelines.desc", "Per kanal med safe zones og format") },
    audience_definitions: { label: t("content.brandbook.sections.audience_definitions.label", t("brandbookPage:maalgrupperIcp")), desc: t("content.brandbook.sections.audience_definitions.desc", t("brandbookPage:demografiPsykografiKjoepstriggere")) },
  };
  const localizedSections = SECTION_CONFIG.map(s => ({ ...s, label: SECTION_LABELS[s.key]?.label ?? s.label, desc: SECTION_LABELS[s.key]?.desc ?? s.desc }));
  const [activeSection, setActiveSection] = useState("identity");
  const [scrapeResult, setScrapeResult] = useState<ScrapedResult | null>(null);
  const [generating, setGenerating] = useState(false);
  const [scraping, setScraping] = useState(false);

  const { data: brandbooksData } = useQuery<Array<{ id: string; name: string; version: number; productId: string | null }>>({
    queryKey: ["/api/creative-intelligence/brandbooks"],
  });

  const selectedBrandbook = brandbooksData?.[0];

  const { data: fullData, isLoading } = useQuery<BrandbookData>({
    queryKey: ["/api/brandbook/full", selectedBrandbook?.id],
    queryFn: () => apiRequest(`/api/brandbook/full/${selectedBrandbook!.id}`),
    enabled: !!selectedBrandbook?.id,
  });

  const handleScrape = async () => {
    setScraping(true);
    try {
      const result = await apiRequest("/api/brandbook/scrape", { method: "POST" });
      setScrapeResult(result);
      toast({
        title: t("content.brandbook.toasts.scrapeDoneTitle", t("brandbookPage:scrapingFullfoert")),
        description: t("content.brandbook.toasts.scrapeDoneDesc", "{{pages}} sider analysert. {{colors}} farger, {{fonts}} fonter funnet.", { pages: result.pagesScraped, colors: result.extractedData.colors.length, fonts: result.extractedData.fonts.length }),
      });
    } catch (err) {
      toast({ title: t("content.brandbook.toasts.scrapeFailed", "Scraping feilet"), description: String(err), variant: "destructive" });
    } finally {
      setScraping(false);
    }
  };

  const handleGenerate = async () => {
    if (!selectedBrandbook || !scrapeResult) {
      toast({
        title: t("content.brandbook.toasts.scrapeFirstTitle", t("brandbookPage:scrapeFoerst")),
        description: t("content.brandbook.toasts.scrapeFirstDesc", t("brandbookPage:duMaaScrapeNettsidenFoerst")),
        variant: "destructive",
      });
      return;
    }
    setGenerating(true);
    try {
      const result = await apiRequest("/api/brandbook/generate", {
        method: "POST",
        body: JSON.stringify({
          brandbookId: selectedBrandbook.id,
          scrapedData: scrapeResult.extractedData,
        }),
      });
      toast({
        title: t("content.brandbook.toasts.generatedTitle", "Brandbook generert!"),
        description: t("content.brandbook.toasts.generatedDesc", "{{count}} seksjoner opprettet via {{provider}}.", { count: result.rulesCreated, provider: result.provider }),
      });
      queryClient.invalidateQueries({ queryKey: ["/api/brandbook/full"] });
    } catch (err) {
      toast({ title: t("content.brandbook.toasts.generateFailed", "Generering feilet"), description: String(err), variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const handleScrapeAndGenerate = async () => {
    setScraping(true);
    try {
      const result = await apiRequest("/api/brandbook/scrape", { method: "POST" });
      setScrapeResult(result);
      setScraping(false);

      if (!selectedBrandbook) {
        toast({
          title: t("content.brandbook.toasts.noBrandbookTitle", "Ingen brandbook"),
          description: t("content.brandbook.toasts.noBrandbookDesc", t("brandbookPage:opprettEnBrandbookFoerstUnder")),
          variant: "destructive",
        });
        return;
      }

      setGenerating(true);
      const genResult = await apiRequest("/api/brandbook/generate", {
        method: "POST",
        body: JSON.stringify({
          brandbookId: selectedBrandbook.id,
          scrapedData: result.extractedData,
        }),
      });
      toast({
        title: t("content.brandbook.toasts.generatedTitle", "Brandbook generert!"),
        description: t("content.brandbook.toasts.scrapeAndGenDesc", "{{pages}} sider scraped → {{count}} seksjoner generert.", { pages: result.pagesScraped, count: genResult.rulesCreated }),
      });
      queryClient.invalidateQueries({ queryKey: ["/api/brandbook/full"] });
    } catch (err) {
      toast({ title: t("content.brandbook.toasts.errorTitle", "Feil"), description: String(err), variant: "destructive" });
    } finally {
      setScraping(false);
      setGenerating(false);
    }
  };

  const activeSectionConfig = localizedSections.find(s => s.key === activeSection);
  const hasData = fullData && Object.keys(fullData.sections).length > 0;

  return (
    <div data-testid="brandbook-page">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">{t("content.brandbook.title", "Brandbook")}</h2>
          <p className="text-[10px] text-stone-400 mt-0.5">
            {selectedBrandbook ? `${selectedBrandbook.name} v${selectedBrandbook.version}` : t("content.brandbook.noneFound", "Ingen brandbook funnet")}
            {fullData ? ` · ${t("content.brandbook.sectionsCount", "{{count}} seksjoner", { count: fullData.totalRules })}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleScrape}
            disabled={scraping}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-200 bg-white text-stone-600 hover:border-stone-300 transition-colors disabled:opacity-50"
            data-testid="button-scrape"
          >
            {scraping ? <Loader2 size={12} className="animate-spin" /> : <Globe size={12} />}
            {t("content.brandbook.actions.scrape", "Scrape nettside")}
          </button>
          <button
            onClick={handleScrapeAndGenerate}
            disabled={scraping || generating || !selectedBrandbook}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
            data-testid="button-generate"
          >
            {(scraping || generating) ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            {scraping ? t("content.brandbook.actions.scraping", "Scraper...") : generating ? t("content.brandbook.actions.generating", "Genererer...") : t("content.brandbook.actions.autoGenerate", "Auto-generer brandbook")}
          </button>
        </div>
      </div>

      {scrapeResult && !hasData && (
        <div className="mb-4 bg-white border border-[#D4AF37]/30 p-3">
          <div className="flex items-center gap-2 mb-2">
            <Check size={14} className="text-[#D4AF37]" />
            <span className="text-xs font-medium text-stone-700">{t("content.brandbook.scrapeBanner", t("brandbookPage:scrapingFullfoertCountSider"), { count: scrapeResult.pagesScraped })}</span>
          </div>
          <div className="grid grid-cols-4 gap-3 text-[10px]">
            <div>
              <span className="text-stone-400">{t("content.brandbook.scrape.colorsFound", "Farger funnet:")}</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {scrapeResult.extractedData.colors.slice(0, 8).map((c, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <div className="w-3 h-3 border border-stone-300" style={{ backgroundColor: c }} />
                    <span className="font-mono text-stone-600">{c}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <span className="text-stone-400">{t("content.brandbook.scrape.fonts", "Fonter:")}</span>
              <div className="mt-1 space-y-0.5">
                {scrapeResult.extractedData.fonts.slice(0, 4).map((f, i) => (
                  <div key={i} className="text-stone-600">{f}</div>
                ))}
              </div>
            </div>
            <div>
              <span className="text-stone-400">CTA-tekster:</span>
              <div className="mt-1 space-y-0.5">
                {scrapeResult.extractedData.ctaTexts.slice(0, 4).map((c, i) => (
                  <div key={i} className="text-stone-600">«{c}»</div>
                ))}
              </div>
            </div>
            <div>
              <span className="text-stone-400">Overskrifter:</span>
              <div className="mt-1 space-y-0.5">
                {scrapeResult.extractedData.headings.slice(0, 4).map((h, i) => (
                  <div key={i} className="text-stone-600 truncate">{h}</div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {!selectedBrandbook ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <BookOpen size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">{t("content.brandbook.empty.title", t("brandbookPage:ingenBrandbookOpprettetEnnaa"))}</p>
          <p className="text-xs text-stone-400 mt-1">{t("content.brandbook.empty.hint", t("brandbookPage:gaaTilKreativIntelligensProduktprofiler"))}</p>
        </div>
      ) : isLoading ? (
        <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
      ) : (
        <div className="flex gap-4">
          <div className="w-56 flex-shrink-0 space-y-0.5" data-testid="brandbook-nav">
            {SECTION_CONFIG.map(section => {
              const Icon = section.icon;
              const hasContent = fullData?.sections[section.key];
              return (
                <button
                  key={section.key}
                  onClick={() => setActiveSection(section.key)}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${
                    activeSection === section.key
                      ? "bg-[#D4AF37]/10 border-l-2 border-[#D4AF37] text-stone-800"
                      : "text-stone-600 hover:bg-stone-50 border-l-2 border-transparent"
                  }`}
                  data-testid={`nav-${section.key}`}
                >
                  <Icon size={14} className={activeSection === section.key ? "text-[#D4AF37]" : "text-stone-400"} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">{section.label}</div>
                    {!hasContent && <div className="text-[9px] text-stone-400">Tom</div>}
                  </div>
                  {hasContent && <Check size={10} className="text-[#D4AF37] flex-shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="flex-1 min-w-0">
            {activeSectionConfig && (
              <div className="mb-4">
                <div className="flex items-center gap-2 mb-1">
                  {(() => { const Icon = activeSectionConfig.icon; return <Icon size={16} className="text-[#D4AF37]" />; })()}
                  <h3 className="text-sm font-medium text-stone-800">{activeSectionConfig.label}</h3>
                </div>
                <p className="text-[10px] text-stone-400">{activeSectionConfig.desc}</p>
              </div>
            )}
            {renderSection(activeSection, fullData?.sections[activeSection])}
          </div>
        </div>
      )}
    </div>
  );
}
