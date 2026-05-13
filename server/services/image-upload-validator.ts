// Task #2221 — server-side validering av brukar-opplasta bilete.
//
// Klienten bruker signert PUT mot object-storage og sender deretter
// objektstien (`/objects/...`) tilbake til server. Utan validering kan
// kven som helst laste opp ein .exe og oppgi den som "bilete". Denne
// modulen lastar ned objektet, sjekkar magic bytes (JPEG/PNG/WebP),
// håndhevar maks-storleik, og verifiserer at Sharp kan dekode det.
//
// Ved feil: objektet slettast frå storage og vi returnerer ein
// strukturert feil som kallaren kan mappe til 400.

import { logger } from "../logger";

// 5 MB. Reklamasjons-/retur-bilete er typisk telefon-foto, og 5 MB
// er rikeleg for 4000x3000 JPEG ved 80% kvalitet. Større filer er
// nesten alltid feil (skannet PDF, ukomprimert RAW, eller misbruk).
export const IMAGE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

export type ImageValidationError =
  | "not_found"
  | "too_large"
  | "invalid_magic"
  | "decode_failed";

export type ImageValidationResult =
  | { ok: true; mime: "image/jpeg" | "image/png" | "image/webp"; bytes: number }
  | { ok: false; error: ImageValidationError; message: string };

// Magic bytes for JPEG/PNG/WebP. Andre format (HEIC/GIF) er ikkje
// støtta her — Sharp dekodar dei uansett ikkje utan ekstra avhenge,
// og task-en spesifiserer JPEG/PNG/WebP.
export function detectImageMime(head: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    head.length >= 8 &&
    head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
    head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    head.length >= 12 &&
    head.slice(0, 4).toString("ascii") === "RIFF" &&
    head.slice(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

// Minimum-grensesnitt vi trenger fra ObjectStorageService for å laste
// ned + slette et objekt. Dependency-injectbar slik at tester kan
// stubbe storage uten å treffe nettet.
export interface ImageValidatorStorage {
  getObjectEntityFile(objectPath: string): Promise<{
    getMetadata(): Promise<readonly [{ size?: string | number } | null, ...unknown[]]>;
    createReadStream(): NodeJS.ReadableStream;
    delete(opts?: { ignoreNotFound?: boolean }): Promise<unknown>;
  }>;
}

// Validerer eit object-storage-objekt som brukar-opplasta bilete.
// Slettar objektet ved valideringsfeil, slik at storage ikkje fyllast
// opp med søppelfiler frå mislukka eller fiendlege opplastingar.
export async function validatePersistedImage(
  objectPath: string,
  storage?: ImageValidatorStorage,
): Promise<ImageValidationResult> {
  if (!objectPath.startsWith("/objects/")) {
    return { ok: false, error: "not_found", message: "Ugyldig bildesti" };
  }

  const { ObjectStorageService, ObjectNotFoundError } = await import(
    "../replit_integrations/object_storage/objectStorage"
  );
  const svc: ImageValidatorStorage = storage ?? new ObjectStorageService();

  let file: Awaited<ReturnType<typeof svc.getObjectEntityFile>>;
  try {
    file = await svc.getObjectEntityFile(objectPath);
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      return { ok: false, error: "not_found", message: "Bildet finnes ikke" };
    }
    throw err;
  }

  const deleteObject = async () => {
    try {
      await file.delete({ ignoreNotFound: true });
    } catch (err) {
      logger.warn("ImageUploadValidator", "Klarte ikke slette ugyldig bilde-objekt", {
        error: String(err),
        objectPath,
      });
    }
  };

  // Storleik-sjekk via metadata først — slik at vi ikkje lastar ned
  // ein 1 GB fil for å avvise den.
  let fileSize = 0;
  try {
    const [meta] = await file.getMetadata();
    const sizeRaw = (meta as { size?: string | number } | null)?.size;
    fileSize = typeof sizeRaw === "string" ? Number(sizeRaw) : Number(sizeRaw ?? 0);
  } catch {
    fileSize = 0;
  }
  if (Number.isFinite(fileSize) && fileSize > IMAGE_UPLOAD_MAX_BYTES) {
    await deleteObject();
    return { ok: false, error: "too_large", message: "Bildet er for stort (maks 5 MB)" };
  }

  // Last ned innhaldet (med hard cap som backup om metadata.size mangla).
  const chunks: Buffer[] = [];
  let downloaded = 0;
  let aborted = false;
  try {
    await new Promise<void>((resolve, reject) => {
      const rs = file.createReadStream();
      rs.on("data", (chunk: Buffer) => {
        downloaded += chunk.length;
        if (downloaded > IMAGE_UPLOAD_MAX_BYTES) {
          aborted = true;
          rs.destroy();
          reject(new Error("image_too_large"));
          return;
        }
        chunks.push(chunk);
      });
      rs.on("end", () => resolve());
      rs.on("error", reject);
    });
  } catch (err) {
    if (aborted || (err instanceof Error && err.message === "image_too_large")) {
      await deleteObject();
      return { ok: false, error: "too_large", message: "Bildet er for stort (maks 5 MB)" };
    }
    throw err;
  }

  const buffer = Buffer.concat(chunks);
  const mime = detectImageMime(buffer.slice(0, 16));
  if (!mime) {
    await deleteObject();
    return {
      ok: false,
      error: "invalid_magic",
      message: "Filen er ikke et gyldig bilde (JPEG/PNG/WebP)",
    };
  }

  // Sharp er sannhetskilde for at bytene faktisk er eit dekodbart
  // bilete — magic bytes kan forfalskast ved å klistre header på
  // søppel-data.
  try {
    const sharp = (await import("sharp")).default;
    const metadata = await sharp(buffer).metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error("missing dimensions");
    }
  } catch (err) {
    logger.warn("ImageUploadValidator", "Sharp kunne ikke dekode bilde", {
      error: String(err),
      objectPath,
      mime,
    });
    await deleteObject();
    return {
      ok: false,
      error: "decode_failed",
      message: "Filen kunne ikke tolkes som bilde",
    };
  }

  return { ok: true, mime, bytes: buffer.length };
}
