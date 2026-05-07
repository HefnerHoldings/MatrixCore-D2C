import { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Plus, Megaphone, Target, Sparkles,
  Trash2, DollarSign,
  Users, Send, MessageSquare,
} from "lucide-react";
import type { FormState, ChatMessage } from "./AdsManagerTab-types";
import {
  CTA_OPTIONS, FRAMEWORK_OPTIONS, OBJECTIVE_OPTIONS, TONE_OPTIONS,
} from "./AdsManagerTab-types";
import {
  SectionPanel, TagInput,
} from "./AdsManagerTab-helpers";

export function AdBuilder({ formState, setFormState, editingCampaignId, onSaved, onCancel }: {
  formState: FormState; setFormState: React.Dispatch<React.SetStateAction<FormState>>;
  editingCampaignId: string | null;
  onSaved: (id: string) => void; onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: t("adsManager.builder.greeting", "Hei! La oss bygge en annonsekampanje for Royal Tan. Beskriv hva du vil oppnå, eller fyll ut skjemaet til venstre — jeg hjelper deg underveis. Du kan også be meg generere annonsetekster, foreslå målgrupper, eller optimalisere for lavere CPA.") },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    campaign: true, budget: false, targeting: true, creatives: true,
  });
  const [highlightedFields, setHighlightedFields] = useState<Set<string>>(new Set());
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, isAiLoading]);

  const toggleSection = (key: string) => {
    setExpandedSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const highlightField = (field: string) => {
    setHighlightedFields(prev => new Set(prev).add(field));
    setTimeout(() => {
      setHighlightedFields(prev => {
        const next = new Set(prev);
        next.delete(field);
        return next;
      });
    }, 2000);
  };

  const applyUpdates = (updates: Record<string, unknown>) => {
    if (!updates) return;
    setFormState((prev: FormState) => {
      const next = { ...prev };
      const campaignUpdates = updates.campaign as Record<string, unknown> | undefined;
      if (campaignUpdates) {
        next.campaign = { ...prev.campaign };
        if (campaignUpdates.name) { next.campaign.name = campaignUpdates.name as string; highlightField("campaign.name"); }
        if (campaignUpdates.objective) { next.campaign.objective = campaignUpdates.objective as string; highlightField("campaign.objective"); }
        if (campaignUpdates.budget !== undefined) { next.campaign.budget = String(campaignUpdates.budget); highlightField("campaign.budget"); }
        if (campaignUpdates.budgetType) { next.campaign.budgetType = campaignUpdates.budgetType as string; }
        if (campaignUpdates.notes) { next.campaign.notes = campaignUpdates.notes as string; highlightField("campaign.notes"); }
      }
      const targetingUpdates = updates.targeting as Record<string, unknown> | undefined;
      if (targetingUpdates) {
        next.targeting = { ...prev.targeting };
        if (targetingUpdates.ageMin !== undefined) { next.targeting.ageMin = targetingUpdates.ageMin as number; highlightField("targeting.age"); }
        if (targetingUpdates.ageMax !== undefined) { next.targeting.ageMax = targetingUpdates.ageMax as number; highlightField("targeting.age"); }
        if (targetingUpdates.gender) { next.targeting.gender = targetingUpdates.gender as string; highlightField("targeting.gender"); }
        if (targetingUpdates.locations) { next.targeting.locations = targetingUpdates.locations as string[]; highlightField("targeting.locations"); }
        if (targetingUpdates.interests) { next.targeting.interests = targetingUpdates.interests as string[]; highlightField("targeting.interests"); }
        if (targetingUpdates.customAudience) { next.targeting.customAudience = targetingUpdates.customAudience as string; }
      }
      if (updates.variants) {
        next.variants = updates.variants as FormState["variants"];
        highlightField("variants");
        if (!expandedSections.creatives) {
          setExpandedSections(p => ({ ...p, creatives: true }));
        }
      }
      if (updates.copyFramework) { next.copyFramework = updates.copyFramework as string; highlightField("copyFramework"); }
      if (updates.tone) { next.tone = updates.tone as string; highlightField("tone"); }
      return next;
    });
  };

  const sendMessage = async () => {
    const msg = chatInput.trim();
    if (!msg || isAiLoading) return;

    const userMsg: ChatMessage = { role: "user", content: msg };
    const newMessages = [...chatMessages, userMsg];
    setChatMessages(newMessages);
    setChatInput("");
    setIsAiLoading(true);

    try {
      const result = await apiRequest<{ reply: string; updates?: Record<string, unknown> }>("/api/admin/ads/chat", {
        method: "POST",
        body: JSON.stringify({ messages: newMessages, formState }),
        headers: { "Content-Type": "application/json" },
      });

      setChatMessages(prev => [...prev, { role: "assistant", content: result.reply }]);
      if (result.updates) {
        applyUpdates(result.updates);
      }
    } catch (e) {
      setChatMessages(prev => [...prev, { role: "assistant", content: t("adsManager.builder.chatError", "Beklager, noe gikk galt. Prøv igjen.") }]);
    } finally {
      setIsAiLoading(false);
    }
  };

  const sendQuickAction = (text: string) => {
    setChatInput(text);
    setTimeout(() => {
      setChatInput(text);
      const textarea = chatInputRef.current;
      if (textarea) {
        textarea.focus();
      }
    }, 50);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        editingCampaignId,
        campaign: {
          ...formState.campaign,
          budget: formState.campaign.budget ? parseInt(formState.campaign.budget) : null,
        },
        targeting: formState.targeting,
        variants: formState.variants,
        copyFramework: formState.copyFramework,
        tone: formState.tone,
      };
      return apiRequest<{ campaign: { id: string } }>("/api/admin/ads/builder/save", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: (data) => {
      onSaved(data.campaign.id);
    },
  });

  const updateVariant = (index: number, field: string, value: string) => {
    setFormState((prev: FormState) => {
      const variants = [...prev.variants];
      variants[index] = { ...variants[index], [field]: value };
      return { ...prev, variants };
    });
  };

  const addVariant = () => {
    const labels = "ABCDEFGHIJ";
    const nextLabel = labels[formState.variants.length] || String(formState.variants.length + 1);
    setFormState((prev: FormState) => ({
      ...prev,
      variants: [...prev.variants, { variantLabel: nextLabel, primaryText: "", headline: "", description: "", callToAction: "SHOP_NOW" }],
    }));
  };

  const removeVariant = (index: number) => {
    setFormState((prev: FormState) => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== index),
    }));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const fieldHighlight = (field: string) =>
    highlightedFields.has(field) ? "ring-2 ring-[#D4AF37] ring-offset-1 transition-all duration-500" : "transition-all";

  const canSave = formState.campaign.name.trim() && formState.variants.length > 0;

  return (
    <div className="flex gap-4 h-[calc(100vh-200px)] min-h-[600px]" data-testid="ad-builder">
      <div className="w-[58%] overflow-y-auto pr-2 space-y-3">
        <SectionPanel title={t("adsManager.builder.sectionCampaign", "Kampanjeinformasjon")} icon={Megaphone} sectionKey="campaign" expanded={expandedSections.campaign} onToggle={toggleSection}>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.campaignNameRequired", "Kampanjenavn *")}</label>
              <input value={formState.campaign.name} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, name: e.target.value } })} placeholder={t("adsManager.builder.campaignNamePlaceholder", "F.eks. Sommerkampanje Q2 2026")} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("campaign.name")}`} data-testid="input-campaign-name" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.objectiveLabel", "Mål")}</label>
                <select value={formState.campaign.objective} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, objective: e.target.value } })} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("campaign.objective")}`} data-testid="select-objective">
                  {OBJECTIVE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.statusLabel", "Status")}</label>
                <select value="draft" className="w-full px-3 py-2 border border-stone-300 rounded-none text-sm bg-stone-50" disabled>
                  <option value="draft">{t("adsManager.builder.draft", "Utkast")}</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.notesLabel", "Beskrivelse")}</label>
              <textarea value={formState.campaign.notes} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, notes: e.target.value } })} rows={2} placeholder={t("adsManager.builder.notesPlaceholder", "Kampanjens mål og strategi...")} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("campaign.notes")}`} data-testid="input-notes" />
            </div>
          </div>
        </SectionPanel>

        <SectionPanel title={t("adsManager.builder.sectionBudget", "Budsjett & Tidsplan")} icon={DollarSign} sectionKey="budget" expanded={expandedSections.budget} onToggle={toggleSection}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.budgetKr", "Budsjett (kr)")}</label>
                <input type="number" value={formState.campaign.budget} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, budget: e.target.value } })} placeholder={t("adsManager.builder.budgetPlaceholder", "500")} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("campaign.budget")}`} data-testid="input-budget" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.typeLabel", "Type")}</label>
                <select value={formState.campaign.budgetType} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, budgetType: e.target.value } })} className="w-full px-3 py-2 border border-stone-300 rounded-none text-sm">
                  <option value="daily">{t("adsManager.builder.daily", "Daglig")}</option>
                  <option value="lifetime">{t("adsManager.builder.lifetime", "Total")}</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.startDate", "Startdato")}</label>
                <input type="date" value={formState.campaign.startDate} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, startDate: e.target.value } })} className="w-full px-3 py-2 border border-stone-300 rounded-none text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.endDate", "Sluttdato")}</label>
                <input type="date" value={formState.campaign.endDate} onChange={e => setFormState({ ...formState, campaign: { ...formState.campaign, endDate: e.target.value } })} className="w-full px-3 py-2 border border-stone-300 rounded-none text-sm" />
              </div>
            </div>
          </div>
        </SectionPanel>

        <SectionPanel title={t("adsManager.builder.sectionTargeting", "Målgruppe")} icon={Users} sectionKey="targeting" expanded={expandedSections.targeting} onToggle={toggleSection}>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.ageFrom", "Alder fra")}</label>
                <input type="number" value={formState.targeting.ageMin} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, ageMin: parseInt(e.target.value) || 18 } })} min={18} max={65} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("targeting.age")}`} />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.ageTo", "Alder til")}</label>
                <input type="number" value={formState.targeting.ageMax} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, ageMax: parseInt(e.target.value) || 65 } })} min={18} max={65} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("targeting.age")}`} />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.gender", "Kjønn")}</label>
                <select value={formState.targeting.gender} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, gender: e.target.value } })} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("targeting.gender")}`}>
                  <option value="all">{t("adsManager.builder.genderAll", "Alle")}</option>
                  <option value="female">{t("adsManager.builder.genderFemale", "Kvinner")}</option>
                  <option value="male">{t("adsManager.builder.genderMale", "Menn")}</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.locations", "Steder")}</label>
              <TagInput value={formState.targeting.locations} onChange={locations => setFormState({ ...formState, targeting: { ...formState.targeting, locations } })} placeholder={t("adsManager.builder.locationsPlaceholder", "Legg til sted...")} highlight={highlightedFields.has("targeting.locations")} data-testid="input-locations" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.interests", "Interesser")}</label>
              <TagInput value={formState.targeting.interests} onChange={interests => setFormState({ ...formState, targeting: { ...formState.targeting, interests } })} placeholder={t("adsManager.builder.interestsPlaceholder", "Legg til interesse...")} highlight={highlightedFields.has("targeting.interests")} data-testid="input-interests" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.customAudience", "Egendefinert målgruppe / Lookalike")}</label>
              <input value={formState.targeting.customAudience} onChange={e => setFormState({ ...formState, targeting: { ...formState.targeting, customAudience: e.target.value } })} placeholder={t("adsManager.builder.customAudiencePlaceholder", "F.eks. Lookalike 1% basert på kjøpere")} className="w-full px-3 py-2 border border-stone-300 rounded-none text-sm" />
            </div>
          </div>
        </SectionPanel>

        <SectionPanel title={t("adsManager.builder.sectionCreatives", "Annonseinnhold")} icon={Sparkles} sectionKey="creatives" expanded={expandedSections.creatives} onToggle={toggleSection} badge={formState.variants.length > 0 ? t("adsManager.builder.variantsCount", "{{count}} varianter", { count: formState.variants.length }) : undefined}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">{t("adsManager.builder.framework", "Tekstrammeverk")}</label>
                <select value={formState.copyFramework} onChange={e => setFormState({ ...formState, copyFramework: e.target.value })} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("copyFramework")}`} data-testid="select-framework">
                  {FRAMEWORK_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Tone</label>
                <select value={formState.tone} onChange={e => setFormState({ ...formState, tone: e.target.value })} className={`w-full px-3 py-2 border border-stone-300 rounded-none text-sm ${fieldHighlight("tone")}`} data-testid="select-tone">
                  {TONE_OPTIONS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
            </div>

            <AnimatePresence>
              {formState.variants.map((variant, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className={`border p-4 ${highlightedFields.has("variants") ? "border-[#D4AF37] ring-1 ring-[#D4AF37]/30" : "border-stone-200"} transition-all`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-none bg-[#D4AF37]/10 text-[#D4AF37] flex items-center justify-center text-xs font-bold">{variant.variantLabel}</span>
                      <span className="text-sm font-medium text-[#1C1C1C]">{t("adsManager.builder.variantTitle", "Variant {{label}}", { label: variant.variantLabel })}</span>
                    </div>
                    <button onClick={() => removeVariant(idx)} className="p-1 rounded hover:bg-stone-50 text-stone-400 hover:text-stone-500 transition-colors" data-testid={`button-delete-variant-${idx}`}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="space-y-2">
                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.builder.primaryTextLabel", "Primærtekst")}</label>
                        <span className={`text-[10px] ${variant.primaryText.length > 125 ? "text-stone-500" : "text-stone-400"}`}>{t("adsManager.builder.primaryTextChars", "{{count}} tegn (125 synlige)", { count: variant.primaryText.length })}</span>
                      </div>
                      <textarea value={variant.primaryText} onChange={e => updateVariant(idx, "primaryText", e.target.value)} rows={2} placeholder={t("adsManager.builder.primaryTextPlaceholder", "Hovedteksten i annonsen...")} className="w-full px-3 py-1.5 border border-stone-200 rounded-none text-sm" data-testid={`input-primary-text-${idx}`} />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.builder.headlineLabel", "Overskrift")}</label>
                        <span className={`text-[10px] ${variant.headline.length > 40 ? "text-stone-500 font-medium" : "text-stone-400"}`}>{variant.headline.length}/40</span>
                      </div>
                      <input value={variant.headline} onChange={e => updateVariant(idx, "headline", e.target.value)} placeholder={t("adsManager.builder.headlinePlaceholder", "Kort, catchy overskrift")} className="w-full px-3 py-1.5 border border-stone-200 rounded-none text-sm" data-testid={`input-headline-${idx}`} />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.builder.descriptionLabel", "Beskrivelse")}</label>
                        <span className={`text-[10px] ${variant.description.length > 30 ? "text-stone-500 font-medium" : "text-stone-400"}`}>{variant.description.length}/30</span>
                      </div>
                      <input value={variant.description} onChange={e => updateVariant(idx, "description", e.target.value)} placeholder={t("adsManager.builder.descriptionPlaceholder", "Kort beskrivelse")} className="w-full px-3 py-1.5 border border-stone-200 rounded-none text-sm" data-testid={`input-description-${idx}`} />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-0.5 block">{t("adsManager.builder.ctaLabel", "CTA-knapp")}</label>
                      <select value={variant.callToAction} onChange={e => updateVariant(idx, "callToAction", e.target.value)} className="w-full px-3 py-1.5 border border-stone-200 rounded-none text-sm" data-testid={`select-cta-${idx}`}>
                        {CTA_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>

            <button onClick={addVariant} className="w-full py-2 border border-dashed border-stone-300 text-sm text-stone-500 hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors" data-testid="button-add-variant">
              <Plus size={14} className="inline mr-1" /> {t("adsManager.builder.addVariant", "Legg til variant")}
            </button>
          </div>
        </SectionPanel>

        <div className="sticky bottom-0 bg-stone-50 border-t border-stone-200 p-4 -mx-2">
          <button
            onClick={() => saveMutation.mutate()}
            disabled={!canSave || saveMutation.isPending}
            className="w-full py-3 bg-[#D4AF37] text-[#1C1C1C] font-medium text-sm hover:bg-[#C4A030] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            data-testid="button-save-campaign"
          >
            {saveMutation.isPending ? t("adsManager.builder.savingCampaign", "Lagrer kampanje...") : t("adsManager.builder.saveCampaign", "Lagre kampanje")}
          </button>
          {!canSave && (
            <p className="text-[10px] text-stone-500 text-center mt-1.5">
              {!formState.campaign.name.trim() ? t("adsManager.builder.needCampaignName", "Legg til kampanjenavn") : t("adsManager.builder.needOneVariant", "Legg til minst én variant")}
            </p>
          )}
        </div>
      </div>

      <div className="w-[42%] flex flex-col bg-white border border-stone-200 overflow-hidden" data-testid="ad-chat">
        <div className="px-4 py-3 border-b border-stone-200 bg-stone-50 flex items-center gap-2">
          <MessageSquare size={16} className="text-[#D4AF37]" />
          <span className="text-sm font-medium text-[#1C1C1C]">{t("adsManager.builder.aiAssistant", "AI-assistent")}</span>
          <span className="text-[10px] text-stone-500 ml-auto">{t("adsManager.builder.chatHelp", "Chat eller bruk skjema — eller begge")}</span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3" data-testid="chat-messages">
          {chatMessages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] px-3.5 py-2.5 text-sm leading-relaxed border ${
                msg.role === "user"
                  ? "bg-[#D4AF37]/5 text-[#1C1C1C] border-[#D4AF37]/20"
                  : "bg-stone-50 text-[#1C1C1C] border-stone-200"
              }`}>
                <p className="whitespace-pre-wrap">{msg.content}</p>
              </div>
            </div>
          ))}
          {isAiLoading && (
            <div className="flex justify-start">
              <div className="bg-stone-50 px-4 py-3 border border-stone-200">
                <div className="flex gap-1.5">
                  <span className="w-2 h-2 bg-stone-400 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="w-2 h-2 bg-stone-400 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="w-2 h-2 bg-stone-400 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                </div>
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div className="px-3 py-2 border-t border-stone-100">
          <div className="flex flex-wrap gap-1.5 mb-2">
            {[
              { raw: "Generer annonsetekster", label: t("adsManager.builder.quickGenerate", "Generer annonsetekster") },
              { raw: "Foreslå målgruppe", label: t("adsManager.builder.quickAudience", "Foreslå målgruppe") },
              { raw: "Optimaliser CPA", label: t("adsManager.builder.quickCpa", "Optimaliser CPA") },
              { raw: "Endre tone", label: t("adsManager.builder.quickTone", "Endre tone") },
            ].map(chip => (
              <button key={chip.raw} onClick={() => sendQuickAction(chip.raw)} className="px-2.5 py-1 text-[11px] bg-stone-100 text-stone-600 hover:bg-[#D4AF37]/10 hover:text-[#D4AF37] transition-colors" data-testid={`chip-${chip.raw}`}>
                {chip.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <textarea
              ref={chatInputRef}
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t("adsManager.builder.chatPlaceholder", "Skriv til AI-assistenten...")}
              rows={1}
              className="flex-1 px-3 py-2 border border-stone-200 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-[#D4AF37]/50"
              data-testid="input-chat"
            />
            <button
              onClick={sendMessage}
              disabled={!chatInput.trim() || isAiLoading}
              className="px-3 py-2 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-40 transition-colors"
              data-testid="button-send-chat"
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
