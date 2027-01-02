import { deflateRawSync } from 'node:zlib';
import { Types, type Connection } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { AppLogger } from '../../src/config/logger.js';
import { parseXlsxBuffer } from '../../src/modules/uploads/security/xlsxParser.js';
import type { ClamAvClient } from '../../src/modules/uploads/security/clamavClient.js';
import {
  createAttachmentScanProcessor,
  handleScanJobFailure,
} from '../../src/modules/uploads/workers/attachmentScan.worker.js';
import { createUploadsService } from '../../src/modules/uploads/services/uploads.service.js';

const mockLogger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  trace: vi.fn(),
  fatal: vi.fn(),
  child: () => mockLogger,
} as unknown as AppLogger;

function buildZip(files: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const compressed = deflateRawSync(file.content);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(file.content.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(file.content.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);

    localParts.push(lfh, nameBuf, compressed);
    cdParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function queryChain<T>(result: T) {
  return {
    lean: () => ({ exec: vi.fn().mockResolvedValue(result) }),
    exec: vi.fn().mockResolvedValue(result),
  };
}

describe('Option A — BANK_STATEMENT ERP Excel template', () => {
  it('skips title banner row, ignores empty spacer column, and disambiguates duplicate headers', async () => {
    const sheet1 = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<worksheet><sheetData>',
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Sample ERP &amp; Bank Statement Report</t></is></c></row>',
      '<row r="2">',
      '<c r="A2" t="inlineStr"><is><t>Number</t></is></c>',
      '<c r="B2" t="inlineStr"><is><t>Opening</t></is></c>',
      '<c r="C2" t="inlineStr"><is><t>Debit</t></is></c>',
      '<c r="D2" t="inlineStr"><is><t>Credit</t></is></c>',
      '<c r="E2" t="inlineStr"><is><t>Closing</t></is></c>',
      '<c r="G2" t="inlineStr"><is><t>Account Name</t></is></c>',
      '<c r="H2" t="inlineStr"><is><t>Opening</t></is></c>',
      '</row>',
      '<row r="3">',
      '<c r="A3"><v>1</v></c>',
      '<c r="B3"><v>100</v></c>',
      '<c r="C3"><v>20</v></c>',
      '<c r="D3"><v>10</v></c>',
      '<c r="E3"><v>110</v></c>',
      '<c r="G3" t="inlineStr"><is><t>Cash in Hand</t></is></c>',
      '<c r="H3"><v>100</v></c>',
      '</row>',
      '</sheetData></worksheet>',
    ].join('');

    const zip = buildZip([
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(sheet1, 'utf8') },
    ]);

    const parsed = await parseXlsxBuffer(zip, {
      skipTitleBanner: true,
      allowSparseHeaders: true,
    });

    expect(parsed.headers).toEqual([
      'Number',
      'Opening',
      'Debit',
      'Credit',
      'Closing',
      'Account Name',
      'Opening_2',
    ]);
    expect(parsed.rows).toEqual([
      {
        rowNumber: 3,
        data: {
          Number: '1',
          Opening: '100',
          Debit: '20',
          Credit: '10',
          Closing: '110',
          'Account Name': 'Cash in Hand',
          Opening_2: '100',
        },
      },
    ]);
  });

  it('exposes BANK_STATEMENT CSV template header via uploadsService.getTemplateCsv', () => {
    const svc = createUploadsService({
      getDatabaseConnection: () => null,
      authAuditRepository: { append: vi.fn() },
      logger: mockLogger,
    });
    const tpl = svc.getTemplateCsv('BANK_STATEMENT');
    expect(tpl.fileName).toBe('bank_statement_template.csv');
    expect(tpl.content).toContain('"Account Name"');
    expect(tpl.content).toContain('"Opening"');
    expect(tpl.content).toContain('"Closing"');
  });
});

describe('Option B — ClamAV attachment-scan worker scaffolding (MOCKED clamd)', () => {
  it('updates scanStatus to CLEAN and records ATTACHMENT_SCANNED audit event on OK verdict', async () => {
    const attId = new Types.ObjectId();
    const updateOne = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) });
    const append = vi.fn().mockResolvedValue(undefined);
    const clamAvClient: ClamAvClient = {
      ping: vi.fn().mockResolvedValue(true),
      scanBuffer: vi.fn().mockResolvedValue({
        status: 'CLEAN',
        signature: null,
        rawResponse: 'stream: OK',
      }),
    };

    const models = {
      Attachment: {
        findById: vi.fn().mockReturnValue(
          queryChain({
            _id: attId,
            storageProvider: 'local',
            storageKey: 'abc.csv',
            cloudinaryPublicId: null,
            resourceType: null,
            scanStatus: 'PENDING',
            districtId: null,
            societyId: null,
            pacsId: null,
          }),
        ),
        updateOne,
      },
      DataUpload: {},
      UploadRow: {},
      District: {},
      Society: {},
      Pacs: {},
      Department: {},
    };

    const processJob = createAttachmentScanProcessor({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append },
      storageProvider: {
        name: 'local',
        store: vi.fn(),
        delete: vi.fn(),
        readBuffer: vi.fn().mockResolvedValue(Buffer.from('safe')),
      },
      clamAvClient,
      logger: mockLogger,
    });

    const result = await processJob({ attachmentId: attId.toHexString(), uploadRef: 'UPL-TEST-1' });
    expect(result.scanStatus).toBe('CLEAN');
    expect(updateOne).toHaveBeenCalledWith(
      { _id: attId },
      { $set: { scanStatus: 'CLEAN' } },
    );
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ATTACHMENT_SCANNED',
        outcome: 'SUCCESS',
      }),
    );
  });

  it('marks INFECTED with HIGH severity when clamd detects malware', async () => {
    const attId = new Types.ObjectId();
    const updateOne = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) });
    const append = vi.fn().mockResolvedValue(undefined);
    const clamAvClient: ClamAvClient = {
      ping: vi.fn().mockResolvedValue(true),
      scanBuffer: vi.fn().mockResolvedValue({
        status: 'INFECTED',
        signature: 'Eicar-Test-Signature',
        rawResponse: 'stream: Eicar-Test-Signature FOUND',
      }),
    };

    const models = {
      Attachment: {
        findById: vi.fn().mockReturnValue(
          queryChain({
            _id: attId,
            storageProvider: 'local',
            storageKey: 'eicar.csv',
            scanStatus: 'PENDING',
            districtId: null,
            societyId: null,
            pacsId: null,
          }),
        ),
        updateOne,
      },
      DataUpload: {},
      UploadRow: {},
      District: {},
      Society: {},
      Pacs: {},
      Department: {},
    };

    const processJob = createAttachmentScanProcessor({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append },
      storageProvider: {
        name: 'local',
        store: vi.fn(),
        delete: vi.fn(),
        readBuffer: vi.fn().mockResolvedValue(Buffer.from('X5O!P%@AP')),
      },
      clamAvClient,
      logger: mockLogger,
    });

    const result = await processJob({ attachmentId: attId.toHexString() });
    expect(result.scanStatus).toBe('INFECTED');
    expect(result.signature).toBe('Eicar-Test-Signature');
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ATTACHMENT_SCANNED',
        outcome: 'DENIED',
        severity: 'HIGH',
      }),
    );
  });

  it('routes exhausted scan failures to attachment-scan-dlq without marking CLEAN', async () => {
    const moveToDeadLetter = vi.fn().mockResolvedValue(undefined);
    await handleScanJobFailure(
      {
        logger: mockLogger,
        queueRegistry: { moveToDeadLetter },
      },
      {
        jobId: 'scan-123',
        data: { attachmentId: new Types.ObjectId().toHexString() },
        attemptsMade: 3,
        err: new Error('clamd connection refused'),
      },
    );
    expect(moveToDeadLetter).toHaveBeenCalledWith(
      'attachment-scan',
      expect.objectContaining({
        jobId: 'scan-123',
        attemptsMade: 3,
      }),
    );
  });
});
