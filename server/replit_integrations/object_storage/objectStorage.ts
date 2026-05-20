import { Storage, File } from "@google-cloud/storage";
import { Response } from "express";
import { randomUUID } from "crypto";
import {
  ObjectAclPolicy,
  ObjectPermission,
  canAccessObject,
  getObjectAclPolicy,
  setObjectAclPolicy,
} from "./objectAcl";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

// The object storage client is used to interact with the object storage service.
export const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

// Task #2230 — Kjente kilder for `uploads/`-objekter. Holdes som union
// (ikke en åpen string) slik at typesystemet hindrer at vi skriver
// vilkårlige verdier inn i objekt-stien fra et endepunkt.
export type UploadSource =
  | "returns_storefront"
  | "returns_portal"
  | "survey_ugc"
  | "video_review"
  // Task #2586 — Live-shopping-klipp (vert/admin laster opp et innspilt
  // klipp som senere lenkes til et `live_shows`-rad) og AI-generert
  // video (Studio render/generate-flyten når den signerer PUT-URL i
  // stedet for `file.save`). Egne tagger så orphan-cleanup-flata kan
  // se hvilken kilde som genererer forlatte video-objekter.
  | "live_shopping_clip"
  | "ai_video"
  // Task #2605 — Studio video-renders (mal-render, trim, merge). Tidligere
  // skrev `render-video`/`trim-video`/`merge-videos` rett via `file.save`
  // til `videos/<uuid>/<filename>`, utenfor `uploads/`-cleanup-jobben.
  // Nå signeres alle disse via `getObjectEntityUploadURL(...)` slik at
  // objektene havner under `uploads/<source>/<uuid>` og orphan-cleanup-
  // flata kan rapportere `deletedBySource` for hver Studio-flyt.
  | "studio_template_render"
  | "studio_trim"
  | "studio_merge"
  // Task #2970 — Vedlegg lastet opp direkte i prosjekt-drawer'en. Stien
  // er strukturert som `uploads/projects/<projectId>/<taskId>/<filnavn>`
  // og signeres via `getTaskAttachmentUploadURL(...)` slik at orphan-
  // cleanup-jobben kan rapportere `deletedBySource="projects"` når
  // task'en (og dermed `task_attachments`-raden) er slettet.
  | "projects";

export const UPLOAD_SOURCE_VALUES: ReadonlySet<UploadSource> = new Set<UploadSource>([
  "returns_storefront",
  "returns_portal",
  "survey_ugc",
  "video_review",
  "live_shopping_clip",
  "ai_video",
  "studio_template_render",
  "studio_trim",
  "studio_merge",
  "projects",
]);

// Task #2230 — Header-navnet klienter MÅ sende ved PUT for at GCS skal
// lagre `metadata.source`. Verdien returneres til klienten i hver
// upload-URL-respons som `requiredHeaders` slik at SDK/PUT-koden kan
// merge dem inn i fetch-call-en uten å hardkode header-navnet.
export const UPLOAD_SOURCE_HEADER = "x-goog-meta-source";

export function uploadRequiredHeadersFor(
  source: UploadSource | undefined,
): Record<string, string> {
  if (!source || !UPLOAD_SOURCE_VALUES.has(source)) return {};
  return { [UPLOAD_SOURCE_HEADER]: source };
}

export class ObjectNotFoundError extends Error {
  constructor() {
    super("Object not found");
    this.name = "ObjectNotFoundError";
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

// The object storage service is used to interact with the object storage service.
export class ObjectStorageService {
  constructor() {}

  // Gets the public object search paths.
  getPublicObjectSearchPaths(): Array<string> {
    const pathsStr = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
    const paths = Array.from(
      new Set(
        pathsStr
          .split(",")
          .map((path) => path.trim())
          .filter((path) => path.length > 0)
      )
    );
    if (paths.length === 0) {
      throw new Error(
        "PUBLIC_OBJECT_SEARCH_PATHS not set. Create a bucket in 'Object Storage' " +
          "tool and set PUBLIC_OBJECT_SEARCH_PATHS env var (comma-separated paths)."
      );
    }
    return paths;
  }

  // Gets the private object directory.
  getPrivateObjectDir(): string {
    const dir = process.env.PRIVATE_OBJECT_DIR || "";
    if (!dir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }
    return dir;
  }

  // Search for a public object from the search paths.
  async searchPublicObject(filePath: string): Promise<File | null> {
    for (const searchPath of this.getPublicObjectSearchPaths()) {
      const fullPath = `${searchPath}/${filePath}`;

      // Full path format: /<bucket_name>/<object_name>
      const { bucketName, objectName } = parseObjectPath(fullPath);
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);

      // Check if file exists
      const [exists] = await file.exists();
      if (exists) {
        return file;
      }
    }

    return null;
  }

  // Downloads an object to the response.
  async downloadObject(file: File, res: Response, cacheTtlSec: number = 3600) {
    try {
      // Get file metadata
      const [metadata] = await file.getMetadata();
      // Get the ACL policy for the object.
      const aclPolicy = await getObjectAclPolicy(file);
      const isPublic = aclPolicy?.visibility === "public";
      // Set appropriate headers
      res.set({
        "Content-Type": metadata.contentType || "application/octet-stream",
        "Content-Length": metadata.size,
        "Cache-Control": `${
          isPublic ? "public" : "private"
        }, max-age=${cacheTtlSec}`,
      });

      // Stream the file to the response
      const stream = file.createReadStream();

      stream.on("error", (err) => {
        console.error("Stream error:", err);
        if (!res.headersSent) {
          res.status(500).json({ error: "Error streaming file" });
        }
      });

      stream.pipe(res);
    } catch (error) {
      console.error("Error downloading file:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: "Error downloading file" });
      }
    }
  }

  // Gets the upload URL for an object entity.
  //
  // Task #2230 — `source` taggar opplastingen med endepunktet den kom
  // fra (f.eks. "returns_storefront", "returns_portal", "survey_ugc")
  // slik at orphan-cleanup-jobben kan rapportere `deletedBySource`.
  //
  // Vi koder kilden inn i selve object-stien som
  // `uploads/<source>/<uuid>` i stedet for `uploads/<uuid>`. Dette er
  // bevisst valgt over signed `x-goog-meta-source`-extension-headers:
  // GCS V4-signering krever at extension headers er obligatoriske på
  // selve PUT-en, men de eksisterende storefront-PUT-klientene sender
  // bare `Content-Type` og ville fått 403 signature-mismatch dersom
  // vi bandt en ekstra header. Path-encoding fungerer for alle
  // klienter uten kontrakts-endring og gjør at cleanup-jobben kan
  // utlede kilden også for orphans der klienten aldri fullførte
  // opplastingen.
  //
  // Cleanup leser PRIMÆRT `f.metadata.metadata?.source` (slik at en
  // fremtidig klient/SDK som faktisk setter custom-metadata blir
  // foretrukket), og faller tilbake på path-segmentet ellers.
  async getObjectEntityUploadURL(source?: UploadSource): Promise<string> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }

    const objectId = randomUUID();
    const tagged = source && UPLOAD_SOURCE_VALUES.has(source) ? source : null;
    const sourceSegment = tagged ? `${tagged}/` : "";
    const fullPath = `${privateObjectDir}/uploads/${sourceSegment}${objectId}`;

    const { bucketName, objectName } = parseObjectPath(fullPath);

    return signObjectURL({
      bucketName,
      objectName,
      method: "PUT",
      ttlSec: 900,
      // Bind kilden som canonical extension header. Klienter MÅ
      // sende `x-goog-meta-source: <source>` ved PUT (de henter
      // verdien fra `requiredHeaders` i upload-URL-responsen).
      extensionHeaders: tagged ? { [UPLOAD_SOURCE_HEADER]: tagged } : undefined,
    });
  }

  // Task #2970 — Signerer en PUT-URL for et prosjekt-task-vedlegg under
  // `uploads/projects/<projectId>/<taskId>/<safeName>`. Filnavn-segmentet
  // sanitiseres slik at GCS-objektnavnet er trygt (kun ASCII alnum,
  // bindestrek, understrek og punktum) og avkortes til 200 tegn.
  // Tagging er den faste UploadSource `projects` slik at orphan-cleanup
  // kan rapportere `deletedBySource="projects"`.
  async getTaskAttachmentUploadURL(
    projectId: string,
    taskId: string,
    filename: string,
  ): Promise<{ uploadURL: string; objectPath: string; safeName: string }> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var.",
      );
    }
    const safeProject = projectId.replace(/[^A-Za-z0-9_-]/g, "");
    const safeTask = taskId.replace(/[^A-Za-z0-9_-]/g, "");
    if (!safeProject || !safeTask) {
      throw new Error("invalid_project_or_task_id");
    }
    const base = (filename || "fil").trim().replace(/[^A-Za-z0-9._-]/g, "_");
    const safeName = (base.length > 0 ? base : "fil").slice(0, 200);
    // Prefiks tidsstempel for å unngå kollisjon hvis samme navn lastes
    // opp flere ganger på samme task.
    const ts = Date.now().toString(36);
    const finalName = `${ts}-${safeName}`;
    const fullPath = `${privateObjectDir}/uploads/projects/${safeProject}/${safeTask}/${finalName}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const uploadURL = await signObjectURL({
      bucketName,
      objectName,
      method: "PUT",
      ttlSec: 900,
      extensionHeaders: { [UPLOAD_SOURCE_HEADER]: "projects" },
    });
    const objectPath = this.normalizeObjectEntityPath(
      `https://storage.googleapis.com${fullPath}`,
    );
    return { uploadURL, objectPath, safeName: finalName };
  }

  // Gets the object entity file from the object path.
  async getObjectEntityFile(objectPath: string): Promise<File> {
    if (!objectPath.startsWith("/objects/")) {
      throw new ObjectNotFoundError();
    }

    const parts = objectPath.slice(1).split("/");
    if (parts.length < 2) {
      throw new ObjectNotFoundError();
    }

    const entityId = parts.slice(1).join("/");
    let entityDir = this.getPrivateObjectDir();
    if (!entityDir.endsWith("/")) {
      entityDir = `${entityDir}/`;
    }
    const objectEntityPath = `${entityDir}${entityId}`;
    const { bucketName, objectName } = parseObjectPath(objectEntityPath);
    const bucket = objectStorageClient.bucket(bucketName);
    const objectFile = bucket.file(objectName);
    const [exists] = await objectFile.exists();
    if (!exists) {
      throw new ObjectNotFoundError();
    }
    return objectFile;
  }

  normalizeObjectEntityPath(
    rawPath: string,
  ): string {
    if (!rawPath.startsWith("https://storage.googleapis.com/")) {
      return rawPath;
    }
  
    // Extract the path from the URL by removing query parameters and domain
    const url = new URL(rawPath);
    const rawObjectPath = url.pathname;
  
    let objectEntityDir = this.getPrivateObjectDir();
    if (!objectEntityDir.endsWith("/")) {
      objectEntityDir = `${objectEntityDir}/`;
    }
  
    if (!rawObjectPath.startsWith(objectEntityDir)) {
      return rawObjectPath;
    }
  
    // Extract the entity ID from the path
    const entityId = rawObjectPath.slice(objectEntityDir.length);
    return `/objects/${entityId}`;
  }

  // Tries to set the ACL policy for the object entity and return the normalized path.
  //
  // Task #2866 — Når caller har tenant-kontekst kan vi i tillegg
  // emittere en `storage`-cost-event for opplastingens størrelse. Best-
  // effort: feiler aldri ACL-settingen, og hopper over hvis tenantId
  // ikke er gitt. Vi gjenbruker file-handle fra ACL-settingen for å
  // unngå ekstra GCS-rundtur.
  async trySetObjectEntityAclPolicy(
    rawPath: string,
    aclPolicy: ObjectAclPolicy,
    costContext?: {
      tenantId?: string | null;
      organizationId?: string | null;
      frontId?: string | null;
      refType?: string | null;
      refId?: string | null;
      subCategory?: string | null;
    },
  ): Promise<string> {
    const normalizedPath = this.normalizeObjectEntityPath(rawPath);
    if (!normalizedPath.startsWith("/")) {
      return normalizedPath;
    }

    const objectFile = await this.getObjectEntityFile(normalizedPath);
    await setObjectAclPolicy(objectFile, aclPolicy);

    if (costContext?.tenantId) {
      try {
        const [meta] = await objectFile.getMetadata();
        const sizeRaw = (meta as { size?: string | number }).size;
        const sizeBytes = typeof sizeRaw === "string" ? Number(sizeRaw) : sizeRaw ?? 0;
        const { recordObjectUploadCostBestEffort } = await import(
          "../../services/observability/tenant-cost-emitter"
        );
        await recordObjectUploadCostBestEffort({
          tenantId: costContext.tenantId,
          organizationId: costContext.organizationId ?? null,
          frontId: costContext.frontId ?? null,
          fileSizeBytes: Number(sizeBytes) || 0,
          refType: costContext.refType ?? "object_upload",
          refId: costContext.refId ?? normalizedPath,
          subCategory: costContext.subCategory ?? null,
        });
      } catch {
        // Best-effort — aldri blokker ACL-flyten.
      }
    }
    return normalizedPath;
  }

  // Checks if the user can access the object entity.
  async canAccessObjectEntity({
    userId,
    objectFile,
    requestedPermission,
  }: {
    userId?: string;
    objectFile: File;
    requestedPermission?: ObjectPermission;
  }): Promise<boolean> {
    return canAccessObject({
      userId,
      objectFile,
      requestedPermission: requestedPermission ?? ObjectPermission.READ,
    });
  }
}

function parseObjectPath(path: string): {
  bucketName: string;
  objectName: string;
} {
  if (!path.startsWith("/")) {
    path = `/${path}`;
  }
  const pathParts = path.split("/");
  if (pathParts.length < 3) {
    throw new Error("Invalid path: must contain at least a bucket name");
  }

  const bucketName = pathParts[1];
  const objectName = pathParts.slice(2).join("/");

  return {
    bucketName,
    objectName,
  };
}

async function signObjectURL({
  bucketName,
  objectName,
  method,
  ttlSec,
  extensionHeaders,
}: {
  bucketName: string;
  objectName: string;
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  ttlSec: number;
  // Task #2230 — canonical extension headers (f.eks. `x-goog-meta-*`)
  // som skal bindes til signaturen. Klienten MÅ sende disse headerne
  // ved PUT, ellers feiler GCS med signature-mismatch. Brukes til å
  // garantere at PUT-en alltid skriver `metadata.source`.
  extensionHeaders?: Record<string, string>;
}): Promise<string> {
  const request: Record<string, unknown> = {
    bucket_name: bucketName,
    object_name: objectName,
    method,
    expires_at: new Date(Date.now() + ttlSec * 1000).toISOString(),
  };
  if (extensionHeaders && Object.keys(extensionHeaders).length > 0) {
    // Sidecar-API-en aksepterer `extension_headers` som en
    // record<string, string> og inkluderer dem i V4-canonical-request.
    request.extension_headers = extensionHeaders;
  }
  const response = await fetch(
    `${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
    }
  );
  if (!response.ok) {
    throw new Error(
      `Failed to sign object URL, errorcode: ${response.status}, ` +
        `make sure you're running on Replit`
    );
  }

  const { signed_url: signedURL } = await response.json();
  return signedURL;
}

