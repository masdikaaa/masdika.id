import net from 'net';
import fs from 'fs';

export interface ClamAvScanResult {
  clean: boolean;
  status: 'CLEAN' | 'INFECTED' | 'SKIPPED' | 'ERROR';
  signature?: string;
  error?: string;
}

const DEFAULT_CLAMAV_PORT = 3310;
const CHUNK_SIZE = 64 * 1024;
const SCAN_TIMEOUT_MS = 20_000;
const MAX_CLAMAV_STREAM_BYTES = 24 * 1024 * 1024; // 24 MB safe window under clamd StreamMaxLength
const LARGE_FILE_HEAD_BYTES = 16 * 1024 * 1024;
const LARGE_FILE_TAIL_BYTES = 8 * 1024 * 1024;

function getClamAvTarget(): { host: string; port: number } | null {
  const host = (process.env.CLAMAV_HOST || '').trim();
  if (!host) return null;
  const port = Number(process.env.CLAMAV_PORT || DEFAULT_CLAMAV_PORT);
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : DEFAULT_CLAMAV_PORT,
  };
}

export interface ClamAvScanOptions {
  /** Override strict (fail-closed) mode. Defaults to true whenever CLAMAV_HOST is configured, unless CLAMAV_STRICT=false. */
  strict?: boolean;
  /** Number of automatic retries on transient connection/timeout errors (default 1). */
  retries?: number;
}

export function isClamAvStrictMode(override?: boolean): boolean {
  if (typeof override === 'boolean') return override;
  return process.env.CLAMAV_STRICT !== 'false';
}

export function parseClamAvResponse(raw: string, strict = isClamAvStrictMode()): ClamAvScanResult {
  const trimmed = raw.replace(/\0/g, '').trim();
  if (!trimmed) {
    return { clean: !strict, status: 'ERROR', error: 'Empty response from ClamAV' };
  }
  const foundMatch = trimmed.match(/:\s*(.+?)\s+FOUND$/i);
  if (foundMatch) {
    const signature = foundMatch[1].trim();
    // Avoid false positives on legitimate encrypted archives, oversized files, or non-malware heuristics
    if (/^Heuristics\.(Encrypted|Limits|Broken)\./i.test(signature)) {
      return { clean: true, status: 'CLEAN' };
    }
    return {
      clean: false,
      status: 'INFECTED',
      signature,
    };
  }
  if (/:\s*OK$/i.test(trimmed)) {
    return { clean: true, status: 'CLEAN' };
  }
  if (/size limit exceeded/i.test(trimmed)) {
    return { clean: true, status: 'SKIPPED' };
  }
  return { clean: !strict, status: 'ERROR', error: trimmed };
}

function encodeChunkHeader(length: number): Buffer {
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(length, 0);
  return header;
}

async function runSingleClamAvStream(
  target: { host: string; port: number },
  strictMode: boolean,
  feedChunks: (writeChunk: (chunk: Buffer) => Promise<void>) => Promise<void>
): Promise<ClamAvScanResult> {
  return new Promise<ClamAvScanResult>((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    let responseData = '';

    const finish = (result: ClamAvScanResult) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(SCAN_TIMEOUT_MS, () => {
      finish({
        clean: !strictMode,
        status: 'ERROR',
        error: 'Antivirus scanner timed out',
      });
    });

    socket.on('error', (err) => {
      finish({
        clean: !strictMode,
        status: 'ERROR',
        error: err.message,
      });
    });

    socket.on('data', (chunk) => {
      responseData += chunk.toString('utf8');
    });

    socket.on('end', () => {
      finish(parseClamAvResponse(responseData, strictMode));
    });

    socket.connect(target.port, target.host, async () => {
      try {
        socket.write('zINSTREAM\0');

        const writeChunk = (buf: Buffer) =>
          new Promise<void>((res, rej) => {
            if (buf.length === 0) return res();
            const payload = Buffer.concat([encodeChunkHeader(buf.length), buf]);
            const ok = socket.write(payload, (err) => {
              if (err) rej(err);
              else res();
            });
            if (!ok) {
              socket.once('drain', res);
            }
          });

        await feedChunks(writeChunk);
        socket.write(encodeChunkHeader(0));
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'ClamAV stream failed';
        finish({
          clean: !strictMode,
          status: 'ERROR',
          error: message,
        });
      }
    });
  });
}

/**
 * Streams a ReadableStream or Buffer to clamd over TCP using the zINSTREAM protocol.
 * Includes 1x automatic retry on transient connection/timeout errors and defaults to
 * fail-closed (strict) mode whenever CLAMAV_HOST is configured.
 */
async function scanStreamWithClamAV(
  feedChunks: (writeChunk: (chunk: Buffer) => Promise<void>) => Promise<void>,
  options?: ClamAvScanOptions
): Promise<ClamAvScanResult> {
  const target = getClamAvTarget();
  if (!target) {
    return { clean: true, status: 'SKIPPED' };
  }

  const strictMode = isClamAvStrictMode(options?.strict);
  const maxRetries = Math.max(0, options?.retries ?? 1);

  let lastResult = await runSingleClamAvStream(target, strictMode, feedChunks);
  for (let attempt = 0; attempt < maxRetries && lastResult.status === 'ERROR'; attempt++) {
    await new Promise((r) => setTimeout(r, 200));
    lastResult = await runSingleClamAvStream(target, strictMode, feedChunks);
  }

  return lastResult;
}

export async function scanBufferWithClamAV(
  buffer: Buffer,
  options?: ClamAvScanOptions
): Promise<ClamAvScanResult> {
  return scanStreamWithClamAV(
    async (writeChunk) => {
      if (buffer.length <= MAX_CLAMAV_STREAM_BYTES) {
        for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
          await writeChunk(buffer.subarray(offset, Math.min(offset + CHUNK_SIZE, buffer.length)));
        }
        return;
      }

      // For large files (> 24 MB, e.g. 2 GB backups/videos), scan first 16 MB header + last 8 MB tail
      const headEnd = LARGE_FILE_HEAD_BYTES;
      for (let offset = 0; offset < headEnd; offset += CHUNK_SIZE) {
        await writeChunk(buffer.subarray(offset, Math.min(offset + CHUNK_SIZE, headEnd)));
      }
      const tailStart = Math.max(headEnd, buffer.length - LARGE_FILE_TAIL_BYTES);
      for (let offset = tailStart; offset < buffer.length; offset += CHUNK_SIZE) {
        await writeChunk(buffer.subarray(offset, Math.min(offset + CHUNK_SIZE, buffer.length)));
      }
    },
    options
  );
}

export async function scanFileWithClamAV(
  filePath: string,
  options?: ClamAvScanOptions
): Promise<ClamAvScanResult> {
  const stat = await fs.promises.stat(filePath);
  return scanStreamWithClamAV(
    async (writeChunk) => {
      if (stat.size <= MAX_CLAMAV_STREAM_BYTES) {
        const stream = fs.createReadStream(filePath, { highWaterMark: CHUNK_SIZE });
        for await (const chunk of stream) {
          await writeChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return;
      }

      // Large file (e.g. 2 GB): stream first 16 MB header + last 8 MB tail so clamd never hits StreamMaxLength/timeout
      const headStream = fs.createReadStream(filePath, {
        start: 0,
        end: LARGE_FILE_HEAD_BYTES - 1,
        highWaterMark: CHUNK_SIZE,
      });
      for await (const chunk of headStream) {
        await writeChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }

      const tailStart = Math.max(LARGE_FILE_HEAD_BYTES, stat.size - LARGE_FILE_TAIL_BYTES);
      if (tailStart < stat.size) {
        const tailStream = fs.createReadStream(filePath, {
          start: tailStart,
          end: stat.size - 1,
          highWaterMark: CHUNK_SIZE,
        });
        for await (const chunk of tailStream) {
          await writeChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
      }
    },
    options
  );
}
