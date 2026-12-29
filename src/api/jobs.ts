import crypto from 'node:crypto';
import type { DriveProcessSummary, DriveProgressEvent } from '../drive/types.js';

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface JobErrorInfo {
  code: string;
  message: string;
  details?: unknown;
}

export interface JobRecord {
  id: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  progress: DriveProgressEvent;
  result?: DriveProcessSummary;
  error?: JobErrorInfo;
  zipPath?: string;
  downloadUrl?: string;
}

function createInitialProgress(): DriveProgressEvent {
  return {
    processed: 0,
    total: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    percent: 0,
    currentFile: '',
  };
}

function cloneJob(job: JobRecord): JobRecord {
  return {
    ...job,
    progress: { ...job.progress },
    ...(job.error ? { error: { ...job.error } } : {}),
  };
}

export class JobManager {
  private readonly jobs = new Map<string, JobRecord>();

  public createJob(id?: string): JobRecord {
    const now = new Date().toISOString();
    const jobId = id ?? crypto.randomUUID();
    const record: JobRecord = {
      id: jobId,
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      progress: createInitialProgress(),
    };
    this.jobs.set(jobId, record);
    return cloneJob(record);
  }

  public getJob(id: string): JobRecord | undefined {
    const job = this.jobs.get(id);
    return job ? cloneJob(job) : undefined;
  }

  public markRunning(id: string): JobRecord | undefined {
    const job = this.jobs.get(id);
    if (!job) {
      return undefined;
    }
    job.status = 'running';
    job.updatedAt = new Date().toISOString();
    return cloneJob(job);
  }

  public updateProgress(id: string, progress: DriveProgressEvent): JobRecord | undefined {
    const job = this.jobs.get(id);
    if (!job) {
      return undefined;
    }
    job.progress = { ...progress };
    if (job.status === 'queued') {
      job.status = 'running';
    }
    job.updatedAt = new Date().toISOString();
    return cloneJob(job);
  }

  public completeJob(
    id: string,
    result: DriveProcessSummary,
    zipPath?: string,
  ): JobRecord | undefined {
    const job = this.jobs.get(id);
    if (!job) {
      return undefined;
    }
    job.status = 'completed';
    job.result = result;
    job.progress = {
      processed: result.total,
      total: result.total,
      succeeded: result.succeeded,
      failed: result.failed,
      skipped: result.skipped,
      percent: 100,
      currentFile: '',
    };
    if (zipPath) {
      job.zipPath = zipPath;
      job.downloadUrl = `/api/v1/jobs/${encodeURIComponent(id)}/download`;
    }
    job.updatedAt = new Date().toISOString();
    return cloneJob(job);
  }

  public failJob(id: string, error: JobErrorInfo): JobRecord | undefined {
    const job = this.jobs.get(id);
    if (!job) {
      return undefined;
    }
    job.status = 'failed';
    job.error = { ...error };
    job.updatedAt = new Date().toISOString();
    return cloneJob(job);
  }

  public listJobs(): JobRecord[] {
    return Array.from(this.jobs.values()).map(cloneJob);
  }
}
