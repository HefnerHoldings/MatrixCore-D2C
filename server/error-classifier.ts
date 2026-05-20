// Task #2969 — Sentral klassifisering av Express-feil. Holdes som egen
// modul slik at den kan lazy-importeres fra error-middlewaren og
// dekkes av en isolert unit-test uten å boote hele Express-laget.

import { ZodError } from "zod";

export interface ClassifiedError {
  status: number;
  clientMessage: string;
  errorCode?: string;
  details?: unknown;
}

// Navnene under dekker alle vanlige domain-error-klasser i koden:
//   - InventoryVersionMismatchError (409, optimistic-lock)
//   - NotFoundError / EntityNotFoundError (404)
//   - UnauthorizedError / AuthError (401)
//   - ForbiddenError (403)
// Vi matcher på `err.name` så modulen ikke trenger å importere alle
// klasser (mange ligger dypt nede i service-laget).
const NOT_FOUND_NAMES = new Set(["NotFoundError", "EntityNotFoundError", "RecordNotFoundError"]);
const UNAUTHORIZED_NAMES = new Set(["UnauthorizedError", "AuthError", "AuthenticationError", "JsonWebTokenError", "TokenExpiredError"]);
const FORBIDDEN_NAMES = new Set(["ForbiddenError", "AccessDeniedError", "TenantScopeError"]);
const CONFLICT_NAMES = new Set(["ConflictError", "InventoryVersionMismatchError", "OptimisticLockError"]);

export function classifyExpressError(err: any): ClassifiedError {
  // 1) Zod-valideringsfeil → 422 med felt-detaljer.
  if (err instanceof ZodError) {
    return {
      status: 422,
      clientMessage: "Validation failed",
      errorCode: "VALIDATION_ERROR",
      details: err.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
        code: i.code,
      })),
    };
  }

  const name: string = err?.name ?? "";
  const explicitStatus: number | undefined = err?.status ?? err?.statusCode;

  if (NOT_FOUND_NAMES.has(name) || explicitStatus === 404) {
    return {
      status: 404,
      clientMessage: err?.message || "Not found",
      errorCode: err?.code || "NOT_FOUND",
    };
  }

  if (UNAUTHORIZED_NAMES.has(name) || explicitStatus === 401) {
    return {
      status: 401,
      clientMessage: "Unauthorized",
      errorCode: err?.code || "UNAUTHORIZED",
    };
  }

  if (FORBIDDEN_NAMES.has(name) || explicitStatus === 403) {
    return {
      status: 403,
      clientMessage: "Forbidden",
      errorCode: err?.code || "FORBIDDEN",
    };
  }

  if (CONFLICT_NAMES.has(name) || explicitStatus === 409) {
    return {
      status: 409,
      clientMessage: err?.message || "Conflict",
      errorCode: err?.code || "CONFLICT",
    };
  }

  if (typeof explicitStatus === "number" && explicitStatus >= 400 && explicitStatus < 500) {
    return {
      status: explicitStatus,
      clientMessage: err?.message || "Request failed",
      errorCode: err?.code,
    };
  }

  // Default: 5xx — ikke lekk intern message til klient.
  const status = typeof explicitStatus === "number" && explicitStatus >= 500 ? explicitStatus : 500;
  return {
    status,
    clientMessage: "Internal Server Error",
  };
}
