// CRUD-ruter for fronter, firma-, tracking-, og e-postavsender-profiler.
// Alle krever admin. Cache invalideres ved enhver mutasjon.
import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as store from "../storage/fronts";
import { invalidateFrontCache } from "../services/front-resolver";
import {
  insertFrontSchema, insertCompanyProfileSchema, insertTrackingProfileSchema,
  insertEmailSenderProfileSchema, insertPaymentMethodSchema, insertTermsVersionSchema,
} from "@shared/schema";

export function registerFrontsRoutes(app: Express): void {
  // ----- fronter -----
  app.get("/api/admin/fronts", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getFronts());
  }));

  app.get("/api/admin/fronts/:id", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.getFrontById(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    res.json(front);
  }));

  app.post("/api/admin/fronts", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertFrontSchema.parse(req.body);
    const front = await store.createFront(parsed);
    invalidateFrontCache();
    res.status(201).json(front);
  }));

  app.patch("/api/admin/fronts/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertFrontSchema.partial().parse(req.body);
    const front = await store.updateFront(req.params.id, parsed);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    invalidateFrontCache(req.params.id);
    res.json(front);
  }));

  app.post("/api/admin/fronts/:id/set-default", requireAdmin, asyncHandler(async (req, res) => {
    const front = await store.setDefaultFront(req.params.id);
    if (!front) return res.status(404).json({ error: "Front ikke funnet" });
    invalidateFrontCache();
    res.json(front);
  }));

  app.delete("/api/admin/fronts/:id", requireAdmin, asyncHandler(async (req, res) => {
    const ok = await store.deleteFront(req.params.id);
    if (!ok) return res.status(400).json({ error: "Kan ikke slette default-fronten" });
    invalidateFrontCache(req.params.id);
    res.json({ ok: true });
  }));

  // ----- firma-profiler -----
  app.get("/api/admin/company-profiles", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getCompanyProfiles());
  }));
  app.post("/api/admin/company-profiles", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertCompanyProfileSchema.parse(req.body);
    res.status(201).json(await store.createCompanyProfile(parsed));
  }));
  app.patch("/api/admin/company-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertCompanyProfileSchema.partial().parse(req.body);
    const row = await store.updateCompanyProfile(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Firma ikke funnet" });
    invalidateFrontCache();
    res.json(row);
  }));
  app.delete("/api/admin/company-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    await store.deleteCompanyProfile(req.params.id);
    invalidateFrontCache();
    res.json({ ok: true });
  }));

  // ----- tracking-profiler -----
  app.get("/api/admin/tracking-profiles", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getTrackingProfiles());
  }));
  app.post("/api/admin/tracking-profiles", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertTrackingProfileSchema.parse(req.body);
    res.status(201).json(await store.createTrackingProfile(parsed));
  }));
  app.patch("/api/admin/tracking-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertTrackingProfileSchema.partial().parse(req.body);
    const row = await store.updateTrackingProfile(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Tracking-profil ikke funnet" });
    invalidateFrontCache();
    res.json(row);
  }));
  app.delete("/api/admin/tracking-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    await store.deleteTrackingProfile(req.params.id);
    invalidateFrontCache();
    res.json({ ok: true });
  }));

  // ----- e-postavsender-profiler -----
  app.get("/api/admin/email-sender-profiles", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getEmailSenderProfiles());
  }));
  app.post("/api/admin/email-sender-profiles", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertEmailSenderProfileSchema.parse(req.body);
    res.status(201).json(await store.createEmailSenderProfile(parsed));
  }));
  app.patch("/api/admin/email-sender-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertEmailSenderProfileSchema.partial().parse(req.body);
    const row = await store.updateEmailSenderProfile(req.params.id, parsed);
    if (!row) return res.status(404).json({ error: "Avsender ikke funnet" });
    invalidateFrontCache();
    res.json(row);
  }));
  app.delete("/api/admin/email-sender-profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    await store.deleteEmailSenderProfile(req.params.id);
    invalidateFrontCache();
    res.json({ ok: true });
  }));

  // ----- betalingsmetoder -----
  app.get("/api/admin/payment-methods", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(await store.getPaymentMethods());
  }));
  app.put("/api/admin/payment-methods", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertPaymentMethodSchema.parse(req.body);
    res.json(await store.upsertPaymentMethod(parsed));
  }));

  // ----- vilkår -----
  app.get("/api/admin/terms-versions", requireAdmin, asyncHandler(async (req, res) => {
    const kind = typeof req.query.kind === "string" ? req.query.kind : undefined;
    const frontId = typeof req.query.frontId === "string" ? req.query.frontId : undefined;
    res.json(await store.getTermsVersions({ kind, frontId }));
  }));
  app.post("/api/admin/terms-versions", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertTermsVersionSchema.parse(req.body);
    res.status(201).json(await store.createTermsVersion(parsed));
  }));

  // ----- gjeldende front (for klienten) -----
  app.get("/api/front/current", asyncHandler(async (req, res) => {
    res.json({
      front: req.front?.front ?? null,
      company: req.front?.company ?? null,
      tracking: req.front?.tracking
        ? { ga4MeasurementId: req.front.tracking.ga4MeasurementId, googleAdsId: req.front.tracking.googleAdsId, metaPixelId: req.front.tracking.metaPixelId }
        : null,
      platformMode: req.front?.platformMode ?? null,
    });
  }));
}
