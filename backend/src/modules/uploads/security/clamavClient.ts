import net from 'node:net';
import type { ScanStatus } from '../models/upload.models.js';

export interface ClamAvConfig {
  host: string;
  port: number;
  timeoutMs: number;
}

export interface ClamAvScanResult {
  status: Exclude<ScanStatus, 'PENDING'>;
  signature: string | null;
  rawResponse: string;
}

export interface ClamAvClient {
  ping(): Promise<boolean>;
  scanBuffer(buffer: Buffer): Promise<ClamAvScanResult>;
}

const CHUNK_SIZE = 64 * 1024; // 64 KB chunks for clamd INSTREAM protocol

/**
 * Zero-dependency clamd TCP INSTREAM protocol client using Node's built-in node:net.
 * Never marks a file CLEAN on socket errors or timeouts.
 */
export function createClamAvClient(cfg: ClamAvConfig): ClamAvClient {
  function sendCommand(payload: Buffer[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      let response = '';
      let settled = false;

      const finish = (err?: Error, result?: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (err) reject(err);
        else resolve(result ?? '');
      };

      socket.setTimeout(cfg.timeoutMs);
      socket.once('timeout', () => finish(new Error(`ClamAV timeout after ${cfg.timeoutMs}ms`)));
      socket.once('error', (err) => finish(err));

      socket.on('data', (chunk) => {
        response += chunk.toString('utf8');
        if (response.includes('\0') || response.includes('\n')) {
          finish(undefined, response.replaceAll('\0', '').trim());
        }
      });

      socket.once('end', () => finish(undefined, response.replaceAll('\0', '').trim()));

      socket.connect(cfg.port, cfg.host, () => {
        for (const buf of payload) {
          socket.write(buf);
        }
      });
    });
  }

  return {
    async ping(): Promise<boolean> {
      try {
        const res = await sendCommand([Buffer.from('zPING\0', 'ascii')]);
        return res === 'PONG';
      } catch {
        return false;
      }
    },

    async scanBuffer(buffer: Buffer): Promise<ClamAvScanResult> {
      const frames: Buffer[] = [Buffer.from('zINSTREAM\0', 'ascii')];
      for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
        const slice = buffer.subarray(offset, offset + CHUNK_SIZE);
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(slice.length, 0);
        frames.push(lenBuf, slice);
      }
      const zeroTerm = Buffer.alloc(4);
      zeroTerm.writeUInt32BE(0, 0);
      frames.push(zeroTerm);

      const rawResponse = await sendCommand(frames);

      if (/^stream:\s*OK$/i.test(rawResponse)) {
        return { status: 'CLEAN', signature: null, rawResponse };
      }

      const foundMatch = /^stream:\s*(.+?)\s+FOUND$/i.exec(rawResponse);
      if (foundMatch) {
        return {
          status: 'INFECTED',
          signature: foundMatch[1]?.trim() || 'UNKNOWN_SIGNATURE',
          rawResponse,
        };
      }

      throw new Error(`ClamAV returned unexpected scan response: ${rawResponse}`);
    },
  };
}
