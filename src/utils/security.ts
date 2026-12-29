import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { SecurityError } from './errors.js';

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

function normalizeForComparison(filePath: string): string {
  const normalized = path.resolve(filePath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function isWithinBase(baseDir: string, candidatePath: string): boolean {
  const base = normalizeForComparison(baseDir);
  const candidate = normalizeForComparison(candidatePath);
  const relative = path.relative(base, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function findNearestExistingPath(targetPath: string): string | null {
  let current = path.resolve(targetPath);
  while (true) {
    try {
      fs.lstatSync(current);
      return current;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return null;
      }
      current = parent;
    }
  }
}

export function resolveSafePath(baseDir: string, targetPath: string): string {
  if (baseDir.includes('\0') || targetPath.includes('\0')) {
    throw new SecurityError('Path contains null byte');
  }

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, targetPath);

  if (!isWithinBase(resolvedBase, resolvedTarget)) {
    throw new SecurityError('Path escapes base directory', { targetPath });
  }

  let realBase = resolvedBase;
  try {
    realBase = fs.realpathSync(resolvedBase);
  } catch {
    // baseDir may not exist yet; logical containment check already passed
    return resolvedTarget;
  }

  const existing = findNearestExistingPath(resolvedTarget);
  if (existing !== null) {
    let realExisting: string;
    try {
      realExisting = fs.realpathSync(existing);
    } catch (err) {
      throw new SecurityError('Failed to resolve real path', {
        targetPath,
        reason: err instanceof Error ? err.message : String(err),
      });
    }

    if (!isWithinBase(realBase, realExisting)) {
      throw new SecurityError('Path escapes base directory via symlink', { targetPath });
    }
  }

  return resolvedTarget;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return null;
    }
    const n = Number(part);
    if (n < 0 || n > 255) {
      return null;
    }
    nums.push(n);
  }
  const [a, b, c, d] = nums;
  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    return null;
  }
  return [a, b, c, d];
}

function isPrivateIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (octets === null) {
    return true;
  }
  const [a, b] = octets;

  // 0.0.0.0/8 (current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true;
  // 224.0.0.0/4 multicast and 240.0.0.0/4 reserved
  if (a >= 224) return true;

  return false;
}

function expandIpv6(ip: string): number[] | null {
  const parts = ip.split('::');
  if (parts.length > 2) {
    return null;
  }

  const leftRaw = parts[0] ? parts[0].split(':').filter((p) => p.length > 0) : [];
  const rightRaw =
    parts.length === 2 && parts[1] ? parts[1].split(':').filter((p) => p.length > 0) : [];

  const convertGroup = (raw: string[]): number[] | null => {
    const groups: number[] = [];
    for (const token of raw) {
      if (token.includes('.')) {
        const octets = parseIpv4Octets(token);
        if (!octets) return null;
        groups.push((octets[0] << 8) | octets[1]);
        groups.push((octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) {
          return null;
        }
        groups.push(Number.parseInt(token, 16));
      }
    }
    return groups;
  };

  const left = convertGroup(leftRaw);
  const right = convertGroup(rightRaw);
  if (!left || !right) {
    return null;
  }

  if (parts.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) {
    return null;
  }
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isPrivateIpv6(ip: string): boolean {
  const groups = expandIpv6(ip);
  if (!groups || groups.length !== 8) {
    return true;
  }

  const g0 = groups[0] ?? 0;
  const g1 = groups[1] ?? 0;
  const g2 = groups[2] ?? 0;
  const g3 = groups[3] ?? 0;
  const g4 = groups[4] ?? 0;
  const g5 = groups[5] ?? 0;
  const g6 = groups[6] ?? 0;
  const g7 = groups[7] ?? 0;

  // :: (unspecified) and ::1 (loopback)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0) {
    if (g7 === 0 || g7 === 1) {
      return true;
    }
  }

  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    const a = (g6 >> 8) & 0xff;
    const b = g6 & 0xff;
    const c = (g7 >> 8) & 0xff;
    const d = g7 & 0xff;
    return isPrivateIpv4(`${a}.${b}.${c}.${d}`);
  }

  // fc00::/7 (unique local)
  if ((g0 & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local)
  if ((g0 & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (multicast)
  if ((g0 & 0xff00) === 0xff00) return true;

  return false;
}

export function isPrivateIp(ip: string): boolean {
  let cleaned = ip.trim();
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }
  const zoneIndex = cleaned.indexOf('%');
  if (zoneIndex !== -1) {
    cleaned = cleaned.slice(0, zoneIndex);
  }

  const version = net.isIP(cleaned);
  if (version === 4) {
    return isPrivateIpv4(cleaned);
  }
  if (version === 6) {
    return isPrivateIpv6(cleaned);
  }
  return true;
}

function matchesAllowlist(hostname: string, allowlist: readonly string[]): boolean {
  const normalizedHost = hostname.toLowerCase().replace(/\.+$/, '');
  for (const rawEntry of allowlist) {
    const entry = rawEntry.trim().toLowerCase().replace(/\.+$/, '');
    if (entry.length === 0) {
      continue;
    }
    if (entry.startsWith('*.')) {
      const domain = entry.slice(2);
      if (domain.length > 0 && normalizedHost.endsWith(`.${domain}`)) {
        return true;
      }
    } else if (normalizedHost === entry) {
      return true;
    }
  }
  return false;
}

async function defaultDnsLookup(hostname: string): Promise<Array<{ address: string }>> {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => ({ address: record.address }));
}

export async function validateRemoteUrl(
  rawUrl: string,
  allowlist: readonly string[],
  dnsLookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SecurityError('Invalid remote URL', { rawUrl });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SecurityError('Only http and https URLs are allowed', {
      protocol: parsed.protocol,
    });
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new SecurityError('Embedded URL credentials are not allowed');
  }

  if (allowlist.length === 0) {
    throw new SecurityError('Remote URL allowlist is empty; remote fetching is disabled');
  }

  let hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    hostname = hostname.slice(1, -1);
  }

  if (!matchesAllowlist(hostname, allowlist)) {
    throw new SecurityError('Remote hostname is not in the allowlist', { hostname });
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      throw new SecurityError('Remote IP address is private or reserved', { hostname });
    }
    return parsed;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await dnsLookupFn(hostname);
  } catch (err) {
    throw new SecurityError('Failed to resolve remote hostname', {
      hostname,
      reason: err instanceof Error ? err.message : String(err),
    });
  }

  if (addresses.length === 0) {
    throw new SecurityError('Remote hostname resolved to no IP addresses', { hostname });
  }

  for (const record of addresses) {
    if (isPrivateIp(record.address)) {
      throw new SecurityError('Remote hostname resolved to a private or reserved IP', {
        hostname,
        address: record.address,
      });
    }
  }

  return parsed;
}
