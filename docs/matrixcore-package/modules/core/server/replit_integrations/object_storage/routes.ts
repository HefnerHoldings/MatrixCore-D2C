import type { Express } from "express";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { storage } from "../../storage";
import { requireAdmin } from "../../auth";

export function registerObjectStorageRoutes(app: Express): void {
  const objectStorageService = new ObjectStorageService();

  app.post("/api/uploads/request-url", requireAdmin, async (req, res) => {
    try {
      const { name, size, contentType } = req.body;

      if (!name) {
        return res.status(400).json({
          error: "Missing required field: name",
        });
      }

      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);

      res.json({
        uploadURL,
        objectPath,
        metadata: { name, size, contentType },
      });
    } catch (error) {
      console.error("Error generating upload URL:", error);
      res.status(500).json({ error: "Failed to generate upload URL" });
    }
  });

  app.post("/api/uploads/complete", requireAdmin, async (req, res) => {
    try {
      const { objectPath, name, size, contentType } = req.body;

      if (!objectPath || !name) {
        return res.status(400).json({
          error: "Missing required fields: objectPath, name",
        });
      }

      const type = contentType?.startsWith("video/") ? "video" : "image";
      const url = objectPath;

      const asset = await storage.createMediaAsset({
        type,
        filename: name,
        originalName: name,
        mimeType: contentType,
        size: size || null,
        objectPath,
        url,
        aiGenerated: false,
      });

      res.json(asset);
    } catch (error) {
      console.error("Error completing upload:", error);
      res.status(500).json({ error: "Failed to complete upload" });
    }
  });

  app.get("/public/:filePath(*)", async (req, res) => {
    try {
      const filePath = req.params.filePath;
      if (filePath.includes('..') || filePath.includes('\0')) {
        return res.status(400).json({ error: "Invalid path" });
      }
      const objectFile = await objectStorageService.searchPublicObject(filePath);
      if (!objectFile) {
        return res.status(404).json({ error: "File not found" });
      }
      await objectStorageService.downloadObject(objectFile, res, 86400);
    } catch (error) {
      console.error("Error serving public file:", error);
      return res.status(500).json({ error: "Failed to serve file" });
    }
  });

  app.get("/objects/:objectPath(*)", async (req, res) => {
    try {
      const requestedPath = req.params.objectPath;
      if (requestedPath.includes('..') || requestedPath.includes('\0')) {
        return res.status(400).json({ error: "Invalid path" });
      }
      const objectFile = await objectStorageService.getObjectEntityFile(req.path);
      await objectStorageService.downloadObject(objectFile, res);
    } catch (error) {
      console.error("Error serving object:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.status(404).json({ error: "Object not found" });
      }
      return res.status(500).json({ error: "Failed to serve object" });
    }
  });
}

