import {
  SUPPORTED_RECORD_TYPES,
  SupportedRecordType,
  normalizeDomain,
  toRecordFqdn,
  validateAndFormatRecordContent,
} from "@/lib/powerdns";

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
  type: SupportedRecordType;
  ttl: number;
  content: string;
  priority?: number;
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
  const cleanDomain = normalizeDomain(domain);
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
    const hostFqdn = rec.fqdn?.endsWith(".") ? rec.fqdn : toRecordFqdn(rec.name, cleanDomain);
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
  const cleanDomain = normalizeDomain(zoneDomain);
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

    // Match: [owner] [ttl] [class] TYPE rdata...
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
      SUPPORTED_RECORD_TYPES.includes(upperFirst as SupportedRecordType) ||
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
      // Cloudflare uses TTL=1 for "Auto" -> clamp to 60s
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

    if (!SUPPORTED_RECORD_TYPES.includes(rawType as SupportedRecordType)) {
      skipped.push(`${ownerRaw} (${rawType}): unsupported record type`);
      continue;
    }
    const type = rawType as SupportedRecordType;

    // Resolve owner relative to $ORIGIN and target zone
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
      fqdn = toRecordFqdn(normalizedName, cleanDomain);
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

      const formatted = validateAndFormatRecordContent(type, content, priority);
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
