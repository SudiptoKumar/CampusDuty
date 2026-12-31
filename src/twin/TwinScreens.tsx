import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box, Dialog, InputAdornment, MenuItem, Switch, TextField, Typography,
} from "@mui/material";
import {
  Add, AttachFileOutlined, BeachAccessOutlined, CalendarMonthOutlined, Check,
  ChevronRight, Close, DarkModeOutlined, EmojiEventsOutlined, HelpOutlined,
  HomeOutlined, LightModeOutlined, MenuBookOutlined, MoreHoriz, NotificationsOutlined,
  PeopleOutlined, PersonOutlined, Search, SettingsOutlined, SyncOutlined,
  TableChartOutlined, TuneOutlined, ViewListOutlined, AssessmentOutlined,
  AssignmentTurnedInOutlined, CloudDoneOutlined, DeleteOutlined, LogoutOutlined,
} from "@mui/icons-material";
import { format } from "date-fns";
import { TwinButton, TwinIconButton, TwinMenu, TwinMenuItem, TwinSelect } from "./primitives";
import type { TwinFormKind, TwinFormRequest } from "./TwinForms";
import { useGrades } from "@/hooks/useGrades";
import { useAttendance } from "@/hooks/useAttendance";
import { useHolidays } from "@/hooks/useHolidays";
import { useTeachers } from "@/hooks/useTeachers";
import { useSubjects } from "@/hooks/useSubjects";
import { useTerms, useCreateTerm, useDeleteTerm } from "@/hooks/useTerms";
import { useTasks } from "@/hooks/useTasks";
import { useClasses } from "@/hooks/useClasses";
import { useAuth } from "@/features/auth/AuthProvider";
import { useQueryClient } from "@tanstack/react-query";

export type TwinExtraSection = "grades" | "subjects" | "attendance" | "holidays" | "teachers" | "attachments" | "settings";
export interface ScreenCtx {
  phone: boolean; sample?: boolean; notify: (m: string) => void;
  openForm: (r: TwinFormRequest) => void; go: (path: string) => void;
  mode: "light" | "dark"; setMode: (m: "light" | "dark" | "system") => void;
  appearance: string;
}

const PASTEL_BG = ["#FDE9E0", "#ECEEFB", "#EBF8FE", "#FAEAFB", "#FDF0D8", "#E6F6EC"];
const SAMPLE_SUBJECTS = [
  { id: "s1", name: "Cost Accounting for Managerial Decision", color: "#F45D3A", room: "CR-5", teacher_id: null },
  { id: "s2", name: "Business Research Methodology", color: "#6C6CE5", room: "CR-5", teacher_id: null },
  { id: "s3", name: "Strategic Management", color: "#29B6F6", room: "CR-5", teacher_id: null },
  { id: "s4", name: "Quantitative Business Analysis", color: "#C86DD7", room: "CR-5", teacher_id: null },
  { id: "s5", name: "Organization Behavior and Sociology", color: "#F59E0B", room: "CR-5", teacher_id: null },
];
const SAMPLE_TEACHERS = [
  { id: "t1", first_name: "Dr.", last_name: "Rahman", email: null, phone: null, office_hours: "Room 204" },
  { id: "t2", first_name: "Prof.", last_name: "Karim", email: null, phone: null, office_hours: "Room 310" },
];
const SAMPLE_GRADES = [
  { id: "g1", subject_id: "s1", term_id: "term1", value: 42, max_score: 50, type: "written", weight: 1, date: "2026-12-20", notes: "Midterm" },
  { id: "g2", subject_id: "s2", term_id: "term1", value: 18, max_score: 20, type: "oral", weight: 1, date: "2026-12-22", notes: "Presentation" },
];
const SAMPLE_ATT = [
  { id: "a1", subject_id: "s1", status: "present", date: "2026-12-31", excused: false, notes: null },
  { id: "a2", subject_id: "s1", status: "absent", date: "2026-12-24", excused: true, notes: null },
  { id: "a3", subject_id: "s2", status: "tardy", date: "2026-12-31", excused: false, notes: null },
];
const SAMPLE_HOLIDAYS = [
  { id: "h1", name: "Winter break", start_date: "2027-01-10", end_date: "2027-01-16", push_schedule: false, notes: null },
];

function Head({ phone, title, onNew, newLabel, right }: { phone: boolean; title: string;
  onNew?: () => void; newLabel?: string; right?: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: phone ? "14px" : "10px",
      pl: phone ? 0 : "24px", pr: phone ? 0 : "22px", pt: phone ? 0 : "14px" }}>
      {onNew && <TwinIconButton aria-label={newLabel ?? "New"} onClick={onNew}
        sx={{ width: phone ? 44 : 30, height: phone ? 44 : 30, flexShrink: 0, borderRadius: "50%",
          border: "1px solid var(--tw-border)", backgroundColor: "background.paper", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <Add sx={{ fontSize: phone ? 22 : 19, color: "var(--tw-text)" }} /></TwinIconButton>}
      <Typography component="h1" sx={{ fontSize: phone ? 21 : 19, fontWeight: 650, color: "var(--tw-text)", whiteSpace: "nowrap" }}>{title}</Typography>
      <Box sx={{ flex: 1 }} />{right}
    </Box>
  );
}
function Dots({ onClick, label = "More options" }: { onClick: (e: React.MouseEvent<HTMLElement>) => void; label?: string }) {
  return <TwinIconButton aria-label={label} onClick={onClick}
    sx={{ width: 40, height: 40, borderRadius: "50%", border: "1px solid var(--tw-border)", backgroundColor: "background.paper" }}>
    <MoreHoriz sx={{ fontSize: 18, color: "var(--tw-text2)" }} /></TwinIconButton>;
}
function Empty({ icon, title, body, action, onAction }: { icon: React.ReactNode; title: string;
  body: string; action?: string; onAction?: () => void }) {
  return (
    <Box sx={{ textAlign: "center", pt: "18vh", px: "24px" }}>
      <Box sx={{ color: "#7FB3DE", display: "flex", justifyContent: "center" }}>{icon}</Box>
      <Typography sx={{ fontSize: 18, fontWeight: 650, color: "var(--tw-text2)", mt: "14px" }}>{title}</Typography>
      <Typography sx={{ fontSize: 14, color: "var(--tw-muted)", mt: "6px", maxWidth: 340, mx: "auto", lineHeight: 1.5 }}>{body}</Typography>
      {action && <TwinButton variant="text" onClick={onAction}
        sx={{ mt: "18px", height: 40, px: "20px", borderRadius: "999px", backgroundColor: "var(--tw-primary)",
          color: "var(--tw-on-primary)", fontWeight: 650, "&:hover": { backgroundColor: "var(--tw-text)" } }}>{action}</TwinButton>}
    </Box>
  );
}
function Gate({ loading, error, sample, children }: { loading?: boolean; error?: unknown;
  sample?: boolean; children: React.ReactNode }) {
  if (sample) return <>{children}</>;
  if (loading) return (
    <Box sx={{ maxWidth: 745, mx: "auto", px: "24px", pt: "40px", display: "grid", gap: "12px" }} aria-busy="true" aria-label="Loading">
      {[36, 90, 90].map((h, i) => <Box key={i} sx={{ height: h, borderRadius: "16px", backgroundColor: "var(--tw-fill2)" }} />)}
    </Box>);
  if (error) return (
    <Box sx={{ maxWidth: 520, mx: "auto", px: "24px", pt: "64px" }}>
      <Typography sx={{ fontSize: 18, fontWeight: 700, color: "var(--tw-text)" }}>Could not load</Typography>
      <Typography sx={{ fontSize: 14, color: "var(--tw-muted)", mt: "8px" }}>Check your connection, then try again.</Typography>
      <TwinButton variant="text" onClick={() => window.location.reload()}
        sx={{ mt: "16px", height: 44, px: "20px", borderRadius: "999px", backgroundColor: "var(--tw-primary)",
          color: "var(--tw-on-primary)", fontWeight: 650 }}>Try again</TwinButton>
    </Box>);
  return <>{children}</>;
}
const wrap = (phone: boolean) => phone
  ? { pb: "32px" } : { maxWidth: 745, mx: "auto", px: "24px", pb: "48px" } as const;
const cardSx = { backgroundColor: "background.paper", border: "1px solid var(--tw-border)", borderRadius: "16px",
  boxShadow: "0 1px 3px rgba(0,0,0,0.05)", cursor: "pointer", font: "inherit", textAlign: "left", color: "inherit" } as const;

export function GradesScreen({ phone, sample, notify, openForm }: ScreenCtx) {
  const q = useGrades(); const subjectsQ = useSubjects(); const termsQ = useTerms();
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const [sort, setSort] = useState("date");
  const [termFilter, setTermFilter] = useState("");
  const grades = sample ? SAMPLE_GRADES : (q.data ?? []);
  const subjects = sample ? SAMPLE_SUBJECTS : (subjectsQ.data ?? []);
  const terms = sample ? [{ id: "term1", name: "6 Semester" }] : (termsQ.data ?? []);
  const name = (id: string) => subjects.find((s) => s.id === id)?.name ?? "Subject";
  const list = grades.filter((g) => !termFilter || g.term_id === termFilter)
    .slice().sort((a, b) => sort === "value"
      ? b.value / b.max_score - a.value / a.max_score
      : String(b.date).localeCompare(String(a.date)));
  if (!sample && (q.isLoading || q.error)) return <Gate loading={q.isLoading} error={q.error}>{null}</Gate>;
  const avg = list.length ? list.reduce((s, g) => s + (g.value / g.max_score) * 100 * (g.weight ?? 1), 0) /
    list.reduce((s, g) => s + (g.weight ?? 1), 0) : null;
  return (
    <Box>
      <Head phone={phone} title="Grades" newLabel="New Grade"
        onNew={() => openForm({ kind: "grade" })}
        right={<Dots onClick={(e) => setMenu(e.currentTarget)} />} />
      <Box sx={wrap(phone)}>
        {list.length === 0 ? (
          <Empty icon={<EmojiEventsOutlined sx={{ fontSize: 44 }} />} title="No grades yet"
            body="Add your first grade to see your average here."
            action="New Grade" onAction={() => openForm({ kind: "grade" })} />
        ) : <>
          {avg !== null && (
            <Box sx={{ ...cardSx, cursor: "default", mt: "24px", p: "18px", display: "flex", alignItems: "center", gap: "14px" }}>
              <Typography sx={{ fontSize: 30, fontWeight: 750, color: "var(--tw-text)" }}>{avg.toFixed(1)}%</Typography>
              <Box>
                <Typography sx={{ fontSize: 14, fontWeight: 650, color: "var(--tw-text2)" }}>Weighted average</Typography>
                <Typography sx={{ fontSize: 13, color: "var(--tw-muted)" }}>{list.length} grade{list.length === 1 ? "" : "s"}</Typography>
              </Box>
            </Box>
          )}
          <Box sx={{ display: "grid", gap: "10px", mt: "14px" }}>
            {list.map((g, i) => (
              <Box key={g.id} component="button" sx={{ ...cardSx, p: "14px 16px", display: "flex", alignItems: "center", gap: "12px" }}
                onClick={() => openForm({ kind: "grade", record: g as unknown as Record<string, unknown> })}>
                <Box sx={{ width: 12, height: 12, borderRadius: "50%", flexShrink: 0,
                  backgroundColor: subjects.find((s) => s.id === g.subject_id)?.color ?? "#6C6CE5" }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: 15, fontWeight: 650, color: "var(--tw-text)" }}>
                    {(g.notes ?? "").split("\n")[0] || name(g.subject_id)}</Typography>
                  <Typography noWrap sx={{ fontSize: 13, color: "var(--tw-muted)" }}>
                    {name(g.subject_id)} · {g.type} · {format(new Date(`${String(g.date).slice(0, 10)}T12:00:00`), "MMM d, yyyy")}</Typography>
                </Box>
                <Typography sx={{ fontSize: 16, fontWeight: 750, color: "var(--tw-text)" }}>{g.value}/{g.max_score}</Typography>
                <Typography sx={{ fontSize: 13, fontWeight: 650, color: "#1E88E5", width: 52, textAlign: "right" }}>
                  {(() => { const pct = (g.value / g.max_score) * 100;
                    const sys = localStorage.getItem("cd-twin-grading-system") ?? "percentage";
                    if (sys === "letter") return pct >= 90 ? "A" : pct >= 80 ? "B" : pct >= 70 ? "C" : pct >= 60 ? "D" : "F";
                    if (sys === "gpa") return (pct / 25).toFixed(2);
                    return `${Math.round(pct)}%`; })()}</Typography>
              </Box>
            ))}
          </Box>
        </>}
      </Box>
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => { setSort("date"); setMenu(null); }}>Sort by date {sort === "date" && <Check sx={{ fontSize: 16, ml: "8px" }} />}</TwinMenuItem>
        <TwinMenuItem onClick={() => { setSort("value"); setMenu(null); }}>Sort by grade {sort === "value" && <Check sx={{ fontSize: 16, ml: "8px" }} />}</TwinMenuItem>
        <TwinMenuItem onClick={() => { setTermFilter(""); setMenu(null); }}>All terms</TwinMenuItem>
        {terms.map((t) => <TwinMenuItem key={t.id} onClick={() => { setTermFilter(t.id); setMenu(null); }}>{t.name}</TwinMenuItem>)}
      </TwinMenu>
    </Box>
  );
}

export function SubjectsScreen({ phone, sample, openForm, go }: ScreenCtx) {
  const q = useSubjects(); const teachersQ = useTeachers();
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const subjects = sample ? SAMPLE_SUBJECTS : (q.data ?? []);
  const teachers = sample ? SAMPLE_TEACHERS : (teachersQ.data ?? []);
  if (!sample && (q.isLoading || q.error)) return <Gate loading={q.isLoading} error={q.error}>{null}</Gate>;
  return (
    <Box>
      <Head phone={phone} title="Subjects" newLabel="New Subject"
        onNew={() => openForm({ kind: "subject" })}
        right={<Dots onClick={(e) => setMenu(e.currentTarget)} />} />
      <Box sx={wrap(phone)}>
        {subjects.length === 0 ? (
          <Empty icon={<MenuBookOutlined sx={{ fontSize: 44 }} />} title="No subjects yet"
            body="Add a subject, then classes and tasks can use it."
            action="New Subject" onAction={() => openForm({ kind: "subject" })} />
        ) : (
          <Box sx={{ display: "grid", gridTemplateColumns: phone ? "1fr 1fr" : "1fr 1fr 1fr", gap: "12px", mt: "24px" }}>
            {subjects.map((s, i) => (
              <Box key={s.id} component="button"
                sx={{ border: "5px solid var(--tw-paper)", borderRadius: "20px", p: "14px", minHeight: 104,
                  backgroundColor: PASTEL_BG[i % 6], boxShadow: "0 2px 6px rgba(0,0,0,0.07)",
                  cursor: "pointer", font: "inherit", textAlign: "left", color: "inherit" }}
                onClick={() => openForm({ kind: "subject", record: s as unknown as Record<string, unknown> })}>
                <Box sx={{ width: 14, height: 14, borderRadius: "50%", backgroundColor: s.color ?? "#6C6CE5" }} />
                <Typography sx={{ fontSize: 15.5, fontWeight: 700, color: "#333333", mt: "10px", lineHeight: 1.25 }}>{s.name}</Typography>
                <Typography sx={{ fontSize: 13, color: "var(--tw-muted)", mt: "4px" }}>
                  {[s.room, teachers.find((t) => t.id === s.teacher_id)
                    ? `${teachers.find((t) => t.id === s.teacher_id)!.first_name} ${teachers.find((t) => t.id === s.teacher_id)!.last_name}` : ""]
                    .filter(Boolean).join(" · ") || "No room"}</Typography>
              </Box>
            ))}
          </Box>
        )}
      </Box>
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => { setMenu(null); openForm({ kind: "subject" }); }}>New Subject</TwinMenuItem>
        <TwinMenuItem onClick={() => { setMenu(null); go("/settings?page=terms"); }}>Terms</TwinMenuItem>
      </TwinMenu>
    </Box>
  );
}

export function AttendanceScreen({ phone, sample, openForm, notify }: ScreenCtx) {
  const q = useAttendance(); const subjectsQ = useSubjects();
  const [limit, setLimit] = useState(() => Number(localStorage.getItem("cd-twin-absent-limit") ?? 5));
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const records = sample ? SAMPLE_ATT : (q.data ?? []);
  const subjects = sample ? SAMPLE_SUBJECTS : (subjectsQ.data ?? []);
  if (!sample && (q.isLoading || q.error)) return <Gate loading={q.isLoading} error={q.error}>{null}</Gate>;
  const stats = (sid: string) => {
    const r = records.filter((x) => x.subject_id === sid);
    return { present: r.filter((x) => x.status === "present").length,
      absent: r.filter((x) => x.status === "absent").length,
      late: r.filter((x) => x.status === "tardy").length };
  };
  return (
    <Box>
      <Head phone={phone} title="Attendance" newLabel="New Attendance"
        onNew={() => openForm({ kind: "attendance" })}
        right={<Dots onClick={(e) => setMenu(e.currentTarget)} />} />
      <Box sx={wrap(phone)}>
        {subjects.length === 0 ? (
          <Empty icon={<AssignmentTurnedInOutlined sx={{ fontSize: 44 }} />} title="No subjects yet"
            body="Add a subject first, then track attendance."
            action="New Subject" onAction={() => openForm({ kind: "subject" })} />
        ) : <>
          <Box sx={{ display: "flex", alignItems: "center", gap: "10px", mt: "24px", mb: "12px" }}>
            <Typography sx={{ fontSize: 14, fontWeight: 650, color: "var(--tw-text3)", flex: 1 }}>Absent limit</Typography>
            <TwinSelect value={limit} aria-label="Absent limit" size="small"
              onChange={(e) => { const v = Number(e.target.value); setLimit(v);
                localStorage.setItem("cd-twin-absent-limit", String(v)); notify(`Absent limit ${v}`); }}
              sx={{ borderRadius: "10px", backgroundColor: "var(--tw-fill)", "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" } }}>
              {[3, 5, 8, 10, 15].map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
            </TwinSelect>
          </Box>
          <Box sx={{ display: "grid", gap: "10px" }}>
            {subjects.map((s) => { const st = stats(s.id); return (
              <Box key={s.id} component="button" sx={{ ...cardSx, p: "14px 16px" }}
                onClick={() => openForm({ kind: "attendance", record: { subject_id: s.id },
                  date: new Date() })}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <Box sx={{ width: 12, height: 12, borderRadius: "50%", backgroundColor: s.color ?? "#6C6CE5", flexShrink: 0 }} />
                  <Typography noWrap sx={{ fontSize: 15, fontWeight: 650, color: "var(--tw-text)", flex: 1 }}>{s.name}</Typography>
                  {st.absent >= limit && <Typography sx={{ fontSize: 12, fontWeight: 700, color: "#D92D20" }}>Limit reached</Typography>}
                </Box>
                <Box sx={{ display: "flex", gap: "18px", mt: "10px" }}>
                  {([["Present", st.present, "#22C55E"], ["Absent", st.absent, "#D92D20"], ["Late", st.late, "#F59E0B"]] as const).map(([l, n, c]) => (
                    <Box key={l}><Typography sx={{ fontSize: 18, fontWeight: 750, color: c }}>{n}</Typography>
                      <Typography sx={{ fontSize: 12, color: "var(--tw-muted)" }}>{l}</Typography></Box>
                  ))}
                </Box>
              </Box>
            ); })}
          </Box>
          {records.length > 0 && <>
            <Typography sx={{ fontSize: 15, fontWeight: 700, color: "var(--tw-text)", mt: "24px", mb: "10px" }}>Recent</Typography>
            <Box sx={{ display: "grid", gap: "8px" }}>
              {records.slice(0, 10).map((r) => (
                <Box key={r.id} component="button" sx={{ ...cardSx, p: "11px 14px", display: "flex", gap: "10px", alignItems: "center" }}
                  onClick={() => openForm({ kind: "attendance", record: r as unknown as Record<string, unknown> })}>
                  <Typography noWrap sx={{ fontSize: 14, fontWeight: 600, color: "var(--tw-text2)", flex: 1 }}>
                    {subjects.find((s) => s.id === r.subject_id)?.name ?? "Subject"}</Typography>
                  <Typography sx={{ fontSize: 13, color: "var(--tw-muted)" }}>{String(r.date).slice(0, 10)}</Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: 700, textTransform: "capitalize",
                    color: r.status === "absent" ? "#D92D20" : r.status === "present" ? "#22C55E" : "#F59E0B" }}>
                    {r.status === "tardy" ? "Late" : r.status.replace("_", " ")}{r.excused ? " · excused" : ""}</Typography>
                </Box>
              ))}
            </Box>
          </>}
        </>}
      </Box>
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => { setMenu(null); openForm({ kind: "attendance" }); }}>New Attendance</TwinMenuItem>
      </TwinMenu>
    </Box>
  );
}

export function HolidaysScreen({ phone, sample, openForm }: ScreenCtx) {
  const q = useHolidays();
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const [sortAsc, setSortAsc] = useState(true);
  if (!sample && (q.isLoading || q.error)) return <Gate loading={q.isLoading} error={q.error}>{null}</Gate>;
  const list = (sample ? SAMPLE_HOLIDAYS : (q.data ?? [])).slice()
    .sort((a, b) => sortAsc ? a.start_date.localeCompare(b.start_date) : b.start_date.localeCompare(a.start_date));
  return (
    <Box>
      <Head phone={phone} title="Holidays" newLabel="New Holiday"
        onNew={() => openForm({ kind: "holiday" })}
        right={<Dots onClick={(e) => setMenu(e.currentTarget)} />} />
      <Box sx={wrap(phone)}>
        {list.length === 0 ? (
          <Empty icon={<BeachAccessOutlined sx={{ fontSize: 44 }} />} title="No holidays yet"
            body="Add a holiday and it shows here with its dates."
            action="New Holiday" onAction={() => openForm({ kind: "holiday" })} />
        ) : (
          <Box sx={{ display: "grid", gap: "10px", mt: "24px" }}>
            {list.map((h) => (
              <Box key={h.id} component="button" sx={{ ...cardSx, p: "15px 16px", display: "flex", gap: "12px", alignItems: "center" }}
                onClick={() => openForm({ kind: "holiday", record: h as unknown as Record<string, unknown> })}>
                <BeachAccessOutlined sx={{ color: "#F59E0B", fontSize: 26 }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: 15.5, fontWeight: 700, color: "var(--tw-text)" }}>{h.name}</Typography>
                  <Typography sx={{ fontSize: 13, color: "var(--tw-muted)" }}>
                    {format(new Date(`${h.start_date}T12:00:00`), "MMM d, yyyy")} – {format(new Date(`${h.end_date}T12:00:00`), "MMM d, yyyy")}
                    {h.push_schedule ? " · Push schedule" : ""}</Typography>
                </Box>
                <ChevronRight sx={{ color: "var(--tw-faint)" }} />
              </Box>
            ))}
          </Box>
        )}
      </Box>
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => { setSortAsc(!sortAsc); setMenu(null); }}>
          Sort {sortAsc ? "newest first" : "oldest first"}</TwinMenuItem>
      </TwinMenu>
    </Box>
  );
}

export function TeachersScreen({ phone, sample, openForm }: ScreenCtx) {
  const q = useTeachers(); const subjectsQ = useSubjects();
  const teachers = sample ? SAMPLE_TEACHERS : (q.data ?? []);
  const subjects = sample ? SAMPLE_SUBJECTS : (subjectsQ.data ?? []);
  if (!sample && (q.isLoading || q.error)) return <Gate loading={q.isLoading} error={q.error}>{null}</Gate>;
  return (
    <Box>
      <Head phone={phone} title="Teachers" newLabel="New Teacher"
        onNew={() => openForm({ kind: "teacher" })} />
      <Box sx={wrap(phone)}>
        {teachers.length === 0 ? (
          <Empty icon={<PeopleOutlined sx={{ fontSize: 44 }} />} title="No teachers yet"
            body="Add a teacher, then link them to subjects and classes."
            action="New Teacher" onAction={() => openForm({ kind: "teacher" })} />
        ) : (
          <Box sx={{ display: "grid", gap: "10px", mt: "24px" }}>
            {teachers.map((t) => {
              const mine = subjects.filter((s) => s.teacher_id === t.id).map((s) => s.name);
              return (
                <Box key={t.id} component="button" sx={{ ...cardSx, p: "13px 16px", display: "flex", gap: "13px", alignItems: "center" }}
                  onClick={() => openForm({ kind: "teacher", record: t as unknown as Record<string, unknown> })}>
                  <Box sx={{ width: 44, height: 44, borderRadius: "50%", backgroundColor: "#ECEEFB", color: "#4F46A8",
                    display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 750, fontSize: 15, flexShrink: 0 }}>
                    {`${t.first_name[0] ?? ""}${t.last_name[0] ?? ""}`.toUpperCase()}</Box>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: 15.5, fontWeight: 700, color: "var(--tw-text)" }}>
                      {t.first_name} {t.last_name}</Typography>
                    <Typography noWrap sx={{ fontSize: 13, color: "var(--tw-muted)" }}>
                      {mine.join(", ") || t.office_hours || t.email || "No subjects linked"}</Typography>
                  </Box>
                  <ChevronRight sx={{ color: "var(--tw-faint)" }} />
                </Box>
              );
            })}
          </Box>
        )}
      </Box>
    </Box>
  );
}

export function AttachmentsScreen({ phone, sample, openForm, notify }: ScreenCtx) {
  const q = useTasks();
  const [filter, setFilter] = useState("all");
  const tasks = sample
    ? [{ id: "x1", title: "Read chapter 5", attachments: [{ url: "https://example.org/chapter5", name: "Chapter 5" }] }]
    : (q.data ?? []);
  const items = tasks.flatMap((t) => {
    const atts = Array.isArray(t.attachments) ? t.attachments as Record<string, unknown>[] : [];
    const fromAtts = atts.filter((a) => a && typeof a === "object" && a.url)
      .map((a, i) => ({ id: `${t.id}-${i}`, task: t, url: String(a.url), name: String(a.name ?? a.url) }));
    const linkLine = String((t as { notes?: string }).notes ?? "").split("\n")
      .find((l) => l.startsWith("Link: https://"));
    if (linkLine) fromAtts.push({ id: `${t.id}-link`, task: t,
      url: linkLine.slice(6).trim(), name: linkLine.slice(6).trim() });
    return fromAtts;
  }).filter((i) => filter === "all" || (filter === "links" ? /^https?:/.test(i.url) : !/^https?:/.test(i.url)));
  if (!sample && (q.isLoading || q.error)) return <Gate loading={q.isLoading} error={q.error}>{null}</Gate>;
  return (
    <Box>
      <Head phone={phone} title="Attachments" newLabel="New Task"
        onNew={() => openForm({ kind: "task" })} />
      <Box sx={wrap(phone)}>
        <Box sx={{ display: "flex", gap: "6px", mt: "20px" }} role="group" aria-label="Filter attachments">
          {[["all", "All"], ["links", "Links"], ["files", "Files"]].map(([v, l]) => (
            <TwinButton key={v} size="small" variant="text" aria-pressed={filter === v}
              onClick={() => setFilter(v)}
              sx={{ borderRadius: "999px", px: "16px", height: 36, fontWeight: 650, fontSize: 14,
                backgroundColor: filter === v ? "var(--tw-primary)" : "var(--tw-fill2)", color: filter === v ? "var(--tw-on-primary)" : "var(--tw-text2)" }}>{l}</TwinButton>
          ))}
        </Box>
        {items.length === 0 ? (
          <Empty icon={<AttachFileOutlined sx={{ fontSize: 44 }} />} title="No attachments yet"
            body="Attach a link from a task and it shows here."
            action="New Task" onAction={() => openForm({ kind: "task" })} />
        ) : (
          <Box sx={{ display: "grid", gap: "10px", mt: "16px" }}>
            {items.map((i) => (
              <Box key={i.id} sx={{ ...cardSx, cursor: "default", p: "13px 16px", display: "flex", gap: "12px", alignItems: "center" }}>
                <AttachFileOutlined sx={{ color: "#1E88E5" }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: 15, fontWeight: 650, color: "var(--tw-text)" }}>{i.name}</Typography>
                  <Typography noWrap sx={{ fontSize: 13, color: "var(--tw-muted)" }}>From {i.task.title}</Typography>
                </Box>
                <TwinButton size="small" variant="text" onClick={() => { if (/^https:\/\//.test(i.url)) window.open(i.url, "_blank", "noopener"); else notify("Only https links can open"); }}
                  sx={{ borderRadius: "999px", backgroundColor: "var(--tw-fill2)", color: "var(--tw-text)", fontWeight: 650, px: "14px" }}>Open</TwinButton>
                <TwinButton size="small" variant="text"
                  onClick={() => openForm({ kind: "task", record: i.task as unknown as Record<string, unknown> })}
                  sx={{ borderRadius: "999px", color: "#1E88E5", fontWeight: 650 }}>Edit task</TwinButton>
              </Box>
            ))}
          </Box>
        )}
        <Typography sx={{ fontSize: 13, color: "var(--tw-faint)", mt: "18px" }}>
          Web attach is link only. File upload is not in the twin yet.</Typography>
      </Box>
    </Box>
  );
}

// ---------- Settings ----------
const SETTINGS_PAGES: [string, string, React.ReactNode][] = [
  ["planners", "Planners", <HomeOutlined key="i" />],
  ["terms", "Terms", <CalendarMonthOutlined key="i" />],
  ["timetable", "Timetable", <TableChartOutlined key="i" />],
  ["calendar", "Calendar", <CalendarMonthOutlined key="i" />],
  ["notifications", "Notifications", <NotificationsOutlined key="i" />],
  ["theme", "Theme", <DarkModeOutlined key="i" />],
  ["agenda", "Agenda", <ViewListOutlined key="i" />],
  ["attendance", "Attendance", <AssignmentTurnedInOutlined key="i" />],
  ["grades", "Grades", <AssessmentOutlined key="i" />],
  ["account", "Account", <PersonOutlined key="i" />],
  ["sync", "Cloud Sync", <SyncOutlined key="i" />],
];
function useTwinSetting(key: string, initial: string) {
  const [v, setV] = useState(() => localStorage.getItem(`cd-twin-${key}`) ?? initial);
  const set = (next: string) => { setV(next); localStorage.setItem(`cd-twin-${key}`, next); };
  return [v, set] as const;
}
function SettingCard({ children }: { children: React.ReactNode }) {
  return <Box sx={{ backgroundColor: "var(--tw-fill)", borderRadius: "12px", px: "16px", py: "4px" }}>{children}</Box>;
}
function SettingRow({ label, sub, children, onClick }: { label: string; sub?: string;
  children?: React.ReactNode; onClick?: () => void }) {
  const inner = <>
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography sx={{ fontSize: 15, fontWeight: 600, color: "var(--tw-text)" }}>{label}</Typography>
      {sub && <Typography sx={{ fontSize: 13, color: "var(--tw-muted)" }}>{sub}</Typography>}
    </Box>{children}
    {onClick && <ChevronRight sx={{ color: "var(--tw-faint)" }} />}
  </>;
  const sx = { display: "flex", alignItems: "center", gap: "12px", minHeight: 52, width: "100%",
    border: 0, background: "none", font: "inherit", textAlign: "left", color: "inherit", px: 0,
    "& + &": { borderTop: "1px solid var(--tw-border)" } } as const;
  return onClick
    ? <Box component="button" onClick={onClick} sx={{ ...sx, cursor: "pointer" }}>{inner}</Box>
    : <Box sx={sx}>{inner}</Box>;
}
function Toggle({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <Switch checked={value === "on"} onChange={(e) => onChange(e.target.checked ? "on" : "off")}
    slotProps={{ input: { "aria-label": label } }} />;
}
function Pick({ label, value, options, onChange }: { label: string; value: string;
  options: [string, string][]; onChange: (v: string) => void }) {
  return <TwinSelect value={value} aria-label={label} size="small"
    onChange={(e) => onChange(String(e.target.value))}
    sx={{ borderRadius: "10px", backgroundColor: "var(--tw-paper)", minWidth: 140,
      "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" } }}>
    {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
  </TwinSelect>;
}

export function SettingsScreen(ctx: ScreenCtx & { page: string }) {
  const { phone, sample, notify, go, page } = ctx;
  const { user, signOut } = useAuth();
  const queryClient = useQueryClient();
  const termsQ = useTerms(); const createTerm = useCreateTerm(); const deleteTerm = useDeleteTerm();
  const [plannerName, setPlannerName] = useTwinSetting("planner-name", "My Planner");
  const [startWeek, setStartWeek] = useTwinSetting("start-week", "sunday");
  const [classAlerts, setClassAlerts] = useTwinSetting("class-alerts", "on");
  const [taskReminders, setTaskReminders] = useTwinSetting("task-reminders", "on");
  const [dailySummary, setDailySummary] = useTwinSetting("daily-summary", "off");
  const [alertTiming, setAlertTiming] = useTwinSetting("alert-timing", "15");
  const [language, setLanguage] = useTwinSetting("language", "en");
  const [accent, setAccent] = useTwinSetting("accent", "#1E88E5");
  const [sort, setSort] = useTwinSetting("agenda-sort", "date");
  const [showCompleted, setShowCompleted] = useTwinSetting("show-completed", "off");
  const [layout, setLayout] = useTwinSetting("upcoming-layout", "list");
  const [absentLimit, setAbsentLimit] = useTwinSetting("absent-limit", "5");
  const [grading, setGrading] = useTwinSetting("grading-system", "percentage");
  const [termName, setTermName] = useState("");
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [lastSync, setLastSync] = useTwinSetting("last-sync", "");
  const terms = sample ? [{ id: "term1", name: "6 Semester", start_date: "2026-07-01", end_date: "2026-12-31" }] : (termsQ.data ?? []);

  const sub = (title: string, body: React.ReactNode) => (
    <Box>
      <Head phone={phone} title={title} />
      <Box sx={wrap(phone)}>
        <TwinButton size="small" variant="text" onClick={() => go("/settings")}
          sx={{ mt: phone ? "14px" : "20px", color: "#1E88E5", fontWeight: 650, px: 0 }}>‹ Settings</TwinButton>
        <Box sx={{ display: "grid", gap: "14px", mt: "10px" }}>{body}</Box>
      </Box>
    </Box>
  );

  switch (page) {
    case "planners": return sub("Planners", <>
      <SettingCard>
        <SettingRow label={plannerName} sub={sample ? "Local only" : "Synced"} />
      </SettingCard>
      <SettingCard>
        <SettingRow label="Planner name">
          <TextField size="small" value={plannerName} aria-label="Planner name"
            onChange={(e) => setPlannerName(e.target.value)}
            sx={{ width: 180, "& .MuiOutlinedInput-root": { borderRadius: "10px", backgroundColor: "var(--tw-paper)" },
              "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" } }} />
        </SettingRow>
      </SettingCard>
      <Typography sx={{ fontSize: 13, color: "var(--tw-faint)" }}>
        One planner in the twin. Extra planners and switching are not built yet.</Typography>
    </>);
    case "terms": return sub("Terms", <>
      <SettingCard>
        {terms.length === 0 && <SettingRow label="No terms yet" />}
        {terms.map((t) => (
          <SettingRow key={t.id} label={t.name}
            sub={`${String(t.start_date).slice(0, 10)} – ${String(t.end_date).slice(0, 10)}`}>
            {!sample && <TwinIconButton aria-label={`Delete ${t.name}`}
              onClick={() => { if (window.confirm(`Delete term ${t.name}?`)) deleteTerm.mutate(t.id, { onSuccess: () => notify("Term deleted"), onError: () => notify("Could not delete term") }); }}
              sx={{ color: "#D92D20" }}><DeleteOutlined sx={{ fontSize: 19 }} /></TwinIconButton>}
          </SettingRow>
        ))}
      </SettingCard>
      <SettingCard>
        <SettingRow label="New term">
          <TextField size="small" value={termName} aria-label="New term name" placeholder="Term name"
            onChange={(e) => setTermName(e.target.value)}
            sx={{ width: 160, "& .MuiOutlinedInput-root": { borderRadius: "10px", backgroundColor: "var(--tw-paper)" },
              "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" } }} />
          <TwinButton size="small" variant="text" disabled={!termName.trim()}
            onClick={() => {
              if (sample) { notify("Term created"); setTermName(""); return; }
              const todayStr = format(new Date(), "yyyy-MM-dd");
              createTerm.mutate({ name: termName.trim(), start_date: todayStr, end_date: todayStr } as never,
                { onSuccess: () => { notify("Term created"); setTermName(""); }, onError: () => notify("Could not create term") });
            }}
            sx={{ borderRadius: "999px", backgroundColor: "var(--tw-primary)", color: "var(--tw-on-primary)", fontWeight: 650, px: "16px" }}>Create</TwinButton>
        </SettingRow>
      </SettingCard>
    </>);
    case "timetable": return sub("Timetable", <>
      <SettingCard>
        <SettingRow label="Timetable" sub="Weekly classes" onClick={() => go("/timetable")} />
        <SettingRow label="New Class" onClick={() => ctx.openForm({ kind: "class" })} />
        <SettingRow label="Holidays" onClick={() => go("/holidays")} />
      </SettingCard>
      <Typography sx={{ fontSize: 13, color: "var(--tw-faint)" }}>
        Shared timetable link and join code are not built in the twin yet.</Typography>
    </>);
    case "calendar": return sub("Calendar", <>
      <SettingCard>
        <SettingRow label="Start of week">
          <Pick label="Start of week" value={startWeek} onChange={(v) => { setStartWeek(v); notify("Start of week saved"); }}
            options={[["sunday", "Sunday"], ["monday", "Monday"], ["saturday", "Saturday"]]} />
        </SettingRow>
      </SettingCard>
    </>);
    case "notifications": return sub("Notifications", <>
      <SettingCard>
        <SettingRow label="Class alerts"><Toggle label="Class alerts" value={classAlerts} onChange={setClassAlerts} /></SettingRow>
        <SettingRow label="Task reminders"><Toggle label="Task reminders" value={taskReminders} onChange={setTaskReminders} /></SettingRow>
        <SettingRow label="Daily summary"><Toggle label="Daily summary" value={dailySummary} onChange={setDailySummary} /></SettingRow>
        <SettingRow label="Alert timing">
          <Pick label="Alert timing" value={alertTiming} onChange={setAlertTiming}
            options={[["0", "At start"], ["5", "5 min before"], ["15", "15 min before"], ["60", "1 hour before"]]} />
        </SettingRow>
        <SettingRow label="Permission" sub={typeof Notification !== "undefined" ? Notification.permission : "Not supported"}>
          <TwinButton size="small" variant="text"
            onClick={async () => {
              if (typeof Notification === "undefined") { notify("Notifications not supported here"); return; }
              const p = await Notification.requestPermission();
              notify(`Notification permission: ${p}`);
            }}
            sx={{ borderRadius: "999px", backgroundColor: "var(--tw-paper)", color: "var(--tw-text)", fontWeight: 650, px: "14px" }}>Ask</TwinButton>
        </SettingRow>
      </SettingCard>
      <Typography sx={{ fontSize: 13, color: "var(--tw-faint)" }}>
        Delivery on this device is not verified. Settings save on this device.</Typography>
    </>);
    case "theme": return sub("Theme", <>
      <SettingCard>
        <SettingRow label="Appearance">
          <Box sx={{ display: "flex", gap: "8px" }} role="group" aria-label="Appearance">
            {([["system", "System"], ["light", "Light"], ["dark", "Dark"]] as const).map(([v, l]) => (
              <TwinButton key={v} size="small" variant="text" aria-pressed={ctx.appearance === v}
                onClick={() => { ctx.setMode(v); notify(`Appearance: ${l}`); }}
                sx={{ borderRadius: "10px", px: "14px", height: 40, fontWeight: 650,
                  border: ctx.appearance === v ? "2px solid #111111" : "2px solid transparent",
                  backgroundColor: v === "dark" ? "#2B2B2E" : "#FFFFFF",
                  color: v === "dark" ? "#FFFFFF" : "var(--tw-text)" }}>
                {v === "light" ? <LightModeOutlined sx={{ fontSize: 16, mr: "5px" }} />
                  : v === "dark" ? <DarkModeOutlined sx={{ fontSize: 16, mr: "5px" }} /> : null}{l}
              </TwinButton>
            ))}
          </Box>
        </SettingRow>
        <SettingRow label="Accent">
          <Box sx={{ display: "flex", gap: "8px" }} role="group" aria-label="Accent">
            {["#1E88E5", "#15803d", "#6C6CE5", "#F45D3A", "#111111"].map((c) => (
              <Box key={c} component="button" aria-label={`Accent ${c}`} aria-pressed={accent === c}
                onClick={() => { setAccent(c); notify("Accent saved"); }}
                sx={{ width: 30, height: 30, borderRadius: "50%", backgroundColor: c, cursor: "pointer", p: 0,
                  border: accent === c ? "3px solid #111111" : "3px solid transparent",
                  display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
                {accent === c && <Check sx={{ fontSize: 15 }} />}
              </Box>
            ))}
          </Box>
        </SettingRow>
        <SettingRow label="Language">
          <Pick label="Language" value={language} onChange={(v) => { setLanguage(v); notify("Language saved"); }}
            options={[["en", "English"], ["bn", "Bangla"]]} />
        </SettingRow>
      </SettingCard>
    </>);
    case "agenda": return sub("Agenda", <>
      <SettingCard>
        <SettingRow label="Sorting">
          <Pick label="Sorting" value={sort} onChange={setSort}
            options={[["date", "By date"], ["priority", "By priority"]]} />
        </SettingRow>
        <SettingRow label="Show completed"><Toggle label="Show completed" value={showCompleted} onChange={setShowCompleted} /></SettingRow>
        <SettingRow label="Upcoming layout">
          <Pick label="Upcoming layout" value={layout} onChange={setLayout}
            options={[["list", "List"], ["board", "Board"]]} />
        </SettingRow>
      </SettingCard>
    </>);
    case "attendance": return sub("Attendance", <>
      <SettingCard>
        <SettingRow label="Absent limit">
          <Pick label="Absent limit" value={absentLimit} onChange={setAbsentLimit}
            options={[["3", "3"], ["5", "5"], ["8", "8"], ["10", "10"], ["15", "15"]]} />
        </SettingRow>
        <SettingRow label="Attendance" onClick={() => go("/attendance")} />
      </SettingCard>
    </>);
    case "grades": return sub("Grades", <>
      <SettingCard>
        <SettingRow label="Grading system">
          <Pick label="Grading system" value={grading} onChange={setGrading}
            options={[["percentage", "Percentage"], ["letter", "Letter"], ["gpa", "GPA"]]} />
        </SettingRow>
        <SettingRow label="Grades" onClick={() => go("/grades")} />
      </SettingCard>
    </>);
    case "account": return sub("Account", <>
      <SettingCard>
        <SettingRow label={sample ? "Guest" : (user?.email ?? "Signed in")}
          sub={sample ? "Local only" : "Firebase Auth"} />
        <SettingRow label="Profile" onClick={() => go("/profile")} />
      </SettingCard>
      {!sample && (
        <TwinButton variant="text" startIcon={<LogoutOutlined />}
          onClick={() => setConfirmSignOut(true)}
          sx={{ height: 48, borderRadius: "999px", backgroundColor: "#FEF3F2", color: "#D92D20", fontWeight: 650 }}>
          Sign Out</TwinButton>
      )}
      <Dialog open={confirmSignOut} onClose={() => setConfirmSignOut(false)} aria-label="Sign out confirm"
        slotProps={{ paper: { sx: { borderRadius: "16px", width: 400, maxWidth: "calc(100vw - 32px)", p: "8px" } } }}>
        <Box sx={{ px: "16px", pt: "14px" }}>
          <Typography sx={{ fontSize: 17, fontWeight: 700 }}>Sign out?</Typography>
          <Typography sx={{ fontSize: 14, color: "var(--tw-text4)", mt: "6px" }}>Your planner data stays saved.</Typography>
        </Box>
        <Box sx={{ display: "flex", gap: "10px", p: "16px" }}>
          <TwinButton variant="text" onClick={() => setConfirmSignOut(false)}
            sx={{ flex: 1, height: 44, borderRadius: "999px", backgroundColor: "var(--tw-fill2)", color: "var(--tw-text)", fontWeight: 650 }}>Cancel</TwinButton>
          <TwinButton variant="text" onClick={async () => { setConfirmSignOut(false); try { await signOut(); go("/login"); } catch { notify("Sign out failed"); } }}
            sx={{ flex: 1, height: 44, borderRadius: "999px", backgroundColor: "#D92D20", color: "#FFFFFF", fontWeight: 650 }}>Sign Out</TwinButton>
        </Box>
      </Dialog>
      <Typography sx={{ fontSize: 13, color: "var(--tw-faint)" }}>
        Delete account is not in the twin. It stays a support action, not a tap.</Typography>
    </>);
    case "sync": return sub("Cloud Sync", <>
      <SettingCard>
        <SettingRow label={typeof navigator !== "undefined" && navigator.onLine ? "Online" : "Offline"}
          sub={lastSync ? `Last sync ${lastSync}` : "Not synced in this session"}>
          <CloudDoneOutlined sx={{ color: "#22C55E" }} />
        </SettingRow>
      </SettingCard>
      <TwinButton variant="text" startIcon={<SyncOutlined />}
        onClick={async () => {
          if (sample) { notify("Synced"); setLastSync(format(new Date(), "MMM d, h:mm a")); return; }
          try {
            await queryClient.refetchQueries();
            setLastSync(format(new Date(), "MMM d, h:mm a"));
            notify("Planner refreshed from cloud");
          } catch { notify("Sync failed. Check your connection."); }
        }}
        sx={{ height: 48, borderRadius: "999px", backgroundColor: "var(--tw-primary)", color: "var(--tw-on-primary)", fontWeight: 650 }}>
        Sync now</TwinButton>
      <Typography sx={{ fontSize: 13, color: "var(--tw-faint)" }}>
        Data saves to Neon as you edit. Sync now reloads the latest cloud copy.</Typography>
    </>);
    default: return (
      <Box>
        <Head phone={phone} title="Settings" />
        <Box sx={wrap(phone)}>
          <Box sx={{ textAlign: "center", mt: phone ? "18px" : "28px", mb: "18px" }}>
            <Box sx={{ width: 72, height: 72, borderRadius: "20px", backgroundColor: "#E6F6EC",
              display: "flex", alignItems: "center", justifyContent: "center", mx: "auto", color: "#15803d" }}>
              <SettingsOutlined sx={{ fontSize: 36 }} />
            </Box>
            <Typography sx={{ fontSize: 20, fontWeight: 750, color: "var(--tw-text)", mt: "12px" }}>{plannerName}</Typography>
            <Typography sx={{ fontSize: 13, color: "var(--tw-muted)" }}>{sample ? "Local only" : "Synced"}</Typography>
          </Box>
          <SettingCard>
            {SETTINGS_PAGES.map(([p, l, icon]) => (
              <SettingRow key={p} label={l} onClick={() => go(`/settings?page=${p}`)}>
                <Box sx={{ color: "var(--tw-muted)", display: "flex", order: -1 }}>{icon}</Box>
              </SettingRow>
            ))}
          </SettingCard>
          <SettingCard>
            <SettingRow label="Help" onClick={() => go("/whats-new")}>
              <Box sx={{ color: "var(--tw-muted)", display: "flex", order: -1 }}><HelpOutlined /></Box>
            </SettingRow>
          </SettingCard>
        </Box>
      </Box>
    );
  }
}

// ---------- Quick Open ----------
export function QuickOpen({ open, phone, sample, onClose, go, openForm, notify }: {
  open: boolean; phone: boolean; sample?: boolean; onClose: () => void;
  go: (p: string) => void; openForm: (r: TwinFormRequest) => void; notify: (m: string) => void;
}) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const tasksQ = useTasks(); const subjectsQ = useSubjects(); const classesQ = useClasses();
  useEffect(() => { if (open) { setQ(""); setActive(0); setTimeout(() => inputRef.current?.focus(), 60); } }, [open ]);
  const subjects = sample ? SAMPLE_SUBJECTS : (subjectsQ.data ?? []);
  const tasks = sample ? [{ id: "x1", title: "Business Research - CR-5" }] : (tasksQ.data ?? []);
  const classes = sample ? [] : (classesQ.data ?? []);
  type Row = { group: string; label: string; sub?: string; run: () => void };
  const rows: Row[] = useMemo(() => {
    const all: Row[] = [
      ...subjects.map((s) => ({ group: "Subjects", label: s.name, run: () => openForm({ kind: "subject", record: s as unknown as Record<string, unknown> }) })),
      ...tasks.map((t) => ({ group: "Tasks", label: t.title,
        run: () => openForm({ kind: "task", record: t as unknown as Record<string, unknown> }) })),
      ...classes.map((c) => ({ group: "Classes",
        label: `${subjects.find((s) => s.id === c.subject_id)?.name ?? "Class"} · ${c.start_time}`,
        run: () => openForm({ kind: "class", record: c as unknown as Record<string, unknown> }) })),
      ...([["New Homework", "task", "homework"], ["New Exam", "task", "exam"], ["New Reminder", "task", "reminder"],
        ["New Class", "class"], ["New Subject", "subject"], ["New Teacher", "teacher"],
        ["New Grade", "grade"], ["New Attendance", "attendance"], ["New Holiday", "holiday"]] as [string, TwinFormKind, string?][])
        .map(([l, k, tt]) => ({ group: "Actions", label: l, run: () => openForm({ kind: k, taskType: tt }) })),
      ...([["Upcoming", "/upcoming"], ["Calendar", "/calendar"], ["Timetable", "/timetable"],
        ["Grades", "/grades"], ["Subjects", "/subjects"], ["Attendance", "/attendance"],
        ["Holidays", "/holidays"], ["Teachers", "/teachers"], ["Attachments", "/attachments"],
        ["Settings", "/settings"]] as [string, string][])
        .map(([l, p]) => ({ group: "Go to", label: l, run: () => go(p) })),
    ];
    const needle = q.trim().toLowerCase();
    return needle ? all.filter((r) => r.label.toLowerCase().includes(needle)) : all.slice(0, 14);
  }, [q, subjects, tasks, classes]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;
  const pick = (r: Row) => { onClose(); r.run(); };
  let lastGroup = "";
  return (
    <Dialog open onClose={onClose} aria-label="Quick Open"
      slotProps={{ paper: { sx: { borderRadius: "14px", width: 620, maxWidth: "calc(100vw - 24px)",
        mt: phone ? "8dvh" : "12dvh", alignSelf: "flex-start", backgroundColor: "var(--tw-paper)" } },
        backdrop: { sx: { backgroundColor: "rgba(0,0,0,0.35)" } } }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "10px", px: "16px", height: 56,
        borderBottom: "1px solid var(--tw-border)" }}>
        <Search sx={{ color: "var(--tw-muted)" }} />
        <TextField inputRef={inputRef} value={q} placeholder="Search subjects, tasks, actions…"
          aria-label="Quick Open search" variant="standard" fullWidth
          onChange={(e) => { setQ(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === "Enter" && rows[active]) pick(rows[active]);
          }}
          slotProps={{ input: { disableUnderline: true, sx: { fontSize: 16 } } }} />
        <TwinIconButton aria-label="Close Quick Open" onClick={onClose}><Close sx={{ fontSize: 19 }} /></TwinIconButton>
      </Box>
      <Box sx={{ maxHeight: "56dvh", overflowY: "auto", py: "8px" }} role="listbox" aria-label="Results">
        {rows.length === 0 && (
          <Typography sx={{ fontSize: 14, color: "var(--tw-muted)", px: "18px", py: "18px" }}>No results for “{q}”</Typography>
        )}
        {rows.map((r, i) => {
          const head = r.group !== lastGroup ? r.group : null; lastGroup = r.group;
          return (
            <Box key={`${r.group}-${r.label}-${i}`}>
              {head && <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em",
                textTransform: "uppercase", color: "var(--tw-faint)", px: "18px", pt: "12px", pb: "4px" }}>{head}</Typography>}
              <Box component="button" role="option" aria-selected={i === active}
                onMouseEnter={() => setActive(i)} onClick={() => pick(r)}
                sx={{ display: "flex", alignItems: "center", width: "100%", height: 40, px: "18px",
                  border: 0, cursor: "pointer", font: "inherit", textAlign: "left", color: "inherit",
                  backgroundColor: i === active ? "var(--tw-fill2)" : "transparent" }}>
                <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 550, color: "var(--tw-text)" }}>{r.label}</Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
      <Box sx={{ px: "18px", py: "10px", borderTop: "1px solid var(--tw-border)" }}>
        <Typography sx={{ fontSize: 12, color: "var(--tw-faint)" }}>↑↓ move · Enter open · Esc close</Typography>
      </Box>
    </Dialog>
  );
}

// ---------- Onboarding ----------
export function Onboarding({ open, onClose, notify }: {
  open: boolean; onClose: () => void; notify: (m: string) => void;
}) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(() => localStorage.getItem("cd-twin-planner-name") ?? "My Planner");
  if (!open) return null;
  const finish = () => {
    localStorage.setItem("cd-twin-planner-name", name.trim() || "My Planner");
    localStorage.setItem("cd-twin-onboarded", "1");
    notify("Planner ready"); onClose();
  };
  const steps = [
    { title: "Welcome to Campus Duty", body: "Your classes, tasks, grades and attendance in one planner." },
    { title: "Name your planner", body: "You can change this later in Settings." },
    { title: "Stay on track", body: "Allow notifications for class alerts and task reminders. You can change this later." },
  ];
  return (
    <Dialog open onClose={finish} aria-label="Set up Campus Duty"
      slotProps={{ paper: { sx: { borderRadius: "20px", width: 560, maxWidth: "calc(100vw - 24px)", backgroundColor: "var(--tw-paper)" } } }}>
      <Box sx={{ px: "28px", pt: "30px", pb: "24px", textAlign: "center" }}>
        <Box sx={{ width: 64, height: 64, borderRadius: "18px", backgroundColor: "#E6F6EC", mx: "auto",
          display: "flex", alignItems: "center", justifyContent: "center", color: "#15803d" }}>
          <MenuBookOutlined sx={{ fontSize: 34 }} />
        </Box>
        <Typography sx={{ fontSize: 24, fontWeight: 750, color: "var(--tw-text)", mt: "18px" }}>{steps[step].title}</Typography>
        <Typography sx={{ fontSize: 15, color: "var(--tw-text5)", mt: "8px", lineHeight: 1.55 }}>{steps[step].body}</Typography>
        {step === 1 && (
          <TextField value={name} onChange={(e) => setName(e.target.value)} aria-label="Planner name"
            fullWidth sx={{ mt: "18px", "& .MuiOutlinedInput-root": { borderRadius: "12px", backgroundColor: "var(--tw-fill)" },
              "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" },
              "& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "#1E88E5" } }} />
        )}
        {step === 2 && (
          <TwinButton variant="text"
            onClick={async () => {
              if (typeof Notification !== "undefined") {
                const p = await Notification.requestPermission();
                notify(`Notification permission: ${p}`);
              } else notify("Notifications not supported here");
            }}
            sx={{ mt: "18px", height: 44, px: "20px", borderRadius: "999px", backgroundColor: "var(--tw-fill2)",
              color: "var(--tw-text)", fontWeight: 650 }}>Allow notifications</TwinButton>
        )}
        <Box sx={{ display: "flex", justifyContent: "center", gap: "7px", mt: "24px" }} aria-hidden="true">
          {steps.map((_, i) => (
            <Box key={i} sx={{ width: i === step ? 22 : 8, height: 8, borderRadius: "999px",
              backgroundColor: i === step ? "var(--tw-primary)" : "var(--tw-border)", transition: "width 200ms" }} />
          ))}
        </Box>
        <TwinButton variant="text" fullWidth
          onClick={() => step < 2 ? setStep(step + 1) : finish()}
          sx={{ mt: "18px", height: 50, borderRadius: "12px", backgroundColor: "var(--tw-primary)",
            color: "var(--tw-on-primary)", fontSize: 16, fontWeight: 700, "&:hover": { backgroundColor: "var(--tw-text)" } }}>
          {step === 0 ? "Let's Start" : step === 1 ? "Continue" : "Start Planning"}
        </TwinButton>
        <TwinButton variant="text" fullWidth onClick={finish}
          sx={{ mt: "6px", height: 42, color: "var(--tw-muted)", fontWeight: 600 }}>Not Now</TwinButton>
      </Box>
    </Dialog>
  );
}
