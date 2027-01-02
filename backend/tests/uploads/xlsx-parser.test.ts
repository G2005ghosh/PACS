import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseXlsxBuffer } from '../../src/modules/uploads/security/xlsxParser.js';
import { validateAndDecodeUpload } from '../../src/modules/uploads/security/fileValidation.js';
import { ValidationError } from '../../src/shared/errors.js';

/** Minimal stored/deflated ZIP builder for unit tests (zero external deps). */
function buildZip(files: Array<{ name: string; content: Buffer; method?: 0 | 8 }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const method = file.method ?? 8;
    const compressed = method === 8 ? deflateRawSync(file.content) : file.content;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(file.content.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(method, 10);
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

describe('zero-dependency secure XLSX parser', () => {
  it('parses sharedStrings, inlineStr, numeric, and formula cached values safely', async () => {
    const sharedStrings = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<si><t>code</t></si>',
      '<si><t>name</t></si>',
      '<si><t>stateCode</t></si>',
      '<si><t>D01</t></si>',
      '<si><t>District &amp; One</t></si>',
      '<si><t>WB</t></si>',
      '</sst>',
    ].join('');

    const sheet1 = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>',
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>',
      '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="s"><v>5</v></c></row>',
      '<row r="3"><c r="A3" t="inlineStr"><is><t>D02</t></is></c><c r="B3"><f>CONCAT("X","Y")</f><v>CachedVal</v></c><c r="C3" t="inlineStr"><is><t>OD</t></is></c></row>',
      '</sheetData></worksheet>',
    ].join('');

    const zip = buildZip([
      { name: 'xl/sharedStrings.xml', content: Buffer.from(sharedStrings, 'utf8') },
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(sheet1, 'utf8') },
    ]);

    const validated = validateAndDecodeUpload({
      fileName: 'districts.xlsx',
      contentBase64: zip.toString('base64'),
    });
    expect(validated.fileFormat).toBe('XLSX');

    const parsed = await parseXlsxBuffer(validated.buffer);
    expect(parsed.headers).toEqual(['code', 'name', 'stateCode']);
    expect(parsed.rows).toEqual([
      { rowNumber: 2, data: { code: 'D01', name: 'District & One', stateCode: 'WB' } },
      { rowNumber: 3, data: { code: 'D02', name: 'CachedVal', stateCode: 'OD' } },
    ]);
  });

  it('rejects XML DTD/entity declarations (XXE guard)', async () => {
    const xxeSheet = '<!DOCTYPE foo [<!ENTITY xxe "boom">]><worksheet><sheetData/></worksheet>';
    const zip = buildZip([
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(xxeSheet, 'utf8') },
    ]);
    await expect(parseXlsxBuffer(zip)).rejects.toThrow(/DTD\/entity/i);
  });

  it('rejects malformed archives without central directory and empty workbooks', async () => {
    await expect(parseXlsxBuffer(Buffer.from('PK\x03\x04corrupt'))).rejects.toBeInstanceOf(
      ValidationError,
    );

    const emptyZip = buildZip([
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from('<worksheet><sheetData/></worksheet>', 'utf8') },
    ]);
    await expect(parseXlsxBuffer(emptyZip)).rejects.toThrow(/no header row/i);
  });

  it('rejects macro-enabled entries (vbaProject.bin) and path traversal entries', async () => {
    const macroZip = buildZip([
      { name: 'xl/vbaProject.bin', content: Buffer.from('macro-bytes') },
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from('<worksheet><sheetData/></worksheet>') },
    ]);
    await expect(parseXlsxBuffer(macroZip)).rejects.toThrow(/macro/i);

    const traversalZip = buildZip([
      { name: '../evil.xml', content: Buffer.from('bad') },
      { name: 'xl/worksheets/sheet1.xml', content: Buffer.from('<worksheet><sheetData/></worksheet>') },
    ]);
    await expect(parseXlsxBuffer(traversalZip)).rejects.toThrow(/path traversal/i);
  });
});
