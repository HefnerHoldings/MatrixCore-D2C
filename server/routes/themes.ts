// Theme- og blokk-bibliotek-API — Task #482.
//
// Bygger ut admin-API for tema-templater, per-front-overstyringer,
// blokk-definisjoner og blokk-varianter. Seedes med fire built-in temaer
// (Royal Luksus, Klinisk Minimal, Editorial Magasin, Glassmorf Moderne)
// og åtte core-blokker (hero, split, carou, quiz, test, faq, pris, cta)
// første gang `ensureThemesSeeded()` kalles.
import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as store from "../storage/fronts";
import {
  insertThemeSchema,
  insertFrontThemeOverrideSchema,
  insertBlockDefinitionSchema,
  insertBlockVariantSchema,
  type ThemeDefinition,
  type BlockFieldSpec,
  type BlockDefaultStyling,
  type InsertBlockDefinition,
} from "@shared/schema";
import { logger } from "../logger";

const TAG = "Themes";

// ---------------------------------------------------------------------
// Built-in temaer — seedes hvis tabellen er tom.
// ---------------------------------------------------------------------
interface BuiltInTheme {
  slug: string;
  name: string;
  description: string;
  definition: ThemeDefinition;
}

const BUILT_IN_THEMES: BuiltInTheme[] = [
  {
    slug: "royal-luksus",
    name: "Royal Luksus",
    description: "Sort/gull, serif-overskrifter, runde knapper, dyp skygge — for premium-merker.",
    definition: {
      fonts: { heading: "'Playfair Display', Georgia, serif", body: "'Inter', system-ui, sans-serif", scale: 1.05 },
      colors: {
        primary: "#D4AF37", secondary: "#1C1C1C", accent: "#F5E6C8",
        background: "#0C0C0C", surface: "#171717", text: "#FDFCF8",
        muted: "#A3A3A3", border: "#2A2A2A",
      },
      radius: { sm: 6, md: 12, lg: 24 },
      shadows: { card: "0 8px 32px rgba(0,0,0,0.45)", button: "0 4px 12px rgba(212,175,55,0.35)" },
      buttons: { style: "pill", weight: "medium" },
      hero: { style: "fullbleed", overlay: 35 },
    },
  },
  {
    slug: "klinisk-minimal",
    name: "Klinisk Minimal",
    description: "Hvitt, mørkeblått, sans-serif, skarpe hjørner — for helse og dokumentasjon.",
    definition: {
      fonts: { heading: "'Inter', system-ui, sans-serif", body: "'Inter', system-ui, sans-serif", scale: 1.0 },
      colors: {
        primary: "#1E40AF", secondary: "#475569", accent: "#0EA5E9",
        background: "#FFFFFF", surface: "#F8FAFC", text: "#0F172A",
        muted: "#64748B", border: "#E2E8F0",
      },
      radius: { sm: 2, md: 4, lg: 8 },
      shadows: { card: "0 1px 3px rgba(15,23,42,0.08)", button: "none" },
      buttons: { style: "square", weight: "medium" },
      hero: { style: "split", overlay: 0 },
    },
  },
  {
    slug: "editorial-magasin",
    name: "Editorial Magasin",
    description: "Stor serif, generøs whitespace, magasin-hero — for redaksjonelt innhold.",
    definition: {
      fonts: { heading: "'Playfair Display', Georgia, serif", body: "'Source Serif 4', Georgia, serif", scale: 1.15 },
      colors: {
        primary: "#7F1D1D", secondary: "#292524", accent: "#B45309",
        background: "#FAF7F2", surface: "#FFFFFF", text: "#1C1917",
        muted: "#78716C", border: "#E7E5E4",
      },
      radius: { sm: 0, md: 2, lg: 4 },
      shadows: { card: "none", button: "none" },
      buttons: { style: "square", weight: "regular" },
      hero: { style: "magazine", overlay: 0 },
    },
  },
  {
    slug: "glassmorf-moderne",
    name: "Glassmorf Moderne",
    description: "Frostet glass, gradienter, store hjørne-radier — for tech og lifestyle.",
    definition: {
      fonts: { heading: "'Inter', system-ui, sans-serif", body: "'Inter', system-ui, sans-serif", scale: 1.05 },
      colors: {
        primary: "#7C3AED", secondary: "#0EA5E9", accent: "#EC4899",
        background: "#0F0F23", surface: "rgba(255,255,255,0.06)", text: "#F5F3FF",
        muted: "#A5B4FC", border: "rgba(255,255,255,0.12)",
      },
      radius: { sm: 12, md: 20, lg: 32 },
      shadows: { card: "0 24px 48px rgba(124,58,237,0.25)", button: "0 8px 24px rgba(236,72,153,0.35)" },
      buttons: { style: "pill", weight: "bold" },
      hero: { style: "fullbleed", overlay: 25 },
    },
  },
];

// ---------------------------------------------------------------------
// Built-in blokker — speilet av `bibliotek` i LandingsBygger.tsx før
// migrasjonen. Ny kode leser fra DB; konstanten beholdes som fallback
// hvis seed feiler.
// ---------------------------------------------------------------------
interface BuiltInBlock {
  kind: string;
  label: string;
  icon: string;
  description: string;
  schema: BlockFieldSpec[];
  defaultStyling: BlockDefaultStyling;
  defaultProps: Record<string, unknown>;
}

const BUILT_IN_BLOCKS: BuiltInBlock[] = [
  {
    kind: "hero",
    label: "Topp-banner",
    icon: "◧",
    description: "Stor tittel + bilde + CTA",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "subtitle", label: "Undertittel", type: "text" },
      { key: "imageUrl", label: "Bilde-URL", type: "image" },
      { key: "ctaText", label: "CTA-tekst", type: "text" },
      { key: "ctaLink", label: "CTA-link", type: "url" },
      { key: "background", label: "Bakgrunns-farge", type: "color" },
    ],
    defaultStyling: { paddingY: 96, paddingX: 32, align: "center" },
    defaultProps: {
      title: "Sommer 2026 — bygg din bronse uten sol",
      subtitle: "Bronze Glow Drops + Self-Tan Mousse",
      ctaText: "Bestill nå",
      ctaLink: "/bestill",
      background: "#F5E6C8",
    },
  },
  {
    kind: "split",
    label: "Bilde + tekst",
    icon: "▤",
    description: "To-kolonne med media",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "body", label: "Brødtekst", type: "textarea" },
      { key: "imageUrl", label: "Bilde-URL", type: "image" },
      { key: "imagePosition", label: "Bilde-plassering", type: "select", options: ["left", "right"] },
    ],
    defaultStyling: { paddingY: 64, align: "left" },
    defaultProps: { imagePosition: "right" },
  },
  {
    kind: "carou",
    label: "Karusell",
    icon: "▦",
    description: "Bilde-galleri",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "autoplay", label: "Autospill", type: "boolean" },
      { key: "interval", label: "Intervall (sek)", type: "number" },
    ],
    defaultStyling: { paddingY: 48 },
    defaultProps: { autoplay: true, interval: 5 },
  },
  {
    kind: "quiz",
    label: "Quiz",
    icon: "◇",
    description: "Spørsmål → produktforslag",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "questionCount", label: "Antall spørsmål", type: "number" },
      { key: "resultCta", label: "Resultat-CTA", type: "text" },
    ],
    defaultStyling: { paddingY: 80, align: "center" },
    defaultProps: { questionCount: 4, resultCta: "Se din anbefaling" },
  },
  {
    kind: "test",
    label: "Vitnesbyrd",
    icon: "★",
    description: "Sitater fra kunder",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "count", label: "Antall sitater", type: "number" },
      { key: "showRating", label: "Vis stjerner", type: "boolean" },
    ],
    defaultStyling: { paddingY: 64 },
    defaultProps: { count: 3, showRating: true },
  },
  {
    kind: "faq",
    label: "Vanlige spørsmål",
    icon: "≡",
    description: "Spørsmål og svar i accordion",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "expanded", label: "Første åpen", type: "boolean" },
    ],
    defaultStyling: { paddingY: 64 },
    defaultProps: { title: "Vanlige spørsmål", expanded: false },
  },
  {
    kind: "pris",
    label: "Pris",
    icon: "$",
    description: "Pakker og pris-bokser",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "highlightIndex", label: "Fremhev pakke #", type: "number" },
      { key: "currency", label: "Valuta", type: "text" },
    ],
    defaultStyling: { paddingY: 64, align: "center" },
    defaultProps: { highlightIndex: 1, currency: "NOK" },
  },
  {
    kind: "cta",
    label: "CTA",
    icon: "→",
    description: "Avsluttende handling",
    schema: [
      { key: "title", label: "Tittel", type: "text" },
      { key: "ctaText", label: "Knappe-tekst", type: "text" },
      { key: "ctaLink", label: "Knappe-link", type: "url" },
      { key: "background", label: "Bakgrunns-farge", type: "color" },
    ],
    defaultStyling: { paddingY: 96, align: "center" },
    defaultProps: {
      title: "Klar for å komme i gang?",
      ctaText: "Bestill nå",
      ctaLink: "/bestill",
      background: "#1C1C1C",
    },
  },
];

let seedPromise: Promise<void> | null = null;

export async function ensureThemesSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    try {
      const existingThemes = await store.getThemes();
      const haveSlugs = new Set(existingThemes.map((t) => t.slug));
      for (const tpl of BUILT_IN_THEMES) {
        if (!haveSlugs.has(tpl.slug)) {
          await store.createTheme({
            slug: tpl.slug,
            name: tpl.name,
            description: tpl.description,
            kind: "built_in",
            definition: tpl.definition as unknown as InsertBlockDefinition["schema"],
          });
        }
      }
      const existingBlocks = await store.getBlockDefinitions();
      const haveKinds = new Set(existingBlocks.map((b) => b.kind));
      for (const blk of BUILT_IN_BLOCKS) {
        if (!haveKinds.has(blk.kind)) {
          await store.createBlockDefinition({
            kind: blk.kind,
            version: 1,
            label: blk.label,
            icon: blk.icon,
            description: blk.description,
            schema: blk.schema as unknown as InsertBlockDefinition["schema"],
            defaultStyling: blk.defaultStyling as unknown as InsertBlockDefinition["defaultStyling"],
            defaultProps: blk.defaultProps as unknown as InsertBlockDefinition["defaultProps"],
            isCore: true,
            isActive: true,
          });
        }
      }
      logger.info(TAG, "seed ok", {
        themes: existingThemes.length,
        blocks: existingBlocks.length,
      });
    } catch (err) {
      logger.warn(TAG, "seed skipped (table may not exist yet)", { error: String(err) });
      seedPromise = null;
    }
  })();
  return seedPromise;
}

export function registerThemesRoutes(app: Express): void {
  // Trigger seed i bakgrunnen — første GET vil få alt klart.
  void ensureThemesSeeded();

  // ----- TEMAER -----
  app.get("/api/admin/themes", requireAdmin, asyncHandler(async (_req, res) => {
    await ensureThemesSeeded();
    res.json(await store.getThemes());
  }));

  app.get("/api/admin/themes/:id", requireAdmin, asyncHandler(async (req, res) => {
    const t = await store.getThemeById(req.params.id);
    if (!t) return res.status(404).json({ error: "Tema ikke funnet" });
    res.json(t);
  }));

  app.post("/api/admin/themes", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertThemeSchema.parse(req.body);
    res.status(201).json(await store.createTheme(parsed));
  }));

  app.patch("/api/admin/themes/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertThemeSchema.partial().parse(req.body);
    const row = await store.updateTheme(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Tema ikke funnet" });
    res.json(row);
  }));

  app.delete("/api/admin/themes/:id", requireAdmin, asyncHandler(async (req, res) => {
    const ok = await store.deleteTheme(req.params.id);
    if (!ok) return res.status(400).json({ error: "Built-in temaer kan ikke slettes" });
    res.json({ ok: true });
  }));

  // Eksport — last ned tema som JSON.
  app.get("/api/admin/themes/:id/export", requireAdmin, asyncHandler(async (req, res) => {
    const t = await store.getThemeById(req.params.id);
    if (!t) return res.status(404).json({ error: "Tema ikke funnet" });
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="theme-${t.slug}.json"`);
    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      theme: {
        slug: t.slug,
        name: t.name,
        description: t.description,
        definition: t.definition,
      },
    });
  }));

  // Import — last opp tema-JSON og opprett som custom tema.
  const importSchema = z.object({
    version: z.number().optional(),
    theme: z.object({
      slug: z.string().min(1).max(100),
      name: z.string().min(1).max(200),
      description: z.string().nullable().optional(),
      definition: z.record(z.string(), z.any()),
    }),
    overwrite: z.boolean().optional(),
  });
  app.post("/api/admin/themes/import", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = importSchema.parse(req.body);
    const existing = await store.getThemeBySlug(parsed.theme.slug);
    if (existing && !parsed.overwrite) {
      // Lag unik slug.
      const newSlug = `${parsed.theme.slug}-import-${Date.now()}`;
      const created = await store.createTheme({
        slug: newSlug,
        name: `${parsed.theme.name} (importert)`,
        description: parsed.theme.description ?? null,
        kind: "custom",
        definition: parsed.theme.definition as unknown as InsertBlockDefinition["schema"],
      });
      return res.status(201).json(created);
    }
    if (existing && parsed.overwrite) {
      const updated = await store.updateTheme(existing.id, {
        name: parsed.theme.name,
        description: parsed.theme.description ?? null,
        definition: parsed.theme.definition as unknown as InsertBlockDefinition["schema"],
      });
      return res.json(updated);
    }
    const created = await store.createTheme({
      slug: parsed.theme.slug,
      name: parsed.theme.name,
      description: parsed.theme.description ?? null,
      kind: "custom",
      definition: parsed.theme.definition as unknown as InsertBlockDefinition["schema"],
    });
    res.status(201).json(created);
  }));

  // ----- FRONT-OVERRIDES -----
  app.get("/api/admin/front-theme-overrides", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getFrontThemeOverrides());
  }));

  app.get("/api/admin/front-theme-overrides/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    const row = await store.getFrontThemeOverrideByFrontId(req.params.frontId);
    if (!row) return res.json(null);
    res.json(row);
  }));

  app.put("/api/admin/front-theme-overrides/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertFrontThemeOverrideSchema.parse({
      ...req.body,
      frontId: req.params.frontId,
    });
    const row = await store.upsertFrontThemeOverride(parsed);
    res.json(row);
  }));

  app.delete("/api/admin/front-theme-overrides/:frontId", requireAdmin, asyncHandler(async (req, res) => {
    const ok = await store.deleteFrontThemeOverride(req.params.frontId);
    if (!ok) return res.status(404).json({ error: "Override ikke funnet" });
    res.json({ ok: true });
  }));

  // ----- BLOCK DEFINITIONS -----
  app.get("/api/admin/block-definitions", requireAdmin, asyncHandler(async (req, res) => {
    await ensureThemesSeeded();
    const activeOnly = req.query.active === "true";
    res.json(await store.getBlockDefinitions({ activeOnly }));
  }));

  app.get("/api/admin/block-definitions/:id", requireAdmin, asyncHandler(async (req, res) => {
    const row = await store.getBlockDefinitionById(req.params.id);
    if (!row) return res.status(404).json({ error: "Blokk-definisjon ikke funnet" });
    res.json(row);
  }));

  app.post("/api/admin/block-definitions", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertBlockDefinitionSchema.parse(req.body);
    res.status(201).json(await store.createBlockDefinition(parsed));
  }));

  app.patch("/api/admin/block-definitions/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertBlockDefinitionSchema.partial().parse(req.body);
    const row = await store.updateBlockDefinition(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Blokk-definisjon ikke funnet" });
    res.json(row);
  }));

  app.delete("/api/admin/block-definitions/:id", requireAdmin, asyncHandler(async (req, res) => {
    const ok = await store.deleteBlockDefinition(req.params.id);
    if (!ok) return res.status(400).json({ error: "Core-blokker kan ikke slettes" });
    res.json({ ok: true });
  }));

  // ----- BLOCK VARIANTS -----
  app.get("/api/admin/block-variants", requireAdmin, asyncHandler(async (req, res) => {
    const baseBlockId = typeof req.query.baseBlockId === "string" ? req.query.baseBlockId : undefined;
    res.json(await store.getBlockVariants({ baseBlockId }));
  }));

  app.post("/api/admin/block-variants", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertBlockVariantSchema.parse(req.body);
    res.status(201).json(await store.createBlockVariant(parsed));
  }));

  app.patch("/api/admin/block-variants/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertBlockVariantSchema.partial().parse(req.body);
    const row = await store.updateBlockVariant(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Variant ikke funnet" });
    res.json(row);
  }));

  app.delete("/api/admin/block-variants/:id", requireAdmin, asyncHandler(async (req, res) => {
    const ok = await store.deleteBlockVariant(req.params.id);
    if (!ok) return res.status(404).json({ error: "Variant ikke funnet" });
    res.json({ ok: true });
  }));
}
