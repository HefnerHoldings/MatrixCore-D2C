// Task #740 — Modal for å publisere en artikkel eller kampanje til flere
// fronter samtidig fra Article Hub / Kampanje-Hub.
//
// Dialogen viser fronter brukeren har skrivetilgang til (default-fronten +
// egen front for partner-admin, alt for superadmin). For artikler kan
// editor overstyre tittel, slug og hovedbilde per front; for kampanjer
// kan editor overstyre navn per front. Fronter der det allerede finnes
// en kopi av samme kilde markeres som "Allerede publisert" og kan ikke
// velges på nytt — bruk "Re-push"-knappen i Hub-panelet for å oppdatere
// dem fra kilden.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, X, Send, Image as ImageIcon, Tag, Type, AlertTriangle, RefreshCw, Pause, Play, Zap } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

// Task #1527 — Auto-pause auto-sync når editor er midt i en lang lagrings-
// serie. Vi piggybacker på den eksisterende polling-detekteringen av
// `lastAutoRepushedAt`-endringer (en endring = én lagring som ble auto-
// pushet). Når antall observerte saves innenfor saveBurstWindowMs når
// saveBurstThreshold viser vi en in-line oppfordring om å pause auto-
// sync, eller — hvis editor har skrudd på «alltid auto-pause» i lokale
// preferanser — pauser vi automatisk og logger en kort toast.
//
// Når auto-pause er trigget av oss (ikke manuelt), starter vi en
// autoPauseExpiryMs-timer som slår auto-sync på igjen automatisk
// dersom editor ikke gjør noen ny lagring i mellomtiden. Mens auto-sync
// er pauset har vi ingen save-signal å observere (auto-repush er
// nettopp det som er av), så vi måler inaktivitet som veggklokke fra
// pausetidspunktet — manuell «Slå på igjen» nullstiller alt.
//
// Task #1536 — Tersklene over er ikke lenger hardkodet; de hentes fra
// `/api/admin/cross-front/auto-pause-tuning` (lagret i
// `system_settings.cross_front_auto_pause_tuning`). Vi har defaults i
// tilfelle hentingen feiler. Hver gang prompten vises/aksepteres/avvises
// eller auto-pause utløses sendes en telemetri-event til
// `/api/admin/cross-front/auto-pause-events` slik at vi kan justere
// tersklene basert på faktiske tall i admin-dashbordet.
const DEFAULT_TUNING = {
  saveBurstThreshold: 3,
  saveBurstWindowMs: 2 * 60 * 1000,
  autoPauseExpiryMs: 10 * 60 * 1000,
};
const AUTO_PAUSE_PREF_KEY = "rt:cross-front:auto-pause-on-burst";

interface AutoPauseTuning {
  saveBurstThreshold: number;
  saveBurstWindowMs: number;
  autoPauseExpiryMs: number;
}

function readAutoPausePref(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AUTO_PAUSE_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAutoPausePref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) window.localStorage.setItem(AUTO_PAUSE_PREF_KEY, "1");
    else window.localStorage.removeItem(AUTO_PAUSE_PREF_KEY);
  } catch {
    // Stille fallback — preferansen er kun en bekvemmelighet.
  }
}

interface AccessibleFront {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean | null;
  isActive: boolean | null;
}

interface CloneSummary {
  id: string;
  frontId: string | null;
  autoRepush?: boolean | null;
  // Task #1231 — Brukes til å varsle editor om at auto-sync vil hoppe over
  // denne kopien fordi den er endret lokalt siden forrige push.
  // Task #1230 — Brukes også til å vise "Sist auto-synket: ..." og trigge
  // toast når auto-sync har forplantet seg.
  updatedAt?: string | null;
  lastAutoRepushedAt?: string | null;
  // Task #1493 — Felter som faktisk ble overskrevet ved siste auto-push.
  // Tom array når kopien aldri har blitt auto-pushet, eller når serveren
  // av en eller annen grunn ikke fant audit-raden.
  lastChangedFields?: string[];
}

// Task #1493 — Norske, lesbare etiketter for de feltene auto-repush kan
// kopiere. Holdes i synk med ARTICLE_AUTO_REPUSH_FIELDS / CAMPAIGN_AUTO_REPUSH_FIELDS
// i `server/services/cross-front-auto-repush.ts`. Ukjente felter faller
// tilbake til feltnavnet (camelCase) — bedre å vise noe enn å droppe det.
const FIELD_LABELS: Record<string, string> = {
  // Artikler
  excerpt: "ingress",
  content: "brødtekst",
  metaTitle: "meta-tittel",
  metaDescription: "meta-beskrivelse",
  keywords: "nøkkelord",
  categoryId: "kategori",
  featuredImageAlt: "bilde-alt",
  ctaHeadline: "CTA-overskrift",
  ctaSubheadline: "CTA-undertekst",
  ctaCallToAction: "CTA-knapp",
  canonicalUrl: "canonical-URL",
  ogTitle: "OG-tittel",
  ogDescription: "OG-beskrivelse",
  ogImage: "OG-bilde",
  twitterTitle: "Twitter-tittel",
  twitterDescription: "Twitter-beskrivelse",
  twitterImage: "Twitter-bilde",
  shortAnswer: "kort svar",
  faqSchema: "FAQ",
  definitions: "definisjoner",
  howToSteps: "how-to-steg",
  citations: "kilder",
  articleInternalLinks: "interne lenker",
  articleExternalLinks: "eksterne lenker",
  searchPhrase: "søkefrase",
  // Kampanjer
  objective: "mål",
  platform: "plattform",
  targetAudience: "målgruppe",
  budget: "budsjett",
  budgetType: "budsjett-type",
  startDate: "startdato",
  endDate: "sluttdato",
  notes: "notater",
  goalType: "måltype",
  goalValue: "målverdi",
  utmSource: "UTM source",
  utmMedium: "UTM medium",
  pricingModel: "prismodell",
  costPerUnit: "kostnad per enhet",
  suggestedAngles: "vinklinger",
};

function formatChangedFields(fields: string[]): string {
  return fields.map((f) => FIELD_LABELS[f] ?? f).join(", ");
}

interface ClonesResponse {
  clones: CloneSummary[];
  source: { id: string; frontId: string | null } | null;
  frontId: string | null;
  // Task #1492 — true når editor har pauset auto-sync på denne kilden.
  // Brukes til å vise pause-banner med «Slå på igjen»-knapp.
  selfAutoRepushPaused?: boolean;
  // Task #1527 — Kildens egen `updatedAt`. Brukes av burst-detekteringen
  // til å (a) telle saves direkte (ikke via auto-repush av kopier) og
  // (b) detektere fortsatt aktivitet mens auto-sync er pauset, slik at
  // auto-resume-timeren kan nullstilles ved hver nye lagring.
  selfUpdatedAt?: string | null;
}

interface ArticleTargetState {
  selected: boolean;
  title: string;
  slug: string;
  featuredImageUrl: string;
}

interface CampaignTargetState {
  selected: boolean;
  name: string;
}

interface BaseProps {
  open: boolean;
  onClose: () => void;
  onPublished?: (createdCount: number) => void;
}

type Props = BaseProps & (
  | {
      entityType: "article";
      entityId: string;
      currentFrontId: string | null;
      defaults: { title: string; slug: string; featuredImageUrl: string | null };
    }
  | {
      entityType: "campaign";
      entityId: string;
      currentFrontId: string | null;
      defaults: { name: string };
    }
  | {
      // Task #2116 — Cross-front-publisering for marketing-flows
      // (meldings-flyt). Samme UX som "campaign" — bare navn-override per
      // front. Kopier startes i draft + pauset på server-siden.
      entityType: "flow";
      entityId: string;
      currentFrontId: string | null;
      defaults: { name: string };
    }
);

// Task #1230 — Kort, lesbar relativ tid ("nå", "2 min siden", "i går kl 14:30").
function formatAutoRepushTimestamp(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const diffMs = Date.now() - t;
  const sec = Math.round(diffMs / 1000);
  if (sec < 10) return "nå";
  if (sec < 60) return `${sec} sek siden`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min siden`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} t siden`;
  const d = new Date(t);
  return d.toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || errBody.message || `Feil (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export function CrossFrontPublishDialog(props: Props) {
  const { open, onClose, entityType, entityId, currentFrontId } = props;
  const { toast } = useToast();
  const qc = useQueryClient();
  const [articleTargets, setArticleTargets] = useState<Record<string, ArticleTargetState>>({});
  const [campaignTargets, setCampaignTargets] = useState<Record<string, CampaignTargetState>>({});

  const { data: fronts, isLoading: frontsLoading } = useQuery<AccessibleFront[]>({
    queryKey: ["/api/admin/cross-front/fronts"],
    queryFn: () => fetchJson("/api/admin/cross-front/fronts"),
    enabled: open,
  });

  const clonesQueryKey = useMemo(() => {
    if (entityType === "article") return `/api/admin/cross-front/articles/${entityId}/clones`;
    if (entityType === "flow") return `/api/admin/cross-front/flows/${entityId}/clones`;
    return `/api/admin/cross-front/campaigns/${entityId}/clones`;
  }, [entityType, entityId]);

  const { data: clonesData } = useQuery<ClonesResponse>({
    queryKey: [clonesQueryKey],
    queryFn: () => fetchJson(clonesQueryKey),
    enabled: open,
  });

  const existingFrontIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of clonesData?.clones ?? []) {
      if (c.frontId) set.add(c.frontId);
    }
    return set;
  }, [clonesData]);

  // Eligible fronter: alle tilgjengelige fronter unntatt kildens egen front.
  const eligibleFronts = useMemo(() => {
    if (!fronts) return [];
    return fronts.filter((f) => f.id !== currentFrontId);
  }, [fronts, currentFrontId]);

  // Initialiser per-front state én gang når fronts/data lastes.
  useEffect(() => {
    if (!open || !fronts) return;
    if (entityType === "article") {
      setArticleTargets((prev) => {
        const next: Record<string, ArticleTargetState> = { ...prev };
        for (const f of fronts) {
          if (!next[f.id]) {
            next[f.id] = {
              selected: false,
              title: props.defaults.title,
              slug: `${props.defaults.slug}-${f.slug}`,
              featuredImageUrl: props.defaults.featuredImageUrl ?? "",
            };
          }
        }
        return next;
      });
    } else {
      setCampaignTargets((prev) => {
        const next: Record<string, CampaignTargetState> = { ...prev };
        for (const f of fronts) {
          if (!next[f.id]) {
            next[f.id] = {
              selected: false,
              name: `${props.defaults.name} (${f.name})`,
            };
          }
        }
        return next;
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fronts]);

  const publishMutation = useMutation({
    mutationFn: async () => {
      if (entityType === "article") {
        const targets = Object.entries(articleTargets)
          .filter(([fid, t]) => t.selected && !existingFrontIds.has(fid))
          .map(([frontId, t]) => ({
            frontId,
            title: t.title.trim() || undefined,
            slug: t.slug.trim() || undefined,
            featuredImageUrl: t.featuredImageUrl.trim() || null,
          }));
        if (targets.length === 0) throw new Error("Velg minst én front");
        return fetchJson<{ success: boolean; created: unknown[]; skipped: unknown[] }>(
          `/api/admin/cross-front/articles/${entityId}/publish-to-fronts`,
          { method: "POST", body: JSON.stringify({ targets }) },
        );
      } else {
        const targets = Object.entries(campaignTargets)
          .filter(([fid, t]) => t.selected && !existingFrontIds.has(fid))
          .map(([frontId, t]) => ({
            frontId,
            name: t.name.trim() || undefined,
          }));
        if (targets.length === 0) throw new Error("Velg minst én front");
        const publishUrl = entityType === "flow"
          ? `/api/admin/cross-front/flows/${entityId}/publish-to-fronts`
          : `/api/admin/cross-front/campaigns/${entityId}/publish-to-fronts`;
        return fetchJson<{ success: boolean; created: unknown[]; skipped: unknown[] }>(
          publishUrl,
          { method: "POST", body: JSON.stringify({ targets }) },
        );
      }
    },
    onSuccess: (data) => {
      const created = data.created.length;
      toast({
        title: "Publisert til fronter",
        description: `Opprettet ${created} kop${created === 1 ? "i" : "ier"}`,
      });
      qc.invalidateQueries({ queryKey: [clonesQueryKey] });
      props.onPublished?.(created);
      onClose();
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke publisere", description: err.message, variant: "destructive" });
    },
  });

  if (!open) return null;

  const selectedCount = entityType === "article"
    ? Object.entries(articleTargets).filter(([fid, t]) => t.selected && !existingFrontIds.has(fid)).length
    : Object.entries(campaignTargets).filter(([fid, t]) => t.selected && !existingFrontIds.has(fid)).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      data-testid="dialog-cross-front-publish"
      onClick={onClose}
    >
      <div
        className="bg-white border border-stone-200 max-w-3xl w-full max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-200">
          <div>
            <h2 className="text-sm font-serif text-stone-900" data-testid="text-dialog-title">
              Publiser til flere fronter
            </h2>
            <p className="text-[11px] text-stone-500 mt-0.5">
              {entityType === "article"
                ? "Velg fronter og overstyr tittel, slug og hovedbilde per front."
                : entityType === "flow"
                  ? "Velg fronter og overstyr navn per front. Kopier startes i utkast og er pauset til du aktiverer dem."
                  : "Velg fronter og overstyr navn per front."}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-stone-400 hover:text-stone-700"
            data-testid="button-close-dialog"
            aria-label="Lukk"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {frontsLoading && (
            <div className="flex items-center gap-2 text-stone-500 text-xs">
              <Loader2 size={14} className="animate-spin" /> Laster fronter…
            </div>
          )}

          {!frontsLoading && eligibleFronts.length === 0 && (
            <p className="text-xs text-stone-500" data-testid="text-no-fronts">
              Ingen andre fronter du har tilgang til. Be en superadmin om tilgang.
            </p>
          )}

          {entityType === "article" && eligibleFronts.map((front) => {
            const state = articleTargets[front.id];
            if (!state) return null;
            const alreadyPublished = existingFrontIds.has(front.id);
            return (
              <div
                key={front.id}
                className={`border ${state.selected && !alreadyPublished ? "border-stone-400 bg-stone-50" : "border-stone-200"} p-3`}
                data-testid={`row-front-${front.id}`}
              >
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.selected && !alreadyPublished}
                    disabled={alreadyPublished}
                    onChange={(e) => setArticleTargets((prev) => ({
                      ...prev,
                      [front.id]: { ...prev[front.id], selected: e.target.checked },
                    }))}
                    className="mt-1"
                    data-testid={`checkbox-front-${front.id}`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-stone-900">{front.name}</span>
                      <span className="text-[10px] text-stone-400 uppercase tracking-wider">/{front.slug}</span>
                      {front.isDefault && (
                        <span className="text-[9px] uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-1">Default</span>
                      )}
                      {alreadyPublished && (
                        <span
                          className="text-[9px] uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1"
                          data-testid={`badge-already-published-${front.id}`}
                        >
                          Allerede publisert
                        </span>
                      )}
                    </div>
                  </div>
                </label>

                {state.selected && !alreadyPublished && (
                  <div className="mt-3 ml-6 grid grid-cols-1 gap-2">
                    <label className="block">
                      <span className="text-[10px] text-stone-500 uppercase tracking-wider flex items-center gap-1">
                        <Type size={10} /> Tittel
                      </span>
                      <input
                        type="text"
                        value={state.title}
                        onChange={(e) => setArticleTargets((prev) => ({
                          ...prev,
                          [front.id]: { ...prev[front.id], title: e.target.value },
                        }))}
                        className="w-full mt-1 border border-stone-200 px-2 py-1 text-xs"
                        data-testid={`input-title-${front.id}`}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-stone-500 uppercase tracking-wider flex items-center gap-1">
                        <Tag size={10} /> Slug
                      </span>
                      <input
                        type="text"
                        value={state.slug}
                        onChange={(e) => setArticleTargets((prev) => ({
                          ...prev,
                          [front.id]: { ...prev[front.id], slug: e.target.value },
                        }))}
                        className="w-full mt-1 border border-stone-200 px-2 py-1 text-xs font-mono"
                        data-testid={`input-slug-${front.id}`}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-stone-500 uppercase tracking-wider flex items-center gap-1">
                        <ImageIcon size={10} /> Hovedbilde-URL (valgfritt)
                      </span>
                      <input
                        type="text"
                        value={state.featuredImageUrl}
                        onChange={(e) => setArticleTargets((prev) => ({
                          ...prev,
                          [front.id]: { ...prev[front.id], featuredImageUrl: e.target.value },
                        }))}
                        placeholder="La stå tom for å arve fra kilde"
                        className="w-full mt-1 border border-stone-200 px-2 py-1 text-xs"
                        data-testid={`input-featured-image-${front.id}`}
                      />
                    </label>
                  </div>
                )}
              </div>
            );
          })}

          {(entityType === "campaign" || entityType === "flow") && eligibleFronts.map((front) => {
            const state = campaignTargets[front.id];
            if (!state) return null;
            const alreadyPublished = existingFrontIds.has(front.id);
            return (
              <div
                key={front.id}
                className={`border ${state.selected && !alreadyPublished ? "border-stone-400 bg-stone-50" : "border-stone-200"} p-3`}
                data-testid={`row-front-${front.id}`}
              >
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.selected && !alreadyPublished}
                    disabled={alreadyPublished}
                    onChange={(e) => setCampaignTargets((prev) => ({
                      ...prev,
                      [front.id]: { ...prev[front.id], selected: e.target.checked },
                    }))}
                    className="mt-1"
                    data-testid={`checkbox-front-${front.id}`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-stone-900">{front.name}</span>
                      <span className="text-[10px] text-stone-400 uppercase tracking-wider">/{front.slug}</span>
                      {front.isDefault && (
                        <span className="text-[9px] uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-1">Default</span>
                      )}
                      {alreadyPublished && (
                        <span
                          className="text-[9px] uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1"
                          data-testid={`badge-already-published-${front.id}`}
                        >
                          Allerede publisert
                        </span>
                      )}
                    </div>
                  </div>
                </label>

                {state.selected && !alreadyPublished && (
                  <div className="mt-3 ml-6">
                    <label className="block">
                      <span className="text-[10px] text-stone-500 uppercase tracking-wider flex items-center gap-1">
                        <Type size={10} /> Navn
                      </span>
                      <input
                        type="text"
                        value={state.name}
                        onChange={(e) => setCampaignTargets((prev) => ({
                          ...prev,
                          [front.id]: { ...prev[front.id], name: e.target.value },
                        }))}
                        className="w-full mt-1 border border-stone-200 px-2 py-1 text-xs"
                        data-testid={`input-name-${front.id}`}
                      />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-stone-200 bg-stone-50">
          <div className="text-[11px] text-stone-500">
            {selectedCount > 0
              ? `${selectedCount} front${selectedCount === 1 ? "" : "er"} valgt`
              : "Velg minst én front"}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="text-xs px-3 py-1.5 border border-stone-300 hover:border-stone-500"
              data-testid="button-cancel"
            >
              Avbryt
            </button>
            <button
              onClick={() => publishMutation.mutate()}
              disabled={selectedCount === 0 || publishMutation.isPending}
              className="text-xs px-3 py-1.5 bg-stone-900 text-white hover:bg-stone-700 disabled:bg-stone-300 disabled:cursor-not-allowed flex items-center gap-1.5"
              data-testid="button-publish-to-fronts"
            >
              {publishMutation.isPending
                ? <Loader2 size={12} className="animate-spin" />
                : <Send size={12} />}
              Publiser
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ----- Sidepanel-knapper for «Synket fra»-merking + Re-push -----

interface SyncIndicatorProps {
  entityType: "article" | "campaign" | "flow";
  entityId: string;
  currentFrontId: string | null;
  fronts?: AccessibleFront[];
  onOpenPublishDialog: () => void;
}

export function CrossFrontSyncIndicator({ entityType, entityId, currentFrontId, fronts, onOpenPublishDialog }: SyncIndicatorProps) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const clonesUrl = entityType === "article"
    ? `/api/admin/cross-front/articles/${entityId}/clones`
    : entityType === "flow"
      ? `/api/admin/cross-front/flows/${entityId}/clones`
      : `/api/admin/cross-front/campaigns/${entityId}/clones`;

  const { data, isLoading } = useQuery<ClonesResponse>({
    queryKey: [clonesUrl],
    queryFn: () => fetchJson(clonesUrl),
    // Task #1230 — Poll lett mens panelet er åpent slik at vi fanger opp
    // auto-repush som har skjedd i bakgrunnen etter editor lagret kilden.
    refetchInterval: 8000,
    refetchIntervalInBackground: false,
  });

  // Task #1527 — Lokale preferanser og burst-tilstand.
  //
  // Burst-deteksjon bruker kildens egen `selfUpdatedAt` som save-signal
  // (ikke `lastAutoRepushedAt` på kopier — det signalet finnes ikke når
  // auto-sync er pauset). Hver gang vi observerer en ny `selfUpdatedAt`
  // teller det som én lagring og oppdaterer både burst-vinduet og
  // `lastActivityAt` (sistnevnte styrer inaktivitets-timeren under pause).
  //
  // wasAutoPausedRef skiller mellom manuell og automatisk pause slik at
  // bare auto-trigget pause utløper av seg selv. suppressNextPauseToastRef
  // brukes til å undertrykke pauseMutation sin egen toast når vi pauser
  // automatisk (vi viser i stedet en mer informativ burst-toast).
  const [autoPausePref, setAutoPausePrefState] = useState<boolean>(() => readAutoPausePref());
  const [showAutoPausePrompt, setShowAutoPausePrompt] = useState(false);
  const saveBurstRef = useRef<number[]>([]);
  const wasAutoPausedRef = useRef(false);
  const suppressNextPauseToastRef = useRef(false);
  const seenSelfUpdatedAtRef = useRef<string | null>(null);
  const [lastActivityAt, setLastActivityAt] = useState<number>(() => Date.now());
  const setAutoPausePref = useCallback((enabled: boolean) => {
    writeAutoPausePref(enabled);
    setAutoPausePrefState(enabled);
  }, []);

  // Task #1536 — Hent gjeldende tuning fra serveren én gang per mount.
  // Vi bruker defaults som fallback så feilet kall ikke bryter prompten.
  const { data: tuningData } = useQuery<AutoPauseTuning>({
    queryKey: ["/api/admin/cross-front/auto-pause-tuning"],
    queryFn: () => fetchJson<AutoPauseTuning>("/api/admin/cross-front/auto-pause-tuning"),
    staleTime: 5 * 60 * 1000,
  });
  const tuning: AutoPauseTuning = tuningData ?? DEFAULT_TUNING;
  const SAVE_BURST_THRESHOLD = tuning.saveBurstThreshold;
  const SAVE_BURST_WINDOW_MS = tuning.saveBurstWindowMs;
  const AUTO_PAUSE_EXPIRY_MS = tuning.autoPauseExpiryMs;

  // Task #1536 — Telemetri-helper. Fire-and-forget; vi blokkerer aldri UI
  // på telemetri og logger eventuelle feil til console for debugging.
  const logAutoPauseEvent = useCallback((
    eventType:
      | "auto_pause_prompt_shown"
      | "auto_pause_prompt_accepted"
      | "auto_pause_prompt_dismissed"
      | "auto_pause_auto_triggered",
    extra?: { burstCount?: number; burstSpanMs?: number },
  ) => {
    // Server-kontrakten bruker "ad_campaign" (samsvarer med tabellen
     // `ad_campaigns`), mens denne komponenten internt bruker "campaign".
     // Map om før vi sender — ellers blir POST-en avvist med 400 og
     // telemetri for kampanjer havner aldri i tabellen.
    // Telemetri-tabellen forventer "article" eller "ad_campaign". Flow-
    // burst-events logges også som "ad_campaign" for nå — egen variant
    // kan legges til når vi har behov for å skille i dashbordet.
    const serverEntityType = entityType === "article" ? "article" : "ad_campaign";
    const payload: Record<string, unknown> = {
      eventType,
      entityType: serverEntityType,
      entityId,
    };
    if (extra?.burstCount != null) payload.burstCount = extra.burstCount;
    if (extra?.burstSpanMs != null) payload.burstSpanMs = extra.burstSpanMs;
    fetch("/api/admin/cross-front/auto-pause-events", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch((err) => {
      // eslint-disable-next-line no-console
      console.warn("[CrossFront] auto-pause-event logging feilet", err);
    });
  }, [entityType, entityId]);

  // Task #1230 — Vis toast når auto-sync har pushet til én eller flere
  // kopier siden forrige refetch.
  const seenAutoRepushAtRef = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!data?.clones) return;
    const next = new Map<string, string>();
    let pushedCount = 0;
    for (const c of data.clones) {
      if (c.lastAutoRepushedAt) next.set(c.id, c.lastAutoRepushedAt);
    }
    const prev = seenAutoRepushAtRef.current;
    if (prev) {
      next.forEach((ts, id) => {
        if (prev.get(id) !== ts) pushedCount += 1;
      });
    }
    seenAutoRepushAtRef.current = next;
    if (pushedCount > 0 && prev) {
      toast({
        title: "Auto-pushet til kopier",
        description: `${pushedCount} kop${pushedCount === 1 ? "i" : "ier"} ble oppdatert automatisk fra kilden`,
      });
    }
  }, [data, toast]);

  // Task #1527 — Burst-deteksjon basert på `selfUpdatedAt`. Kjører på hver
  // poll og reagerer både når auto-sync er på og når den er pauset.
  const isPausedNow = data?.selfAutoRepushPaused === true;
  const isSourceRow = !data?.source && (data?.clones?.length ?? 0) > 0;
  useEffect(() => {
    const sUpdated = data?.selfUpdatedAt ?? null;
    if (!sUpdated) return;
    const prev = seenSelfUpdatedAtRef.current;
    if (prev === null) {
      // Første observasjon — bare etabler baseline, ikke tell som save.
      seenSelfUpdatedAtRef.current = sUpdated;
      return;
    }
    if (prev === sUpdated) return;
    seenSelfUpdatedAtRef.current = sUpdated;

    // Ny lagring registrert. Oppdater både inaktivitets-klokken og
    // burst-vinduet.
    const now = Date.now();
    setLastActivityAt(now);
    saveBurstRef.current = [
      ...saveBurstRef.current.filter((t) => now - t < SAVE_BURST_WINDOW_MS),
      now,
    ];

    if (!isSourceRow || isPausedNow) return;

    const burst = saveBurstRef.current.length >= SAVE_BURST_THRESHOLD;
    if (!burst) return;

    // Task #1536 — Mål burst-størrelse og -varighet ved trigger-tidspunktet
    // for telemetri (gjelder både auto-trigger og prompt-vises).
    const burstCount = saveBurstRef.current.length;
    const burstSpanMs = burstCount > 0
      ? saveBurstRef.current[burstCount - 1] - saveBurstRef.current[0]
      : 0;

    if (autoPausePref) {
      wasAutoPausedRef.current = true;
      suppressNextPauseToastRef.current = true;
      pauseMutation.mutate(true);
      logAutoPauseEvent("auto_pause_auto_triggered", { burstCount, burstSpanMs });
      toast({
        title: "Auto-sync pauset automatisk",
        description: `Du har lagret ${burstCount} ganger på kort tid. Slås på igjen etter ${Math.round(AUTO_PAUSE_EXPIRY_MS / 60000)} min uten nye lagringer.`,
      });
      saveBurstRef.current = [];
    } else {
      // Task #1536 — Logg kun når prompten faktisk går fra skjult til vist.
      // Hvis editor fortsetter å lagre mens prompten er åpen vil burst-
      // betingelsen treffe på hver poll, men telemetrien skal kun telle
      // én "shown" pr. faktisk visning — ellers blåser frekvens-tallene
      // opp og tuningen baseres på feil grunnlag.
      if (!showAutoPausePrompt) {
        logAutoPauseEvent("auto_pause_prompt_shown", { burstCount, burstSpanMs });
        setShowAutoPausePrompt(true);
      }
    }
    // pauseMutation er stabil (useMutation), så vi inkluderer den ikke i deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.selfUpdatedAt, isPausedNow, isSourceRow, autoPausePref, toast, showAutoPausePrompt, logAutoPauseEvent]);

  // Task #1527 — Inaktivitets-basert auto-resume. Timeren restartes hver
  // gang `lastActivityAt` endrer seg (dvs. ny lagring observert), slik at
  // editor som fortsatt jobber under pausen ikke får auto-sync slått på
  // midt i en omskrivning. Manuell «Slå på igjen» (eller manuell pause)
  // nullstiller wasAutoPausedRef i sine egne handlere.
  useEffect(() => {
    if (!isPausedNow || !wasAutoPausedRef.current) return;
    const timer = window.setTimeout(() => {
      wasAutoPausedRef.current = false;
      saveBurstRef.current = [];
      suppressNextPauseToastRef.current = true;
      pauseMutation.mutate(false);
      toast({
        title: "Auto-sync gjenopptatt",
        description: `Ingen nye lagringer på ${Math.round(AUTO_PAUSE_EXPIRY_MS / 60000)} min — auto-sync er slått på igjen.`,
      });
    }, AUTO_PAUSE_EXPIRY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPausedNow, lastActivityAt]);

  // Task #1527 — Skjul prompten så snart pause faktisk slår inn.
  useEffect(() => {
    if (isPausedNow && showAutoPausePrompt) setShowAutoPausePrompt(false);
  }, [isPausedNow, showAutoPausePrompt]);

  const repushMutation = useMutation({
    mutationFn: async () => {
      const url = entityType === "article"
        ? `/api/admin/cross-front/articles/${entityId}/repush`
        : entityType === "flow"
          ? `/api/admin/cross-front/flows/${entityId}/repush`
          : `/api/admin/cross-front/campaigns/${entityId}/repush`;
      return fetchJson<{ success: boolean; updatedIds: string[] }>(url, {
        method: "POST",
        body: JSON.stringify({}),
      });
    },
    onSuccess: (res) => {
      const n = res.updatedIds.length;
      toast({ title: "Re-pusher fullført", description: `${n} kop${n === 1 ? "i" : "ier"} oppdatert` });
      qc.invalidateQueries({ queryKey: [clonesUrl] });
    },
    onError: (err: Error) => {
      toast({ title: "Re-push feilet", description: err.message, variant: "destructive" });
    },
  });

  // Task #1492 — Pause/gjenoppta auto-sync på kilden. Treffes fra knappen
  // ved siden av «Re-push»; mens pauset hopper auto-repush over alle
  // kopier uavhengig av per-kopi `autoRepush`-flagg.
  const pauseMutation = useMutation({
    mutationFn: async (paused: boolean) => {
      const url = entityType === "article"
        ? `/api/admin/cross-front/articles/${entityId}/auto-repush-paused`
        : entityType === "flow"
          ? `/api/admin/cross-front/flows/${entityId}/auto-repush-paused`
          : `/api/admin/cross-front/campaigns/${entityId}/auto-repush-paused`;
      return fetchJson<{ success: boolean; autoRepushPaused: boolean }>(url, {
        method: "PATCH",
        body: JSON.stringify({ paused }),
      });
    },
    onSuccess: (res) => {
      // Task #1527 — Når pause er trigget automatisk (eller auto-resume),
      // viser burst-effekten en mer informativ toast; undertrykk standard
      // pauseMutation-toast for å unngå dobbel-varsling.
      if (suppressNextPauseToastRef.current) {
        suppressNextPauseToastRef.current = false;
      } else {
        toast({
          title: res.autoRepushPaused ? "Auto-sync pauset" : "Auto-sync gjenopptatt",
          description: res.autoRepushPaused
            ? "Lagringer på kilden forplantes ikke til kopier før du slår på igjen"
            : "Lagringer på kilden vil igjen pushes til kopier med auto-sync",
        });
      }
      qc.invalidateQueries({ queryKey: [clonesUrl] });
    },
    onError: (err: Error) => {
      // Hvis vi forsøkte å undertrykke en toast som aldri ble vist (fordi
      // mutationen feilet), nullstill flagget så neste pause ikke blir
      // taus ved en feil.
      suppressNextPauseToastRef.current = false;
      toast({ title: "Kunne ikke endre pause-status", description: err.message, variant: "destructive" });
    },
  });

  // Task #1086 — Auto-repush-toggle per kopi.
  const autoRepushMutation = useMutation({
    mutationFn: async ({ cloneId, enabled }: { cloneId: string; enabled: boolean }) => {
      const url = entityType === "article"
        ? `/api/admin/cross-front/articles/${cloneId}/auto-repush`
        : entityType === "flow"
          ? `/api/admin/cross-front/flows/${cloneId}/auto-repush`
          : `/api/admin/cross-front/campaigns/${cloneId}/auto-repush`;
      return fetchJson<{ success: boolean; autoRepush: boolean }>(url, {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      });
    },
    onSuccess: (res) => {
      toast({
        title: res.autoRepush ? "Auto-sync slått på" : "Auto-sync slått av",
        description: res.autoRepush
          ? "Kopien oppdateres automatisk når kilden lagres"
          : "Kopien må re-pushes manuelt",
      });
      qc.invalidateQueries({ queryKey: [clonesUrl] });
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke oppdatere auto-sync", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) return null;

  const clones = data?.clones ?? [];
  const source = data?.source ?? null;
  const isPaused = data?.selfAutoRepushPaused === true;
  // Pause-knapp vises kun på kilde-rader (ikke på kopier — der er `source`
  // satt) og bare når det finnes minst én kopi som ville blitt pushet.
  const showPauseControls = !source && clones.length > 0;
  const frontNameById = new Map((fronts ?? []).map((f) => [f.id, f.name]));

  return (
    <div className="space-y-2" data-testid="panel-cross-front-sync">
      {/* Task #1492 — Pause-banner: vises når editor har pauset auto-sync
          på kilden. «Slå på igjen»-knappen kaller PATCH-endepunktet. */}
      {isPaused && showPauseControls && (
        <div
          className="text-[11px] text-amber-900 bg-amber-100 border border-amber-300 px-2 py-1.5 flex items-start gap-1.5"
          data-testid="banner-auto-sync-paused"
        >
          <Pause size={12} className="mt-0.5 flex-shrink-0" />
          <div className="flex-1">
            <div className="font-semibold">Auto-sync er pauset</div>
            <div className="text-amber-800">
              Lagringer på denne kilden forplantes ikke til kopier før du slår på igjen.
            </div>
          </div>
          <button
            onClick={() => {
              // Task #1527 — Manuell «Slå på igjen» nullstiller burst- og
              // auto-trigger-tilstanden så timeren ikke fyrer på toppen.
              wasAutoPausedRef.current = false;
              saveBurstRef.current = [];
              pauseMutation.mutate(false);
            }}
            disabled={pauseMutation.isPending}
            className="text-[10px] uppercase tracking-wider px-2 py-1 border border-amber-400 text-amber-900 hover:bg-amber-50 disabled:opacity-60 flex items-center gap-1"
            data-testid="button-resume-auto-sync"
          >
            {pauseMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Play size={10} />}
            Slå på igjen
          </button>
        </div>
      )}

      {source && (
        <div
          className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1.5 flex items-start gap-1.5"
          data-testid="badge-synced-from"
        >
          <span className="text-[9px] uppercase tracking-wider font-semibold mt-0.5">Synket fra</span>
          <span className="flex-1">
            {entityType === "article" ? "artikkel" : entityType === "flow" ? "flow" : "kampanje"} på{" "}
            <strong>{frontNameById.get(source.frontId ?? "") ?? "ukjent front"}</strong>
          </span>
        </div>
      )}

      <div className="bg-white border border-stone-200 p-3">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-[10px] uppercase tracking-wide text-stone-400 font-medium">
            Front-publisering
          </h4>
          <span className="text-[10px] text-stone-500" data-testid="text-clone-count">
            {clones.length} kop{clones.length === 1 ? "i" : "ier"}
          </span>
        </div>

        {clones.length > 0 && (
          <ul className="space-y-1.5 mb-2">
            {clones.map((c) => {
              const checked = c.autoRepush === true;
              // Task #1231 — Vis advarsel hvis kopien er endret lokalt siden
              // forrige push. Auto-sync vil da hoppe over kopien for å unngå
              // å overskrive partner-redaktørens endringer; editor må bruke
              // "Re-push" manuelt for å overstyre.
              const updatedAtMs = c.updatedAt ? new Date(c.updatedAt).getTime() : null;
              const lastPushMs = c.lastAutoRepushedAt ? new Date(c.lastAutoRepushedAt).getTime() : null;
              // NULL baseline behandles konservativt som "diverget" (matcher
              // server-siden i hasLocalEditsSinceLastPush).
              const hasLocalEdits = checked && (
                lastPushMs === null
                  ? c.updatedAt != null
                  : updatedAtMs !== null && updatedAtMs > lastPushMs + 1000
              );
              return (
                <li
                  key={c.id}
                  className="text-[11px] text-stone-700 flex flex-col gap-1"
                  data-testid={`row-clone-${c.id}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate flex-1">{frontNameById.get(c.frontId ?? "") ?? "ukjent front"}</span>
                    <label
                      className="flex items-center gap-1 text-[10px] text-stone-500 cursor-pointer select-none whitespace-nowrap"
                      title="Push automatisk til denne kopien når kilden lagres"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={autoRepushMutation.isPending}
                        onChange={(e) => autoRepushMutation.mutate({ cloneId: c.id, enabled: e.target.checked })}
                        className="h-3 w-3 accent-stone-900"
                        data-testid={`toggle-auto-repush-${c.id}`}
                      />
                      Auto-sync
                    </label>
                  </div>
                  {hasLocalEdits && (
                    <div
                      className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-1 flex items-start gap-1"
                      data-testid={`warning-local-edits-${c.id}`}
                    >
                      <AlertTriangle size={10} className="mt-0.5 flex-shrink-0" />
                      <span>
                        Endret lokalt siden forrige push — auto-sync hopper over.
                        Bruk «Re-push» for å overstyre.
                      </span>
                    </div>
                  )}
                  {/* Task #1230 — Per-kopi tidsstempel for siste auto-sync. */}
                  {c.lastAutoRepushedAt && (
                    <span
                      className="text-[10px] text-emerald-700 flex items-center gap-1 ml-0"
                      data-testid={`text-last-auto-repush-${c.id}`}
                    >
                      <RefreshCw size={9} />
                      Sist auto-synket: {formatAutoRepushTimestamp(c.lastAutoRepushedAt)}
                    </span>
                  )}
                  {/* Task #1493 — Diff-oppsummering: hvilke felter ble faktisk
                      overskrevet ved siste auto-sync. Skjules hvis vi ikke har
                      data (gamle audit-rader uten changedFields). */}
                  {c.lastAutoRepushedAt && c.lastChangedFields && c.lastChangedFields.length > 0 && (
                    <span
                      className="text-[10px] text-stone-500 ml-3.5"
                      data-testid={`text-last-changed-fields-${c.id}`}
                      title={c.lastChangedFields.join(", ")}
                    >
                      Sist synket: {formatChangedFields(c.lastChangedFields)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-col gap-1.5">
          <button
            onClick={onOpenPublishDialog}
            className="w-full text-xs px-2.5 py-1.5 border border-stone-300 hover:border-stone-500 text-stone-800"
            data-testid="button-open-publish-dialog"
          >
            Publiser til flere fronter
          </button>
          {clones.length > 0 && (
            <button
              onClick={() => repushMutation.mutate()}
              disabled={repushMutation.isPending}
              className="w-full text-xs px-2.5 py-1.5 border border-amber-300 text-amber-800 hover:bg-amber-50 disabled:opacity-60 flex items-center justify-center gap-1.5"
              data-testid="button-repush-clones"
              title="Push gjeldende innhold til alle kopier (overstyrer ikke per-front title/slug/bilde)"
            >
              {repushMutation.isPending && <Loader2 size={11} className="animate-spin" />}
              Re-push til {clones.length} kop{clones.length === 1 ? "i" : "ier"}
            </button>
          )}
          {/* Task #1492 — Pause-knapp på kilden. Vises bare når dette er en
              kilde-rad og det finnes minst én kopi. Når pauset vises i stedet
              banneret med «Slå på igjen»-knappen øverst i panelet. */}
          {showPauseControls && !isPaused && (
            <button
              onClick={() => {
                // Task #1527 — Manuell pause skal ikke utløpe automatisk;
                // nullstill auto-trigger-flagget før vi kaller mutationen.
                wasAutoPausedRef.current = false;
                saveBurstRef.current = [];
                pauseMutation.mutate(true);
              }}
              disabled={pauseMutation.isPending}
              className="w-full text-xs px-2.5 py-1.5 border border-stone-300 text-stone-700 hover:border-stone-500 disabled:opacity-60 flex items-center justify-center gap-1.5"
              data-testid="button-pause-auto-sync"
              title="Stopp auto-sync til alle kopier midlertidig — bruk dette når du jobber med en større omskrivning"
            >
              {pauseMutation.isPending ? <Loader2 size={11} className="animate-spin" /> : <Pause size={11} />}
              Pause auto-sync
            </button>
          )}

          {/* Task #1527 — In-line burst-prompt + bruker-preferanse for å
              alltid auto-pause når lagrings-frekvensen er høy. Vises kun
              på kilde-rader (ikke på kopier) og kun når auto-sync ikke
              allerede er pauset. */}
          {showPauseControls && !isPaused && showAutoPausePrompt && (
            <div
              className="text-[11px] text-stone-800 bg-sky-50 border border-sky-300 px-2 py-1.5 flex flex-col gap-1.5"
              data-testid="prompt-auto-pause-burst"
            >
              <div className="flex items-start gap-1.5">
                <Zap size={12} className="mt-0.5 flex-shrink-0 text-sky-700" />
                <div className="flex-1">
                  <div className="font-semibold text-sky-900">Du lagrer ofte akkurat nå</div>
                  <div className="text-stone-700">
                    Vil du pause auto-sync mens du jobber? Den slås på igjen automatisk
                    etter {Math.round(AUTO_PAUSE_EXPIRY_MS / 60000)} min uten lagringer.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 ml-5">
                <button
                  onClick={() => {
                    wasAutoPausedRef.current = true;
                    saveBurstRef.current = [];
                    setShowAutoPausePrompt(false);
                    logAutoPauseEvent("auto_pause_prompt_accepted");
                    pauseMutation.mutate(true);
                  }}
                  disabled={pauseMutation.isPending}
                  className="text-[10px] uppercase tracking-wider px-2 py-1 border border-sky-500 bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-60 flex items-center gap-1"
                  data-testid="button-accept-auto-pause-prompt"
                >
                  {pauseMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Pause size={10} />}
                  Pause auto-sync
                </button>
                <button
                  onClick={() => {
                    // «Ikke nå» — skjul prompten og nullstill burst-vinduet
                    // så vi ikke spør på nytt før det bygger seg opp igjen.
                    saveBurstRef.current = [];
                    setShowAutoPausePrompt(false);
                    logAutoPauseEvent("auto_pause_prompt_dismissed");
                  }}
                  className="text-[10px] uppercase tracking-wider px-2 py-1 border border-stone-300 text-stone-700 hover:border-stone-500"
                  data-testid="button-dismiss-auto-pause-prompt"
                >
                  Ikke nå
                </button>
              </div>
            </div>
          )}

          {showPauseControls && (
            <label
              className="flex items-center gap-1.5 text-[10px] text-stone-500 cursor-pointer select-none mt-0.5"
              title="Når på: pauses auto-sync automatisk uten å spørre når du lagrer ofte"
            >
              <input
                type="checkbox"
                checked={autoPausePref}
                onChange={(e) => setAutoPausePref(e.target.checked)}
                className="h-3 w-3 accent-stone-900"
                data-testid="toggle-auto-pause-pref"
              />
              Pause auto-sync automatisk ved hyppige lagringer
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
