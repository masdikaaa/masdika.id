import { describe, expect, it } from "vitest";
import {
  build90DayUptimeBars,
  computeGroupOverallStatus,
  computeSystemOverallStatus,
} from "../service-status";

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

    // 1 non-core outage out of 5 services => Partial System Degradation
    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OPERATIONAL" },
        { group: "core", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "network", status: "OUTAGE" },
      ]).overallStatus
    ).toBe("DEGRADED");

    // 1 core outage out of 5 services => Partial System Degradation (not Major Outage)
    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OUTAGE" },
        { group: "core", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
        { group: "network", status: "OPERATIONAL" },
      ]).overallStatus
    ).toBe("DEGRADED");

    // >= 2 core outages => Major System Outage
    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OUTAGE" },
        { group: "core", status: "OUTAGE" },
        { group: "compute", status: "OPERATIONAL" },
      ]).overallStatus
    ).toBe("OUTAGE");
  });

  it("builds 90 daily uptime bars where a 1-hour dip (~95.8% uptime) is DEGRADED, not OUTAGE", () => {
    const now = new Date("2026-12-18T00:00:00.000Z");

    // Simulate 23 operational checks + 1 outage check on 2026-12-15 (1 hour down out of 24h = 95.83%)
    const oneHourDipSamples = Array.from({ length: 23 }, (_, idx) => ({
      status: "OPERATIONAL",
      checkedAt: new Date(Date.UTC(2026, 11, 15, idx)),
    }));
    oneHourDipSamples.push({
      status: "OUTAGE",
      checkedAt: new Date(Date.UTC(2026, 11, 15, 23)),
    });

    const samples = [
      ...oneHourDipSamples,
      { status: "OPERATIONAL", checkedAt: new Date("2026-12-16T08:00:00.000Z") },
      { status: "OUTAGE", checkedAt: new Date("2026-12-17T10:00:00.000Z") },
    ];

    const { bars, uptimePercent } = build90DayUptimeBars(samples, "OPERATIONAL", now);

    expect(bars).toHaveLength(90);
    expect(bars[89].date).toBe("2026-12-18");
    expect(bars[89].status).toBe("OPERATIONAL");

    // 2026-12-17 had 100% outage -> OUTAGE
    expect(bars[88].date).toBe("2026-12-17");
    expect(bars[88].status).toBe("OUTAGE");
    expect(bars[88].uptimePercent).toBe(0);

    // 2026-12-16 had 100% operational -> OPERATIONAL
    expect(bars[87].date).toBe("2026-12-16");
    expect(bars[87].status).toBe("OPERATIONAL");
    expect(bars[87].uptimePercent).toBe(100);

    // 2026-12-15 had 1-hour dip (95.83%) -> DEGRADED (amber), NOT OUTAGE (red)
    expect(bars[86].date).toBe("2026-12-15");
    expect(bars[86].status).toBe("DEGRADED");
    expect(bars[86].uptimePercent).toBe(95.83);

    expect(bars[0].status).toBe("NO_DATA");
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
});
