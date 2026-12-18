import { describe, expect, it } from "vitest";
import {
  build90DayUptimeBars,
  computeGroupOverallStatus,
  computeSystemOverallStatus,
} from "../service-status";

describe("service-status helpers", () => {
  it("computes group overall status with OUTAGE > DEGRADED > OPERATIONAL precedence", () => {
    expect(computeGroupOverallStatus(["OPERATIONAL", "OPERATIONAL"])).toBe("OPERATIONAL");
    expect(computeGroupOverallStatus(["OPERATIONAL", "DEGRADED"])).toBe("DEGRADED");
    expect(computeGroupOverallStatus(["OPERATIONAL", "DEGRADED", "OUTAGE"])).toBe("OUTAGE");
  });

  it("computes system overall status accurately for core vs non-core outages", () => {
    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OPERATIONAL" },
        { group: "compute", status: "OPERATIONAL" },
      ]).overallStatus
    ).toBe("OPERATIONAL");

    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OPERATIONAL" },
        { group: "network", status: "OUTAGE" },
      ]).overallStatus
    ).toBe("DEGRADED");

    expect(
      computeSystemOverallStatus([
        { group: "core", status: "OUTAGE" },
        { group: "compute", status: "OPERATIONAL" },
      ]).overallStatus
    ).toBe("OUTAGE");

    expect(
      computeSystemOverallStatus([
        { group: "compute", status: "OUTAGE" },
        { group: "network", status: "OUTAGE" },
      ]).overallStatus
    ).toBe("OUTAGE");
  });

  it("builds exactly 90 daily uptime bars ending today and reflects live todayStatus", () => {
    const now = new Date("2026-12-18T00:00:00.000Z");
    const samples = [
      { status: "OPERATIONAL", checkedAt: new Date("2026-12-16T08:00:00.000Z") },
      { status: "OPERATIONAL", checkedAt: new Date("2026-12-16T12:00:00.000Z") },
      { status: "OUTAGE", checkedAt: new Date("2026-12-17T10:00:00.000Z") },
    ];

    const { bars, uptimePercent } = build90DayUptimeBars(samples, "OPERATIONAL", now);

    expect(bars).toHaveLength(90);
    expect(bars[89].date).toBe("2026-12-18");
    expect(bars[89].status).toBe("OPERATIONAL");
    expect(bars[89].uptimePercent).toBe(100);

    expect(bars[88].date).toBe("2026-12-17");
    expect(bars[88].status).toBe("OUTAGE");
    expect(bars[88].uptimePercent).toBe(0);

    expect(bars[87].date).toBe("2026-12-16");
    expect(bars[87].status).toBe("OPERATIONAL");
    expect(bars[87].uptimePercent).toBe(100);

    expect(bars[0].status).toBe("NO_DATA");
    expect(bars[0].uptimePercent).toBeNull();

    // Average of 3 recorded days: (100 + 0 + 100) / 3 = 66.67%
    expect(uptimePercent).toBe(66.67);
  });
});
