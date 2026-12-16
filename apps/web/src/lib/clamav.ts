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
      for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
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
  return scanStreamWithClamAV(
    async (writeChunk) => {
      const stream = fs.createReadStream(filePath, { highWaterMark: CHUNK_SIZE });
      for await (const chunk of stream) {
        await writeChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
    },
    options
  );
}
