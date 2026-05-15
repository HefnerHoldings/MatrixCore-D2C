// RFC 7807 Problem Details for HTTP APIs.
import type { Request, Response } from "express";

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  code?: string;
  errors?: Array<{ field?: string; message: string }>;
  [key: string]: unknown;
}

export class ApiProblem extends Error {
  status: number;
  type: string;
  code: string;
  errors?: Array<{ field?: string; message: string }>;
  constructor(opts: {
    status: number;
    title: string;
    code: string;
    detail?: string;
    type?: string;
    errors?: Array<{ field?: string; message: string }>;
  }) {
    super(opts.detail ?? opts.title);
    this.status = opts.status;
    this.code = opts.code;
    this.type = opts.type ?? `https://matrixcore.app/errors/${opts.code}`;
    this.errors = opts.errors;
    Object.setPrototypeOf(this, ApiProblem.prototype);
  }
}

export function sendProblem(res: Response, problem: ProblemDetails): void {
  res.status(problem.status)
    .type("application/problem+json")
    .json(problem);
}

export function problemFromError(err: unknown, req: Request): ProblemDetails {
  if (err instanceof ApiProblem) {
    return {
      type: err.type,
      title: err.message,
      status: err.status,
      code: err.code,
      errors: err.errors,
      instance: req.originalUrl,
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    type: "https://matrixcore.app/errors/internal",
    title: "Internal Server Error",
    status: 500,
    code: "internal_error",
    detail: message,
    instance: req.originalUrl,
  };
}
