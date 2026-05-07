import { useEffect, useState } from "react";
import { Card, ACCENTS } from "./_shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { QuizConfigEditor } from "./QuizConfigEditor";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

type ExitIntentDraft = {
  enabled: boolean;
  title: string;
  body: string;
  kind: "discount" | "ai";
  ctaLabel: string;
  dismissLabel: string;
  discountCode: string;
  aiHandlerUrl: string;
};

type HeroVariantDraft = {
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  trust: string;
};

type SegmentHeroDraft = {
  enabled: boolean;
  variants: { anonymous: HeroVariantDraft; returning: HeroVariantDraft; subscriber: HeroVariantDraft };
};

const EMPTY_VARIANT: HeroVariantDraft = { title: "", body: "", ctaLabel: "", ctaHref: "", trust: "" };

const DEFAULT_EXIT: ExitIntentDraft = {
  enabled: true,
  title: t("conversionConfigEditor:trengerDuAaTenkeLitt"),
  body: t("conversionConfigEditor:faa10RabattKodePaa"),
  kind: "discount",
  ctaLabel: "Send meg rabattkoden",
  dismissLabel: "Nei takk",
  discountCode: "TENK10",
  aiHandlerUrl: "",
};

const DEFAULT_SEGMENT: SegmentHeroDraft = {
  enabled: true,
  variants: {
    anonymous: {
      title: "Velkommen — bygg din bronse uten sol",
      body: t("conversionConfigEditor:naturligBrunfargePaa24Timer"),
      ctaLabel: "Se utvalget",
      ctaHref: "/kategori/self-tan",
      trust: t("conversionConfigEditor:tryggBetaling485"),
    },
    returning: { ...EMPTY_VARIANT },
    subscriber: { ...EMPTY_VARIANT },
  },
};

async function fetchAll(): Promise<{ exit_intent: unknown; segment_hero: unknown }> {
  const res = await fetch(`/api/admin/conversion-config`, { credentials: "include" });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function putConfig(key: "exit_intent" | "segment_hero", payload: unknown): Promise<void> {
  const res = await fetch(`/api/admin/conversion-config/${key}`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payload }),
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
}

export function ConversionConfigEditor() {
  const { toast } = useToast();
  const [exitDraft, setExitDraft] = useState<ExitIntentDraft>(DEFAULT_EXIT);
  const [segDraft, setSegDraft] = useState<SegmentHeroDraft>(DEFAULT_SEGMENT);
  const [loading, setLoading] = useState(true);
  const [savingExit, setSavingExit] = useState(false);
  const [savingSeg, setSavingSeg] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAll().then((data) => {
      if (cancelled) return;
      const exit = data.exit_intent as Partial<ExitIntentDraft> | null;
      const seg = data.segment_hero as Partial<SegmentHeroDraft> | null;
      if (exit) {
        setExitDraft({
          ...DEFAULT_EXIT,
          ...exit,
          discountCode: exit.discountCode ?? DEFAULT_EXIT.discountCode,
          aiHandlerUrl: exit.aiHandlerUrl ?? "",
        });
      }
      if (seg) {
        setSegDraft({
          enabled: seg.enabled !== false,
          variants: {
            anonymous: { ...DEFAULT_SEGMENT.variants.anonymous, ...(seg.variants?.anonymous ?? {}) },
            returning: { ...EMPTY_VARIANT, ...(seg.variants?.returning ?? {}) },
            subscriber: { ...EMPTY_VARIANT, ...(seg.variants?.subscriber ?? {}) },
          },
        });
      }
      setLoading(false);
    }).catch((e) => {
      toast({ title: "Kunne ikke hente konvertering-konfig", description: String(e), variant: "destructive" });
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [toast]);

  async function saveExit() {
    setSavingExit(true);
    try {
      await putConfig("exit_intent", {
        enabled: exitDraft.enabled,
        title: exitDraft.title,
        body: exitDraft.body,
        kind: exitDraft.kind,
        ctaLabel: exitDraft.ctaLabel,
        dismissLabel: exitDraft.dismissLabel,
        discountCode: exitDraft.kind === "discount" ? (exitDraft.discountCode || null) : null,
        aiHandlerUrl: exitDraft.kind === "ai" ? (exitDraft.aiHandlerUrl || null) : null,
      });
      toast({ title: "Exit-intent lagret" });
    } catch (e) {
      toast({ title: "Lagring feilet", description: String(e), variant: "destructive" });
    } finally {
      setSavingExit(false);
    }
  }

  async function saveSegment() {
    setSavingSeg(true);
    try {
      const trim = (v: HeroVariantDraft) => ({
        title: v.title.trim(),
        body: v.body.trim(),
        ctaLabel: v.ctaLabel.trim(),
        ctaHref: v.ctaHref.trim(),
        trust: v.trust.trim() || null,
      });
      const variants = {
        anonymous: trim(segDraft.variants.anonymous),
        returning: segDraft.variants.returning.title.trim() ? trim(segDraft.variants.returning) : null,
        subscriber: segDraft.variants.subscriber.title.trim() ? trim(segDraft.variants.subscriber) : null,
      };
      await putConfig("segment_hero", { enabled: segDraft.enabled, variants });
      toast({ title: "Segment-hero lagret" });
    } catch (e) {
      toast({ title: "Lagring feilet", description: String(e), variant: "destructive" });
    } finally {
      setSavingSeg(false);
    }
  }

  function setVariant(key: "anonymous" | "returning" | "subscriber", patch: Partial<HeroVariantDraft>) {
    setSegDraft((d) => ({ ...d, variants: { ...d.variants, [key]: { ...d.variants[key], ...patch } } }));
  }

  if (loading) return <Card title="Konvertering" subtitle="Laster …" accent={accent}><div /></Card>;

  return (
    <>
      <Card
        title="Exit-intent-overlay"
        subtitle={t("conversionConfigEditor:visesNGangPerOekt")}
        accent={accent}
      >
        <div className="grid grid-cols-2 gap-4" data-testid="block-conversion-exit-intent">
          <label className="flex items-center gap-2 text-[12px] col-span-2">
            <input
              type="checkbox"
              data-testid="checkbox-exit-intent-enabled"
              checked={exitDraft.enabled}
              onChange={(e) => setExitDraft({ ...exitDraft, enabled: e.target.checked })}
            />
            <span>{t("conversionConfigEditor:slaaPaaExitIntentOverlay")}</span>
          </label>

          <div>
            <Label>Tittel</Label>
            <Input
              data-testid="input-exit-intent-title"
              value={exitDraft.title}
              onChange={(e) => setExitDraft({ ...exitDraft, title: e.target.value })}
            />
          </div>
          <div>
            <Label>CTA-tekst</Label>
            <Input
              data-testid="input-exit-intent-cta"
              value={exitDraft.ctaLabel}
              onChange={(e) => setExitDraft({ ...exitDraft, ctaLabel: e.target.value })}
            />
          </div>

          <div className="col-span-2">
            <Label>Tekst</Label>
            <Textarea
              data-testid="input-exit-intent-body"
              value={exitDraft.body}
              onChange={(e) => setExitDraft({ ...exitDraft, body: e.target.value })}
              rows={2}
            />
          </div>

          <div>
            <Label>Type</Label>
            <select
              data-testid="select-exit-intent-kind"
              className="h-9 w-full border rounded px-2 text-[13px]"
              value={exitDraft.kind}
              onChange={(e) => setExitDraft({ ...exitDraft, kind: e.target.value as "discount" | "ai" })}
            >
              <option value="discount">Rabattkode</option>
              <option value="ai">AI-assistent</option>
            </select>
          </div>
          <div>
            <Label>Avvis-tekst</Label>
            <Input
              data-testid="input-exit-intent-dismiss"
              value={exitDraft.dismissLabel}
              onChange={(e) => setExitDraft({ ...exitDraft, dismissLabel: e.target.value })}
            />
          </div>

          {exitDraft.kind === "discount" ? (
            <div className="col-span-2">
              <Label>Rabattkode (kopieres til utklipp ved klikk)</Label>
              <Input
                data-testid="input-exit-intent-code"
                value={exitDraft.discountCode}
                onChange={(e) => setExitDraft({ ...exitDraft, discountCode: e.target.value })}
              />
            </div>
          ) : (
            <div className="col-span-2">
              <Label>AI-assistent-URL</Label>
              <Input
                data-testid="input-exit-intent-ai-url"
                value={exitDraft.aiHandlerUrl}
                onChange={(e) => setExitDraft({ ...exitDraft, aiHandlerUrl: e.target.value })}
                placeholder="https://…"
              />
            </div>
          )}

          <div className="col-span-2 flex justify-end">
            <Button data-testid="button-save-exit-intent" onClick={saveExit} disabled={savingExit}>
              {savingExit ? t("conversionConfigEditor:lagrer") : t("conversionConfigEditor:lagreExitIntent")}
            </Button>
          </div>
        </div>
      </Card>

      <Card
        title="Segment-hero (Standard / Returnerende / Abonnent)"
        subtitle={t("conversionConfigEditor:serverKlassifisererBesoekerViaMc")}
        accent={accent}
      >
        <label className="flex items-center gap-2 text-[12px] mb-3">
          <input
            type="checkbox"
            data-testid="checkbox-segment-hero-enabled"
            checked={segDraft.enabled}
            onChange={(e) => setSegDraft({ ...segDraft, enabled: e.target.checked })}
          />
          <span>{t("conversionConfigEditor:slaaPaaSegmentPersonalisering")}</span>
        </label>

        <div className="grid grid-cols-3 gap-4">
          {(["anonymous", "returning", "subscriber"] as const).map((seg) => {
            const v = segDraft.variants[seg];
            const heading = seg === "anonymous" ? "Standard" : seg === "returning" ? "Returnerende" : "Abonnent";
            return (
              <div key={seg} data-testid={`block-segment-hero-${seg}`} className="border rounded p-3 space-y-2">
                <div className="text-[12px] font-medium uppercase tracking-wide text-slate-600">{heading}</div>
                <div>
                  <Label className="text-[11px]">Tittel</Label>
                  <Input
                    data-testid={`input-hero-title-${seg}`}
                    value={v.title}
                    onChange={(e) => setVariant(seg, { title: e.target.value })}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Body</Label>
                  <Textarea
                    data-testid={`input-hero-body-${seg}`}
                    rows={2}
                    value={v.body}
                    onChange={(e) => setVariant(seg, { body: e.target.value })}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">CTA-tekst</Label>
                  <Input
                    data-testid={`input-hero-cta-${seg}`}
                    value={v.ctaLabel}
                    onChange={(e) => setVariant(seg, { ctaLabel: e.target.value })}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">CTA-lenke</Label>
                  <Input
                    data-testid={`input-hero-href-${seg}`}
                    value={v.ctaHref}
                    onChange={(e) => setVariant(seg, { ctaHref: e.target.value })}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Trust-tekst (valgfri)</Label>
                  <Input
                    data-testid={`input-hero-trust-${seg}`}
                    value={v.trust}
                    onChange={(e) => setVariant(seg, { trust: e.target.value })}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end mt-3">
          <Button data-testid="button-save-segment-hero" onClick={saveSegment} disabled={savingSeg}>
            {savingSeg ? t("conversionConfigEditor:lagrer") : t("conversionConfigEditor:lagreSegmentHero")}
          </Button>
        </div>
        <p className="text-[11px] text-slate-500 mt-2">
          {t("conversionConfigEditor:tommeVarianterRegnesSomIkke")}
        </p>
      </Card>

      <QuizConfigEditor />
    </>
  );
}
