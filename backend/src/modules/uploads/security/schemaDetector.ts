import type { UploadEntityType } from '../models/upload.models.js';

export interface SchemaDetectionResult {
  status: 'MATCHED' | 'AMBIGUOUS' | 'UNSUPPORTED';
  detectedType: UploadEntityType | null;
  candidates: UploadEntityType[];
  reason: string;
  normalizedHeaders: string[];
}

function norm(h: string): string {
  return h.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

const SCHEMA_REQUIREMENTS: ReadonlyArray<{
  entityType: UploadEntityType;
  required: readonly string[];
  discriminators?: readonly string[];
}> = [
  {
    entityType: 'PACS',
    required: ['code', 'name', 'districtcode', 'societycode'],
    discriminators: ['societycode'],
  },
  {
    entityType: 'SOCIETIES',
    required: ['code', 'name', 'districtcode'],
  },
  {
    entityType: 'DEPARTMENTS',
    required: ['code', 'name', 'level'],
    discriminators: ['level'],
  },
  {
    entityType: 'DISTRICTS',
    required: ['code', 'name'],
  },
  {
    entityType: 'BANK_STATEMENT',
    required: ['accountname', 'opening', 'debit', 'credit', 'closing'],
    discriminators: ['accountname'],
  },
];

/**
 * Automatically detects the registered dataset schema from actual parsed headers.
 * Never trusts filename alone.
 */
export function detectSchemaFromHeaders(rawHeaders: readonly string[]): SchemaDetectionResult {
  const normalizedHeaders = rawHeaders.map(norm).filter(Boolean);
  const headerSet = new Set(normalizedHeaders);

  const exactMatches: UploadEntityType[] = [];
  for (const def of SCHEMA_REQUIREMENTS) {
    if (def.required.every((req) => headerSet.has(req))) {
      exactMatches.push(def.entityType);
    }
  }

  if (exactMatches.length === 0) {
    return {
      status: 'UNSUPPORTED',
      detectedType: null,
      candidates: [],
      reason: `No registered schema matched headers: [${rawHeaders.join(', ')}].`,
      normalizedHeaders,
    };
  }

  // Prefer the most specific schema when a superset matches (e.g. PACS > SOCIETIES > DISTRICTS)
  if (exactMatches.includes('PACS')) {
    return {
      status: 'MATCHED',
      detectedType: 'PACS',
      candidates: ['PACS'],
      reason: 'Matched PACS Master schema (code, name, districtCode, societyCode).',
      normalizedHeaders,
    };
  }
  if (exactMatches.includes('SOCIETIES')) {
    return {
      status: 'MATCHED',
      detectedType: 'SOCIETIES',
      candidates: ['SOCIETIES'],
      reason: 'Matched Society Master schema (code, name, districtCode).',
      normalizedHeaders,
    };
  }
  if (exactMatches.includes('DEPARTMENTS') && !exactMatches.includes('BANK_STATEMENT')) {
    return {
      status: 'MATCHED',
      detectedType: 'DEPARTMENTS',
      candidates: ['DEPARTMENTS'],
      reason: 'Matched Department Master schema (code, name, level).',
      normalizedHeaders,
    };
  }
  if (exactMatches.length === 1) {
    return {
      status: 'MATCHED',
      detectedType: exactMatches[0]!,
      candidates: exactMatches,
      reason: `Matched ${exactMatches[0]} schema from file headers.`,
      normalizedHeaders,
    };
  }

  return {
    status: 'AMBIGUOUS',
    detectedType: null,
    candidates: exactMatches,
    reason: `Headers matched multiple schemas (${exactMatches.join(', ')}). Please confirm the intended data type.`,
    normalizedHeaders,
  };
}

/**
 * Recognizes ONLY truly non-business rows (blank, TOTAL/SUBTOTAL summary footer, or disclaimer/note text).
 * Never ignores a row that looks like a real business record.
 */
export function classifyIgnoredRow(
  entityType: UploadEntityType,
  rowData: Record<string, string>,
): string | null {
  const entries = Object.entries(rowData).map(([k, v]) => [k, v.trim()] as const);
  const nonEmpty = entries.filter(([, v]) => v !== '');

  if (nonEmpty.length === 0) {
    return 'Blank row with no data values';
  }

  if (entityType === 'BANK_STATEMENT') {
    const numberCell = (rowData['Number'] ?? '').trim();
    const upperNum = numberCell.toUpperCase();
    const accountName = (rowData['Account Name'] ?? '').trim();

    if (
      accountName === '' &&
      (upperNum === 'TOTAL' || upperNum === 'SUBTOTAL' || upperNum === 'GRAND TOTAL')
    ) {
      return `Recognized summary footer row (${upperNum})`;
    }

    const otherNonEmpty = nonEmpty.filter(([k]) => k !== 'Number');
    if (
      otherNonEmpty.length === 0 &&
      numberCell.length > 0 &&
      (upperNum.startsWith('DEMO DATA') ||
        upperNum.startsWith('NOTE') ||
        upperNum.startsWith('DISCLAIMER') ||
        upperNum.startsWith('CLOSING BALANCES') ||
        upperNum.startsWith('*'))
    ) {
      return 'Recognized report disclaimer / note row';
    }
  } else {
    // Master sheets: ignore only explicit trailing TOTAL/NOTE line with empty code & name
    const code = (rowData['code'] ?? '').trim().toUpperCase();
    const name = (rowData['name'] ?? '').trim();
    if (
      name === '' &&
      (code === 'TOTAL' || code === 'GRAND TOTAL' || code.startsWith('NOTE:') || code.startsWith('DISCLAIMER'))
    ) {
      return `Recognized non-business footer row (${code})`;
    }
  }

  return null;
}
