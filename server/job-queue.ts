import crypto from "crypto";

export type JobType = "image-generation" | "ai-writing" | "email-send" | "sync-woocommerce";
export type JobStatus = "pending" | "processing" | "completed" | "failed" | "cancelled";

export interface Job {
  id: string;
  type: JobType;
  description: string;
  status: JobStatus;
  progress: number;
  progressMessage: string;
  retryCount: number;
  maxRetries: number;
  error: string | null;
  result: unknown | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  data: Record<string, unknown>;
  // Phase/ETA visibility (Task #430). Only meaningful while status === "processing".
  phaseLabel: string | null;
  etaMs: number | null;
  itemsDone: number | null;
  itemsTotal: number | null;
  itemsUnit: string | null;
}

export interface JobProgressMeta {
  phaseLabel?: string;
  itemsDone?: number;
  itemsTotal?: number;
  itemsUnit?: string;
}

type JobHandler = (
  job: Job,
  updateProgress: (pct: number, msg: string, meta?: JobProgressMeta) => void,
) => Promise<unknown>;

const MAX_CONCURRENT = 2;
const MAX_RETRIES = 3;
const MAX_HISTORY = 100;
const BACKOFF_BASE_MS = 2000;

class JobQueue {
  private jobs: Map<string, Job> = new Map();
  private handlers: Map<JobType, JobHandler> = new Map();
  private activeCount = 0;
  private pendingQueue: string[] = [];

  registerHandler(type: JobType, handler: JobHandler): void {
    this.handlers.set(type, handler);
  }

  enqueue(type: JobType, description: string, data: Record<string, unknown> = {}): Job {
    const id = crypto.randomUUID();
    const job: Job = {
      id,
      type,
      description,
      status: "pending",
      progress: 0,
      progressMessage: "Venter i kø...",
      retryCount: 0,
      maxRetries: MAX_RETRIES,
      error: null,
      result: null,
      createdAt: new Date(),
      startedAt: null,
      completedAt: null,
      data,
      phaseLabel: null,
      etaMs: null,
      itemsDone: null,
      itemsTotal: null,
      itemsUnit: null,
    };
    this.jobs.set(id, job);
    this.pendingQueue.push(id);
    this.processNext();
    this.pruneHistory();
    return job;
  }

  getJob(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  getAllJobs(): Job[] {
    return Array.from(this.jobs.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );
  }

  cancelJob(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.status === "pending") {
      job.status = "cancelled";
      job.completedAt = new Date();
      job.progressMessage = "Avbrutt";
      this.pendingQueue = this.pendingQueue.filter((jid) => jid !== id);
      return true;
    }
    if (job.status === "processing") {
      job.status = "cancelled";
      job.completedAt = new Date();
      job.progressMessage = "Avbrutt under kjøring";
      return true;
    }
    return false;
  }

  retryJob(id: string): Job | null {
    const oldJob = this.jobs.get(id);
    if (!oldJob || oldJob.status !== "failed") return null;
    return this.enqueue(oldJob.type, oldJob.description, oldJob.data);
  }

  private async processNext(): Promise<void> {
    while (this.activeCount < MAX_CONCURRENT && this.pendingQueue.length > 0) {
      const jobId = this.pendingQueue.shift();
      if (!jobId) break;
      const job = this.jobs.get(jobId);
      if (!job || job.status !== "pending") continue;
      this.activeCount++;
      this.executeJob(job);
    }
  }

  private async executeJob(job: Job): Promise<void> {
    const handler = this.handlers.get(job.type);
    if (!handler) {
      job.status = "failed";
      job.error = `Ingen handler registrert for jobbtype: ${job.type}`;
      job.completedAt = new Date();
      job.progressMessage = "Feil: mangler handler";
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.processNext();
      return;
    }

    job.status = "processing";
    job.startedAt = new Date();
    job.progressMessage = "Starter...";
    job.phaseLabel = null;
    job.etaMs = null;
    job.itemsDone = null;
    job.itemsTotal = null;
    job.itemsUnit = null;

    const updateProgress = (pct: number, msg: string, meta?: JobProgressMeta) => {
      if (job.status !== "processing") return;
      job.progress = Math.min(100, Math.max(0, pct));
      job.progressMessage = msg;
      if (meta?.phaseLabel !== undefined) {
        job.phaseLabel = meta.phaseLabel || null;
      }
      if (meta?.itemsDone !== undefined) {
        job.itemsDone = meta.itemsDone;
      }
      if (meta?.itemsTotal !== undefined) {
        job.itemsTotal = meta.itemsTotal;
      }
      if (meta?.itemsUnit !== undefined) {
        job.itemsUnit = meta.itemsUnit || null;
      }
      job.etaMs = computeEta(job);
    };

    const JOB_TIMEOUT_MS = 5 * 60 * 1000;
    let timeoutHandle: NodeJS.Timeout | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error("Jobben tok for lang tid (tidsavbrudd etter 5 minutter)")), JOB_TIMEOUT_MS);
      });
      const result = await Promise.race([handler(job, updateProgress), timeoutPromise]);
      if ((job.status as string) === "cancelled") return;
      job.status = "completed";
      job.progress = 100;
      job.progressMessage = "Fullført";
      job.result = result;
      job.completedAt = new Date();
      job.etaMs = 0;
    } catch (err: any) {
      if ((job.status as string) === "cancelled") return;
      const errorMsg = err?.message || String(err);
      job.retryCount++;
      if (job.retryCount <= job.maxRetries) {
        const delayMs = BACKOFF_BASE_MS * Math.pow(2, job.retryCount - 1);
        job.status = "pending";
        job.progress = 0;
        job.progressMessage = `Nytt forsøk om ${Math.round(delayMs / 1000)}s (forsøk ${job.retryCount}/${job.maxRetries})`;
        job.error = errorMsg;
      } else {
        job.status = "failed";
        job.error = errorMsg;
        job.completedAt = new Date();
        job.progressMessage = "Feilet etter alle forsøk";
      }
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      this.activeCount = Math.max(0, this.activeCount - 1);
      if (job.status === "pending" && job.retryCount > 0) {
        const delayMs = BACKOFF_BASE_MS * Math.pow(2, job.retryCount - 1);
        setTimeout(() => {
          if (job.status === "pending") {
            this.pendingQueue.push(job.id);
            this.processNext();
          }
        }, delayMs);
      }
      this.processNext();
    }
  }

  private pruneHistory(): void {
    const allJobs = this.getAllJobs();
    const completed = allJobs.filter(
      (j) => j.status === "completed" || j.status === "failed" || j.status === "cancelled"
    );
    if (completed.length > MAX_HISTORY) {
      const toRemove = completed.slice(MAX_HISTORY);
      for (const job of toRemove) {
        this.jobs.delete(job.id);
      }
    }
  }
}

export const jobQueue = new JobQueue();

/**
 * Estimate remaining milliseconds for a running job. Uses item-count
 * progress when available (more accurate for sync-style jobs), and
 * falls back to elapsed-time × percent extrapolation. Returns null
 * when no useful estimate can be produced (job not yet started or
 * progress is still 0 %).
 */
function computeEta(job: Job): number | null {
  if (!job.startedAt) return null;
  const elapsedMs = Date.now() - job.startedAt.getTime();
  if (elapsedMs <= 0) return null;

  if (
    job.itemsTotal !== null &&
    job.itemsDone !== null &&
    job.itemsTotal > 0 &&
    job.itemsDone > 0 &&
    job.itemsDone < job.itemsTotal
  ) {
    const perItem = elapsedMs / job.itemsDone;
    const remaining = job.itemsTotal - job.itemsDone;
    return Math.max(0, Math.round(perItem * remaining));
  }

  if (job.progress > 0 && job.progress < 100) {
    const remainingFraction = (100 - job.progress) / job.progress;
    return Math.max(0, Math.round(elapsedMs * remainingFraction));
  }

  return null;
}
