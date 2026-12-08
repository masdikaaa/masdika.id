import { describe, expect, it } from "vitest";
import { exportBindZoneFile, parseBindZoneFile } from "@/lib/dns-bind";

describe("BIND / Cloudflare Zone File Import & Export", () => {
  it("parses Cloudflare BIND export including Auto TTL (1), @ root, subdomains, MX, TXT, and skips SOA/root NS", () => {
    const cfZone = `
;; Domain:     stackops.web.id
;; Exported:   2026-12-08 14:40:00
$ORIGIN stackops.web.id.
stackops.web.id. 1 IN SOA ns1.masdika.id. hostmaster.masdika.id. 2026120801 10000 2400 604800 3600
stackops.web.id. 86400 IN NS ns1.masdika.id.
stackops.web.id. 1 IN A 202.10.40.24
proxmox 1 IN A 103.247.10.61
api.stackops.web.id. 300 IN CNAME proxmox.masdika.id ; proxy comment
@ 3600 IN MX 10 mail.stackops.web.id
@ 300 IN TXT "v=spf1 include:masdika.id ~all"
`;
    const { records, skipped } = parseBindZoneFile(cfZone, "stackops.web.id");
    expect(skipped.length).toBe(2); // SOA + root NS
    expect(records).toEqual([
      { name: "@", fqdn: "stackops.web.id.", type: "A", ttl: 60, content: "202.10.40.24", priority: undefined },
      { name: "proxmox", fqdn: "proxmox.stackops.web.id.", type: "A", ttl: 60, content: "103.247.10.61", priority: undefined },
      { name: "api", fqdn: "api.stackops.web.id.", type: "CNAME", ttl: 300, content: "proxmox.masdika.id.", priority: undefined },
      { name: "@", fqdn: "stackops.web.id.", type: "MX", ttl: 3600, content: "10 mail.stackops.web.id.", priority: 10 },
      { name: "@", fqdn: "stackops.web.id.", type: "TXT", ttl: 300, content: '"v=spf1 include:masdika.id ~all"', priority: undefined },
    ]);
  });

  it("exports standard BIND zone file and round-trips cleanly", () => {
    const exported = exportBindZoneFile("stackops.web.id", [
      { fqdn: "stackops.web.id.", name: "@", type: "A", ttl: 60, records: [{ content: "202.10.40.24" }] },
      { fqdn: "proxmox.stackops.web.id.", name: "proxmox", type: "CNAME", ttl: 300, records: [{ content: "proxmox.masdika.id." }] },
    ]);
    expect(exported).toContain("$ORIGIN stackops.web.id.");
    expect(exported).toContain("proxmox.stackops.web.id.\t300\tIN\tCNAME\tproxmox.masdika.id.");

    const { records } = parseBindZoneFile(exported, "stackops.web.id");
    expect(records).toHaveLength(2);
    expect(records[1].name).toBe("proxmox");
    expect(records[1].content).toBe("proxmox.masdika.id.");
  });
});
