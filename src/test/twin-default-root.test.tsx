import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const app = readFileSync("src/App.tsx", "utf8");
const bottom = readFileSync("src/components/layout/BottomNav.tsx", "utf8");
describe("twin is default, old planner legacy only", () => {
  it("root renders twin Upcoming, old screens under /legacy", () => {
    expect(app).toContain('<Route path="/" element={<ProtectedRoute><TwinApp section="upcoming" />');
    expect(app).toContain('path="/legacy/overview"');
    expect(app).toContain('path="/legacy/agenda"');
    expect(app).toContain('path="/legacy/classroom"');
    expect(app).toContain('<Route path="/agenda" element={<Navigate to="/calendar?view=agenda" replace />} />');
  });
  it("bottom nav is planner nav everywhere", () => {
    for (const label of ["Upcoming", "Calendar", "Timetable", "Browse"])
      expect(bottom).toContain(`label: '${label}'`);
    expect(bottom).not.toContain("label: 'Overview'");
    expect(bottom).not.toContain("label: 'Classroom'");
  });
});
