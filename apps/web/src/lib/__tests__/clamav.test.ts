import net from 'net';
import { describe, it, expect, afterEach } from 'vitest';
import { parseClamAvResponse, scanBufferWithClamAV } from '../clamav';
import { evaluateS3ObjectThreat } from '../s3-malware-scanner';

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
    expect(parseClamAvResponse('INSTREAM size limit exceeded. ERROR\0')).toEqual({ clean: true, status: 'SKIPPED' });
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

  it('4. enforces Strict Fail-Closed mode by default on scanner error and retries 1x automatically', async () => {
    delete process.env.CLAMAV_STRICT;

    let attempts = 0;
    const retryServer = net.createServer((socket) => {
      attempts += 1;
      if (attempts === 1) {
        // Simulate transient socket drop on first attempt
        socket.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      socket.on('data', (d) => {
        chunks.push(d);
        const all = Buffer.concat(chunks);
        if (all.length >= 14 && all.subarray(all.length - 4).readUInt32BE(0) === 0) {
          socket.end('stream: OK\0');
        }
      });
    });

    await new Promise<void>((resolve) => retryServer.listen(0, '127.0.0.1', resolve));
    const addr = retryServer.address() as net.AddressInfo;
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(addr.port);

    try {
      const recovered = await scanBufferWithClamAV(Buffer.from('safe payload'));
      expect(attempts).toBe(2);
      expect(recovered).toEqual({ clean: true, status: 'CLEAN' });
    } finally {
      await new Promise<void>((resolve) => retryServer.close(() => resolve()));
    }

    // Now test unreachable port -> strict fail-closed rejects upload
    const deadServer = net.createServer();
    await new Promise<void>((resolve) => deadServer.listen(0, '127.0.0.1', resolve));
    const deadPort = (deadServer.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => deadServer.close(() => resolve()));

    process.env.CLAMAV_PORT = String(deadPort);
    const strictBlocked = await scanBufferWithClamAV(Buffer.from('safe payload'));
    expect(strictBlocked.clean).toBe(false);
    expect(strictBlocked.status).toBe('ERROR');

    // Non-strict override allows fail-open
    const nonStrict = await scanBufferWithClamAV(Buffer.from('safe payload'), { strict: false, retries: 0 });
    expect(nonStrict.clean).toBe(true);
    expect(nonStrict.status).toBe('ERROR');
  });

  it('5. evaluateS3ObjectThreat detects forbidden extensions, webshells, and ClamAV malware', async () => {
    delete process.env.CLAMAV_HOST;

    const phpExt = await evaluateS3ObjectThreat('uploads/shell.php.jpg', Buffer.from('hello'));
    expect(phpExt.infected).toBe(true);

    const phpBody = await evaluateS3ObjectThreat('uploads/readme.txt', Buffer.from('<?php system($_GET["c"]); ?>'));
    expect(phpBody.infected).toBe(true);

    const cleanTxt = await evaluateS3ObjectThreat('docs/config.json', Buffer.from('{"ok":true}'));
    expect(cleanTxt).toEqual({ infected: false });
  });
});
