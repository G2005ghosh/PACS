const SENSITIVE_QUERY_KEYS = new Set([
  'password',
  'passwd',
  'pass',
  'newpassword',
  'new_password',
  'currentpassword',
  'current_password',
  'secret',
  'token',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'csrftoken',
  'csrf_token',
  'x-csrf-token',
  'resettoken',
  'reset_token',
  'apikey',
  'api_key',
  'key',
  'auth',
  'authorization',
  'credential',
  'signature',
]);

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_QUERY_KEYS.has(lower)) {
    return true;
  }
  for (const segment of lower.split(/[[\].]+/)) {
    if (segment.length > 0 && SENSITIVE_QUERY_KEYS.has(segment)) {
      return true;
    }
  }
  return false;
}

export interface SanitizedError {
  name: string;
  message: string;
  code?: string;
  statusCode?: number;
  stack?: string;
}

export function redactSecret(value: string | undefined): string {
  if (value === undefined || value.length === 0) {
    return '[UNSET]';
  }
  return '[REDACTED]';
}

export function redactUri(rawUri: string): string {
  const trimmed = rawUri.trim();
  if (trimmed.length === 0) {
    return '';
  }

  try {
    const parsed = new URL(trimmed);
    const hasCredentials = parsed.username.length > 0 || parsed.password.length > 0;
    const authority = hasCredentials ? `***:***@${parsed.host}` : parsed.host;

    let queryString = '';
    if (parsed.searchParams.size > 0) {
      const redactedParams = new URLSearchParams();
      for (const [key, val] of parsed.searchParams.entries()) {
        if (isSensitiveKey(key)) {
          redactedParams.append(key, '[REDACTED]');
        } else {
          redactedParams.append(key, val);
        }
      }
      const serialized = redactedParams.toString();
      if (serialized.length > 0) {
        queryString = `?${serialized}`;
      }
    }

    return `${parsed.protocol}//${authority}${parsed.pathname}${queryString}`;
  } catch {
    return trimmed.replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/\s@]+@)/g, '$1***:***@');
  }
}

export function redactSecretsInText(input: string): string {
  return input
    .replace(/((?:mongodb(?:\+srv)?|rediss?|https?):\/\/)([^/\s@]+@)/gi, '$1***:***@')
    .replace(/(^|[\s(])\/\/[^/\s:]+:[^@\s]+@/g, '$1//***:***@')
    .replace(/\b(Bearer)\s+[^\s,;'"`]+/gi, '$1 [REDACTED]')
    .replace(
      /\b([Bb][Aa][Ss][Ii][Cc])\s+(?:[^\s:]+:[^\s,;'"`]+|[A-Za-z0-9\-._~+/]+=+|(?=[A-Za-z0-9\-._~+/]*[A-Z0-9+/])[A-Za-z0-9\-._~+/]{4,})/g,
      '$1 [REDACTED]',
    )
    .replace(
      /(["']?)\b(password|passwd|pwd|new[_-]?password|current[_-]?password|secret|token|access_token|refresh_token|accesstoken|refreshtoken|csrf[_-]?token|reset[_-]?token|pepper|private[_-]?key|cookie|authorization|api[_-]?key|client[_-]?secret|session[_-]?id)\1\s*([:=])\s*(?:("(?:\\[\s\S]|[^"\\])*")|('(?:\\[\s\S]|[^'\\])*')|([^\s&,;'"`#]+))/gi,
      (_match, quote: string, key: string, sep: string, dqVal?: string, sqVal?: string) => {
        const prefix = `${quote}${key}${quote}${sep}`;
        if (dqVal !== undefined) {
          return `${prefix}"[REDACTED]"`;
        }
        if (sqVal !== undefined) {
          return `${prefix}'[REDACTED]'`;
        }
        return `${prefix}[REDACTED]`;
      },
    );
}

function redactSearchParams(params: URLSearchParams): string {
  if (params.size === 0) {
    return '';
  }

  const redactedParams = new URLSearchParams();
  for (const [key, val] of params.entries()) {
    if (isSensitiveKey(key)) {
      redactedParams.append(key, '[REDACTED]');
    } else {
      redactedParams.append(key, redactSecretsInText(val));
    }
  }

  const serialized = redactedParams.toString();
  return serialized.length > 0 ? `?${serialized}` : '';
}

export function redactUrlForLog(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return '';
  }

  try {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
      const parsed = new URL(trimmed);
      const hasCredentials = parsed.username.length > 0 || parsed.password.length > 0;
      const authority = hasCredentials ? `***:***@${parsed.host}` : parsed.host;
      const redactedQuery = redactSearchParams(parsed.searchParams);
      const hashPart = parsed.hash.length > 0 ? redactSecretsInText(parsed.hash) : '';
      return `${parsed.protocol}//${authority}${redactSecretsInText(parsed.pathname)}${redactedQuery}${hashPart}`;
    }

    if (trimmed.startsWith('//')) {
      const parsed = new URL(`http:${trimmed}`);
      const hasCredentials = parsed.username.length > 0 || parsed.password.length > 0;
      const authority = hasCredentials ? `***:***@${parsed.host}` : parsed.host;
      const redactedQuery = redactSearchParams(parsed.searchParams);
      const hashPart = parsed.hash.length > 0 ? redactSecretsInText(parsed.hash) : '';
      return `//${authority}${redactSecretsInText(parsed.pathname)}${redactedQuery}${hashPart}`;
    }

    const hashIdx = trimmed.indexOf('#');
    const beforeHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
    const hashPart = hashIdx >= 0 ? redactSecretsInText(trimmed.slice(hashIdx)) : '';
    const queryIdx = beforeHash.indexOf('?');

    if (queryIdx < 0) {
      return redactSecretsInText(trimmed);
    }

    const basePath = redactSecretsInText(beforeHash.slice(0, queryIdx));
    const rawQuery = beforeHash.slice(queryIdx + 1);
    const redactedQuery = redactSearchParams(new URLSearchParams(rawQuery));
    return `${basePath}${redactedQuery}${hashPart}`;
  } catch {
    return redactSecretsInText(trimmed);
  }
}

function isPlainOrNullProtoObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function redactQueryValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return redactSecretsInText(value);
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return '[Circular]';
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => redactQueryValue(item, seen));
    }

    if (!isPlainOrNullProtoObject(value)) {
      return value;
    }

    const cloned: Record<string, unknown> = {};
    for (const [key, entryVal] of Object.entries(value)) {
      const redactedEntry = isSensitiveKey(key) ? '[REDACTED]' : redactQueryValue(entryVal, seen);
      Object.defineProperty(cloned, key, {
        value: redactedEntry,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return cloned;
  } finally {
    seen.delete(value);
  }
}

export function redactQueryForLog(query: unknown): unknown {
  return redactQueryValue(query, new WeakSet());
}

export function sanitizeErrorForLog(err: unknown): SanitizedError {
  if (err instanceof Error) {
    const sanitized: SanitizedError = {
      name: err.name || 'Error',
      message: redactSecretsInText(err.message || 'Unknown error'),
    };

    const record = err as unknown as Record<string, unknown>;
    if (typeof record['code'] === 'string' || typeof record['code'] === 'number') {
      sanitized.code = String(record['code']);
    }
    if (typeof record['statusCode'] === 'number') {
      sanitized.statusCode = record['statusCode'];
    }
    if (typeof err.stack === 'string') {
      sanitized.stack = redactSecretsInText(err.stack);
    }

    return sanitized;
  }

  if (typeof err === 'string') {
    return {
      name: 'Error',
      message: redactSecretsInText(err),
    };
  }

  if (typeof err === 'object' && err !== null && !Array.isArray(err)) {
    const record = err as Record<string, unknown>;
    if (typeof record['name'] === 'string' && typeof record['message'] === 'string') {
      const sanitized: SanitizedError = {
        name: record['name'] || 'Error',
        message: redactSecretsInText(record['message'] || 'Unknown error'),
      };

      if (typeof record['code'] === 'string' || typeof record['code'] === 'number') {
        sanitized.code = String(record['code']);
      }
      if (typeof record['statusCode'] === 'number') {
        sanitized.statusCode = record['statusCode'];
      }
      if (typeof record['stack'] === 'string') {
        sanitized.stack = redactSecretsInText(record['stack']);
      }

      return sanitized;
    }
  }

  return {
    name: 'Error',
    message: 'Non-Error value thrown',
  };
}
