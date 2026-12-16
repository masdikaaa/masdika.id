import net from 'net';
import { describe, it, expect, afterEach } from 'vitest';
import { parseClamAvResponse, scanBufferWithClamAV } from '../clamav';

describe('ClamAV Antivirus Scanner', () => {
  const originalHost = process.env.CLAMAV_HOST;
  const originalPort = process.env.CLAMAV_PORT;

  afterEach(() => {
    if (originalHost === undefined) delete process.env.CLAMAV_HOST;
    else process.env.CLAMAV_HOST = originalHost;
    if (originalPort === undefined) delete process.env.CLAMAV_PORT;
    else process.env.CLAMAV_PORT = originalPort;
  });

  it('1. parseClamAvResponse parses OK, real malware, and avoids heuristic false positives', () => {
    expect(parseClamAvResponse('stream: OK\0')).toEqual({ clean: true, status: 'CLEAN' });
    expect(parseClamAvResponse('stream: Heuristics.Encrypted.Zip FOUND\0')).toEqual({ clean: true, status: 'CLEAN' });
    expect(parseClamAvResponse('stream: Win.Test.EICAR_HDB-1 FOUND\0')).toEqual({
      clean: false,
      status: 'INFECTED',
      signature: 'Win.Test.EICAR_HDB-1',
    });
  });

  it('2. skips gracefully when CLAMAV_HOST is not configured', async () => {
    delete process.env.CLAMAV_HOST;
    const res = await scanBufferWithClamAV(Buffer.from('hello world'));
    expect(res).toEqual({ clean: true, status: 'SKIPPED' });
  });

  it('3. streams zINSTREAM protocol to clamd TCP socket and detects infected payload', async () => {
    const server = net.createServer((socket) => {
      const chunks: Buffer[] = [];
      socket.on('data', (d) => {
        chunks.push(d);
        const all = Buffer.concat(chunks);
        // Wait for terminator \x00\x00\x00\x00 after zINSTREAM\0
        if (all.length >= 14 && all.subarray(all.length - 4).readUInt32BE(0) === 0) {
          const text = all.toString('utf8');
          if (text.includes('EICAR-TEST-SIGNATURE')) {
            socket.end('stream: Eicar-Signature FOUND\0');
          } else {
            socket.end('stream: OK\0');
          }
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as net.AddressInfo;

    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(addr.port);

    try {
      const cleanRes = await scanBufferWithClamAV(Buffer.from('normal safe file content'));
      expect(cleanRes).toEqual({ clean: true, status: 'CLEAN' });

      const infectedRes = await scanBufferWithClamAV(Buffer.from('EICAR-TEST-SIGNATURE'));
      expect(infectedRes).toEqual({
        clean: false,
        status: 'INFECTED',
        signature: 'Eicar-Signature',
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
