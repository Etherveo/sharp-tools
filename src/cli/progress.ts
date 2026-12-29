import { formatBytes, formatDuration } from './options.js';

export interface ProgressReporterOptions {
  stream?: NodeJS.WriteStream;
  width?: number;
}

export class ProgressReporter {
  private readonly stream: NodeJS.WriteStream;
  private readonly barWidth: number;
  private readonly isTTY: boolean;
  private lastLineLength = 0;

  constructor(options?: ProgressReporterOptions) {
    this.stream = options?.stream ?? process.stderr;
    this.barWidth = Math.max(8, Math.floor(options?.width ?? 12));
    this.isTTY = Boolean(this.stream.isTTY);
  }

  public update(current: number, total: number, label: string): void {
    const safeTotal = Math.max(0, Math.floor(total));
    const safeCurrent = Math.max(0, Math.min(safeTotal || current, Math.floor(current)));
    const percent =
      safeTotal > 0 ? Math.min(100, Math.round((safeCurrent / safeTotal) * 100)) : 100;
    const cleanLabel = label.replace(/[\r\n\t]+/g, ' ').trim();

    if (this.isTTY) {
      const filled = Math.round((percent / 100) * this.barWidth);
      const empty = Math.max(0, this.barWidth - filled);
      const bar = `${'#'.repeat(filled)}${'-'.repeat(empty)}`;
      const line = `[${bar}] ${safeCurrent}/${safeTotal} (${percent}%) ${cleanLabel}`;
      const maxCols = Math.max(40, (this.stream.columns ?? 100) - 1);
      const clipped = line.length > maxCols ? `${line.slice(0, maxCols - 3)}...` : line;
      const padding =
        this.lastLineLength > clipped.length ? ' '.repeat(this.lastLineLength - clipped.length) : '';
      this.stream.write(`\r${clipped}${padding}`);
      this.lastLineLength = clipped.length;
      return;
    }

    this.stream.write(`[${safeCurrent}/${safeTotal}] (${percent}%) ${cleanLabel}\n`);
  }

  public done(): void {
    if (this.isTTY && this.lastLineLength > 0) {
      this.stream.write(`\r${' '.repeat(this.lastLineLength)}\r`);
      this.lastLineLength = 0;
    }
  }
}

export interface SummaryErrorItem {
  name: string;
  message: string;
}

export interface SummaryInput {
  title: string;
  dryRun?: boolean;
  total: number;
  succeeded: number;
  skipped: number;
  failed: number;
  totalInputBytes: number;
  totalOutputBytes: number;
  savedBytes?: number;
  savedPercent?: number;
  durationMs: number;
  outputLocation?: string;
  outputWebViewLink?: string;
  errors?: SummaryErrorItem[];
  stream?: NodeJS.WriteStream;
}

export function printSummary(summary: SummaryInput): void {
  const out = summary.stream ?? process.stdout;
  const isDryRun = summary.dryRun === true;
  const headerTag = isDryRun ? ' (DRY RUN)' : '';

  const savedBytes =
    summary.savedBytes !== undefined
      ? summary.savedBytes
      : isDryRun
        ? 0
        : summary.totalInputBytes - summary.totalOutputBytes;
  const savedPercent =
    summary.savedPercent !== undefined
      ? summary.savedPercent
      : !isDryRun && summary.totalInputBytes > 0
        ? Number(((savedBytes / summary.totalInputBytes) * 100).toFixed(2))
        : 0;

  const lines: string[] = [
    '',
    `=== ${summary.title}${headerTag} ===`,
    `Total     : ${summary.total}`,
    `Sukses    : ${summary.succeeded}`,
    `Dilewati  : ${summary.skipped}`,
    `Gagal     : ${summary.failed}`,
  ];

  if (isDryRun) {
    lines.push(`Ukuran in : ${formatBytes(summary.totalInputBytes)}`);
    lines.push('Ukuran out: (simulasi, belum ditulis)');
  } else {
    lines.push(
      `Ukuran    : ${formatBytes(summary.totalInputBytes)} -> ${formatBytes(summary.totalOutputBytes)}`,
    );
    const savedPrefix = savedBytes >= 0 ? 'Hemat' : 'Bertambah';
    const displaySavedBytes = Math.abs(savedBytes);
    const displaySavedPercent = Math.abs(savedPercent).toFixed(2);
    lines.push(`Ruang     : ${savedPrefix} ${formatBytes(displaySavedBytes)} (${displaySavedPercent}%)`);
  }

  lines.push(`Durasi    : ${formatDuration(summary.durationMs)}`);

  if (summary.outputLocation && summary.outputLocation.trim().length > 0) {
    lines.push(`Output    : ${summary.outputLocation}`);
  }

  if (summary.outputWebViewLink && summary.outputWebViewLink.trim().length > 0) {
    lines.push(`Link Drive: ${summary.outputWebViewLink}`);
  }

  if (summary.errors && summary.errors.length > 0) {
    lines.push('');
    lines.push(`Daftar error (${summary.errors.length}):`);
    const maxListed = 20;
    const shown = summary.errors.slice(0, maxListed);
    for (const item of shown) {
      lines.push(`  - ${item.name}: ${item.message}`);
    }
    if (summary.errors.length > maxListed) {
      lines.push(`  ... dan ${summary.errors.length - maxListed} error lainnya.`);
    }
  }

  lines.push('');
  out.write(`${lines.join('\n')}\n`);
}
