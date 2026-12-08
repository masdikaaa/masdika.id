export const BIND_SUPPORTED_RECORD_TYPES = [
  "A",
  "AAAA",
  "CNAME",
  "MX",
  "TXT",
  "NS",
  "SRV",
  "CAA",
] as const;

export type BindSupportedRecordType = (typeof BIND_SUPPORTED_RECORD_TYPES)[number];

export interface BindExportRecord {
  fqdn: string;
  name: string;
  type: string;
  ttl: number;
  records: Array<{ content: string; disabled?: boolean }>;
}

export interface ParsedBindRecord {
  name: string;
  fqdn: string;
  type: BindSupportedRecordType;
  ttl: number;
  content: string;
  priority?: number;
}

function normalizeDomainName(input: string): string {
  return input.trim().toLowerCase().replace(/\.+$/, "");
}

function isValidBindDomain(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain);
}

function isValidIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isValidIpv6(value: string): boolean {
  if (!value.includes(":")) return false;
  try {
    new URL(`http://[${value}]`);
    return true;
  } catch {
    return false;
  }
}

function ensureTrailingDot(target: string): string {
  const trimmed = target.trim().toLowerCase();
  return trimmed.endsWith(".") ? trimmed : `${trimmed}.`;
}

function toBindRecordFqdn(nameInput: string, zoneDomain: string): string {
  const zone = normalizeDomainName(zoneDomain);
  let raw = nameInput.trim().toLowerCase();
  if (raw.endsWith(`@${zone}`)) {
    raw = raw.slice(0, -(`@${zone}`.length)).trim();
  }

  if (!raw || raw === "@" || raw === zone || raw === `${zone}.`) {
    return `${zone}.`;
  }

  const stripped = raw.replace(/\.+$/, "");
  if (stripped === zone) return `${zone}.`;
  if (stripped.endsWith(`.${zone}`)) return `${stripped}.`;

  if (
    !/^(?:\*\.)?(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(
      stripped
    )
  ) {
    throw new Error("Invalid record hostname");
  }

  return `${stripped}.${zone}.`;
}

function formatBindRecordContent(
  type: BindSupportedRecordType,
  rawContent: string,
  priority?: number
): string {
  const value = rawContent.trim();
  if (!value) throw new Error("Record value is required");
  if (/[\r\n\0]/.test(value)) {
    throw new Error("Record value contains invalid control characters");
  }

  switch (type) {
    case "A":
      if (!isValidIpv4(value)) throw new Error(`Invalid IPv4 address: ${value}`);
      return value;
    case "AAAA":
      if (!isValidIpv6(value)) throw new Error(`Invalid IPv6 address: ${value}`);
      return value;
    case "CNAME":
    case "NS": {
      const fqdn = ensureTrailingDot(value);
      const hostOnly = fqdn.slice(0, -1);
      if (!isValidBindDomain(hostOnly)) {
        throw new Error(`Invalid hostname for ${type} record: ${value}`);
      }
      return fqdn;
    }
    case "MX": {
      let prio = priority ?? 10;
      let target = value;
      const spaceMatch = value.match(/^(\d+)\s+(.+)$/);
      if (spaceMatch) {
        prio = Number(spaceMatch[1]);
        target = spaceMatch[2].trim();
      }
      if (!Number.isInteger(prio) || prio < 0 || prio > 65535) {
        throw new Error("MX priority must be between 0 and 65535");
      }
      const fqdn = ensureTrailingDot(target);
      if (!isValidBindDomain(fqdn.slice(0, -1))) {
        throw new Error(`Invalid MX mail server hostname: ${target}`);
      }
      return `${prio} ${fqdn}`;
    }
    case "TXT": {
      const unquoted = value.replace(/^"|"$/g, "");
      if (!unquoted || unquoted.length > 2000) {
        throw new Error("TXT record must be between 1 and 2000 characters");
      }
      return `"${unquoted.replace(/"/g, '\\"')}"`;
    }
    case "SRV": {
      const parts = value.split(/\s+/);
      if (parts.length !== 4) {
        throw new Error("SRV format must be: <priority> <weight> <port> <target>");
      }
      const [p, w, port, target] = parts;
      if (!/^\d+$/.test(p) || !/^\d+$/.test(w) || !/^\d+$/.test(port)) {
        throw new Error("SRV priority, weight, and port must be integers");
      }
      const fqdn = ensureTrailingDot(target);
      if (!isValidBindDomain(fqdn.slice(0, -1))) {
        throw new Error(`Invalid SRV target hostname: ${target}`);
      }
      return `${Number(p)} ${Number(w)} ${Number(port)} ${fqdn}`;
    }
    case "CAA": {
      const match = value.match(/^(\d+)\s+(issue|issuewild|iodef)\s+"?([^"]+)"?$/i);
      if (!match) {
        throw new Error('CAA format must be: <flags> <issue|issuewild|iodef> "<value>"');
      }
      const flags = Number(match[1]);
      if (flags < 0 || flags > 255) {
        throw new Error("CAA flags must be between 0 and 255");
      }
      return `${flags} ${match[2].toLowerCase()} "${match[3].trim()}"`;
    }
  }
}

/**
 * Strip inline BIND comments (`; ...`) outside double-quoted strings.
 */
function stripBindComment(line: string): string {
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ";" && !inQuotes) {
      return line.slice(0, i).trim();
    }
  }
  return line.trim();
}

/**
 * Join multi-line parenthesized BIND entries (e.g. SOA) into single logical lines.
 */
function flattenBindLines(raw: string): string[] {
  const lines = raw.split(/\r?\n/);
  const result: string[] = [];
  let buffer = "";
  let parenDepth = 0;

  for (const rawLine of lines) {
    const cleaned = stripBindComment(rawLine);
    if (!cleaned && parenDepth === 0) continue;

    if (parenDepth > 0) {
      buffer += " " + cleaned;
    } else {
      buffer = cleaned;
    }

    let inQuotes = false;
    let escaped = false;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inQuotes = !inQuotes;
        continue;
      }
      if (!inQuotes) {
        if (ch === "(") parenDepth++;
        else if (ch === ")" && parenDepth > 0) parenDepth--;
      }
    }

    if (parenDepth === 0 && buffer.trim()) {
      result.push(buffer.trim());
      buffer = "";
    }
  }

  if (buffer.trim()) {
    result.push(buffer.trim());
  }
  return result;
}

/**
 * Export zone records in standard BIND / Cloudflare-compatible zone file format.
 */
export function exportBindZoneFile(domain: string, records: BindExportRecord[]): string {
  const cleanDomain = normalizeDomainName(domain);
  const lines: string[] = [
    ";;",
    `;; Domain:     ${cleanDomain}.`,
    `;; Exported:   ${new Date().toISOString()}`,
    ";; Format:     BIND Zone File (Compatible with Cloudflare & Masdika Cloud)",
    ";;",
    `$ORIGIN ${cleanDomain}.`,
    "$TTL 300",
    "",
  ];

  for (const rec of records) {
    const hostFqdn = rec.fqdn?.endsWith(".") ? rec.fqdn : toBindRecordFqdn(rec.name, cleanDomain);
    const ttl = Number.isFinite(rec.ttl) && rec.ttl >= 60 ? rec.ttl : 300;
    for (const entry of rec.records || []) {
      if (entry.disabled) continue;
      lines.push(`${hostFqdn}\t${ttl}\tIN\t${rec.type}\t${entry.content}`);
    }
  }

  return lines.join("\n") + "\n";
}

/**
 * Parse a BIND / Cloudflare-exported zone file into Masdika PowerDNS records.
 */
export function parseBindZoneFile(
  rawText: string,
  zoneDomain: string
): { records: ParsedBindRecord[]; skipped: string[] } {
  const cleanDomain = normalizeDomainName(zoneDomain);
  let currentOrigin = cleanDomain;
  let defaultTtl = 300;
  let lastOwner = "@";

  const logicalLines = flattenBindLines(rawText);
  const parsed: ParsedBindRecord[] = [];
  const skipped: string[] = [];

  for (const line of logicalLines) {
    if (!line) continue;

    if (line.startsWith("$ORIGIN")) {
      const originVal = line.replace(/^\$ORIGIN\s+/i, "").trim().replace(/\.+$/, "").toLowerCase();
      if (originVal) currentOrigin = originVal;
      continue;
    }

    if (line.startsWith("$TTL")) {
      const ttlVal = Number(line.replace(/^\$TTL\s+/i, "").trim());
      if (Number.isFinite(ttlVal) && ttlVal > 0) {
        defaultTtl = Math.max(60, Math.min(86400, Math.round(ttlVal)));
      }
      continue;
    }

    if (line.startsWith("$")) continue;

    const tokens = line.match(/(?:[^\s"]+|"[^"]*")+/g);
    if (!tokens || tokens.length < 3) continue;

    let idx = 0;
    const first = tokens[0];
    const upperFirst = first.toUpperCase();
    const startsWithClassOrTtl =
      upperFirst === "IN" ||
      upperFirst === "CH" ||
      upperFirst === "HS" ||
      /^\d+$/.test(first) ||
      BIND_SUPPORTED_RECORD_TYPES.includes(upperFirst as BindSupportedRecordType) ||
      upperFirst === "SOA";

    let ownerRaw = lastOwner;
    if (!startsWithClassOrTtl) {
      ownerRaw = first;
      lastOwner = first;
      idx = 1;
    }

    let ttl = defaultTtl;
    if (idx < tokens.length && /^\d+$/.test(tokens[idx])) {
      const n = Number(tokens[idx]);
      ttl = n <= 1 ? 60 : Math.max(60, Math.min(86400, Math.round(n)));
      idx++;
    }

    if (idx < tokens.length && ["IN", "CH", "HS"].includes(tokens[idx].toUpperCase())) {
      idx++;
    }

    if (idx < tokens.length && /^\d+$/.test(tokens[idx])) {
      const n = Number(tokens[idx]);
      ttl = n <= 1 ? 60 : Math.max(60, Math.min(86400, Math.round(n)));
      idx++;
    }

    if (idx >= tokens.length) continue;
    const rawType = tokens[idx].toUpperCase();
    idx++;

    const rdata = tokens.slice(idx).join(" ").trim();
    if (!rdata) continue;

    if (rawType === "SOA") {
      skipped.push("SOA record (managed automatically by Masdika DNS)");
      continue;
    }

    if (!BIND_SUPPORTED_RECORD_TYPES.includes(rawType as BindSupportedRecordType)) {
      skipped.push(`${ownerRaw} (${rawType}): unsupported record type`);
      continue;
    }
    const type = rawType as BindSupportedRecordType;

    let normalizedName = ownerRaw.trim().toLowerCase();
    if (normalizedName === "@") {
      normalizedName = currentOrigin === cleanDomain ? "@" : currentOrigin;
    } else if (normalizedName.endsWith(".")) {
      normalizedName = normalizedName.slice(0, -1);
    } else if (currentOrigin !== cleanDomain) {
      normalizedName = `${normalizedName}.${currentOrigin}`;
    }

    let fqdn: string;
    try {
      fqdn = toBindRecordFqdn(normalizedName, cleanDomain);
    } catch {
      skipped.push(`${ownerRaw} (${type}): outside zone ${cleanDomain}`);
      continue;
    }

    if (type === "NS" && fqdn === `${cleanDomain}.`) {
      skipped.push("Root NS record (managed automatically by Masdika DNS)");
      continue;
    }

    if (type === "CNAME" && fqdn === `${cleanDomain}.`) {
      skipped.push("@ (CNAME): CNAME cannot be placed on root domain");
      continue;
    }

    const displayName =
      fqdn === `${cleanDomain}.` ? "@" : fqdn.slice(0, -(`.${cleanDomain}.`.length));

    try {
      let content = rdata;
      let priority: number | undefined;
      if (type === "MX") {
        const parts = rdata.split(/\s+/);
        if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
          priority = Number(parts[0]);
          content = parts.slice(1).join(" ");
        } else {
          priority = 10;
        }
      } else if (type === "TXT") {
        content = rdata.replace(/^"|"$/g, "");
      }

      const formatted = formatBindRecordContent(type, content, priority);
      parsed.push({
        name: displayName,
        fqdn,
        type,
        ttl,
        content: formatted,
        priority,
      });
    } catch (err: any) {
      skipped.push(`${displayName} (${type}): ${err?.message || "invalid value"}`);
    }
  }

  return { records: parsed, skipped };
}
