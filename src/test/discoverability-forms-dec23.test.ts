import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { normalizeTimeInput } from "@/lib/time-input";
import { normalizeSharedLink, withTimeout } from "@/hooks/useSharedLinks";

const read = (p: string) => readFileSync(p, "utf8");

describe("calendar edit time normalization (blank time wipe)", () => {
  it("accepts every stored shape an <input type=time> must show", () => {
    expect(normalizeTimeInput("10:30")).toBe("10:30");
    expect(normalizeTimeInput("10:30:00")).toBe("10:30");
    expect(normalizeTimeInput("9:05:00")).toBe("09:05");
    expect(normalizeTimeInput("1970-01-01T10:30:00.000Z")).toBe("10:30");
    expect(normalizeTimeInput("2026-12-23 14:15:00")).toBe("14:15");
    expect(normalizeTimeInput("2:15 PM")).toBe("14:15");
    expect(normalizeTimeInput("12:00 AM")).toBe("00:00");
    expect(normalizeTimeInput("12:00 PM")).toBe("12:00");
  });

  it("returns blank only for empty/invalid values", () => {
    expect(normalizeTimeInput(null)).toBe("");
    expect(normalizeTimeInput(undefined)).toBe("");
    expect(normalizeTimeInput("")).toBe("");
    expect(normalizeTimeInput("25:99")).toBe("");
    expect(normalizeTimeInput("not a time")).toBe("");
  });

  it("edit sheet re-seeds on open and never wipes an untouched time", () => {
    const page = read("src/features/calendar/CalendarPage.tsx");
    expect(page).toContain("normalizeTimeInput(event.start_time)");
    expect(page).toContain("setForm(seedForm())");
    expect(page).toContain("timeTouched.start_time");
    expect(page).not.toContain("event.start_time?.slice(0, 5)");
  });
});

describe("shared link RPC shape (Preview / code import no-op)", () => {
  const rpcObject = {
    id: "link-1",
    title: "Shared",
    data: { subjects: [{ id: "s1" }] },
    include_subjects: true,
    include_teachers: false,
    include_classes: false,
    expires_at: null,
    view_count: 3,
  };

  it("accepts the single-object Neon RPC result", () => {
    const link = normalizeSharedLink(rpcObject, "tok-1");
    expect(link?.id).toBe("link-1");
    expect(link?.token).toBe("tok-1");
    expect(link?.data.subjects).toHaveLength(1);
    expect(Number.isNaN(new Date(link!.created_at).getTime())).toBe(false);
  });

  it("still accepts the legacy array shape and rejects empties", () => {
    expect(normalizeSharedLink([rpcObject])?.id).toBe("link-1");
    expect(normalizeSharedLink([])).toBeNull();
    expect(normalizeSharedLink(null)).toBeNull();
    expect(normalizeSharedLink({})).toBeNull();
  });

  it("all three callers normalize instead of indexing [0]", () => {
    const hook = read("src/hooks/useSharedLinks.ts");
    expect(hook).toContain("normalizeSharedLink(data, token)");
    expect(hook).toContain("normalizeSharedLink(sharedLinks, token)");
    expect(hook).not.toContain("links && links.length");
  });

  it("Preview is a real anchor, not a scripted window.open", () => {
    const sheet = read("src/features/settings/ShareDataSheet.tsx");
    expect(sheet).toContain('href={shareUrl}');
    expect(sheet).not.toContain("window.open(getShareUrl");
  });
});

describe("share Generate spinner cannot hang forever", () => {
  it("withTimeout rejects a hung promise and passes a fast one", async () => {
    vi.useFakeTimers();
    try {
      const hung = withTimeout(new Promise(() => {}), 20000, "timed out");
      const assertion = expect(hung).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(20000);
      await assertion;
      await expect(withTimeout(Promise.resolve(7), 20000, "timed out")).resolves.toBe(7);
    } finally {
      vi.useRealTimers();
    }
  });

  it("create mutation is parallel, error-surfacing and time-bounded", () => {
    const hook = read("src/hooks/useSharedLinks.ts");
    expect(hook).toContain("Promise.all([");
    expect(hook).toContain("Could not load ${table}");
    expect(hook).toContain("withTimeout(");
    expect(read("src/features/settings/ShareDataSheet.tsx")).toContain("Generating...");
  });
});

describe("discoverability", () => {
  it("poll composer has a prominent Create Poll entry, not only a bottom tab", () => {
    const view = read("src/features/tools/apps/poll/MyPollsView.tsx");
    expect(view.match(/Create Poll/g)?.length).toBeGreaterThanOrEqual(2);
    expect(view).toContain("onCreate");
    expect(read("src/features/tools/apps/poll/QuickPollApp.tsx")).toContain("label: 'Create Poll'");
  });

  it("exam type is selectable in Agenda add form and Calendar event forms", () => {
    const form = read("src/features/agenda/components/AddTaskForm.tsx");
    expect(form).toContain("const [type, setType]");
    expect(form).toContain("['exam', 'Exam']");
    const calendar = read("src/features/calendar/CalendarPage.tsx");
    expect(calendar).toContain("['exam', 'Exam']");
    expect(calendar.match(/<EventTypeOptions \/>/g)).toHaveLength(2);
  });

  it("attendance is in the mobile menu and its empty state can mark attendance", () => {
    const drawer = read("src/components/layout/MobileDrawer.tsx");
    expect(drawer).toContain("{ path: '/attendance', label: 'Attendance'");
    expect(drawer).toContain("{ path: '/grades', label: 'Grades'");
    const page = read("src/features/attendance/AttendancePage.tsx");
    expect(page.match(/Mark Attendance/g)?.length).toBeGreaterThanOrEqual(3);
    expect(page).not.toContain("opacity-0 group-hover:opacity-100");
  });

  it("Tools and Study Rooms are named and directly reachable from menus", () => {
    for (const file of [
      "src/components/layout/MobileDrawer.tsx",
      "src/components/layout/Sidebar.tsx",
    ]) {
      const nav = read(file);
      expect(nav).toContain("{ path: '/tools', label: 'Tools'");
      expect(nav).toContain("{ path: '/tools/study-rooms', label: 'Study Rooms'");
      expect(nav).toContain("{ path: '/classroom', label: 'Classroom'");
      expect(nav).not.toContain("Mini Store");
    }
    expect(read("src/features/tools/ToolsPage.tsx")).toContain(">Tools</h1>");
  });
});

describe("TTS unsupported message", () => {
  it("empty voice list never declares the browser unsupported or blocks play", () => {
    const reader = read("src/features/tools/apps/tts/ReaderView.tsx");
    expect(reader).not.toContain("No voices available. Try a different browser");
    expect(reader).not.toContain("campusduty.lovable.app");
    expect(reader).toContain("e.error === 'canceled'");
    expect(reader).toContain("default voice");
    expect(read("src/features/tools/apps/tts/VoiceSettingsView.tsx"))
      .toContain("Preview default voice");
  });
});

describe("overflow and truncation", () => {
  it("subject cards wrap long names and keep the menu on-screen", () => {
    const page = read("src/features/subjects/SubjectsPage.tsx");
    expect(page).toContain("[overflow-wrap:anywhere] line-clamp-2");
    expect(page).toContain("h-11 w-11 shrink-0");
    expect(page).toContain("title={subject.name}");
  });

  it("agenda titles wrap to two lines with the full title available", () => {
    const page = read("src/features/agenda/AgendaPage.tsx");
    expect(page).toContain("title={task.title}");
    expect(page).toContain("[overflow-wrap:anywhere] line-clamp-2\">{task.title}");
  });
});
