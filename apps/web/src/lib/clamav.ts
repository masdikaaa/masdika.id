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

export function parseClamAvResponse(raw: string): ClamAvScanResult {
  const trimmed = raw.replace(/\0/g, '').trim();
  if (!trimmed) {
    return { clean: true, status: 'ERROR', error: 'Empty response from ClamAV' };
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
  return { clean: true, status: 'ERROR', error: trimmed };
}

function encodeChunkHeader(length: number): Buffer {
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(length, 0);
  return header;
}

/**
 * Streams a ReadableStream or Buffer to clamd over TCP using the zINSTREAM protocol.
 */
async function scanStreamWithClamAV(
  feedChunks: (writeChunk: (chunk: Buffer) => Promise<void>) => Promise<void>
): Promise<ClamAvScanResult> {
  const target = getClamAvTarget();
  if (!target) {
    return { clean: true, status: 'SKIPPED' };
  }

  const strictMode = process.env.CLAMAV_STRICT === 'true';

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
      finish(
        strictMode
          ? { clean: false, status: 'ERROR', error: 'Antivirus scanner timed out' }
          : { clean: true, status: 'ERROR', error: 'Antivirus scanner timed out' }
      );
    });

    socket.on('error', (err) => {
      finish(
        strictMode
          ? { clean: false, status: 'ERROR', error: err.message }
          : { clean: true, status: 'ERROR', error: err.message }
      );
    });

    socket.on('data', (chunk) => {
      responseData += chunk.toString('utf8');
    });

    socket.on('end', () => {
      finish(parseClamAvResponse(responseData));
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
      } catch (err: any) {
        finish(
          strictMode
            ? { clean: false, status: 'ERROR', error: err?.message || 'ClamAV stream failed' }
            : { clean: true, status: 'ERROR', error: err?.message || 'ClamAV stream failed' }
        );
      }
    });
  });
}

export async function scanBufferWithClamAV(buffer: Buffer): Promise<ClamAvScanResult> {
  return scanStreamWithClamAV(async (writeChunk) => {
    for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
      await writeChunk(buffer.subarray(offset, Math.min(offset + CHUNK_SIZE, buffer.length)));
    }
  });
}

export async function scanFileWithClamAV(filePath: string): Promise<ClamAvScanResult> {
  return scanStreamWithClamAV(async (writeChunk) => {
    const stream = fs.createReadStream(filePath, { highWaterMark: CHUNK_SIZE });
    for await (const chunk of stream) {
      await writeChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
  });
}
