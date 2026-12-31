const SEGMENT_SEPARATOR = '__';

export function sanitizeJobIdSegment(segment: string): string {
  const trimmed = segment.trim();
  if (trimmed.length === 0) {
    throw new Error('Job ID segment must not be empty');
  }

  // BullMQ v5 rejects ":" in custom jobId values; normalize ":" and non-safe characters.
  const sanitized = trimmed
    .replace(/:/g, '-')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (sanitized.length === 0) {
    throw new Error('Job ID segment contains no valid characters after sanitization');
  }

  return sanitized;
}

export function buildDeterministicJobId(parts: readonly string[]): string {
  if (parts.length === 0) {
    throw new Error('At least one job ID segment is required');
  }

  const sanitizedParts = parts.map((part) => sanitizeJobIdSegment(part));
  const jobId = sanitizedParts.join(SEGMENT_SEPARATOR);

  if (jobId.includes(':')) {
    throw new Error('Deterministic job ID must not contain ":"');
  }

  return jobId;
}

export function buildExportJobId(reportJobId: string): string {
  return buildDeterministicJobId(['export', reportJobId]);
}

export function buildAttendanceJobId(dateIso: string, districtCode: string): string {
  return buildDeterministicJobId(['attendance', dateIso, districtCode]);
}

export function buildReminderJobId(ruleCode: string, recordId: string, dateIso: string): string {
  return buildDeterministicJobId(['reminder', ruleCode, recordId, dateIso]);
}
