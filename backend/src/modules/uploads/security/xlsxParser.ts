import { inflateRawSync } from 'node:zlib';
import { ValidationError } from '../../../shared/errors.js';
import {
  MAX_CSV_ROWS,
  MAX_UPLOAD_SIZE_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_RATIO,
  type ParsedCsvResult,
} from './fileValidation.js';

const MAX_COLUMNS = 100;
const MAX_ENTRY_UNCOMPRESSED_BYTES = MAX_UPLOAD_SIZE_BYTES * 10;
const EOCD_SIGNATURE = 0x06054b50;
const CDH_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function columnLettersToIndex(ref: string): number {
  const letters = /^([A-Z]+)/i.exec(ref)?.[1]?.toUpperCase();
  if (!letters) return -1;
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index - 1;
}

/**
 * Pure in-memory ZIP reader using the Central Directory (never writes to disk — zero Zip Slip risk).
 * Uses Node.js built-in zlib.inflateRawSync with strict maxOutputLength & ratio caps.
 */
function readZipEntriesInMemory(buffer: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory (EOCD) record near end of buffer
  const minEocdOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minEocdOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new ValidationError('Malformed Excel (.xlsx) archive: missing central directory');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new ValidationError(`Archive exceeds maximum allowed entry count (${MAX_ZIP_ENTRIES})`);
  }

  const entries = new Map<string, Buffer>();
  let pos = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== CDH_SIGNATURE) {
      throw new ValidationError('Malformed Excel (.xlsx) central directory entry');
    }
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const uncompressedSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);

    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buffer.length) {
      throw new ValidationError('Malformed Excel (.xlsx) entry filename');
    }
    const entryName = buffer.subarray(nameStart, nameEnd).toString('utf8');
    const lowerName = entryName.toLowerCase();

    if (lowerName.includes('..') || lowerName.startsWith('/') || lowerName.startsWith('\\')) {
      throw new ValidationError('Archive contains unsafe path traversal entry');
    }
    if (lowerName.includes('vbaproject.bin') || lowerName.endsWith('.xlsm')) {
      throw new ValidationError('Macro-enabled Office files are not allowed');
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_ZIP_RATIO) {
      throw new ValidationError('Archive rejected due to excessive compression ratio (ZIP-bomb guard)');
    }
    totalUncompressed += uncompressedSize;
    if (uncompressedSize > MAX_ENTRY_UNCOMPRESSED_BYTES || totalUncompressed > MAX_UPLOAD_SIZE_BYTES * 20) {
      throw new ValidationError('Archive uncompressed content exceeds safe processing limit');
    }

    // Only inflate XML files needed for worksheet reading
    if (
      lowerName === 'xl/sharedstrings.xml' ||
      lowerName === 'xl/workbook.xml' ||
      /^xl\/worksheets\/sheet\d+\.xml$/.test(lowerName)
    ) {
      if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== LFH_SIGNATURE) {
        throw new ValidationError('Malformed Excel (.xlsx) local file header');
      }
      const lfhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const lfhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) {
        throw new ValidationError('Malformed Excel (.xlsx) compressed entry bounds');
      }
      const slice = buffer.subarray(dataStart, dataEnd);
      if (method === 0) {
        entries.set(lowerName, slice);
      } else if (method === 8) {
        try {
          const inflated = inflateRawSync(slice, { maxOutputLength: MAX_ENTRY_UNCOMPRESSED_BYTES });
          entries.set(lowerName, inflated);
        } catch {
          throw new ValidationError('Failed to decompress Excel (.xlsx) worksheet safely');
        }
      } else {
        throw new ValidationError('Unsupported compression method in Excel (.xlsx) archive');
      }
    }

    pos = nameEnd + extraLen + commentLen;
  }

  return entries;
}

function rejectUnsafeXml(xml: string): void {
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) {
    throw new ValidationError('XML DTD/entity declarations are strictly prohibited in .xlsx files');
  }
}

function parseSharedStrings(xml: string): string[] {
  rejectUnsafeXml(xml);
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1] ?? '';
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    const parts: string[] = [];
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1] ?? ''));
    }
    strings.push(parts.join('').trim());
  }
  return strings;
}

function extractCellValue(cellAttrs: string, cellInner: string, sharedStrings: string[]): string {
  const typeMatch = /\bt="([^"]+)"/i.exec(cellAttrs);
  const cellType = typeMatch?.[1] ?? '';

  if (cellType === 'inlineStr') {
    const tMatch = /<t\b[^>]*>([\s\S]*?)<\/t>/i.exec(cellInner);
    return tMatch ? decodeXmlEntities(tMatch[1] ?? '').trim() : '';
  }

  // Extract cached <v> value only (never evaluate <f> formula elements)
  const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(cellInner);
  if (!vMatch) {
    return '';
  }
  const rawVal = decodeXmlEntities(vMatch[1] ?? '').trim();

  if (cellType === 's') {
    const idx = Number.parseInt(rawVal, 10);
    return Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length
      ? sharedStrings[idx] ?? ''
      : '';
  }
  if (cellType === 'b') {
    return rawVal === '1' ? 'true' : 'false';
  }
  return rawVal;
}

export interface ParseXlsxOptions {
  /** When true, automatically skips a single-cell merged title banner on Row 1 when Row 2 has >= 2 columns. */
  skipTitleBanner?: boolean;
  /** When true, ignores empty spacer columns and disambiguates duplicate column headers (e.g. Opening, Opening_2). */
  allowSparseHeaders?: boolean;
}

/**
 * Zero-dependency secure XLSX parser.
 * Parses the first worksheet in memory (zero disk writes, zero XXE, zero formula execution).
 * Returns the exact same { headers, rows } shape as parseCsvBuffer().
 */
export async function parseXlsxBuffer(
  buffer: Buffer,
  options: ParseXlsxOptions = {},
): Promise<ParsedCsvResult> {
  const entries = readZipEntriesInMemory(buffer);
  const sheetXmlBuf =
    entries.get('xl/worksheets/sheet1.xml') ??
    Array.from(entries.entries()).find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))?.[1];

  if (!sheetXmlBuf) {
    throw new ValidationError('Excel workbook contains no readable worksheet');
  }

  const sheetXml = sheetXmlBuf.toString('utf8');
  rejectUnsafeXml(sheetXml);

  const sharedStringsBuf = entries.get('xl/sharedstrings.xml');
  const sharedStrings = sharedStringsBuf
    ? parseSharedStrings(sharedStringsBuf.toString('utf8'))
    : [];

  const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row>/gi;
  const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;

  const parsedRows: Array<{ rowNumber: number; cells: Map<number, string> }> = [];
  let rowMatch: RegExpExecArray | null;
  let fallbackRowNum = 0;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    fallbackRowNum += 1;
    const rowAttrs = rowMatch[1] ?? '';
    const rowInner = rowMatch[2] ?? '';
    const rMatch = /\br="(\d+)"/i.exec(rowAttrs);
    const rowNumber = rMatch ? Number.parseInt(rMatch[1]!, 10) : fallbackRowNum;

    const cells = new Map<number, string>();
    let cellMatch: RegExpExecArray | null;
    cellRegex.lastIndex = 0;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowInner)) !== null) {
      const cAttrs = cellMatch[1] ?? '';
      const cInner = cellMatch[2] ?? '';
      const refMatch = /\br="([A-Z]+\d+)"/i.exec(cAttrs);
      const colIdx = refMatch ? columnLettersToIndex(refMatch[1]!) : fallbackCol;
      fallbackCol = colIdx + 1;
      if (colIdx < 0 || colIdx >= MAX_COLUMNS) {
        continue;
      }
      const val = extractCellValue(cAttrs, cInner, sharedStrings);
      if (val !== '') {
        cells.set(colIdx, val);
      }
    }

    if (cells.size > 0) {
      parsedRows.push({ rowNumber, cells });
    }
  }

  if (parsedRows.length === 0) {
    throw new ValidationError('Excel worksheet contains no header row');
  }

  // Optionally skip a single-cell title banner row (common in ERP/bank reports)
  let headerRowIndex = 0;
  if (
    options.skipTitleBanner &&
    parsedRows.length >= 2 &&
    parsedRows[0]!.cells.size === 1 &&
    parsedRows[1]!.cells.size >= 2
  ) {
    headerRowIndex = 1;
  }

  const headerRow = parsedRows[headerRowIndex]!;
  const maxHeaderCol = Math.max(...Array.from(headerRow.cells.keys()));
  const colMapping: Array<{ col: number; name: string }> = [];
  const seenHeaderCounts = new Map<string, number>();

  for (let col = 0; col <= maxHeaderCol; col += 1) {
    const rawHeader = (headerRow.cells.get(col) ?? '').trim();
    if (rawHeader === '') {
      if (options.allowSparseHeaders) {
        continue;
      }
      throw new ValidationError('Excel header row contains an empty column name');
    }
    if (options.allowSparseHeaders) {
      const count = (seenHeaderCounts.get(rawHeader) ?? 0) + 1;
      seenHeaderCounts.set(rawHeader, count);
      const name = count === 1 ? rawHeader : `${rawHeader}_${count}`;
      colMapping.push({ col, name });
    } else {
      colMapping.push({ col, name: rawHeader });
    }
  }

  const headers = colMapping.map((c) => c.name);
  const dataRows = parsedRows.slice(headerRowIndex + 1);
  if (dataRows.length > MAX_CSV_ROWS) {
    throw new ValidationError(`Excel worksheet exceeds maximum allowed row count (${MAX_CSV_ROWS})`);
  }

  const rows = dataRows.map((entry) => {
    const data: Record<string, string> = {};
    for (const { col, name } of colMapping) {
      data[name] = (entry.cells.get(col) ?? '').trim();
    }
    return { rowNumber: entry.rowNumber, data };
  });

  return { headers, rows };
}
