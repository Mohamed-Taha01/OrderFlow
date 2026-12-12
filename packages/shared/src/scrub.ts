const SENSITIVE_KEY =
  /^(phone|phonee164|mobile|address|street|landmark|governorate|area|fullname|customername|customer)$/i;

const PHONE_IN_TEXT =
  /(?:\+20[\s-]?(?:10|11|12|15)[\s-]?\d{4}[\s-]?\d{4}|01[0125][\s-]?\d{4}[\s-]?\d{4})/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function walk(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') {
    return value.replace(PHONE_IN_TEXT, '[redacted]');
  }

  if (!isRecord(value) && !Array.isArray(value)) {
    return value;
  }

  if (seen.has(value)) {
    return '[circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => walk(item, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = key.replace(/[_-]/g, '');
    output[key] = SENSITIVE_KEY.test(normalizedKey)
      ? '[redacted]'
      : walk(child, seen);
  }
  return output;
}

/** Removes phone numbers and address fields before an event leaves the process. */
export function scrubPii<T>(value: T): T {
  return walk(value, new WeakSet()) as T;
}

export function scrubSentryEvent<T>(event: T): T {
  const scrubbed = scrubPii(event) as T & {
    request?: {
      headers?: Record<string, unknown>;
      cookies?: unknown;
    };
  };

  const headers = scrubbed.request?.headers;
  if (headers) {
    for (const key of Object.keys(headers)) {
      if (/^(authorization|cookie)$/i.test(key)) {
        delete headers[key];
      }
    }
  }

  if (scrubbed.request) {
    delete scrubbed.request.cookies;
  }

  return scrubbed;
}
