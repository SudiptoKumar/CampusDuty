import { useEffect, useMemo, useState } from "react";
import "@fontsource-variable/nunito";
import { Box, Checkbox, CssBaseline, IconButton, MenuItem, ThemeProvider, Typography, useMediaQuery } from "@mui/material";
import {
  Add, AttachFileOutlined, BeachAccessOutlined, CalendarMonthOutlined, Check, CheckBox, CheckCircle,
  ChevronLeft, ChevronRight, CircleOutlined, Close, EmojiEventsOutlined, ExpandMore, GridViewOutlined,
  HelpOutlined, HomeOutlined, LoginOutlined, MenuBookOutlined, MoreHoriz, PeopleOutlined, PersonOutlined,
  School, Search, SettingsOutlined, TableChartOutlined, UnfoldMore, ViewColumnOutlined, ViewListOutlined, ViewSidebarOutlined,
  AssignmentTurnedInOutlined, EditNoteOutlined, History, AccessTimeOutlined,
} from "@mui/icons-material";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { addDays, addMonths, format, startOfMonth, startOfWeek, subMonths } from "date-fns";
import { createTwinTheme, twinTokens } from "./theme";
import { PastelCard, TwinBottomAction, TwinBottomNavigation,
  TwinButton, TwinChip, TwinIconButton, TwinMenu, TwinMenuItem, TwinSkeleton,
  TwinSnackbar, TwinToggle, TwinToggleGroup } from "./primitives";
import { useTasks, useToggleTaskComplete, useDeleteTask } from "@/hooks/useTasks";
import { useClasses } from "@/hooks/useClasses";
import { useSubjects } from "@/hooks/useSubjects";
import { useTeachers } from "@/hooks/useTeachers";
import { useTerms } from "@/hooks/useTerms";
import { useHolidays } from "@/hooks/useHolidays";
import TwinForm, { type TwinFormKind, type TwinFormRequest } from "./TwinForms";
import { GradesScreen, SubjectsScreen, AttendanceScreen, HolidaysScreen, TeachersScreen, AttachmentsScreen, SettingsScreen, QuickOpen, Onboarding, type TwinExtraSection } from "./TwinScreens";
import { useAuth } from "@/features/auth/AuthProvider";

export type TwinSection = "upcoming" | "calendar" | "timetable" | "browse" | TwinExtraSection;
type Item = { id: string; date: Date; title: string; time: string; start: number; end: number;
  room?: string; kind: "class" | "task"; color: number; bg?: string; accent?: string; done?: boolean;
  raw?: Record<string, unknown> };
const FONT = "'Nunito Variable', Nunito, sans-serif";
const ANCHOR = new Date(2026, 11, 31);
const PASTEL = [
  ["#FBE0CE", "#A84E24"], ["#DFE2F8", "#4A44A0"], ["#D6EEFC", "#35749E"],
  ["#F5D8F8", "#94479E"], ["#FBE5BC", "#A55F1C"], ["#D5F0DF", "#357A52"],
] as const;
const PASTEL_PALE = ["#FEF4EC", "#F3F4FD", "#EFF9FE", "#FCF2FD", "#FEF7E8", "#EFFAF3"];
const PASTEL_PALE_ACCENT = ["#CE8A66", "#8A84CC", "#7AA8C6", "#BE84C2", "#CC9458", "#74AC8A"];
const PASTEL_MID = [["#FDE9E0", "#B85F36"], ["#ECEEFB", "#5F58B0"], ["#EBF8FE", "#4688AE"], ["#FAEAFB", "#A85FAE"], ["#FDF0D8", "#B8732A"], ["#E6F6EC", "#478A64"]] as const;
const WEEK_BG = ["#FBD9C8", "#D8DBF6", "#CDEAF8", "#F2D0F4", "#FBE3B4", "#D2EEDB"];
const WEEK_ACCENT = ["#A84A22", "#4E48A6", "#3C7CA6", "#9A4AA2", "#A85E14", "#357A52"];
const WEEK_BORDER = ["#F27059", "#6C6CE5", "#5BB8E8", "#C86DD7", "#F5A623", "#4CAF7D"];
const SUBJECTS = ["Cost Accounting for Managerial Decision", "Business Research Methodology",
  "Strategic Management", "Quantitative Business Analysis", "Organization Behavior and Sociology"];
const DOT = ["#F45D3A", "#6C6CE5", "#29B6F6", "#C86DD7", "#F59E0B", "#22C55E"];
const BROWSE_SUBJECTS: [string, string][] = [
  ["Business Research Methodology", "#6C6CE5"], ["Cost Accounting for Managerial Decision", "#F45D3A"],
  ["Organization Behavior and Sociology", "#F59E0B"], ["Quantitative Business Analysis", "#C86DD7"],
  ["Strategic Management", "#29B6F6"]];
// Weekly class pattern (day 0=Sun) matching reference sample content.
const PATTERN: [number, number, number, number][] = [
  [4, 540, 595, 0], [4, 600, 655, 1], [4, 660, 715, 2],
  [0, 840, 880, 0], [0, 880, 920, 3], [0, 920, 960, 2],
  [1, 840, 880, 2], [1, 880, 920, 4], [1, 920, 960, 3],
  [2, 840, 880, 1], [2, 880, 920, 3], [2, 920, 960, 4],
  [3, 540, 595, 1], [3, 600, 655, 0], [3, 660, 715, 4],
];
const mins = (t?: string | null) => { if (!t) return 540; const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
const fmtTime = (m: number) => { const h24 = Math.floor(m / 60), mm = m % 60, ap = h24 >= 12 ? "PM" : "AM";
  const h = h24 % 12 || 12; return `${h}:${String(mm).padStart(2, "0")} ${ap}`; };
const range = (a: number, b: number) => `${fmtTime(a).replace(/ (AM|PM)$/, "")} – ${fmtTime(b)}`;
const rangeFull = (a: number, b: number) => `${fmtTime(a)}\u00A0–\u00A0${fmtTime(b)}`;
const dayLabel = (d: Date, anchor: Date) => {
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
    new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()).getTime()) / 86400000);
  if (diff === 0) return `Today · ${format(d, "EEEE, MMM d")}`;
  if (diff === 1) return `Tomorrow · ${format(d, "EEEE, MMM d, yyyy")}`;
  return format(d, "EEEE, MMM d, yyyy");
};
function sampleItems(from: Date, days: number): Item[] {
  const out: Item[] = [];
  for (let i = -40; i < days; i++) {
    const d = addDays(from, i);
    for (const [day, s, e, si] of PATTERN) if (d.getDay() === day)
      out.push({ id: `c-${format(d, "yyyyMMdd")}-${s}`, date: d, title: SUBJECTS[si], time: rangeFull(s, e),
        start: s, end: e, room: "CR-5", kind: "class", color: si, bg: PASTEL[si][0], accent: PASTEL[si][1] });
  }
  return out;
}

// Thin outline glyphs matching reference (own paths, 1.5-1.9 stroke).
const Thin = ({ d, size = 24, stroke = "1.85" }: { d: React.ReactNode; size?: number; stroke?: string }) => (
  <svg width={size} height={size} style={{ width: size, height: size, flexShrink: 0, display: "block" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const IcHome = ({ size = 25 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><path d="M3.2 11 12 3.8 20.8 11" /><path d="M5.4 9.4v10a1.4 1.4 0 0 0 1.4 1.4h10.4a1.4 1.4 0 0 0 1.4-1.4v-10" /><path d="M9.6 20.8v-4.6a2.4 2.4 0 0 1 4.8 0v4.6" /></>} />;
const IcCal = ({ size = 24 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><rect x="3.8" y="5.2" width="16.4" height="15.4" rx="2.4" /><path d="M3.8 10h16.4M8 3.2v4M16 3.2v4M7.6 14h.01M12 14h.01M16.4 14h.01M7.6 17.4h.01M12 17.4h.01" strokeWidth="2.1" /></>} />;
const IcGridCells = ({ size = 24, stroke = "1.85" }: { size?: number; stroke?: string }) => <Thin size={size} stroke={stroke} d={<><rect x="4" y="4.6" width="16" height="15.8" rx="1.8" /><path d="M4 9.8h16M4 15h16M9.3 4.6v15.8M14.7 4.6v15.8" /></>} />;
const IcBrowse = ({ size = 24 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><rect x="4.8" y="4.8" width="5.8" height="5.8" rx="1.4" /><rect x="13.4" y="4.8" width="5.8" height="5.8" rx="1.4" /><rect x="4.8" y="13.4" width="5.8" height="5.8" rx="1.4" /><rect x="13.4" y="13.4" width="5.8" height="5.8" rx="1.4" /></>} />;
const IcSearch = ({ size = 22 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><circle cx="11" cy="11" r="6.4" /><path d="m15.8 15.8 4.4 4.4" /></>} />;
const IcGear = ({ size = 19 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>} />;
const IcTable = ({ size = 18 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><rect x="3.5" y="4.5" width="17" height="15" rx="1.6" /><path d="M3.5 9.2h17M12 9.2v10.3M3.5 14.6h17" /></>} />;
const IcHelp = ({ size = 19 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><circle cx="12" cy="12" r="8.6" /><path d="M9.6 9.4a2.5 2.5 0 1 1 2.4 3V14M12 16.8h.01" strokeWidth="2.1" /></>} />;
const IcList = ({ size = 21 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><path d="M9.5 6.2h10M9.5 12h10M9.5 17.8h10" /><path d="M4.8 6.2h.01M4.8 12h.01M4.8 17.8h.01" strokeWidth="2.1" /></>} />;
const IcBoard = ({ size = 21 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><rect x="4.6" y="5" width="14.8" height="14" rx="1.6" /><path d="M9.5 5v14M14.5 5v14" /></>} />;
const IcEdit = ({ size = 18 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><rect x="3.6" y="3.6" width="16.8" height="16.8" rx="2.4" /><path d="m13.8 13.8 4.6-4.6a1.7 1.7 0 0 1 2.4 2.4l-4.6 4.6-3 .6Z" /></>} />;
const IcTrophy = ({ size = 18 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><path d="M7 4h10v5a5 5 0 0 1-10 0Z" /><path d="M7 5.2H4a3 3 0 0 0 3.2 3M17 5.2h3a3 3 0 0 1-3.2 3M12 14v3M8.5 20h7M10 17h4l.7 3H9.3Z" /></>} />;
const IcCap = ({ size = 19 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><path d="m2.6 9.2 9.4-4 9.4 4-9.4 4Z" /><path d="M6.6 11.2v4.8c0 1.5 2.4 2.9 5.4 2.9s5.4-1.4 5.4-2.9v-4.8M21.4 9.2v5" /></>} />;
const IcAttend = ({ size = 18 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><rect x="4.2" y="5.4" width="15.6" height="15" rx="2" /><path d="M4.2 10h15.6M8.4 3.6v3.6M15.6 3.6v3.6m-6.4 7.6 2.4 2.4 4.4-4.6" /></>} />;
const IcPalm = ({ size = 18 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><path d="M11.5 21c.2-5 .8-9 2.4-12" /><path d="M13.9 9C12 6.2 8.2 5 5 6.8c3 .2 5.2 1.2 6.7 3.2M13.9 9c-.4-3.4 1.8-6 5.2-6.4.2 3-1.8 5.4-5.2 6.4M13.9 9c2.4-2.2 5.8-2.4 8.1-.6-3 .6-5.6.7-8.1.6" /></>} />;
const IcPeople = ({ size = 18 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><circle cx="9" cy="8.4" r="3.1" /><path d="M3.6 19.8c.6-3.1 2.6-4.8 5.4-4.8s4.8 1.7 5.4 4.8M16 5.8a3.1 3.1 0 0 1 0 5.4M17.4 15.2c1.7.7 2.7 2.2 3 4.6" /></>} />;
const IcClipV = ({ size = 18 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<path d="m19.4 12.6-8.2 8.2a4.6 4.6 0 0 1-6.5-6.5l8.4-8.4a3.1 3.1 0 0 1 4.4 4.4l-8.2 8.2a1.55 1.55 0 0 1-2.2-2.2l7.4-7.4" />} />;
const IcSignIn = ({ size = 17 }: { size?: number }) => <Thin size={size} stroke="1.7" d={<><path d="M3 3l18 18" /><path d="M10.6 5.2A9.8 9.8 0 0 1 12 5c5 0 8.6 4.4 9.7 7a12.6 12.6 0 0 1-2.9 3.7M6.6 6.9A12.4 12.4 0 0 0 2.3 12c1.1 2.6 4.7 7 9.7 7 1.5 0 2.9-.4 4.1-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>} />;
const IcCheckSq = ({ size = 16 }: { size?: number }) => <Thin size={size} stroke="1.85" d={<><rect x="4" y="4" width="16" height="16" rx="3.4" /><path d="m8.2 12.4 2.6 2.6 5-5.4" /></>} />;

function useTwinData(sample: boolean, anchor: Date, phone: boolean, section: TwinSection) {
  const tasksQ = useTasks(); const classesQ = useClasses(); const subjectsQ = useSubjects(); const holidaysQ = useHolidays();
  const items = useMemo<Item[]>(() => {
    if (sample && phone) return sampleItems(anchor, 45);
    if (sample) return ["Business", "Cost", "Strategic CR-5"].map((title, i) => ({
      id: `guest-${i}`, date: anchor, title, time: "All day", start: 540, end: 570,
      kind: "task" as const, color: i, bg: "#E3F0FF", accent: "#2563EB" }));
    const subj = new Map((subjectsQ.data ?? []).map((s, i) => [s.id, { ...s, idx: i }]));
    const out: Item[] = [];
    for (let i = -31; i < 45; i++) {
      const d = addDays(anchor, i);
      for (const c of classesQ.data ?? []) if (c.day === d.getDay()) {
        const s = subj.get(c.subject_id); const idx = s?.idx ?? 0;
        out.push({ id: `c-${c.id}-${format(d, "yyyyMMdd")}`, date: d, title: s?.name ?? "Class",
          time: rangeFull(mins(c.start_time), mins(c.end_time)), start: mins(c.start_time), end: mins(c.end_time),
          room: c.room ?? s?.room ?? undefined, kind: "class", color: idx, bg: PASTEL[idx % 6][0], accent: s?.color ?? PASTEL[idx % 6][1], raw: c as unknown as Record<string, unknown> });
      }
    }
    for (const t of tasksQ.data ?? []) {
      const d = new Date(`${t.due_date.slice(0, 10)}T12:00:00`); if (Number.isNaN(d.getTime())) continue;
      const s = t.subject_id ? subj.get(t.subject_id) : undefined; const idx = s?.idx ?? 5;
      out.push({ id: t.id, date: d, title: t.title, time: t.due_time ? fmtTime(mins(t.due_time)) : "All day",
        start: mins(t.due_time), end: mins(t.due_time) + (t.duration_minutes ?? 30), room: s?.name,
        kind: "task", color: idx, bg: PASTEL[idx % 6][0], accent: t.color ?? PASTEL[idx % 6][1], done: t.is_completed, raw: t as unknown as Record<string, unknown> });
    }
    const holidays = holidaysQ.data ?? [];
    const onHoliday = (d: Date) => { const k = format(d, "yyyy-MM-dd");
      return holidays.some((h) => k >= h.start_date && k <= h.end_date); };
    return out.filter((i) => i.kind !== "class" || !onHoliday(i.date))
      .sort((a, b) => a.date.getTime() - b.date.getTime() || a.start - b.start);
  }, [sample, phone, anchor, tasksQ.data, classesQ.data, subjectsQ.data, holidaysQ.data]);
  // Fast first paint: only block on data this section needs, never on
  // holidays/teachers; repeat visits paint cached items instantly.
  const needTasks = section !== "timetable";
  const needClasses = section !== "browse";
  const requiredLoading = (needTasks && tasksQ.isLoading && !tasksQ.data) ||
    (needClasses && classesQ.isLoading && !classesQ.data) ||
    (subjectsQ.isLoading && !subjectsQ.data);
  const cached = useMemo<Item[]>(() => {
    if (sample) return [];
    try { const raw = localStorage.getItem("cd-twin-items-cache");
      if (!raw) return [];
      return (JSON.parse(raw) as Item[]).map((i) => ({ ...i, date: new Date(i.date) }));
    } catch { return []; }
  }, [sample]);
  useEffect(() => {
    if (sample || requiredLoading || items.length === 0) return;
    try { localStorage.setItem("cd-twin-items-cache",
      JSON.stringify(items.map(({ raw, ...rest }) => rest))); } catch { /* quota */ }
  }, [items, sample, requiredLoading]);
  const shown = requiredLoading && cached.length > 0 ? cached : items;
  return { items: shown, subjects: sample ? BROWSE_SUBJECTS.map(([name, color], i) => ({ id: String(i), name, color })) : (subjectsQ.data ?? []),
    loading: !sample && requiredLoading && cached.length === 0,
    error: !sample && ((needTasks && tasksQ.error && !tasksQ.data) ||
      (needClasses && classesQ.error && !classesQ.data) ||
      (subjectsQ.error && !subjectsQ.data)) };
}
const onDay = (items: Item[], d: Date) => items.filter((i) => format(i.date, "yyyy-MM-dd") === format(d, "yyyy-MM-dd"));

function Header({ phone, title, onNew, right }: { phone: boolean; title: string; onNew?: (e: React.MouseEvent<HTMLElement>) => void; right?: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: phone ? "14px" : "10px",
      pl: phone ? 0 : "24px", pr: phone ? 0 : "22px", pt: phone ? 0 : "14px", flexWrap: phone ? "wrap" : "nowrap" }}>
      {onNew && <IconButton aria-label="New" onClick={onNew} sx={{ width: phone ? 44 : 30, height: phone ? 44 : 30, flexShrink: 0,
        borderRadius: "50%", border: "1px solid var(--tw-border)", backgroundColor: "background.paper", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <Add sx={{ fontSize: phone ? 22 : 19, color: "var(--tw-text)" }} /></IconButton>}
      <Typography component="h1" sx={{ fontSize: phone ? 21 : 19, fontWeight: phone ? 650 : 600, color: phone ? "var(--tw-text)" : "var(--tw-text3)", letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>{title}</Typography>
      <Box sx={{ flex: 1 }} />{right}
    </Box>
  );
}
function Seg({ value, options, onChange, phone }: { value: string; options: [string, string][];
  onChange: (v: string) => void; phone: boolean }) {
  return (
    <TwinToggleGroup exclusive size="small" value={value} onChange={(_, v) => v && onChange(v)} aria-label="View"
      sx={{ backgroundColor: "var(--tw-fill2)", borderRadius: "999px", p: "3px",
        "& .MuiToggleButton-root": { border: 0, borderRadius: "999px !important", height: phone ? 36 : 27, px: phone ? "10px" : "12px", fontSize: phone ? 15.5 : 12.5, fontWeight: phone ? 550 : 600, color: phone ? "var(--tw-text3)" : "var(--tw-text3)", textTransform: "none" },
        "& .MuiToggleButton-root.Mui-selected": { color: "var(--tw-text)", backgroundColor: "background.paper", boxShadow: "0 1px 2px rgba(0,0,0,0.08)" } }}>
      {options.map(([v, l]) => <TwinToggle key={v} value={v}>{l}</TwinToggle>)}
    </TwinToggleGroup>
  );
}
function ShowChip({ label, on, onClick, phone }: { label: string; on: boolean; onClick: () => void; phone: boolean }) {
  return <TwinChip label={label} onClick={onClick} aria-pressed={on}
    icon={on ? <CheckCircle sx={{ fontSize: 17, color: "var(--tw-accent, #1E88E5) !important" }} /> : <CircleOutlined sx={{ fontSize: 17, color: "#999999 !important" }} />}
    sx={{ height: phone ? 36 : 27, fontSize: phone ? 15.5 : 12.5, fontWeight: phone ? 600 : 600, color: phone ? "var(--tw-text)" : "var(--tw-text2)", border: "none", px: phone ? "4px" : undefined, "& .MuiChip-icon": { ml: "6px", mr: "-2px" }, "& .MuiChip-label": { px: phone ? "5px" : undefined },
      boxShadow: "0 1px 3px rgba(0,0,0,0.08)", backgroundColor: on ? "background.paper" : "action.hover" }} />;
}

type Ctx = { phone: boolean; items: Item[]; anchor: Date; notify: (m: string) => void;
  onNew: (date?: Date) => void; onNewKind: (kind: TwinFormKind, date?: Date) => void;
  onEdit: (item: Item) => void; openNewMenu: (el: HTMLElement) => void; go: (path: string) => void; sample: boolean; subjects: { id: string; name: string; color?: string; raw?: Record<string, unknown> }[] };

function Upcoming({ phone, items, anchor, notify, onNew, onEdit, openNewMenu, sample, fullNames }: Ctx & { fullNames?: boolean }) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") ? (params.get("view") === "board" ? "board" : "list") : (localStorage.getItem("cd-twin-upcoming-layout") === "board" ? "board" : "list");
  const [showClasses, setShowClasses] = useState(true); const [showTasks, setShowTasks] = useState(true);
  const [showCompleted, setShowCompleted] = useState(() => localStorage.getItem("cd-twin-show-completed") === "on");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const [itemMenu, setItemMenu] = useState<{ el: HTMLElement; item: Item } | null>(null);
  const [deleteItem, setDeleteItem] = useState<Item | null>(null);
  const toggle = useToggleTaskComplete(); const del = useDeleteTask();
  const days = Array.from({ length: 10 }, (_, i) => addDays(anchor, i));
  const visible = (d: Date) => onDay(items, d).filter((i) => (i.kind === "class" ? showClasses : showTasks) && (showCompleted || !i.done));
  const controls = (
    <Box sx={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "nowrap" }}>
      <Box sx={{ display: "flex", gap: "0px", backgroundColor: "var(--tw-fill2)", borderRadius: "999px", p: "3px" }}>
        <ShowChip phone={phone} label="Classes" on={showClasses} onClick={() => setShowClasses(!showClasses)} />
        <ShowChip phone={phone} label="Tasks" on={showTasks} onClick={() => setShowTasks(!showTasks)} />
      </Box>
      <TwinToggleGroup exclusive size="small" value={view} aria-label="Layout"
        onChange={(_, v) => v && setParams((p) => { p.set("view", v); return p; })}
        sx={{ backgroundColor: "var(--tw-fill2)", borderRadius: "999px", p: "3px",
          "& .MuiToggleButton-root": { border: 0, borderRadius: "999px !important", width: phone ? 45 : 36, height: phone ? 38 : 27, px: 0, color: "var(--tw-text2)" },
          "& .MuiToggleButton-root.Mui-selected": { color: "var(--tw-text)", backgroundColor: "background.paper", boxShadow: "0 1px 2px rgba(0,0,0,0.07)" } }}>
        <TwinToggle value="list" aria-label="List"><IcList size={phone ? 21 : 18} /></TwinToggle>
        <TwinToggle value="board" aria-label="Board"><IcBoard size={phone ? 21 : 18} /></TwinToggle>
      </TwinToggleGroup>
      <TwinIconButton aria-label="View options" onClick={(e) => setMenu(e.currentTarget)}
        sx={{ width: phone ? 40 : 29, height: phone ? 40 : 29, borderRadius: "50%", border: "1px solid var(--tw-border)", backgroundColor: "background.paper" }}>
        <MoreHoriz sx={{ fontSize: phone ? 17 : 16, color: "var(--tw-text2)" }} /></TwinIconButton>
    </Box>
  );
  const newRow = (d: Date) => (
    <TwinButton size="small" variant="text" startIcon={<Add sx={{ fontSize: phone ? 19 : 16, color: phone ? "var(--tw-text4)" : "var(--tw-text3)" }} />}
      sx={{ color: phone ? "var(--tw-text3)" : "var(--tw-text2)", fontWeight: phone ? 600 : 550, mt: phone ? "0px" : "1px", ml: phone ? "12px" : "7px", px: "2px",
        minHeight: phone ? 30 : 24, fontSize: phone ? 16.5 : 14 }} onClick={() => onNew(d)}>New Task</TwinButton>
  );
  const head = (d: Date, idx: number) => (
    <Box sx={{ display: "flex", alignItems: "center", gap: "6px", mt: idx === 0 ? (phone ? "40px" : "32px") : phone ? "26px" : "21.5px", mb: phone ? "12px" : "7px", pl: phone ? "6px" : 0 }}>
      <Typography sx={{ fontSize: phone ? 20 : 16, fontWeight: phone ? 650 : 600, color: phone ? "var(--tw-text)" : "var(--tw-text3)", letterSpacing: "-0.01em" }}>{dayLabel(d, anchor)}</Typography>
      {!phone && visible(d).length > 0 && <Typography sx={{ fontSize: 12, color: "text.secondary" }}>{visible(d).length}</Typography>}
      <Box sx={{ flex: 1 }} />
      <TwinIconButton aria-label={`Options for ${dayLabel(d, anchor)}`} sx={{ width: 28, height: 28, color: phone ? "var(--tw-text3)" : "var(--tw-faint)" }}
        onClick={(e) => setItemMenu({ el: e.currentTarget, item: visible(d)[0] ?? { id: "", date: d, title: "", time: "", start: 0, end: 0, kind: "task", color: 0 } })}>
        <MoreHoriz sx={{ fontSize: 19 }} /></TwinIconButton>
      <TwinIconButton aria-label={`${collapsed[format(d, "yyyy-MM-dd")] ? "Expand" : "Collapse"} ${dayLabel(d, anchor)}`}
        sx={{ width: 28, height: 28, color: phone ? "var(--tw-text3)" : "var(--tw-faint)", transform: collapsed[format(d, "yyyy-MM-dd")] ? "rotate(-90deg)" : "none" }}
        onClick={() => setCollapsed({ ...collapsed, [format(d, "yyyy-MM-dd")]: !collapsed[format(d, "yyyy-MM-dd")] })}>
        <ExpandMore sx={{ fontSize: 20 }} /></TwinIconButton>
    </Box>
  );
  return (
    <Box>
      <Header phone={phone} title="Upcoming" onNew={(e) => openNewMenu(e.currentTarget)} right={phone ? undefined : controls} />
      {phone && <Box sx={{ mt: "3px" }}>{controls}</Box>}
      <Box sx={phone ? { pb: "24px" } : view === "board" ? { pb: "48px" } : { maxWidth: 630, ml: "428px", pb: "48px" }}>
        {view === "board" ? (
          <Box sx={{ display: "flex", gap: phone ? "34px" : "16px", overflowX: "auto", pt: phone ? "26px" : "24px",
            scrollbarWidth: "thin", scrollbarColor: "#C4C4C4 transparent",
            "&::-webkit-scrollbar": { height: 5 }, "&::-webkit-scrollbar-thumb": { backgroundColor: "#C4C4C4", borderRadius: 8 },
            "&::-webkit-scrollbar-track": { backgroundColor: "transparent" },
            mx: phone ? "-13px" : 0, px: phone ? "20px" : "16px", pb: "12px" }}>
            {(phone ? days : days.slice(0, 6)).map((d) => {
              const tasks = visible(d).filter((i) => i.kind === "task");
              return (
              <Box key={d.toISOString()} sx={{ width: phone ? 302 : 256, flexShrink: 0 }}>
                <Box sx={{ display: "flex", gap: "6px", mb: "12px", alignItems: "center" }}>
                  <Typography sx={{ fontSize: phone ? 18 : 15, fontWeight: phone ? 650 : 600, letterSpacing: "-0.02em", color: phone ? "var(--tw-text)" : "var(--tw-text3)" }} noWrap>{dayLabel(d, anchor)}</Typography>
                  {tasks.length > 0 && <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>{tasks.length}</Typography>}
                  <Box sx={{ flex: 1 }} />
                  <TwinIconButton aria-label={`Options for ${dayLabel(d, anchor)}`} sx={{ width: 26, height: 26, color: "#999" }}
                    onClick={(e) => setItemMenu({ el: e.currentTarget, item: tasks[0] ?? { id: "", date: d, title: "", time: "", start: 0, end: 0, kind: "task", color: 0 } })}>
                    <MoreHoriz sx={{ fontSize: 21 }} /></TwinIconButton>
                </Box>
                <Box sx={{ display: "grid", gap: "10px" }}>
                  {tasks.map((i) => (
                    <Box key={i.id} component="button" onClick={() => onEdit(i)}
                      sx={{ display: "flex", alignItems: "center", gap: "10px", height: phone ? 48 : 54, px: "16px", border: "1px solid var(--tw-border)",
                        borderRadius: phone ? "12px" : "20px", backgroundColor: "background.paper", boxShadow: phone ? "0 1px 3px rgba(0,0,0,0.05)" : "0 1px 3px rgba(0,0,0,0.05)",
                        cursor: "pointer", font: "inherit", textAlign: "left", color: "inherit" }}>
                      <Box component="span" role="checkbox" aria-checked={Boolean(i.done)} aria-label={`Complete ${i.title}`}
                        onClick={(e) => { e.stopPropagation();
                          if (!sample) toggle.mutate({ id: i.id, is_completed: !i.done },
                            { onSuccess: () => notify(i.done ? "Marked not completed" : "Marked completed"),
                              onError: () => notify("Could not update task") });
                          else notify(i.done ? "Marked not completed" : "Marked completed"); }}
                        sx={{ width: phone ? 15 : 14, height: phone ? 15 : 14, border: "1.5px solid var(--tw-faint)", borderRadius: "4px", boxSizing: "border-box", flexShrink: 0,
                          backgroundColor: i.done ? "#1E88E5" : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 11 }}>
                        {i.done ? "✓" : ""}</Box>
                      <Typography sx={{ fontSize: phone ? 13.5 : 14, fontWeight: phone ? 550 : 500, color: phone ? "var(--tw-text2)" : "var(--tw-text4)" }} noWrap>{i.title}</Typography>
                    </Box>
                  ))}
                </Box>{newRow(d)}
              </Box>
              );
            })}
          </Box>
        ) : days.map((d, idx) => (
          <Box key={d.toISOString()}>{head(d, idx)}
            {!collapsed[format(d, "yyyy-MM-dd")] && (phone ? (
              <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "13px" }}>
                {visible(d).map((i) => <PastelCard key={i.id} phone title={i.title} time={i.time} room={i.room}
                  colorIndex={i.color} accent={PASTEL_MID[i.color % 6][1]} bg={PASTEL_MID[i.color % 6][0]} onClick={() => onEdit(i)} />)}
              </Box>
            ) : (
              <Box>{visible(d).map((i) => (
                <Box key={i.id} sx={{ height: 29, display: "flex", alignItems: "center", gap: "8px", borderRadius: "6px",
                  "&:hover": { backgroundColor: "action.hover" }, "&:hover .row-more": { opacity: 1 } }}>
                  <Checkbox size="small" checked={Boolean(i.done)} disabled={i.kind === "class"}
                    icon={<Box sx={{ width: 13, height: 13, border: "1.5px solid #BBBBBB", borderRadius: "4px", boxSizing: "border-box" }} />}
                    checkedIcon={<CheckBox sx={{ fontSize: 18 }} />} sx={{ p: "3px", width: 24, height: 24 }}
                    slotProps={{ input: { "aria-label": i.title } }}
                    onChange={(e) => { if (!sample && i.kind === "task") toggle.mutate({ id: i.id, is_completed: e.target.checked }, { onSuccess: () => notify(e.target.checked ? "Marked completed" : "Marked not completed"), onError: () => notify("Could not update task") }); if (sample) notify(e.target.checked ? "Marked completed" : "Marked not completed"); }} />
                  <Typography sx={{ fontSize: 14, fontWeight: 550, color: "var(--tw-text2)", flex: 1, minWidth: 0, textDecoration: i.done ? "line-through" : "none" }} noWrap>
                    {i.kind === "task" ? (fullNames && sample ? (({ Business: "Business Research - CR-5", Cost: "Cost Accounting - CR-5", "Strategic CR-5": "Strategic Management - CR-5" } as Record<string, string>)[i.title] ?? i.title) : i.title) : `${i.title}${i.room ? ` - ${i.room}` : ""}`}</Typography>
                  <TwinIconButton className="row-more" aria-label={`More actions for ${i.title}`}
                    sx={{ width: 28, height: 28, opacity: 0 }} onClick={(e) => setItemMenu({ el: e.currentTarget, item: i })}>
                    <MoreHoriz sx={{ fontSize: 18 }} /></TwinIconButton>
                </Box>
              ))}</Box>
            ))}
            {!collapsed[format(d, "yyyy-MM-dd")] && newRow(d)}
          </Box>
        ))}
      </Box>
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => { setShowCompleted(!showCompleted); localStorage.setItem("cd-twin-show-completed", showCompleted ? "off" : "on"); }}><Box sx={{ flex: 1 }}>Show completed</Box>
          {showCompleted && <Check sx={{ fontSize: 16, color: "#2563EB" }} />}</TwinMenuItem>
        <TwinMenuItem onClick={() => { localStorage.setItem("cd-twin-upcoming-layout", "list"); setParams((p) => { p.set("view", "list"); return p; }); setMenu(null); }}>List layout</TwinMenuItem>
        <TwinMenuItem onClick={() => { localStorage.setItem("cd-twin-upcoming-layout", "board"); setParams((p) => { p.set("view", "board"); return p; }); setMenu(null); }}>Board layout</TwinMenuItem>
      </TwinMenu>
      <TwinMenu anchorEl={itemMenu?.el} open={Boolean(itemMenu)} onClose={() => setItemMenu(null)}>
        <TwinMenuItem onClick={() => { const it = itemMenu?.item; setItemMenu(null); if (it?.id) onEdit(it); }}>Open</TwinMenuItem>
        {itemMenu?.item.kind === "task" && itemMenu.item.id && <>
        <TwinMenuItem onClick={() => { const it = itemMenu.item; setItemMenu(null);
          if (!sample) toggle.mutate({ id: it.id, is_completed: true }, { onSuccess: () => notify("Marked completed"), onError: () => notify("Could not update task") });
          else notify("Marked completed"); }}>Mark as completed</TwinMenuItem>
        <TwinMenuItem sx={{ color: "error.main" }} onClick={() => { const it = itemMenu.item; setItemMenu(null);
          setDeleteItem(it); }}>Delete</TwinMenuItem></>}
      </TwinMenu>
      {deleteItem && (
        <Box role="alertdialog" aria-label="Delete confirm" sx={{ position: "fixed", inset: 0, zIndex: 1400,
          backgroundColor: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", p: "16px" }}>
          <Box sx={{ backgroundColor: "var(--tw-paper)", borderRadius: "16px", width: 400, maxWidth: "100%", p: "22px" }}>
            <Typography sx={{ fontSize: 17, fontWeight: 700, color: "var(--tw-text)" }}>Delete this task?</Typography>
            <Typography sx={{ fontSize: 14, color: "var(--tw-muted)", mt: "6px" }}>{deleteItem.title}</Typography>
            <Box sx={{ display: "flex", gap: "10px", mt: "18px" }}>
              <TwinButton variant="text" onClick={() => setDeleteItem(null)}
                sx={{ flex: 1, height: 44, borderRadius: "999px", backgroundColor: "var(--tw-fill2)", color: "var(--tw-text)", fontWeight: 650 }}>Cancel</TwinButton>
              <TwinButton variant="text" onClick={() => { const it = deleteItem; setDeleteItem(null);
                  if (!sample) del.mutate(it.id, { onSuccess: () => notify("Deleted"), onError: () => notify("Could not delete task") }); else notify("Deleted"); }}
                sx={{ flex: 1, height: 44, borderRadius: "999px", backgroundColor: "#D92D20", color: "#FFFFFF", fontWeight: 650 }}>Delete</TwinButton>
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  );
}

function NavPill({ label, onPrev, onNext, onToday, phone }: { label: string;
  onPrev: () => void; onNext: () => void; onToday: () => void; phone: boolean }) {
  const btn = { width: phone ? 36 : 25, height: phone ? 40 : 27, color: phone ? "var(--tw-text4)" : "var(--tw-text3)", flexShrink: 0 } as const;
  return (
    <Box sx={{ display: "flex", alignItems: "center", backgroundColor: "background.paper", border: "1px solid var(--tw-border)",
      borderRadius: "999px", boxShadow: "0 1px 3px rgba(0,0,0,0.05)", px: "2px", flexShrink: 0 }}>
      <TwinIconButton aria-label="Previous" onClick={onPrev} sx={btn}><ChevronLeft sx={{ fontSize: phone ? 21 : 17 }} /></TwinIconButton>
      <TwinButton size="small" variant="text" onClick={onToday}
        sx={{ color: phone ? "var(--tw-text)" : "var(--tw-text2)", fontWeight: 600, fontSize: phone ? 16 : 12.5, px: phone ? "10px" : "8px", minWidth: 0, whiteSpace: "nowrap" }}>{label}</TwinButton>
      <TwinIconButton aria-label="Next" onClick={onNext} sx={btn}><ChevronRight sx={{ fontSize: phone ? 21 : 17 }} /></TwinIconButton>
    </Box>
  );
}
function DotsButton({ onClick, phone }: { onClick: (e: React.MouseEvent<HTMLElement>) => void; phone: boolean }) {
  return <TwinIconButton aria-label="More options" onClick={onClick}
    sx={{ width: phone ? 40 : 29, height: phone ? 40 : 29, flexShrink: 0, borderRadius: "50%", border: "1px solid var(--tw-border)",
      backgroundColor: "background.paper", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
    <MoreHoriz sx={{ fontSize: 16, color: "var(--tw-text2)" }} /></TwinIconButton>;
}

function MonthGrid({ phone, items, anchor, cursor, notify, chips, onNew }: { phone: boolean; items: Item[];
  anchor: Date; cursor: Date; notify: (m: string) => void; chips: boolean; onNew: (d: Date) => void }) {
  const weekStartsOn = ({ sunday: 0, monday: 1, saturday: 6 } as const)[(localStorage.getItem("cd-twin-start-week") ?? "sunday") as "sunday"] ?? 0;
  const gridStart = startOfWeek(startOfMonth(cursor), { weekStartsOn });
  const offsetDays = (startOfMonth(cursor).getDay() - weekStartsOn + 7) % 7;
  const offset = offsetDays;
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const rows = Math.ceil((offset + daysInMonth) / 7);
  return (
    <Box sx={{ mx: phone ? "-15px" : 0, mt: phone ? "6px" : "14px", display: "flex", flexDirection: "column",
      height: phone ? "calc(100dvh - 252px)" : "calc(100dvh - 122px)", minHeight: phone ? 480 : 420 }}>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", borderBottom: phone ? "1px solid var(--tw-border)" : "1px solid #E2E2E2" }}>
        {Array.from({ length: 7 }, (_, i) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][(weekStartsOn + i) % 7]).map((d) =>
          <Typography key={d} sx={{ fontSize: phone ? 14.5 : 13, color: phone ? "var(--tw-text4)" : "var(--tw-text5)", fontWeight: 600,
            textAlign: phone ? "center" : "right", pr: phone ? 0 : "14px", py: phone ? "5px" : "4px" }}>{d}</Typography>)}
      </Box>
      <Box sx={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(7,1fr)",
        gridTemplateRows: `repeat(${rows},1fr)` }}>
        {Array.from({ length: rows * 7 }, (_, i) => addDays(gridStart, i)).map((d) => {
          const dayItems = onDay(items, d);
          const isToday = format(d, "yyyy-MM-dd") === format(anchor, "yyyy-MM-dd");
          const inMonth = d.getMonth() === cursor.getMonth();
          const first = d.getDate() === 1;
          return (
            <Box key={d.toISOString()} component="button" aria-label={format(d, "EEEE, MMMM d")}
              onClick={() => onNew(d)}
              sx={{ border: 0, borderBottom: phone ? "1px solid var(--tw-border)" : "1px solid #E6E6E6", borderLeft: phone ? "1px solid var(--tw-border)" : "1px solid #E6E6E6",
                background: "transparent", cursor: "pointer", font: "inherit", minWidth: 0,
                display: "flex", flexDirection: "column", alignItems: phone ? "center" : "flex-end",
                p: phone ? "7px 2px" : "6px 8px", textAlign: phone ? "center" : "right", color: "inherit" }}>
              {phone ? (
                first && dayItems.length > 0 ? (
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <Typography sx={{ fontSize: 16.5, fontWeight: 550, lineHeight: 1.08, color: inMonth ? "var(--tw-text2)" : "var(--tw-faint)" }}>{format(d, "MMM")}</Typography>
                  <Typography sx={{ fontSize: 16.5, fontWeight: 550, lineHeight: 1.08, color: inMonth ? "var(--tw-text2)" : "var(--tw-faint)" }}>{format(d, "d")}</Typography>
                  <Box sx={{ display: "flex", gap: "3px", mt: "-13px", ml: "30px" }}>{dayItems.slice(0, 3).map((i) =>
                    <Box key={i.id} sx={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: DOT[i.color % 6], opacity: 0.7 }} />)}</Box>
                </Box>
                ) : (
                <Typography sx={{ fontSize: isToday ? 15.5 : 16.5, fontWeight: 550, lineHeight: isToday ? "25px" : 1.08, display: "inline-block",
                  width: isToday ? 36 : undefined, height: isToday ? 25 : undefined, textAlign: "center", whiteSpace: first ? "pre-line" : "nowrap",
                  borderRadius: "999px", backgroundColor: isToday ? "#1E88E5" : "transparent",
                  color: isToday ? "#fff" : inMonth ? "var(--tw-text2)" : "var(--tw-faint)" }}>{first ? `${format(d, "MMM")}\n${format(d, "d")}` : format(d, "d")}</Typography>
                )
              ) : (
                <Typography sx={{ fontSize: isToday ? 14 : 13.5, fontWeight: 550, display: "inline-block", pr: isToday ? 0 : "6px",
                  width: isToday ? 36 : undefined, height: isToday ? 24 : undefined, lineHeight: isToday ? "24px" : undefined, textAlign: "center",
                  borderRadius: "999px", backgroundColor: isToday ? "#1E88E5" : "transparent",
                  color: isToday ? "#fff" : inMonth ? "var(--tw-text3)" : "var(--tw-faint)" }}>
                  {first ? format(d, "MMM d") : format(d, "d")}</Typography>
              )}
              {phone && first && dayItems.length > 0 ? null : phone || !chips ? (
                <Box sx={{ display: "flex", gap: "4px", justifyContent: "center", mt: phone ? "4px" : "6px" }}>
                  {dayItems.slice(0, 3).map((i) =>
                    <Box key={i.id} sx={{ width: 6, height: 6, borderRadius: "50%",
                      backgroundColor: DOT[i.color % 6], opacity: inMonth ? 0.7 : 0.45 }} />)}
                </Box>
              ) : (
                <Box sx={{ display: "grid", gap: 0, mt: "3px", textAlign: "left", alignSelf: "stretch",
                  mx: "-8px", borderRadius: 0, overflow: "hidden",
                  backgroundColor: dayItems.length ? "#E3F0FF" : "transparent", color: dayItems.length ? "#333333" : "inherit", py: dayItems.length ? "5px" : 0 }}>
                  {dayItems.slice(0, 3).map((i) => (
                    <Box key={i.id} sx={{ display: "flex", alignItems: "center", gap: "5px", px: "8px", py: "2.2px",
                      borderRadius: 0, backgroundColor: "transparent", minWidth: 0 }}>
                      {i.kind === "task" && <Box sx={{ width: 10, height: 10, borderRadius: "50%",
                        border: "1.4px solid #5B8DEF", boxSizing: "border-box", flexShrink: 0 }} />}
                      <Typography noWrap sx={{ fontSize: 12, fontWeight: 600, color: "var(--tw-text)" }}>{i.title}</Typography>
                    </Box>
                  ))}
                  {dayItems.length > 3 && <Typography sx={{ fontSize: 10.5, color: "text.secondary", px: "7px" }}>+{dayItems.length - 3}</Typography>}
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

function WeekGrid({ phone, items, anchor, cursor, notify, sample, allDay, onEdit }: { phone: boolean; items: Item[];
  anchor: Date; cursor: Date; notify: (m: string) => void; sample: boolean; allDay: boolean; onEdit: (i: Item) => void }) {
  const weekStartsOn = ({ sunday: 0, monday: 1, saturday: 6 } as const)[(localStorage.getItem("cd-twin-start-week") ?? "sunday") as "sunday"] ?? 0;
  const weekStart = startOfWeek(cursor, { weekStartsOn });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const hourH = phone ? 61 : 53;
  const hours = phone ? Array.from({ length: 12 }, (_, i) => 7 + i) : Array.from({ length: 14 }, (_, i) => 7 + i);
  const gutter = phone ? 62 : 58;
  const colW = phone ? 114 : undefined;
  const now = sample ? 17 * 60 + 44 : new Date().getHours() * 60 + new Date().getMinutes();
  const todayIdx = days.findIndex((d) => format(d, "yyyy-MM-dd") === format(anchor, "yyyy-MM-dd"));
  const gridCols = phone ? `${gutter}px repeat(7, ${colW}px)` : `${gutter}px repeat(7, 1fr)`;
  return (
    <Box sx={{ mx: phone ? "-15px" : 0, mt: phone ? "8px" : "10px", overflowX: phone ? "auto" : "visible" }}>
      <Box sx={{ minWidth: phone ? gutter + 7 * (colW ?? 0) : undefined }}>
        <Box sx={{ display: "grid", gridTemplateColumns: gridCols }}>
          <Box />
          {days.map((d) => {
            const isToday = format(d, "yyyy-MM-dd") === format(anchor, "yyyy-MM-dd");
            return (
              <Box key={d.toISOString()} sx={{ textAlign: "center", py: phone ? "4px" : "2px", display: "flex", gap: "6px",
                alignItems: "center", justifyContent: phone ? "flex-start" : "center", pl: phone ? "12px" : 0 }}>
                <Typography sx={{ fontSize: phone ? 15 : 12, color: phone ? "var(--tw-text5)" : "var(--tw-text4)", fontWeight: 600 }}>{format(d, "EEE")}</Typography>
                <Typography sx={{ fontSize: phone ? 16.5 : 12.5, fontWeight: phone ? 700 : 700, color: isToday && !phone ? "#fff" : "var(--tw-text)", display: "inline-block",
                  minWidth: isToday && !phone ? 27 : undefined, px: isToday && !phone ? "6px" : 0,
                  py: isToday && !phone ? "1px" : 0, borderRadius: "999px",
                  backgroundColor: isToday && !phone ? "#1E88E5" : "transparent",
                   }}>{format(d, "d")}</Typography>
              </Box>
            );
          })}
        </Box>
        {allDay && !phone && (
          <Box sx={{ display: "grid", gridTemplateColumns: gridCols, borderTop: "1px solid #E2E2E2", backgroundColor: "var(--tw-paper)" }}>
            <Typography sx={{ fontSize: 10.5, color: "#999", textAlign: "left", pl: "6px", pt: "5px" }}>all-day</Typography>
            {days.map((d) => { const tasks = onDay(items, d).filter((i) => i.kind === "task"); return (
              <Box key={d.toISOString()} sx={{ borderLeft: "1px solid #EFEFEF", p: 0, alignContent: "start" }}>
                <Box sx={{ display: "grid", gap: 0 }} >
                {tasks.map((i) => (
                  <Box key={i.id} component="button" onClick={() => onEdit(i)}
                    sx={{ display: "flex", alignItems: "center", gap: "7px", border: 0, cursor: "pointer", font: "inherit",
                      textAlign: "left", px: "9px", py: "3px", borderRadius: 0, backgroundColor: "#DCEBFA", minWidth: 0, color: "#333333" }}>
                    <Box sx={{ width: 10, height: 10, borderRadius: "50%", border: "1.4px solid #5B8DEF",
                      boxSizing: "border-box", flexShrink: 0 }} />
                    <Typography noWrap sx={{ fontSize: 11.5, fontWeight: 600, color: "var(--tw-text)" }}>{i.title}</Typography>
                  </Box>
                ))}
                </Box>
              </Box>
            ); })}
          </Box>
        )}
        <Box sx={{ position: "relative", display: "grid", gridTemplateColumns: gridCols, borderTop: "1px solid var(--tw-border)",
          backgroundImage: !phone && allDay ? `linear-gradient(to bottom, #F0F0F0 0, #F0F0F0 10px, transparent 10px, transparent ${hourH * 11}px, #EDEDED ${hourH * 11}px, #EDEDED 100%)` : undefined }}>
          <Box>{hours.map((h) =>
            <Typography key={h} sx={{ height: hourH, fontSize: phone ? 12.5 : 11, color: phone ? "var(--tw-muted)" : "var(--tw-muted)", fontWeight: phone ? 550 : 600,
              textAlign: phone ? "left" : "right", pl: phone ? "12px" : 0, pr: phone ? 0 : "9px", pt: "3px", whiteSpace: "nowrap" }}>
              {fmtTime(h * 60).replace(":00", "")}</Typography>)}</Box>
          {days.map((d) => (
            <Box key={d.toISOString()} sx={{ position: "relative", height: hourH * hours.length,
              borderLeft: "1px solid var(--tw-border)",
              backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${hourH - 1}px, var(--tw-border) ${hourH - 1}px, var(--tw-border) ${hourH}px)` }}>
              {onDay(items, d).filter((i) => i.kind === "class" && i.start >= 420 && i.start < 420 + hours.length * 60).map((i) => (
                <Box key={i.id} component="button" onClick={() => onEdit(i)}
                  sx={{ position: "absolute", left: 2, right: phone ? 10 : 2, top: (i.start - 420) / 60 * hourH + 1,
                    height: Math.max(30, (i.end - i.start) / 60 * hourH - 2), border: 0,
                    borderLeft: `${phone ? 3.5 : 3}px solid ${WEEK_BORDER[i.color % 6]}`, cursor: "pointer", font: "inherit",
                    textAlign: "left", borderRadius: "6px", p: phone ? "4px 3px" : "4px 6px", backgroundColor: WEEK_BG[i.color % 6], overflow: "hidden" }}>
                  <Typography sx={{ fontSize: phone ? 13.2 : 12, fontWeight: phone ? 750 : 650, letterSpacing: "-0.02em", lineHeight: phone ? 1.15 : 1.18, color: WEEK_ACCENT[i.color % 6],
                    display: "-webkit-box", WebkitLineClamp: i.end - i.start >= 50 ? 2 : 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{i.title}</Typography>
                  {i.end - i.start >= 50 && (
                    <Typography sx={{ fontSize: phone ? 11.5 : 11, color: WEEK_ACCENT[i.color % 6], display: "flex", alignItems: "center", gap: "3px", mt: "1px" }}>
                      <AccessTimeOutlined sx={{ fontSize: 13 }} />{fmtTime(i.start).replace(/ (AM|PM)$/, "")}</Typography>
                  )}
                </Box>
              ))}
            </Box>
          ))}
          {!phone && todayIdx >= 0 && now >= 420 && now < 420 + hours.length * 60 && (
            <Box sx={{ position: "absolute", top: (now - 420) / 60 * hourH, height: 2,
              left: `calc(${gutter}px + (100% - ${gutter}px) / 7 * ${todayIdx})`,
              width: `calc((100% - ${gutter}px) / 7 - 2px)`, backgroundColor: "#E53935", pointerEvents: "none", zIndex: 2 }}>
              <Box sx={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: "#E53935",
                position: "absolute", left: -4, top: -3 }} />
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
}

function Calendar({ phone, items, anchor, notify, onNew, onEdit, openNewMenu, sample }: Ctx) {
  const [params, setParams] = useSearchParams();
  const view = ["agenda", "month", "week"].includes(params.get("view") ?? "") ? params.get("view")! : "agenda";
  const [cursor, setCursor] = useState(anchor);
  const [showClasses, setShowClasses] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [showPrev, setShowPrev] = useState(false);
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const setView = (v: string) => setParams((p) => { p.set("view", v); return p; });
  const move = (n: number) => setCursor(view === "month" ? addMonths(cursor, n) : addDays(cursor, n * 7));
  const visible = items.filter((i) => (i.kind === "class" ? showClasses : showTasks) &&
    (localStorage.getItem("cd-twin-show-completed") === "on" || !i.done));
  const controls = (
    <Box sx={{ display: "flex", alignItems: "center", gap: phone ? "6px" : "8px", flexWrap: "nowrap" }}>
      <Box sx={{ display: "flex", gap: "0px", backgroundColor: "var(--tw-fill2)", borderRadius: "999px", p: "3px", flexShrink: 0 }}>
        <ShowChip phone={phone} label="Classes" on={showClasses} onClick={() => setShowClasses(!showClasses)} />
        <ShowChip phone={phone} label="Tasks" on={showTasks} onClick={() => setShowTasks(!showTasks)} />
      </Box>
      <Seg phone={phone} value={view} options={[["agenda", "Agenda"], ["month", "Month"], ["week", "Week"]]} onChange={setView} />
      {view !== "agenda" && <NavPill phone={phone} label="Today" onPrev={() => move(-1)}
        onNext={() => move(1)} onToday={() => setCursor(anchor)} />}
      {!phone && view === "week" && <DotsButton phone={phone} onClick={(e) => setMenu(e.currentTarget)} />}
    </Box>
  );
  const title = view === "agenda" ? "Calendar" : format(cursor, "MMMM yyyy");
  const agendaDays = Array.from({ length: showPrev ? 17 : 10 }, (_, i) => addDays(cursor, i - (showPrev ? 7 : 0)));
  const tile = (d: Date, stretch: boolean) => {
    const isToday = format(d, "yyyy-MM-dd") === format(anchor, "yyyy-MM-dd");
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    return (
      <Box sx={{ width: stretch ? (phone ? 84 : 116) : (phone ? 88 : 96), flexShrink: 0, alignSelf: stretch ? "stretch" : "flex-start",
        minHeight: phone ? (stretch ? 96 : 90) : 76, borderRadius: "12px", p: phone ? "11px 8px" : "10px 12px",
        backgroundColor: isToday ? "#EFF7FE" : weekend ? "#F2F2F2" : "#F5F5F5" }}>
        <Typography sx={{ fontSize: phone ? 16.5 : 15, fontWeight: phone ? 600 : 650, lineHeight: 1.25, whiteSpace: "nowrap",
          color: weekend && !isToday ? (phone ? "var(--tw-text3)" : "var(--tw-text4)") : phone ? "var(--tw-text)" : "var(--tw-text)" }}>{format(d, "MMM d")}</Typography>
        {isToday && <Typography sx={{ fontSize: phone ? 15 : 14, fontWeight: 600, color: "#1E88E5", lineHeight: 1.25 }}>Today</Typography>}
        <Typography sx={{ fontSize: phone ? 13 : 13.5, fontWeight: 500, color: weekend && !isToday ? (phone ? "var(--tw-faint)" : "var(--tw-muted)") : phone ? "var(--tw-faint)" : "var(--tw-text5)", lineHeight: 1.3 }}>{format(d, "EEEE")}</Typography>
      </Box>
    );
  };
  return (
    <Box>
      <Header phone={phone} title={title} onNew={(e) => openNewMenu(e.currentTarget)} right={phone ? undefined : controls} />
      {phone && <Box sx={{ mt: "6px" }}>{controls}</Box>}
      {view === "agenda" && (
        <Box sx={{ maxWidth: phone ? "none" : 740, ml: phone ? 0 : "408px", mr: phone ? 0 : "auto", px: phone ? 0 : "12px", pb: "48px", mt: phone ? "14px" : "60px" }}>
          <TwinButton size="small" variant="text" startIcon={<History sx={{ fontSize: phone ? 18 : 15 }} />}
            onClick={() => setShowPrev(!showPrev)}
            sx={{ backgroundColor: "#EDEDED", color: "var(--tw-text4)", borderRadius: "10px", fontWeight: 600,
              fontSize: phone ? 15.5 : 13.5, px: phone ? "16px" : "14px", height: phone ? 40 : 33, mb: phone ? "20px" : "14px" }}>
            {showPrev ? "Hide Previous Days" : "Show Previous Days"}</TwinButton>
          <Box sx={{ display: "grid", gap: phone ? "28px" : "24px" }}>
            {agendaDays.map((d) => {
              const dayItems = onDay(visible, d);
              if (dayItems.length === 0) return <Box key={d.toISOString()}>{tile(d, false)}</Box>;
              return (
                <Box key={d.toISOString()} sx={{ display: "flex", gap: phone ? "8px" : "14px", minWidth: 0,
                  mx: phone ? "7px" : 0,
                  backgroundColor: "background.paper", borderRadius: phone ? "22px" : "18px", p: phone ? "12px" : "15px",
                  boxShadow: phone ? "0 4px 16px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.02)" : "0 3px 14px rgba(0,0,0,0.10), 0 0 0 1px rgba(0,0,0,0.03)", minHeight: phone ? undefined : 240 }}>
                  {tile(d, true)}
                  <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: phone ? "10px" : "4px" }}>
                    {dayItems.map((i) => i.kind === "class" ? (
                      <Box key={i.id} component="button" onClick={() => onEdit(i)}
                        sx={{ border: "4px solid #FFFFFF", cursor: "pointer", font: "inherit", textAlign: "left",
                          borderRadius: "16px", p: "11px 11px", backgroundColor: phone ? PASTEL_PALE[i.color % 6] : i.bg ?? "#E3F0FF", color: "inherit", minWidth: 0,
                          boxShadow: phone ? "0 2px 6px rgba(0,0,0,0.07), 0 0 0 1px rgba(0,0,0,0.06)" : "0 2px 7px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.03)" }}>
                        <Typography sx={{ fontSize: phone ? 13.5 : 14, fontWeight: 700, color: phone ? PASTEL_PALE_ACCENT[i.color % 6] : i.accent }}>{i.time}</Typography>
                        <Typography noWrap sx={{ fontSize: phone ? 15 : 16.5, fontWeight: 600, color: phone ? "var(--tw-text4)" : "var(--tw-text2)", letterSpacing: "-0.01em", maxWidth: phone ? "calc(100% - 2px)" : undefined }}>{i.title}</Typography>
                        {i.room && <Typography sx={{ fontSize: 13, fontWeight: 500, color: "var(--tw-muted)" }}>{i.room}</Typography>}
                      </Box>
                    ) : (
                      <Box key={i.id} component="button" onClick={() => onEdit(i)} sx={{ display: "flex", alignItems: "center", gap: "9px", height: 26, border: 0, background: "none", cursor: "pointer", font: "inherit", textAlign: "left", color: "inherit", p: 0 }}>
                        <Box sx={{ width: 14, height: 14, border: "1.5px solid #BBBBBB", borderRadius: "4px",
                          boxSizing: "border-box", flexShrink: 0 }} />
                        <Typography noWrap sx={{ fontSize: phone ? 13.5 : 14.5, fontWeight: 550, color: "var(--tw-text2)" }}>{i.title}</Typography>
                      </Box>
                    ))}
                    <Box sx={{ flex: phone ? undefined : 1 }} />
                    <TwinButton size="small" variant="text" onClick={() => onNew(d)}
                      startIcon={<IcCheckSq size={phone ? 17 : 16} />}
                      sx={{ alignSelf: "flex-start", backgroundColor: "#E9EEF3", color: "#1E88E5", borderRadius: "9px",
                        fontWeight: 600, fontSize: phone ? 15.5 : 13.5, px: phone ? "14px" : "12px",
                        height: phone ? 38 : 34, mt: phone ? "2px" : 0 }}>New Task</TwinButton>
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      )}
      {view === "month" && <MonthGrid phone={phone} items={visible} anchor={anchor} cursor={cursor} notify={notify} chips onNew={onNew} />}
      {view === "week" && <WeekGrid phone={phone} items={visible} anchor={anchor} cursor={cursor} notify={notify} sample={sample} allDay onEdit={onEdit} />}
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => { setShowClasses(!showClasses); setMenu(null); }}>Show classes</TwinMenuItem>
        <TwinMenuItem onClick={() => { setShowTasks(!showTasks); setMenu(null); }}>Show tasks</TwinMenuItem>
      </TwinMenu>
    </Box>
  );
}

function Timetable({ phone, items, anchor, notify, onNew, onNewKind, onEdit, openNewMenu, go, sample }: Ctx) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "month" ? "month" : "week";
  const [cursor, setCursor] = useState(anchor);
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const [dots, setDots] = useState<null | HTMLElement>(null);
  const classes = items.filter((i) => i.kind === "class");
  const empty = classes.length === 0;
  const move = (n: number) => setCursor(view === "month" ? addMonths(cursor, n) : addDays(cursor, n * 7));
  const controls = (
    <Box sx={{ display: "flex", alignItems: "center", gap: phone ? "13px" : "8px", flexWrap: "nowrap" }}>
      <TwinButton size="small" variant="text" aria-label="Timetable" onClick={(e) => setMenu(e.currentTarget)}
        startIcon={<IcTable size={phone ? 19 : 15} />}
        endIcon={<UnfoldMore sx={{ fontSize: phone ? 16 : 13, color: "var(--tw-muted)" }} />}
        sx={{ backgroundColor: "background.paper", border: "1px solid var(--tw-border)", borderRadius: "999px", flexShrink: 0,
          boxShadow: "0 1px 3px rgba(0,0,0,0.05)", color: "var(--tw-text2)", fontWeight: 600,
          fontSize: phone ? 16 : 12.5, px: phone ? "12px" : "12px", height: phone ? 42 : 27, whiteSpace: "nowrap",
          "& .MuiButton-startIcon": { color: "var(--tw-text2)", mr: "7px" } }}>
        Timetable</TwinButton>
      <Seg phone={phone} value={view} options={[["week", "Week"], ["month", "Month"]]}
        onChange={(v) => setParams((p) => { p.set("view", v); return p; })} />
      <NavPill phone={phone} label={view === "month" ? "This Month" : "This Week"}
        onPrev={() => move(-1)} onNext={() => move(1)} onToday={() => setCursor(anchor)} />
      {!phone && view === "week" && <DotsButton phone={phone} onClick={(e) => setDots(e.currentTarget)} />}
    </Box>
  );
  return (
    <Box>
      <Header phone={phone} title={format(cursor, "MMMM yyyy")} onNew={(e) => openNewMenu(e.currentTarget)} right={phone ? undefined : controls} />
      {phone && <Box sx={{ mt: "6px", mr: "-9px", overflow: "hidden" }}>{controls}</Box>}
      {empty ? (
        <Box sx={{ height: "calc(100dvh - 190px)", minHeight: 380, display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "flex-start", textAlign: "center", px: "24px", pt: phone ? "19vh" : "30vh", pb: "30px" }}>
          <Box sx={{ color: "#7FB3DE" }}><IcGridCells size={phone ? 44 : 34} stroke={phone ? "1.3" : "1.4"} /></Box>
          <Typography sx={{ fontSize: phone ? 19 : 17, fontWeight: 600, color: "var(--tw-text3)", mt: "12px" }}>Set Up Your Timetable</Typography>
          <Typography sx={{ fontSize: phone ? 12.5 : 13, color: phone ? "var(--tw-muted)" : "var(--tw-text4)", mt: "7px", maxWidth: phone ? 300 : 360, lineHeight: 1.5 }}>
            Choose how your weeks repeat and whether classes follow times or periods, then add your classes to it.</Typography>
          <Box sx={{ display: "flex", gap: phone ? "10px" : "8px", mt: "18px" }}>
            <TwinButton size="small" variant="text" onClick={() => go("/settings?page=timetable")}
              sx={{ backgroundColor: "var(--tw-fill2)", border: "none", color: phone ? "var(--tw-text2)" : "var(--tw-text2)", borderRadius: "999px", fontWeight: 600,
                fontSize: 12.5, px: "16px", height: phone ? 31 : 32 }}>Manage Timetables</TwinButton>
            <TwinButton size="small" variant="text" onClick={() => onNewKind("class", cursor)}
              sx={{ backgroundColor: "#1E88E5", color: "#fff", borderRadius: "999px", fontWeight: 600,
                fontSize: 12.5, px: "16px", height: phone ? 31 : 32, "&:hover": { backgroundColor: "#1E88E5" } }}>New Class</TwinButton>
          </Box>
        </Box>
      ) : view === "week" ? (
        <WeekGrid phone={phone} items={classes} anchor={anchor} cursor={cursor} notify={notify} sample={sample} allDay={false} onEdit={onEdit} />
      ) : (
        <MonthGrid phone={phone} items={classes} anchor={anchor} cursor={cursor} notify={notify} chips={false} onNew={onNew} />
      )}
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => setMenu(null)}>Timetable</TwinMenuItem>
        <TwinMenuItem onClick={() => { setMenu(null); go("/settings?page=timetable"); }}>Manage Timetables</TwinMenuItem>
      </TwinMenu>
      <TwinMenu anchorEl={dots} open={Boolean(dots)} onClose={() => setDots(null)}>
        <TwinMenuItem onClick={() => { setDots(null); go("/settings?page=timetable"); }}>Manage Timetables</TwinMenuItem>
        <TwinMenuItem onClick={() => { setDots(null); onNewKind("class", cursor); }}>New Class</TwinMenuItem>
      </TwinMenu>
    </Box>
  );
}

function Browse({ phone, subjects, notify, go, sample, onNew, onNewKind }: Ctx & { go: (path: string) => void }) {
  const { user } = useAuth(); const browseTerms = useTerms();
  const main: [string, React.ReactNode, string][] = [
    ["Upcoming", <IcHome key="i" size={21} />, "/upcoming"], ["Calendar", <IcCal key="i" size={20} />, "/calendar"],
    ["Timetable", <IcGridCells key="i" size={20} />, "/timetable"],
  ];
  const more: [string, React.ReactNode, string][] = [
    ["Grades", <IcTrophy key="i" size={20} />, "/grades"], ["Subjects", <IcCap key="i" size={21} />, "/subjects"],
    ["Attendance", <IcAttend key="i" size={20} />, "/attendance"],
    ["Holidays", <IcPalm key="i" size={20} />, "/holidays"], ["Teachers", <IcPeople key="i" size={20} />, "/teachers"],
    ["Attachments", <IcClipV key="i" size={20} />, "/attachments"],
  ];
  const row = (label: string, icon: React.ReactNode, path: string) => (
    <Box key={label} component="button" onClick={() => go(path)}
      sx={{ display: "flex", alignItems: "center", gap: "14px", width: "100%", height: phone ? 38 : 40, px: "2px",
        border: 0, borderRadius: "8px", background: "none", cursor: "pointer", font: "inherit", textAlign: "left",
        color: phone ? "var(--tw-text2)" : "var(--tw-text3)", "&:hover": { backgroundColor: "action.hover" } }}>
      <Box sx={{ display: "flex", color: "var(--tw-text5)", width: 22, justifyContent: "center", "& svg": { strokeWidth: 1.5 } }}>{icon}</Box>
      <Typography sx={{ fontSize: phone ? 16.5 : 14.5, fontWeight: phone ? 550 : 600, color: phone ? "var(--tw-text2)" : "var(--tw-text3)" }}>{label}</Typography>
    </Box>
  );
  const divider = <Box sx={{ borderTop: "1px solid var(--tw-border)", my: phone ? "4px" : "4px" }} />;
  const heading = (label: string) => (
    <Typography sx={{ fontSize: phone ? 16 : 14, fontWeight: 650, color: phone ? "var(--tw-text)" : "var(--tw-text)", pt: phone ? "5px" : "8px", pb: "2px" }}>{label}</Typography>
  );
  return (
    <Box sx={{ maxWidth: phone ? "none" : 560, mx: "auto", pb: "30px", pt: phone ? "0px" : "20px" }}>
      <Box component="button" onClick={() => go("/settings?page=planners")}
        sx={{ display: "flex", alignItems: "center", gap: "10px", border: 0, background: "none", cursor: "pointer",
          font: "inherit", color: "inherit", p: "4px 0" }}>
        <School sx={{ color: "#15803d", fontSize: 29 }} />
        <Typography sx={{ fontSize: 18, fontWeight: 650, color: "var(--tw-text)" }}>Planner</Typography>
        <UnfoldMore sx={{ fontSize: 16, color: "#999" }} />
      </Box>
      <Box component="button" onClick={() => onNew()}
        sx={{ display: "flex", alignItems: "center", gap: "14px", width: "100%", height: phone ? 38 : 39, px: "2px", mt: "2px",
          border: 0, borderRadius: "8px", background: "none", cursor: "pointer", font: "inherit", textAlign: "left",
          color: "var(--tw-text2)", "&:hover": { backgroundColor: "action.hover" } }}>
        <Box sx={{ display: "flex", color: "var(--tw-text5)", width: 22, justifyContent: "center", "& svg": { strokeWidth: 1.5 } }}>
          <IcEdit size={20} /></Box>
        <Typography sx={{ fontSize: phone ? 16.5 : 14.5, fontWeight: phone ? 550 : 600, color: phone ? "var(--tw-text2)" : "var(--tw-text3)" }}>New Task</Typography>
      </Box>
      {divider}
      {main.map(([l, i, p]) => row(l, i, p))}
      {divider}
      {more.map(([l, i, p]) => row(l, i, p))}
      {heading("Subjects")}
      {subjects.length === 0 && <Typography sx={{ fontSize: 13, color: "text.secondary", py: "6px" }}>No subjects yet</Typography>}
      {subjects.map((s, i) => (
        <Box key={s.id} component="button" onClick={() => go("/subjects")}
          sx={{ display: "flex", alignItems: "center", gap: "14px", width: "100%", height: phone ? 35 : 38, px: "2px",
            border: 0, borderRadius: "8px", background: "none", cursor: "pointer", font: "inherit", textAlign: "left",
            color: "var(--tw-text2)", "&:hover": { backgroundColor: "action.hover" } }}>
          <Box sx={{ width: 22, display: "flex", justifyContent: "center" }}>
            <Box sx={{ width: phone ? 12 : 10, height: phone ? 12 : 10, borderRadius: "50%", backgroundColor: s.color ?? DOT[i % 6] }} /></Box>
          <Typography noWrap sx={{ fontSize: phone ? 16.5 : 14.5, fontWeight: phone ? 550 : 600, color: phone ? "var(--tw-text2)" : "var(--tw-text3)" }}>{s.name}</Typography>
        </Box>
      ))}
      {heading("Terms")}
      {(sample ? ["6 Semester"] : (browseTerms.data ?? []).map((x) => x.name)).map((name) =>
        row(name, <IcCal size={20} />, "/settings?page=terms"))}
      {!sample && (browseTerms.data ?? []).length === 0 &&
        row("Add a term", <IcCal size={20} />, "/settings?page=terms")}
      {heading("Shared Timetables")}
      {row("Manage sharing", <IcPeople size={20} />, "/settings?page=timetable")}
      {divider}
      <Box sx={{ mt: phone ? "2px" : "2px", pt: phone ? "2px" : "6px", display: "flex", alignItems: "center", "& svg": { strokeWidth: 1.5 } }}>
        <TwinIconButton aria-label="Settings" onClick={() => go("/settings")} sx={{ width: 34, height: 32, color: "var(--tw-muted)" }}>
          <IcGear size={19} /></TwinIconButton>
        <TwinIconButton aria-label="Help" onClick={() => go("/whats-new")} sx={{ width: 34, height: 32, color: "var(--tw-text5)" }}>
          <IcHelp size={20} /></TwinIconButton>
        <Box sx={{ flex: 1 }} />
        <Box component="button" onClick={() => go("/profile")}
          sx={{ display: "flex", alignItems: "center", gap: "8px", border: 0, background: "none", cursor: "pointer",
            font: "inherit", color: "#666" }}>
          <Box sx={{ width: phone ? 26 : 30, height: phone ? 26 : 30, borderRadius: "50%", backgroundColor: "#3E2723", color: "#fff",
            display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13 }}>
            {(sample ? "S" : (user?.email ?? "A")[0]).toUpperCase()}</Box>
          <Box sx={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: "#22C55E" }} />
          <Typography sx={{ fontSize: 14.5, fontWeight: 550, color: "var(--tw-text2)" }}>{sample ? "Synced" : "Account"}</Typography>
        </Box>
      </Box>
    </Box>
  );
}

export default function TwinApp({ section, sample = false }: { section: TwinSection; sample?: boolean }) {
  const [appearance, setAppearance] = useState(() =>
    new URLSearchParams(window.location.search).get("theme") ??
    localStorage.getItem("cd-twin-appearance") ?? "system");
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const mode: "light" | "dark" = appearance === "dark" || (appearance === "system" && systemDark && !sample) ? "dark" : "light";
  const theme = useMemo(() => createTwinTheme(mode, FONT), [mode]);
  const setMode = (m: "light" | "dark" | "system") => {
    setAppearance(m); localStorage.setItem("cd-twin-appearance", m);
  };
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [quickOpen, setQuickOpen] = useState(() =>
    new URLSearchParams(window.location.search).get("quickopen") === "1");
  const [onboarding, setOnboarding] = useState(() =>
    new URLSearchParams(window.location.search).get("onboarding") === "1" ||
    (!sample && !localStorage.getItem("cd-twin-onboarded")));
  const phone = useMediaQuery(theme.breakpoints.down("md"));
  const navigate = useNavigate(); const location = useLocation();
  const anchor = useMemo(() => sample ? ANCHOR : new Date(), [sample]);
  const { items, subjects, loading, error } = useTwinData(sample, anchor, phone, section);
  const [snack, setSnack] = useState("");
  const [form, setForm] = useState<TwinFormRequest | null>(() => {
    const fp = new URLSearchParams(window.location.search).get("form");
    return fp && ["task","class","subject","teacher","grade","attendance","holiday"].includes(fp)
      ? { kind: fp as TwinFormKind, date: anchor } : null;
  });
  const [newMenu, setNewMenu] = useState<null | HTMLElement>(null);
  const teachersQ = useTeachers(); const termsQ = useTerms();
  useEffect(() => {
    if (sample) return;
    const timers: number[] = [];
    if (!loading && localStorage.getItem("cd-twin-daily-summary") === "on" &&
        localStorage.getItem("cd-twin-summary-date") !== format(new Date(), "yyyy-MM-dd")) {
      localStorage.setItem("cd-twin-summary-date", format(new Date(), "yyyy-MM-dd"));
      const n = items.filter((i) => format(i.date, "yyyy-MM-dd") === format(new Date(), "yyyy-MM-dd")).length;
      setSnack(`Today: ${n} class${n === 1 ? "" : "es"} and tasks`);
    }
    if (localStorage.getItem("cd-twin-class-alerts") === "on" &&
        typeof Notification !== "undefined" && Notification.permission === "granted") {
      const lead = Number(localStorage.getItem("cd-twin-alert-timing") ?? 15);
      const now = new Date();
      for (const i of items.filter((x) => x.kind === "class" &&
          format(x.date, "yyyy-MM-dd") === format(now, "yyyy-MM-dd"))) {
        const at = new Date(now); at.setHours(Math.floor(i.start / 60), i.start % 60, 0, 0);
        const delay = at.getTime() - lead * 60000 - now.getTime();
        if (delay > 0 && delay < 12 * 3600000) {
          timers.push(window.setTimeout(() => {
            try { new Notification(i.title, { body: `${i.time}${i.room ? ` · ${i.room}` : ""}` }); } catch { /* noop */ }
          }, delay));
        }
      }
    }
    return () => timers.forEach(clearTimeout);
  }, [items, sample, loading]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setQuickOpen(true); }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, []);
  const notify = (m: string) => setSnack(m);
  const go = (path: string) => {
    if (sample) { const map: Record<string, string> = { "/upcoming": "upcoming", "/calendar": "calendar", "/timetable": "timetable", "/browse": "browse", "/grades": "grades", "/subjects": "subjects", "/attendance": "attendance", "/holidays": "holidays", "/teachers": "teachers", "/attachments": "attachments", "/settings": "settings" };
      const [base, qs] = path.split("?"); if (map[base]) { navigate(`/twin-preview?section=${map[base]}${qs ? `&${qs}` : ""}`); return; } }
    navigate(path);
  };
  const onNew = (d?: Date) => setForm({ kind: "task", date: d ?? anchor });
  const onNewKind = (kind: TwinFormKind, d?: Date) => setForm({ kind, date: d ?? anchor });
  const onEdit = (item: Item) => setForm({ kind: item.kind, date: item.date,
    record: item.raw ?? (sample ? { id: item.id, title: item.title, name: item.title,
      due_date: format(item.date, "yyyy-MM-dd"), day: item.date.getDay(),
      start_time: `${String(Math.floor(item.start / 60)).padStart(2, "0")}:${String(item.start % 60).padStart(2, "0")}`,
      end_time: `${String(Math.floor(item.end / 60)).padStart(2, "0")}:${String(item.end % 60).padStart(2, "0")}`,
      room: item.room ?? "" } : null) });
  const ctx: Ctx = { phone, items, anchor, notify, onNew, onNewKind, onEdit, openNewMenu: setNewMenu, go, sample, subjects };
  const effSection: TwinSection = !phone && section === "browse" ? "upcoming" : section;
  const c = twinTokens[mode];
  const navIdx = ["upcoming", "calendar", "timetable", "browse"].indexOf(section);
  const deskNav: [string, React.ReactNode, string, number?][] = [
    ["Upcoming", <IcHome key="i" size={18} />, "/upcoming", items.filter((i) => format(i.date, "yyyy-MM-dd") === format(anchor, "yyyy-MM-dd")).length],
    ["Calendar", <IcCal key="i" size={17} />, "/calendar"], ["Timetable", <IcGridCells key="i" size={17} />, "/timetable"],
    ["Grades", <IcTrophy key="i" size={17} />, "/grades"], ["Subjects", <IcCap key="i" size={18} />, "/subjects"],
    ["Attendance", <IcAttend key="i" size={17} />, "/attendance"], ["Holidays", <IcPalm key="i" size={17} />, "/holidays"],
    ["Teachers", <IcPeople key="i" size={17} />, "/teachers"], ["Attachments", <IcClipV key="i" size={17} />, "/attachments"],
  ];
  const [skeletonExpired, setSkeletonExpired] = useState(false);
  useEffect(() => { if (!loading) { setSkeletonExpired(false); return; }
    const t = setTimeout(() => setSkeletonExpired(true), 900);
    return () => clearTimeout(t); }, [loading]);
  const content = loading && !skeletonExpired ? (
    <Box sx={{ maxWidth: 745, mx: "auto", pt: "32px", display: "grid", gap: "14px" }} aria-busy="true" aria-label="Loading">
      <TwinSkeleton variant="rounded" height={36} width="40%" /><TwinSkeleton variant="rounded" height={90} />
      <TwinSkeleton variant="rounded" height={90} /><TwinSkeleton variant="rounded" height={90} width="70%" />
    </Box>
  ) : error ? (
    <Box sx={{ maxWidth: 520, mx: "auto", pt: "64px", textAlign: "left" }}>
      <Typography sx={{ fontSize: 18, fontWeight: 700 }}>Could not load your planner</Typography>
      <Typography sx={{ fontSize: 14, color: "text.secondary", mt: "8px" }}>Check your connection, then try again.</Typography>
      <TwinButton variant="contained" sx={{ mt: "16px" }} onClick={() => window.location.reload()}>Try again</TwinButton>
    </Box>
  ) : effSection === "upcoming" ? <Upcoming {...ctx} fullNames={section === "upcoming"} /> : effSection === "calendar" ? <Calendar {...ctx} />
    : effSection === "timetable" ? <Timetable {...ctx} /> : effSection === "browse" ? <Browse {...ctx} go={go} />
    : (() => { const sctx = { phone, sample, notify, openForm: setForm, go, mode, setMode, appearance };
        switch (effSection) {
          case "grades": return <GradesScreen {...sctx} />;
          case "subjects": return <SubjectsScreen {...sctx} />;
          case "attendance": return <AttendanceScreen {...sctx} />;
          case "holidays": return <HolidaysScreen {...sctx} />;
          case "teachers": return <TeachersScreen {...sctx} />;
          case "attachments": return <AttachmentsScreen {...sctx} />;
          default: return <SettingsScreen {...sctx}
            page={new URLSearchParams(location.search).get("page") ?? ""} />;
        } })();
  return (
    <ThemeProvider theme={theme}><CssBaseline />
      <Box style={{
        "--tw-text": mode === "dark" ? "#F5F5F5" : "#333333",
        "--tw-text2": mode === "dark" ? "#E8E8E8" : "#444444",
        "--tw-text3": mode === "dark" ? "#CFCFCF" : "#555555",
        "--tw-text4": mode === "dark" ? "#B8B8BC" : "#666666",
        "--tw-text5": mode === "dark" ? "#A8A8AD" : "#777777",
        "--tw-muted": mode === "dark" ? "#A8A8AD" : "#888888",
        "--tw-faint": mode === "dark" ? "#6E6E73" : "#BBBBBB",
        "--tw-paper": mode === "dark" ? "#2B2B2E" : "#FFFFFF",
        "--tw-fill": mode === "dark" ? "#2E2E31" : "#F3F3F3",
        "--tw-fill2": mode === "dark" ? "#303033" : "#EFEFEF",
        "--tw-selected": mode === "dark" ? "#3A3A3E" : "#E6E6E6",
        "--tw-border": mode === "dark" ? "#3A3A3E" : "#EDEDED",
        "--tw-primary": mode === "dark" ? "#F5F5F5" : "#111111",
        "--tw-on-primary": mode === "dark" ? "#111111" : "#FFFFFF",
        "--tw-accent": localStorage.getItem("cd-twin-accent") ?? "#1E88E5",
      } as React.CSSProperties}
        sx={{ minHeight: "100dvh", backgroundColor: c.shell, color: c.text, fontFamily: FONT }}>
        {phone ? (<>
          <Box sx={{ height: twinTokens.layout.phoneTopbar, display: "flex", alignItems: "center", gap: "8px", px: "16px", pr: "13px",
            position: "sticky", top: 0, zIndex: 40, backgroundColor: c.shell, borderBottom: `1px solid ${c.divider}`, boxShadow: "0 1px 0 rgba(0,0,0,0.04)" }}>
            <School sx={{ color: "#15803d", fontSize: 27 }} />
            <Typography sx={{ fontSize: 17.5, fontWeight: 650, color: "var(--tw-text)", flex: 1 }}>Campus Duty</Typography>
            <TwinIconButton aria-label="Search" onClick={() => setQuickOpen(true)} sx={{ color: "var(--tw-muted)" }}><IcSearch size={22} /></TwinIconButton>
            <TwinIconButton aria-label="Settings" onClick={() => go("/settings")} sx={{ color: "var(--tw-muted)" }}><IcGear size={20} /></TwinIconButton>
          </Box>
          <Box sx={{ position: "relative", zIndex: 0, mx: "5px", mb: "64px", px: "13px", pt: "10px", backgroundColor: c.panel, border: `1px solid ${c.divider}`,
            minHeight: "calc(100dvh - 116px)" }}>{content}</Box>
          <TwinBottomNavigation value={navIdx} showLabels
            onChange={(_, v) => go(["/upcoming", "/calendar", "/timetable", "/browse"][v])}
            sx={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 40, backgroundColor: c.shell, borderTop: `1px solid ${c.divider}`, "& .MuiBottomNavigationAction-root": { color: "var(--tw-text5)" }, "& .MuiBottomNavigationAction-root.Mui-selected": { color: "#1E88E5" }, "& .MuiBottomNavigationAction-label": { fontSize: 13.5, fontWeight: 600, color: "var(--tw-text4)" }, "& .MuiBottomNavigationAction-label.Mui-selected": { fontSize: 13.5, color: "#1E88E5" } }}>
            <TwinBottomAction label="Upcoming" icon={<IcHome size={28} />} />
            <TwinBottomAction label="Calendar" icon={<IcCal size={27} />} />
            <TwinBottomAction label="Timetable" icon={<IcGridCells size={27} />} />
            <TwinBottomAction label="Browse" icon={<IcBrowse size={26} />} />
          </TwinBottomNavigation>
        </>) : (<>
          <Box sx={{ height: twinTokens.layout.desktopTopbar, display: "flex", alignItems: "center", px: "13px" }}>
            <School sx={{ color: "#15803d", fontSize: 19 }} />
            <Typography sx={{ fontSize: 13.5, fontWeight: 650, color: "var(--tw-text)", ml: "7px" }}>Campus Duty</Typography>
            <Box sx={{ width: 140 }} />
            <TwinIconButton aria-label="Toggle sidebar" onClick={() => setSidebarOpen(!sidebarOpen)} sx={{ width: 30, height: 30, color: "#666" }}><ViewSidebarOutlined sx={{ fontSize: 17 }} /></TwinIconButton>
            <Box sx={{ width: 30 }} />
            <TwinIconButton aria-label="Home" onClick={() => go("/upcoming")} sx={{ width: 30, height: 30, color: "var(--tw-text2)" }}><HomeOutlined sx={{ fontSize: 17 }} /></TwinIconButton>
            <Box sx={{ display: "flex", alignItems: "center", gap: "7px", backgroundColor: c.paper, borderRadius: "9px", px: "13px", height: 31, ml: "6px" }}>
              <Close sx={{ fontSize: 12, color: "var(--tw-text2)" }} />
              <Typography sx={{ fontSize: 13, fontWeight: 500, color: "#666" }}>{effSection[0].toUpperCase() + effSection.slice(1)}</Typography>
            </Box>
            <TwinIconButton aria-label="New tab" onClick={() => onNew()} sx={{ width: 30, height: 30, color: "var(--tw-text2)", ml: "4px" }}><Add sx={{ fontSize: 16 }} /></TwinIconButton>
            <Box sx={{ flex: 1 }} />
            <TwinIconButton aria-label="Search" onClick={() => setQuickOpen(true)} sx={{ width: 30, height: 30, color: "#999" }}><IcSearch size={17} /></TwinIconButton>
          </Box>
          <Box sx={{ display: "flex", alignItems: "flex-start" }}>
            <Box sx={{ width: sidebarOpen ? twinTokens.layout.sidebar : 0, overflow: "hidden", flexShrink: 0, display: "flex", flexDirection: "column", transition: "width 200ms ease",
              height: `calc(100dvh - ${twinTokens.layout.desktopTopbar}px)`, position: "sticky", top: twinTokens.layout.desktopTopbar }}>
              <Box sx={{ overflowY: "auto", flex: 1, pt: "2px" }}>
                <Box component="button" onClick={() => go("/settings?page=planners")}
                  sx={{ display: "flex", alignItems: "center", gap: "8px", mx: "14px", px: "4px", height: 34, border: 0, background: "none", cursor: "pointer", font: "inherit", color: "inherit" }}>
                  <School sx={{ color: "#15803d", fontSize: 23 }} />
                  <Typography sx={{ fontSize: 14.5, fontWeight: 650, color: "var(--tw-text4)" }}>{localStorage.getItem("cd-twin-planner-name") ?? "My Planner"}</Typography>
                  <UnfoldMore sx={{ fontSize: 15, color: "#888" }} />
                </Box>
                <Box component="button" onClick={() => onNew()}
                  sx={{ display: "flex", alignItems: "center", gap: "9px", width: "calc(100% - 16px)", mx: "8px", height: 34, px: "10px",
                    border: 0, borderRadius: "8px", background: "none", cursor: "pointer", font: "inherit", color: "var(--tw-text5)",
                    "&:hover": { backgroundColor: "var(--tw-selected)" } }}>
                  <Box sx={{ display: "flex", color: "var(--tw-faint)" }}><IcEdit size={17} /></Box>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 500, color: "var(--tw-text5)" }}>New Task</Typography>
                </Box>
                {deskNav.slice(0, 3).map(([label, icon, path, count]) => (
                  <Box key={label} component="button" onClick={() => go(path)}
                    sx={{ display: "flex", alignItems: "center", gap: "9px", width: "calc(100% - 16px)", mx: "8px", height: 31, px: "10px",
                      border: 0, borderRadius: "8px", cursor: "pointer", font: "inherit", textAlign: "left", color: "var(--tw-text5)",
                      backgroundColor: location.pathname === path || effSection === label.toLowerCase() ? "var(--tw-selected)" : "transparent",
                      "&:hover": { backgroundColor: "var(--tw-selected)" } }}>
                    <Box sx={{ display: "flex", color: "var(--tw-faint)" }}>{icon}</Box>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 500, color: "var(--tw-text5)", flex: 1 }}>{label}</Typography>
                    {count !== undefined && <Typography sx={{ fontSize: 12, fontWeight: 500, color: "var(--tw-faint)", flexShrink: 0 }}>{sample ? 3 : count}</Typography>}
                  </Box>
                ))}
                <Box sx={{ mx: "18px", my: "7px", borderTop: "1px solid var(--tw-border)" }} />
                {deskNav.slice(3).map(([label, icon, path]) => (
                  <Box key={label} component="button" onClick={() => go(path)}
                    sx={{ display: "flex", alignItems: "center", gap: "9px", width: "calc(100% - 16px)", mx: "8px", height: 31, px: "10px",
                      border: 0, borderRadius: "8px", cursor: "pointer", font: "inherit", textAlign: "left", color: "var(--tw-text5)",
                      backgroundColor: "transparent", "&:hover": { backgroundColor: "var(--tw-selected)" } }}>
                    <Box sx={{ display: "flex", color: "var(--tw-faint)" }}>{icon}</Box>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 500, color: "var(--tw-text5)", flex: 1 }}>{label}</Typography>
                  </Box>
                ))}
                <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: "var(--tw-text5)", px: "18px", pt: "14px", pb: "4px" }}>Terms</Typography>
                {(sample ? ["Term 1", "Term 2"] : (termsQ.data ?? []).map((x) => x.name)).map((t) => (
                  <Box key={t} component="button" onClick={() => go("/settings?page=terms")}
                    sx={{ display: "flex", alignItems: "center", gap: "9px", width: "calc(100% - 16px)", mx: "8px", height: 31, px: "10px",
                      border: 0, borderRadius: "8px", background: "none", cursor: "pointer", font: "inherit", color: "var(--tw-text5)",
                      "&:hover": { backgroundColor: "var(--tw-selected)" } }}>
                    <Box sx={{ display: "flex", color: "var(--tw-faint)" }}><IcCal size={17} /></Box>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 500, color: "var(--tw-text5)" }}>{t}</Typography>
                  </Box>
                ))}
              </Box>
              <Box sx={{ mx: "18px", borderTop: "1px solid var(--tw-border)" }} />
              <Box sx={{ display: "flex", alignItems: "center", px: "14px", py: "8px" }}>
                <TwinIconButton aria-label="Settings" onClick={() => go("/settings")} sx={{ width: 28, height: 28, color: "var(--tw-text5)" }}><IcGear size={18} /></TwinIconButton>
                <TwinIconButton aria-label="Help" onClick={() => go("/whats-new")} sx={{ width: 28, height: 28, color: "var(--tw-faint)" }}><IcHelp size={18} /></TwinIconButton>
                <Box sx={{ flex: 1 }} />
                <Box component="button" onClick={() => go("/profile")}
                  sx={{ display: "flex", alignItems: "center", gap: "6px", border: 0, background: "none", cursor: "pointer", font: "inherit", color: "var(--tw-text5)" }}>
                  <IcSignIn size={17} />
                  <Typography sx={{ fontSize: 13, fontWeight: 500, color: "var(--tw-muted)" }}>{sample ? "Sign In" : "Account"}</Typography>
                </Box>
              </Box>
            </Box>
            <Box key={effSection} sx={{ flex: 1, minWidth: 0, position: "relative", backgroundColor: c.panel,
              animation: "twinFadeIn 160ms ease", borderRadius: `${twinTokens.layout.panelRadius}px`,
              border: `1px solid ${c.divider}`, ml: "2px", mr: "8px", mb: "8px",
              height: `calc(100dvh - ${twinTokens.layout.desktopTopbar + 8}px)`, overflowY: "auto",
              scrollbarWidth: "thin", scrollbarColor: "#C4C4C4 transparent",
              "&::-webkit-scrollbar": { width: 5 }, "&::-webkit-scrollbar-thumb": { backgroundColor: "#C4C4C4", borderRadius: 8 },
              "&::-webkit-scrollbar-track": { backgroundColor: "transparent" } }}>
              {content}
              {(() => { const v = new URLSearchParams(location.search).get("view");
                const vert = (effSection === "upcoming" && v !== "board") ||
                  (effSection === "calendar" && (v === "agenda" || !v || v === "week"));
                if (section === "browse") return (<Box aria-hidden="true" sx={{ position: "absolute", right: "2px", top: "70px", width: 5, height: 340, borderRadius: "999px", backgroundColor: "#C4C4C4", pointerEvents: "none", zIndex: 3 }} />);
                if (effSection === "upcoming" && v === "board") return (
                  <Box aria-hidden="true" sx={{ position: "absolute", left: "9px", bottom: "2px", width: 520, height: 5,
                    borderRadius: "999px", backgroundColor: "#C4C4C4", pointerEvents: "none", zIndex: 3 }} />);
                if (!vert) return null;
                const week = effSection === "calendar" && v === "week";
                const agenda = effSection === "calendar" && !week;
                return (<Box aria-hidden="true" sx={{ position: "absolute", right: "2px",
                  top: week ? "300px" : "70px",
                  width: 5, height: week ? 350 : agenda ? 360 : 340, borderRadius: "999px", backgroundColor: "#C4C4C4",
                  pointerEvents: "none", zIndex: 3 }} />); })()}
            </Box>
          </Box>
        </>)}
        <TwinForm request={form} phone={phone} sample={sample}
          subjects={subjects.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
          teachers={sample ? [{ id: "t1", name: "Dr. Rahman" }] : (teachersQ.data ?? []).map((x) => ({ id: x.id, name: `${x.first_name} ${x.last_name}` }))}
          terms={sample ? [{ id: "term1", name: "6 Semester" }] : (termsQ.data ?? []).map((x) => ({ id: x.id, name: x.name }))}
          onClose={() => setForm(null)} notify={notify} />
        <TwinMenu anchorEl={newMenu} open={Boolean(newMenu)} onClose={() => setNewMenu(null)}>
          {([["task", "Homework", "homework"], ["task", "Exam", "exam"], ["task", "Reminder", "reminder"],
            ["class", "Class"], ["subject", "Subject"], ["teacher", "Teacher"],
            ["grade", "Grade"], ["attendance", "Attendance"], ["holiday", "Holiday"]] as [TwinFormKind, string, string?][]).map(([k, l, tt]) => (
            <TwinMenuItem key={l} onClick={() => { setNewMenu(null);
              setForm({ kind: k, date: anchor, taskType: tt }); }}>{l}</TwinMenuItem>
          ))}
        </TwinMenu>
        <QuickOpen open={quickOpen} phone={phone} sample={sample} onClose={() => setQuickOpen(false)}
          go={go} openForm={setForm} notify={notify} />
        <Onboarding open={onboarding} onClose={() => setOnboarding(false)} notify={notify} />
        <TwinSnackbar open={Boolean(snack)} autoHideDuration={2500} onClose={() => setSnack("")} message={snack} />
      </Box>
    </ThemeProvider>
  );
}
