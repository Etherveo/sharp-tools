import crypto from 'node:crypto';

function serializeValue(value: unknown, seen: WeakSet<object>): string {
  if (value === null) {
    return 'null';
  }

  const kind = typeof value;
  if (kind === 'string' || kind === 'boolean') {
    return JSON.stringify(value);
  }
  if (kind === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (kind === 'bigint') {
    return JSON.stringify((value as bigint).toString());
  }
  if (kind === 'undefined' || kind === 'function' || kind === 'symbol') {
    return 'null';
  }

  const obj = value as object;
  if (seen.has(obj)) {
    throw new TypeError('Cannot canonicalize circular structure');
  }

  if (obj instanceof Date) {
    return JSON.stringify({ $date: obj.toISOString() });
  }

  if (Buffer.isBuffer(obj)) {
    return JSON.stringify({ $buffer: obj.toString('base64') });
  }

  if (obj instanceof RegExp) {
    return JSON.stringify({ $regexp: obj.toString() });
  }

  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const items = obj.map((entry) => serializeValue(entry, seen));
      return `[${items.join(',')}]`;
    }

    if (obj instanceof Set) {
      const items = Array.from(obj)
        .map((entry) => serializeValue(entry, seen))
        .sort();
      return `{"$set":[${items.join(',')}]}`;
    }

    if (obj instanceof Map) {
      const entries = Array.from(obj.entries())
        .map(([k, v]) => [serializeValue(k, seen), serializeValue(v, seen)] as const)
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([k, v]) => `[${k},${v}]`);
      return `{"$map":[${entries.join(',')}]}`;
    }

    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const prop = record[key];
      if (prop === undefined || typeof prop === 'function' || typeof prop === 'symbol') {
        continue;
      }
      parts.push(`${JSON.stringify(key)}:${serializeValue(prop, seen)}`);
    }
    return `{${parts.join(',')}}`;
  } finally {
    seen.delete(obj);
  }
}

export function canonicalize(value: unknown): string {
  return serializeValue(value, new WeakSet<object>());
}

export function createCanonicalHash(input: unknown, length?: number): string {
  const serialized = canonicalize(input);
  const digest = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
  if (length !== undefined && length > 0 && length < digest.length) {
    return digest.slice(0, length);
  }
  return digest;
}

export function createETag(bufferOrHash: Buffer | string, weak = false): string {
  const tag = Buffer.isBuffer(bufferOrHash)
    ? crypto.createHash('sha256').update(bufferOrHash).digest('hex').slice(0, 32)
    : bufferOrHash.replace(/^W\//i, '').replace(/^"|"$/g, '');
  return weak ? `W/"${tag}"` : `"${tag}"`;
}
