import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { ValidationError } from '../../../shared/errors.js';

export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB decoded limit
export const MAX_CSV_ROWS = 5000;
export const MAX_ZIP_ENTRIES = 200;
export const MAX_ZIP_RATIO = 100; // ZIP-bomb protection cap

export const ALLOWED_EXTENSIONS = ['.csv', '.xlsx', '.xls', '.pdf'] as const;
export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

const FORBIDDEN_FILENAME_PUNCT = /[<>:"|?*]/;

function hasForbiddenFilenameChars(value: string): boolean {
  if (FORBIDDEN_FILENAME_PUNCT.test(value)) {
    return true;
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const DANGEROUS_SIGNATURES = [
  Buffer.from('MZ', 'ascii'), // Windows PE executable
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // Linux ELF
  Buffer.from('#!/', 'ascii'), // Shell script
];

export interface ValidatedFileInfo {
  safeDisplayName: string;
  extension: AllowedExtension;
  fileFormat: 'CSV' | 'XLSX' | 'XLS' | 'PDF';
  canonicalMimeType: string;
  storageKey: string;
  sizeBytes: number;
  sha256: string;
  buffer: Buffer;
}

export function sanitizeOriginalFileName(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.length > 255) {
    throw new ValidationError('Invalid file name length');
  }
  if (
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    hasForbiddenFilenameChars(trimmed)
  ) {
    throw new ValidationError('Unsafe characters or path traversal detected in file name');
  }
  const base = path.basename(trimmed);
  if (!base || base !== trimmed) {
    throw new ValidationError('File name must not contain directory paths');
  }
  return base;
}

function detectExtension(fileName: string): AllowedExtension {
  const lower = fileName.toLowerCase();
  // Reject double dangerous extensions like report.csv.exe
  if (/\.(exe|bat|cmd|sh|js|mjs|cjs|ps1|php|py|html|htm|svg|dll|scr|vbs)$/i.test(lower)) {
    throw new ValidationError('Executable, script, HTML, and SVG files are strictly prohibited');
  }
  const ext = path.extname(lower) as AllowedExtension;
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new ValidationError(
      `Unsupported file extension "${ext || 'none'}". Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`,
    );
  }
  return ext;
}

function inspectZipSafety(buffer: Buffer): void {
  let offset = 0;
  let entries = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) {
      break;
    }
    entries += 1;
    if (entries > MAX_ZIP_ENTRIES) {
      throw new ValidationError(`Archive exceeds maximum allowed entry count (${MAX_ZIP_ENTRIES})`);
    }
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const uncompressedSize = buffer.readUInt32LE(offset + 22);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buffer.length) {
      throw new ValidationError('Malformed ZIP archive header');
    }
    const entryName = buffer.subarray(nameStart, nameEnd).toString('utf8').toLowerCase();
    if (entryName.includes('..') || entryName.startsWith('/') || entryName.startsWith('\\')) {
      throw new ValidationError('Archive contains unsafe path traversal entry');
    }
    if (entryName.includes('vbaproject.bin') || entryName.endsWith('.xlsm')) {
      throw new ValidationError('Macro-enabled Office files are not allowed');
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_ZIP_RATIO) {
      throw new ValidationError('Archive rejected due to excessive compression ratio (ZIP-bomb guard)');
    }
    if (uncompressedSize > MAX_UPLOAD_SIZE_BYTES * 20) {
      throw new ValidationError('Archive uncompressed content exceeds safe processing limit');
    }
    offset = nameEnd + extraLen + compressedSize;
  }
}

export function validateAndDecodeUpload(input: {
  fileName: string;
  mimeType?: string;
  contentBase64: string;
}): ValidatedFileInfo {
  const safeDisplayName = sanitizeOriginalFileName(input.fileName);
  const extension = detectExtension(safeDisplayName);

  const cleanBase64 = input.contentBase64.replace(/\s+/g, '');
  if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    throw new ValidationError('File content is not valid base64 data');
  }
  const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (estimatedBytes > MAX_UPLOAD_SIZE_BYTES) {
    throw new ValidationError(`File exceeds the ${MAX_UPLOAD_SIZE_BYTES / (1024 * 1024)} MB limit`);
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    throw new ValidationError('Uploaded file is empty');
  }
  if (buffer.length > MAX_UPLOAD_SIZE_BYTES) {
    throw new ValidationError(`File exceeds the ${MAX_UPLOAD_SIZE_BYTES / (1024 * 1024)} MB limit`);
  }

  for (const sig of DANGEROUS_SIGNATURES) {
    if (buffer.length >= sig.length && buffer.subarray(0, sig.length).equals(sig)) {
      throw new ValidationError('File signature matches a prohibited executable or script type');
    }
  }

  let fileFormat: ValidatedFileInfo['fileFormat'];
  let canonicalMimeType: string;

  if (extension === '.csv') {
    if (buffer.includes(0x00)) {
      throw new ValidationError('CSV file contains binary null bytes and was rejected');
    }
    if (buffer.subarray(0, 4).equals(ZIP_MAGIC) || buffer.subarray(0, 5).equals(PDF_MAGIC)) {
      throw new ValidationError('File content does not match CSV format');
    }
    const head = buffer.subarray(0, 256).toString('utf8').toLowerCase();
    if (head.includes('<script') || head.includes('<html') || head.includes('<svg')) {
      throw new ValidationError('HTML/SVG/script content is not allowed in CSV uploads');
    }
    fileFormat = 'CSV';
    canonicalMimeType = 'text/csv';
  } else if (extension === '.xlsx') {
    if (buffer.length < 4 || !buffer.subarray(0, 4).equals(ZIP_MAGIC)) {
      throw new ValidationError('File content magic bytes do not match valid .xlsx (ZIP) format');
    }
    inspectZipSafety(buffer);
    fileFormat = 'XLSX';
    canonicalMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else if (extension === '.xls') {
    if (buffer.length < 8 || !buffer.subarray(0, 8).equals(OLE2_MAGIC)) {
      throw new ValidationError('File content magic bytes do not match valid .xls (OLE2) format');
    }
    fileFormat = 'XLS';
    canonicalMimeType = 'application/vnd.ms-excel';
  } else {
    if (buffer.length < 5 || !buffer.subarray(0, 5).equals(PDF_MAGIC)) {
      throw new ValidationError('File content magic bytes do not match valid PDF format');
    }
    fileFormat = 'PDF';
    canonicalMimeType = 'application/pdf';
  }

  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const storageKey = `${randomUUID()}${extension}`;

  return {
    safeDisplayName,
    extension,
    fileFormat,
    canonicalMimeType,
    storageKey,
    sizeBytes: buffer.length,
    sha256,
    buffer,
  };
}

export interface ParsedCsvResult {
  headers: string[];
  rows: Array<{ rowNumber: number; data: Record<string, string> }>;
}

/**
 * Pure TypeScript RFC 4180 CSV parser (zero external dependencies).
 * Strips UTF-8 BOM, supports quoted fields & escaped quotes, rejects excessive row counts.
 */
export function parseCsvBuffer(buffer: Buffer): ParsedCsvResult {
  let text = buffer.toString('utf8');
  if (text.startsWith('\uFEFF')) {
    text = text.slice(1);
  }

  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell !== '')) {
        records.push(row);
      }
      row = [];
      if (next === '\n') {
        i += 1;
      }
    } else if (ch === '\n') {
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell !== '')) {
        records.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new ValidationError('Malformed CSV: unterminated quoted field');
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) {
    records.push(row);
  }

  if (records.length === 0) {
    throw new ValidationError('CSV file contains no header row');
  }

  const headers = records[0]!.map((h) => h.trim());
  if (headers.some((h) => h === '')) {
    throw new ValidationError('CSV header row contains an empty column name');
  }

  const dataRecords = records.slice(1);
  if (dataRecords.length > MAX_CSV_ROWS) {
    throw new ValidationError(`CSV exceeds maximum allowed row count (${MAX_CSV_ROWS})`);
  }

  const rows = dataRecords.map((cols, idx) => {
    const data: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      data[headers[c]!] = (cols[c] ?? '').trim();
    }
    return {
      rowNumber: idx + 2, // 1-indexed spreadsheet line number (header is row 1)
      data,
    };
  });

  return { headers, rows };
}

/**
 * SEC-04: Neutralizes CSV formula injection (=, +, -, @, \t, \r) with a leading single quote.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}
