import { describe, expect, it } from "vitest";
import {
  build90DayUptimeBars,
  computeGroupOverallStatus,
  computeSystemOverallStatus,
  stabilizeProbeStatus,
  synthesizeRecentIncidents,
} from "../service-status";
import {
  isBlockedStatusEmailDomain,
  isValidStatusSubscribeEmail,
} from "../../app/api/status/subscribe/route";

describe("service-status helpers", () => {
  it("computes group overall status: single-service outage in a multi-service group is DEGRADED, >=50% outage is OUTAGE", () => {
    expect(computeGroupOverallStatus(["OPERATIONAL", "OPERATIONAL"])).toBe("OPERATIONAL");
    expect(computeGroupOverallStatus(["OPERATIONAL", "DEGRADED"])).toBe("DEGRADED");
    expect(computeGroupOverallStatus(["OPERATIONAL", "OPERATIONAL", "OPERATIONAL", "OUTAGE"])).toBe("DEGRADED");
    expect(computeGroupOverallStatus(["OPERATIONAL", "OUTAGE"])).toBe("OUTAGE");
    expect(computeGroupOverallStatus(["OUTAGE", "OUTAGE"])).toBe("OUTAGE");
  });

  it("computes system overall status: brief/single outage is DEGRADED; >=2 core or >=40% outages is OUTAGE", () => {
    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
      ]).overallStatus
    ).toBe("OPERATIONAL");

    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OPERATIONAL" },
        { group: "core", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "network", status: "OUTAGE" },
      ]).overallStatus
    ).toBe("DEGRADED");

    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OUTAGE" },
        { group: "core", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "network", status: "OPERATIONAL" },
      ]).overallStatus
    ).toBe("DEGRADED");

    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OUTAGE" },
        { group: "core", status: "OUTAGE" },
        { group: "compute", status: "OPERATIONAL" },
      ]).overallStatus
    ).toBe("OUTAGE");
  });

  it("builds 90 daily uptime bars using 24-hour SLA math (1h outage = 95.83% DEGRADED, not OUTAGE)", () => {
    const now = new Date("2026-12-18T00:00:00.000Z");

    // 12 outage probes (5 mins each = 60 mins = 1 hour out of 1,440 mins => 95.83% uptime)
    const oneHourDipSamples = [
      ...Array.from({ length: 12 }, (_, idx) => ({
        status: "OUTAGE",
        checkedAt: new Date(Date.UTC(2026, 11, 15, 10, idx * 5)),
      })),
      { status: "OPERATIONAL", checkedAt: new Date(Date.UTC(2026, 11, 15, 11, 0)) },
    ];

    const samples = [
      ...oneHourDipSamples,
      { status: "OPERATIONAL", checkedAt: new Date("2026-12-16T08:00:00.000Z") },
      { status: "OUTAGE", checkedAt: new Date("2026-12-17T10:00:00.000Z") },
    ];

    const { bars, uptimePercent } = build90DayUptimeBars(samples, "OPERATIONAL", now);

    expect(bars).toHaveLength(90);
    expect(bars[89].date).toBe("2026-12-18");
    expect(bars[89].status).toBe("OPERATIONAL");

    // 2026-12-17 had 100% failed probes -> OUTAGE (0%)
    expect(bars[88].date).toBe("2026-12-17");
    expect(bars[88].status).toBe("OUTAGE");
    expect(bars[88].uptimePercent).toBe(0);

    // 2026-12-16 had 100% operational -> OPERATIONAL (100%)
    expect(bars[87].date).toBe("2026-12-16");
    expect(bars[87].status).toBe("OPERATIONAL");
    expect(bars[87].uptimePercent).toBe(100);

    // 2026-12-15 had 1-hour outage (95.83% of 24h) -> DEGRADED (amber), NOT OUTAGE (red)
    expect(bars[86].date).toBe("2026-12-15");
    expect(bars[86].status).toBe("DEGRADED");
    expect(bars[86].uptimePercent).toBe(95.83);

    expect(bars[0].status).toBe("NO_DATA");
    // Avg of 4 recorded days: (95.83 + 100 + 0 + 100) / 4 = 73.96%
    expect(uptimePercent).toBe(73.96);
  });

  it("keeps Today green OPERATIONAL when there are 0 outages and <= 12 brief degraded blips and live status is OPERATIONAL", () => {
    const now = new Date("2026-12-18T01:00:00.000Z");
    const samples = [
      ...Array.from({ length: 10 }, () => ({ status: "DEGRADED", checkedAt: new Date("2026-12-18T00:30:00.000Z") })),
      ...Array.from({ length: 15 }, () => ({ status: "OPERATIONAL", checkedAt: new Date("2026-12-18T00:50:00.000Z") })),
    ];

    const { bars, uptimePercent } = build90DayUptimeBars(samples, "OPERATIONAL", now);
    expect(bars[89].status).toBe("OPERATIONAL");
    expect(bars[89].uptimePercent).toBe(100);
    expect(uptimePercent).toBe(100);
  });

  it("synthesizes resolved incidents from sustained outage streaks and ignores 1-probe blips", () => {
    const now = new Date("2026-12-18T08:00:00.000Z");
    const samples = [
      // Single transient blip -> ignored
      { serviceKey: "client-portal", status: "OUTAGE", message: "blip", checkedAt: new Date("2026-12-17T01:00:00.000Z") },
      { serviceKey: "client-portal", status: "OPERATIONAL", message: "ok", checkedAt: new Date("2026-12-17T01:05:00.000Z") },
      // Real 20-minute disruption -> surfaced as RESOLVED incident
      { serviceKey: "cloud-vps", status: "OUTAGE", message: "down", checkedAt: new Date("2026-12-17T04:00:00.000Z") },
      { serviceKey: "cloud-vps", status: "OUTAGE", message: "down", checkedAt: new Date("2026-12-17T04:20:00.000Z") },
      { serviceKey: "cloud-vps", status: "OPERATIONAL", message: "ok", checkedAt: new Date("2026-12-17T04:25:00.000Z") },
    ];

    const incidents = synthesizeRecentIncidents(
      samples,
      new Map([
        ["client-portal", "Masdika Client Portal"],
        ["cloud-vps", "Cloud VPS (Proxmox VE)"],
      ]),
      [
        { key: "client-portal", name: "Masdika Client Portal", status: "OPERATIONAL", detail: "ok" },
        { key: "cloud-vps", name: "Cloud VPS (Proxmox VE)", status: "OPERATIONAL", detail: "ok" },
      ],
      now
    );

    expect(incidents).toHaveLength(1);
    expect(incidents[0].serviceName).toBe("Cloud VPS (Proxmox VE)");
    expect(incidents[0].status).toBe("RESOLVED");
    expect(incidents[0].durationMinutes).toBe(20);
  });

  it("only escalates a failing probe to OUTAGE after >= 24 hours of uninterrupted failure", () => {
    const now = new Date("2026-12-18T12:00:00.000Z").getTime();

    // Down for 10 hours (< 24h) -> stays DEGRADED
    const under24hSamples = [
      { status: "OPERATIONAL", checkedAt: new Date("2026-12-18T01:55:00.000Z") },
      { status: "DEGRADED", checkedAt: new Date("2026-12-18T02:00:00.000Z") },
    ];
    expect(stabilizeProbeStatus("test-svc-under24", "OUTAGE", under24hSamples, now)).toBe("DEGRADED");

    // Down for 25 hours (>= 24h) -> escalates to OUTAGE
    const over24hSamples = [
      { status: "OPERATIONAL", checkedAt: new Date("2026-12-17T10:55:00.000Z") },
      { status: "DEGRADED", checkedAt: new Date("2026-12-17T11:00:00.000Z") },
    ];
    expect(stabilizeProbeStatus("test-svc-over24", "OUTAGE", over24hSamples, now)).toBe("OUTAGE");
  });

  it("blocks @masdika.id, subdomains, reserved domains, and header-injection attempts on status subscribe", () => {
    expect(isBlockedStatusEmailDomain("admin@masdika.id")).toBe(true);
    expect(isBlockedStatusEmailDomain("bot@mail.masdika.id")).toBe(true);
    expect(isValidStatusSubscribeEmail("admin@masdika.id")).toBe(false);
    expect(isValidStatusSubscribeEmail("test@sub.masdika.id")).toBe(false);
    expect(isValidStatusSubscribeEmail("bad@foo.local")).toBe(false);
    expect(isValidStatusSubscribeEmail("user@gmail.com\r\nBcc:evil@x.com")).toBe(false);
    expect(isValidStatusSubscribeEmail("customer@gmail.com")).toBe(true);
  });

  it("uses WIB (Asia/Jakarta, UTC+7) calendar dates so 04:37 WIB on Dec 19 maps Today to 2026-12-19", () => {
    const dec19EarlyMorningWib = new Date("2026-12-18T21:37:00.000Z");
    const { bars } = build90DayUptimeBars([], "OPERATIONAL", dec19EarlyMorningWib);
    expect(bars[89].date).toBe("2026-12-19");
    expect(bars[88].date).toBe("2026-12-18");
  });
});
