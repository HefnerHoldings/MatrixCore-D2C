import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

interface AutopilotStatus {
  active: boolean;
  articlesThisWeek: number;
  targetPerWeek: number;
  nextPublishDate: string | null;
  publishDays: string[];
  generationHour: number;
  missingRequirements: string[];
  hasImageKey: boolean;
}

interface PipelineSettings {
  id: string;
  articlesPerWeek: number;
  focusKeywords: string | null;
  focusTopics: string | null;
  defaultTone: string;
  defaultAudience: string;
  defaultLength: string;
  autoGenerateProposals: boolean;
  styleGuide: string | null;
  publishDays: string | null;
  categoryDistribution: string | null;
  reviewerEmail: string | null;
  reviewerName: string | null;
  brandMentionLevel: string;
  imagePreference: string;
  maxRevisionRounds: number;
  generationHour: number;
  daysBeforePublish: number;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

const DAYS_OF_WEEK = [
  { key: "monday", label: "Mandag" },
  { key: "tuesday", label: "Tirsdag" },
  { key: "wednesday", label: "Onsdag" },
  { key: "thursday", label: "Torsdag" },
  { key: "friday", label: "Fredag" },
  { key: "saturday", label: "Lørdag" },
  { key: "sunday", label: "Søndag" },
];

export function ContentSettingsTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeSection, setActiveSection] = useState("schedule");

  const [articlesPerWeek, setArticlesPerWeek] = useState(3);
  const [publishDays, setPublishDays] = useState<string[]>([]);
  const [daysBeforePublish, setDaysBeforePublish] = useState(3);
  const [generationHour, setGenerationHour] = useState(6);

  const [defaultTone, setDefaultTone] = useState("informativ");
  const [defaultAudience, setDefaultAudience] = useState("Norske kvinner 25-55 år");
  const [defaultLength, setDefaultLength] = useState("medium");
  const [brandMentionLevel, setBrandMentionLevel] = useState("subtil");
  const [imagePreference, setImagePreference] = useState("stock");

  const [categoryDistribution, setCategoryDistribution] = useState<Record<string, number>>({});

  const [reviewerEmail, setReviewerEmail] = useState("");
  const [reviewerName, setReviewerName] = useState("");
  const [maxRevisionRounds, setMaxRevisionRounds] = useState(3);

  const [styleGuide, setStyleGuide] = useState("");

  const [focusKeywords, setFocusKeywords] = useState("");
  const [focusTopics, setFocusTopics] = useState("");

  const { data: settings, isLoading } = useQuery<PipelineSettings>({
    queryKey: ["pipeline-settings"],
    queryFn: () => apiRequest<PipelineSettings>("/api/admin/pipeline-settings"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  useEffect(() => {
    if (settings) {
      setArticlesPerWeek(settings.articlesPerWeek);
      setPublishDays(settings.publishDays ? JSON.parse(settings.publishDays) : []);
      setDaysBeforePublish(settings.daysBeforePublish);
      setGenerationHour(settings.generationHour);
      setDefaultTone(settings.defaultTone);
      setDefaultAudience(settings.defaultAudience);
      setDefaultLength(settings.defaultLength);
      setBrandMentionLevel(settings.brandMentionLevel);
      setImagePreference(settings.imagePreference);
      setCategoryDistribution(settings.categoryDistribution ? JSON.parse(settings.categoryDistribution) : {});
      setReviewerEmail(settings.reviewerEmail || "");
      setReviewerName(settings.reviewerName || "");
      setMaxRevisionRounds(settings.maxRevisionRounds);
      setStyleGuide(settings.styleGuide || "");
      setFocusKeywords(settings.focusKeywords || "");
      setFocusTopics(settings.focusTopics || "");
    }
  }, [settings]);

  const { data: autopilotStatus, isLoading: autopilotLoading } = useQuery<AutopilotStatus>({
    queryKey: ["autopilot-status"],
    queryFn: () => apiRequest<AutopilotStatus>("/api/admin/pipeline/autopilot-status"),
    refetchInterval: 30000,
  });

  const toggleAutopilotMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/autopilot/toggle", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      toast({ title: "Autopilot oppdatert" });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/autopilot/run-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      toast({ title: "Autopilot kjørt", description: "Sjekk plan-elementer for resultater." });
    },
    onError: (err: Error) => {
      toast({ title: "Feil", description: err.message, variant: "destructive" });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (data: any) =>
      apiRequest("/api/admin/pipeline-settings", {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      toast({ title: "Innstillinger lagret", description: "Endringene er oppdatert." });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved lagring", description: err.message, variant: "destructive" });
    },
  });

  const handleSave = () => {
    saveMutation.mutate({
      articlesPerWeek,
      publishDays: JSON.stringify(publishDays),
      daysBeforePublish,
      generationHour,
      defaultTone,
      defaultAudience,
      defaultLength,
      brandMentionLevel,
      imagePreference,
      categoryDistribution: JSON.stringify(categoryDistribution),
      reviewerEmail: reviewerEmail || null,
      reviewerName: reviewerName || null,
      maxRevisionRounds,
      styleGuide: styleGuide || null,
      focusKeywords: focusKeywords || null,
      focusTopics: focusTopics || null,
    });
  };

  const toggleDay = (day: string) => {
    setPublishDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const categoryTotal = useMemo(
    () => Object.values(categoryDistribution).reduce((sum, v) => sum + v, 0),
    [categoryDistribution]
  );

  const updateCategoryPct = (slug: string, value: number) => {
    setCategoryDistribution((prev) => ({ ...prev, [slug]: Math.max(0, Math.min(100, value)) }));
  };

  const sections = [
    { id: "schedule", label: "Publiseringsplan" },
    { id: "content", label: "Innholdsinnstillinger" },
    { id: "categories", label: "Kategorifordeling" },
    { id: "review", label: "Gjennomgang" },
    { id: "styleguide", label: "Stilguide" },
    { id: "focus", label: "Fokusområder" },
  ];

  if (isLoading) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6" data-testid="panel-content-settings-loading">
        <div className="animate-pulse space-y-4">
          <div className="h-7 w-48 bg-stone-200 rounded" />
          <div className="h-4 w-72 bg-stone-100 rounded" />
          <div className="h-64 bg-stone-50 rounded" />
        </div>
      </div>
    );
  }

  const autopilotActive = autopilotStatus?.active ?? false;
  const criticalMissing = (autopilotStatus?.missingRequirements ?? []).filter(r => !r.includes("valgfritt"));
  const isReady = autopilotActive && criticalMissing.length === 0;

  return (
    <div data-testid="panel-content-settings">
      {!autopilotLoading && autopilotStatus && (
        <div
          className={`rounded-xl border p-4 mb-6 ${
            isReady
              ? "bg-emerald-50 border-emerald-200"
              : autopilotActive
              ? "bg-amber-50 border-amber-200"
              : "bg-stone-50 border-stone-200"
          }`}
          data-testid="panel-autopilot-status"
        >
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-3 h-3 rounded-full ${
                  isReady ? "bg-emerald-500 animate-pulse" : autopilotActive ? "bg-amber-500" : "bg-stone-400"
                }`}
              />
              <div>
                <p className={`font-medium text-sm ${isReady ? "text-emerald-800" : autopilotActive ? "text-amber-800" : "text-stone-700"}`}>
                  {isReady
                    ? `Automatisk produksjon er aktiv`
                    : autopilotActive
                    ? "Automatikken er på, men ikke klar"
                    : "Automatisk produksjon er deaktivert"}
                </p>
                <p className="text-xs text-stone-500 mt-0.5">
                  {isReady && (
                    <>
                      {autopilotStatus.articlesThisWeek} av {autopilotStatus.targetPerWeek} artikler denne uken
                      {autopilotStatus.nextPublishDate && (
                        <> · Neste: {new Date(autopilotStatus.nextPublishDate).toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long" })}</>
                      )}
                      {autopilotStatus.hasImageKey && <> · Bilder aktivert</>}
                    </>
                  )}
                  {autopilotActive && criticalMissing.length > 0 && (
                    <>Mangler: {criticalMissing.join(", ")}</>
                  )}
                  {!autopilotActive && "Konfigurer innstillingene nedenfor og aktiver automatikken"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {autopilotActive && (
                <button
                  onClick={() => runNowMutation.mutate()}
                  disabled={runNowMutation.isPending || criticalMissing.length > 0}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-stone-200 rounded-lg hover:bg-stone-50 disabled:opacity-50 transition-colors"
                  data-testid="button-run-now"
                >
                  {runNowMutation.isPending ? "Kjører..." : "Kjør nå"}
                </button>
              )}
              <button
                onClick={() => toggleAutopilotMutation.mutate()}
                disabled={toggleAutopilotMutation.isPending}
                className={`px-4 py-1.5 text-xs font-medium rounded-lg transition-colors disabled:opacity-50 ${
                  autopilotActive
                    ? "bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
                    : "bg-emerald-600 text-white hover:bg-emerald-700"
                }`}
                data-testid="button-toggle-autopilot"
              >
                {toggleAutopilotMutation.isPending
                  ? "..."
                  : autopilotActive
                  ? "Stopp automatikken"
                  : "Start automatikken"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">Innholdsproduksjon – Innstillinger</h2>
          <p className="text-sm text-stone-500 mt-1">Konfigurer pipeline for automatisert innholdsproduksjon</p>
        </div>
        <button
          onClick={handleSave}
          disabled={saveMutation.isPending}
          className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50 transition-colors"
          data-testid="button-save-settings"
        >
          {saveMutation.isPending ? "Lagrer..." : "Lagre innstillinger"}
        </button>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {sections.map((s) => (
          <button
            key={s.id}
            onClick={() => setActiveSection(s.id)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              activeSection === s.id
                ? "bg-[#D4AF37] text-[#1C1C1C]"
                : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid={`button-section-${s.id}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl shadow-sm p-6">
        {activeSection === "schedule" && (
          <div data-testid="section-schedule">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Publiseringsplan</h3>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Artikler per uke</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={articlesPerWeek}
                  onChange={(e) => setArticlesPerWeek(Math.max(1, Math.min(10, parseInt(e.target.value) || 1)))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-articles-per-week"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Dager før publisering for generering</label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={daysBeforePublish}
                  onChange={(e) => setDaysBeforePublish(Math.max(1, Math.min(7, parseInt(e.target.value) || 3)))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-days-before-publish"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Generer artikler klokken</label>
                <select
                  value={generationHour}
                  onChange={(e) => setGenerationHour(parseInt(e.target.value))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-generation-hour"
                >
                  {[5, 6, 7, 8, 9].map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, "0")}:00
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border-t border-stone-100 pt-6 mt-6">
              <label className="text-sm font-medium text-stone-700 block mb-3">Publiseringsdager</label>
              <div className="flex flex-wrap gap-3">
                {DAYS_OF_WEEK.map((day) => (
                  <label
                    key={day.key}
                    className="flex items-center gap-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={publishDays.includes(day.key)}
                      onChange={() => toggleDay(day.key)}
                      className="rounded border-stone-300 text-[#D4AF37] focus:ring-[#D4AF37]"
                      data-testid={`checkbox-day-${day.key}`}
                    />
                    <span className="text-sm text-stone-700">{day.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeSection === "content" && (
          <div data-testid="section-content">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Innholdsinnstillinger</h3>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard tone</label>
                <input
                  type="text"
                  value={defaultTone}
                  onChange={(e) => setDefaultTone(e.target.value)}
                  placeholder="informativ"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-default-tone"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard målgruppe</label>
                <input
                  type="text"
                  value={defaultAudience}
                  onChange={(e) => setDefaultAudience(e.target.value)}
                  placeholder="Norske kvinner 25-55 år"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-default-audience"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard lengde</label>
                <select
                  value={defaultLength}
                  onChange={(e) => setDefaultLength(e.target.value)}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-default-length"
                >
                  <option value="short">Kort</option>
                  <option value="medium">Medium</option>
                  <option value="long">Lang</option>
                </select>
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Merkevarenivå</label>
                <select
                  value={brandMentionLevel}
                  onChange={(e) => setBrandMentionLevel(e.target.value)}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-brand-mention-level"
                >
                  <option value="ingen">Ingen</option>
                  <option value="subtil">Subtil</option>
                  <option value="moderat">Moderat</option>
                  <option value="fremtredende">Fremtredende</option>
                </select>
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Bildepreferanse</label>
                <select
                  value={imagePreference}
                  onChange={(e) => setImagePreference(e.target.value)}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-image-preference"
                >
                  <option value="stock">Stockbilder</option>
                  <option value="ai">AI-genererte</option>
                  <option value="none">Ingen</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {activeSection === "categories" && (
          <div data-testid="section-categories">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-2">Kategorifordeling</h3>
            <p className="text-sm text-stone-500 mb-4">Angi hvor stor andel av artiklene som skal fordeles til hver kategori.</p>

            {categories.length === 0 ? (
              <p className="text-sm text-stone-500 italic">Ingen kategorier funnet. Opprett kategorier først.</p>
            ) : (
              <div className="space-y-4">
                {categories.map((cat) => (
                  <div key={cat.id} className="flex items-center gap-4">
                    <span className="text-sm text-stone-700 w-40 truncate">{cat.name}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={categoryDistribution[cat.slug] || 0}
                      onChange={(e) => updateCategoryPct(cat.slug, parseInt(e.target.value))}
                      className="flex-1 accent-[#D4AF37]"
                      data-testid={`slider-category-${cat.slug}`}
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={categoryDistribution[cat.slug] || 0}
                      onChange={(e) => updateCategoryPct(cat.slug, parseInt(e.target.value) || 0)}
                      className="border border-stone-200 rounded-lg px-2 py-1 text-sm w-16 text-center"
                      data-testid={`input-category-${cat.slug}`}
                    />
                    <span className="text-sm text-stone-500">%</span>
                  </div>
                ))}

                <div className="border-t border-stone-100 pt-4 mt-4 flex items-center justify-between">
                  <span className="text-sm font-medium text-stone-700">Totalt</span>
                  <span
                    className={`text-sm font-bold ${categoryTotal === 100 ? "text-green-600" : "text-red-500"}`}
                    data-testid="text-category-total"
                  >
                    {categoryTotal}%
                  </span>
                </div>
                {categoryTotal !== 100 && categoryTotal > 0 && (
                  <p className="text-xs text-red-500" data-testid="text-category-warning">
                    Summen bør være 100%. Nåværende sum er {categoryTotal}%.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {activeSection === "review" && (
          <div data-testid="section-review">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Gjennomgangsinnstillinger</h3>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Anmelders e-post</label>
                <input
                  type="email"
                  value={reviewerEmail}
                  onChange={(e) => setReviewerEmail(e.target.value)}
                  placeholder="redaktor@eksempel.no"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-reviewer-email"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Anmelders navn</label>
                <input
                  type="text"
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  placeholder="Navn Navnesen"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-reviewer-name"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Maks revisjonsrunder</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={maxRevisionRounds}
                  onChange={(e) => setMaxRevisionRounds(Math.max(1, Math.min(10, parseInt(e.target.value) || 3)))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-max-revision-rounds"
                />
              </div>
            </div>
          </div>
        )}

        {activeSection === "styleguide" && (
          <div data-testid="section-styleguide">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Redaksjonell stilguide</h3>

            <textarea
              value={styleGuide}
              onChange={(e) => setStyleGuide(e.target.value)}
              rows={10}
              placeholder="Skriv din redaksjonelle stilguide her. Inkluder: Tone of voice, ordvalg, merkevareregler, EFSA-kompatible helsepåstander, strukturkrav..."
              className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full resize-y"
              data-testid="textarea-style-guide"
            />
            <p className="text-xs text-stone-500 mt-2">
              Denne guiden inkluderes i alle AI-genererte artikler som kontekst
            </p>
          </div>
        )}

        {activeSection === "focus" && (
          <div data-testid="section-focus">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Fokusområder</h3>

            <div className="space-y-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Fokus-nøkkelord (kommaseparert)</label>
                <input
                  type="text"
                  value={focusKeywords}
                  onChange={(e) => setFocusKeywords(e.target.value)}
                  placeholder="betakaroten, hudpleie, solbeskyttelse, kosttilskudd"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-focus-keywords"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Fokus-temaer (kommaseparert)</label>
                <input
                  type="text"
                  value={focusTopics}
                  onChange={(e) => setFocusTopics(e.target.value)}
                  placeholder="naturlig brunfarge, hudpleierutiner, sunn livsstil"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-focus-topics"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="mt-6 flex justify-end">
        <button
          onClick={handleSave}
          disabled={saveMutation.isPending}
          className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-6 py-2.5 text-sm font-medium disabled:opacity-50 transition-colors"
          data-testid="button-save-settings-bottom"
        >
          {saveMutation.isPending ? "Lagrer..." : "Lagre alle innstillinger"}
        </button>
      </div>
    </div>
  );
}
