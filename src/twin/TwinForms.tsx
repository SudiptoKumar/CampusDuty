import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box, Checkbox, Dialog, Drawer, FormControlLabel, MenuItem, Switch, Typography,
} from "@mui/material";
import { Add, Check, Close, ContentCopyOutlined, DeleteOutlined, MoreHoriz } from "@mui/icons-material";
import { format } from "date-fns";
import {
  TwinButton, TwinIconButton, TwinMenu, TwinMenuItem, TwinSelect, TwinTextField,
} from "./primitives";
import { useCreateTask, useUpdateTask, useDeleteTask } from "@/hooks/useTasks";
import { useCreateClass, useUpdateClass, useDeleteClass } from "@/hooks/useClasses";
import { useCreateSubject, useUpdateSubject, useDeleteSubject } from "@/hooks/useSubjects";
import { useCreateTeacher, useUpdateTeacher, useDeleteTeacher } from "@/hooks/useTeachers";
import { useCreateGrade, useUpdateGrade, useDeleteGrade } from "@/hooks/useGrades";
import { useCreateAttendance, useUpdateAttendance, useDeleteAttendance } from "@/hooks/useAttendance";
import { useCreateHoliday, useUpdateHoliday, useDeleteHoliday } from "@/hooks/useHolidays";
import { useCreateTerm } from "@/hooks/useTerms";
import { useSetClassTeachers, useClassTeachers } from "@/hooks/useClassTeachers";

export type TwinFormKind = "task" | "class" | "subject" | "teacher" | "grade" | "attendance" | "holiday";
export interface TwinFormRequest {
  kind: TwinFormKind;
  record?: Record<string, unknown> | null;
  date?: Date;
  taskType?: string;
}
interface Option { id: string; name: string; color?: string }

const TITLES: Record<TwinFormKind, string> = {
  task: "Task", class: "Class", subject: "Subject", teacher: "Teacher",
  grade: "Grade", attendance: "Attendance", holiday: "Holiday",
};
const COLORS = ["#F45D3A", "#6C6CE5", "#29B6F6", "#C86DD7", "#F59E0B", "#22C55E", "#15803d", "#111111"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const str = (v: unknown, d = "") => (v === null || v === undefined ? d : String(v));
const today = () => format(new Date(), "yyyy-MM-dd");

function defaults(req: TwinFormRequest): Record<string, string> {
  const r = req.record ?? {};
  const date = req.date ? format(req.date, "yyyy-MM-dd") : today();
  const base: Record<TwinFormKind, Record<string, string>> = {
    task: { type: req.taskType ?? "homework", title: "", subject_id: "", due_date: date, due_time: "",
      remind_minutes: "", recurrence_rule: "", priority: "medium", category: "", duration_minutes: "",
      notes: "", link: "", subtask: "", is_completed: "false" },
    class: { subject_id: "", new_subject: "", day: String((req.date ?? new Date()).getDay()),
      start_time: "09:00", end_time: "09:55", room: "", type: "lecture", recurrence: "weekly",
      teacher_id: "", notes: "" },
    subject: { name: "", color: COLORS[1], room: "", teacher_id: "" },
    teacher: { first_name: "", last_name: "", email: "", phone: "", office_hours: "", website: "", address: "" },
    grade: { subject_id: "", term_id: "", new_term: "", title: "", value: "", max_score: "100",
      type: "written", weight: "1", date, notes: "" },
    attendance: { subject_id: "", status: "present", date, excused: "false", notes: "" },
    holiday: { name: "", start_date: date, end_date: date, push_schedule: "false", notes: "" },
  };
  const out = { ...base[req.kind] };
  for (const k of Object.keys(out)) {
    if (r[k] !== undefined && r[k] !== null) out[k] = String(r[k]).slice(0, k.endsWith("_time") ? 5 : undefined);
  }
  if (req.kind === "task" && r.notes) {
    const lines = str(r.notes).split("\n");
    const li = lines.findIndex((l) => l.startsWith("Link: https://"));
    if (li >= 0) { out.link = lines[li].slice(6).trim(); lines.splice(li, 1); out.notes = lines.join("\n"); }
  }
  if (req.kind === "grade" && r.notes) {
    const lines = str(r.notes).split("\n");
    out.title = lines[0] ?? ""; out.notes = lines.slice(1).join("\n");
  }
  return out;
}

function validate(kind: TwinFormKind, f: Record<string, string>): Record<string, string> {
  const e: Record<string, string> = {};
  const req = (k: string, label: string) => { if (!f[k]?.trim()) e[k] = `${label} is required`; };
  if (kind === "task") { req("title", "Title"); req("due_date", "Date");
    if (f.link && !/^https:\/\//i.test(f.link.trim())) e.link = "Link must start with https://";
    if (f.duration_minutes && !(Number(f.duration_minutes) > 0)) e.duration_minutes = "Duration must be positive"; }
  if (kind === "class") { if (!f.subject_id && !f.new_subject.trim()) e.subject_id = "Subject is required";
    req("start_time", "Start"); req("end_time", "End");
    if (f.start_time && f.end_time && f.end_time <= f.start_time) e.end_time = "End must be after start"; }
  if (kind === "subject") req("name", "Name");
  if (kind === "teacher") { req("first_name", "First name"); req("last_name", "Last name");
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = "Enter a valid email";
    if (f.website && !/^https:\/\//i.test(f.website.trim())) e.website = "Website must start with https://"; }
  if (kind === "grade") { req("subject_id", "Subject");
    if (!f.term_id && !f.new_term.trim()) e.term_id = "Term is required";
    if (f.value === "" || Number.isNaN(Number(f.value))) e.value = "Grade is required";
    if (Number(f.value) < 0) e.value = "Grade cannot be negative";
    if (!(Number(f.max_score) > 0)) e.max_score = "Max score must be positive";
    if (Number(f.value) > Number(f.max_score)) e.value = "Grade cannot exceed max score";
    if (!(Number(f.weight) > 0)) e.weight = "Weight must be positive"; req("date", "Date"); }
  if (kind === "attendance") { req("subject_id", "Subject"); req("date", "Date"); }
  if (kind === "holiday") { req("name", "Name"); req("start_date", "Start"); req("end_date", "End");
    if (f.start_date && f.end_date && f.end_date < f.start_date) e.end_date = "End must be on or after start"; }
  return e;
}

const fieldSx = {
  "& .MuiOutlinedInput-root": { borderRadius: "12px", backgroundColor: "var(--tw-fill)", fontSize: 15, minHeight: 48 },
  "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" },
  "& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline": { borderColor: "#DDDDDD" },
  "& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "#1E88E5", borderWidth: 1.5 },
  "& .MuiInputLabel-root": { fontSize: 13, fontWeight: 600, color: "var(--tw-text4)" },
} as const;

export default function TwinForm({ request, phone, sample, subjects, teachers, terms, onClose, notify }: {
  request: TwinFormRequest | null; phone: boolean; sample?: boolean;
  subjects: Option[]; teachers: Option[]; terms: Option[];
  onClose: () => void; notify: (m: string) => void;
}) {
  const [f, setF] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "discard" | "delete">(null);
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const initial = useRef("");
  const createTask = useCreateTask(); const updateTask = useUpdateTask(); const deleteTask = useDeleteTask();
  const createClass = useCreateClass(); const updateClass = useUpdateClass(); const deleteClass = useDeleteClass();
  const createSubject = useCreateSubject(); const updateSubject = useUpdateSubject(); const deleteSubject = useDeleteSubject();
  const createTeacher = useCreateTeacher(); const updateTeacher = useUpdateTeacher(); const deleteTeacher = useDeleteTeacher();
  const createGrade = useCreateGrade(); const updateGrade = useUpdateGrade(); const deleteGrade = useDeleteGrade();
  const createAtt = useCreateAttendance(); const updateAtt = useUpdateAttendance(); const deleteAtt = useDeleteAttendance();
  const createHol = useCreateHoliday(); const updateHol = useUpdateHoliday(); const deleteHol = useDeleteHoliday();
  const createTerm = useCreateTerm(); const setClassTeachers = useSetClassTeachers();
  const classTeachersQ = useClassTeachers(
    request?.kind === "class" && request.record?.id ? String(request.record.id) : undefined);
  const loadedTeacher = useRef<string | null>(null);
  useEffect(() => {
    if (request?.kind !== "class" || !request.record?.id || !classTeachersQ.data) return;
    const tid = String((classTeachersQ.data[0] as { teacher_id?: string } | undefined)?.teacher_id ?? "");
    loadedTeacher.current = tid;
    setF((prev) => {
      if (prev.teacher_id) return prev;
      const next = { ...prev, teacher_id: tid };
      initial.current = JSON.stringify(next);
      return next;
    });
  }, [classTeachersQ.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!request) return;
    const d = defaults(request);
    if (request.kind === "grade" && !d.term_id && terms.length) d.term_id = terms[0].id;
    setF(d); initial.current = JSON.stringify(d);
    setErrors({}); setBanner(""); setConfirm(null); setBusy(false);
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => JSON.stringify(f) !== initial.current, [f]);
  if (!request) return null;
  const kind = request.kind;
  const editing = Boolean(request.record?.id);
  const set = (k: string, v: string) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => ({ ...p, [k]: "" })); };
  const tryClose = () => { if (busy) return; if (dirty) setConfirm("discard"); else onClose(); };

  const payload = (): Record<string, unknown> => {
    const n = (v: string) => (v === "" ? null : Number(v));
    const s = (v: string) => (v.trim() === "" ? null : v.trim());
    switch (kind) {
      case "task": return { type: f.type, title: f.title.trim(), subject_id: s(f.subject_id),
        due_date: f.due_date, due_time: s(f.due_time), remind_minutes: n(f.remind_minutes),
        recurrence_rule: s(f.recurrence_rule), priority: f.priority, category: s(f.category),
        duration_minutes: n(f.duration_minutes),
        notes: [f.notes.trim(), f.link.trim() ? `Link: ${f.link.trim()}` : ""].filter(Boolean).join("\n") || null,
        is_completed: f.is_completed === "true",
        attachments: Array.isArray(request.record?.attachments) ? request.record.attachments : [],
        subtasks: [...(Array.isArray(request.record?.subtasks) ? request.record.subtasks as unknown[] : []),
          ...(f.subtask.trim() ? [{ id: crypto.randomUUID(), title: f.subtask.trim(), is_completed: false }] : [])] };
      case "class": return { subject_id: f.subject_id, day: Number(f.day), start_time: f.start_time,
        end_time: f.end_time, room: s(f.room), type: f.type, recurrence: f.recurrence, notes: s(f.notes) };
      case "subject": return { name: f.name.trim(), color: f.color, room: s(f.room), teacher_id: s(f.teacher_id) };
      case "teacher": return { first_name: f.first_name.trim(), last_name: f.last_name.trim(),
        email: s(f.email), phone: s(f.phone), office_hours: s(f.office_hours),
        website: s(f.website), address: s(f.address) };
      case "grade": return { subject_id: f.subject_id, term_id: f.term_id, value: Number(f.value),
        max_score: Number(f.max_score), type: f.type, weight: Number(f.weight), date: f.date,
        notes: [f.title.trim(), f.notes.trim()].filter(Boolean).join("\n") || null };
      case "attendance": return { subject_id: f.subject_id, status: f.status, date: f.date,
        excused: f.excused === "true", notes: s(f.notes) };
      case "holiday": return { name: f.name.trim(), start_date: f.start_date, end_date: f.end_date,
        push_schedule: f.push_schedule === "true", notes: s(f.notes) };
    }
  };

  const run = async (duplicate = false) => {
    const e = validate(kind, f); setErrors(e);
    if (Object.values(e).some(Boolean)) { setBanner("Fix the highlighted fields"); return; }
    if (sample) { notify(`${TITLES[kind]} ${duplicate ? "duplicated" : editing ? "saved" : "created"}`); onClose(); return; }
    setBusy(true); setBanner("");
    try {
      const p = payload();
      if (kind === "class" && !p.subject_id && f.new_subject.trim()) {
        const created = await createSubject.mutateAsync({ name: f.new_subject.trim(), color: COLORS[1] } as never) as { id: string };
        p.subject_id = created.id;
      }
      if (kind === "grade" && !p.term_id && f.new_term.trim()) {
        const created = await createTerm.mutateAsync({ name: f.new_term.trim(),
          start_date: f.date, end_date: f.date } as never) as { id: string };
        p.term_id = created.id;
      }
      const id = str(request.record?.id);
      const create = { task: createTask, class: createClass, subject: createSubject, teacher: createTeacher,
        grade: createGrade, attendance: createAtt, holiday: createHol }[kind];
      const update = { task: updateTask, class: updateClass, subject: updateSubject, teacher: updateTeacher,
        grade: updateGrade, attendance: updateAtt, holiday: updateHol }[kind];
      let savedId = id;
      if (editing && !duplicate) await update.mutateAsync({ id, ...p } as never);
      else { const saved = await create.mutateAsync(p as never) as { id?: string }; savedId = saved?.id ?? ""; }
      if (kind === "class" && savedId && (!editing || duplicate ||
          (loadedTeacher.current !== null && loadedTeacher.current !== f.teacher_id))) {
        await setClassTeachers.mutateAsync({ classId: savedId,
          teacherIds: f.teacher_id ? [f.teacher_id] : [] });
      }
      notify(`${TITLES[kind]} ${duplicate ? "duplicated" : editing ? "saved" : "created"}`);
      onClose();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : `Could not save ${TITLES[kind].toLowerCase()}`);
    } finally { setBusy(false); }
  };

  const doDelete = async () => {
    if (sample) { notify(`${TITLES[kind]} deleted`); onClose(); return; }
    setBusy(true);
    try {
      const del = { task: deleteTask, class: deleteClass, subject: deleteSubject, teacher: deleteTeacher,
        grade: deleteGrade, attendance: deleteAtt, holiday: deleteHol }[kind];
      await del.mutateAsync(str(request.record?.id) as never);
      notify(`${TITLES[kind]} deleted`); onClose();
    } catch (err) {
      setConfirm(null);
      setBanner(err instanceof Error ? err.message : "Could not delete");
    } finally { setBusy(false); }
  };

  const text = (k: string, label: string, extra: Record<string, unknown> = {}) => (
    <TwinTextField key={k} label={label} value={f[k] ?? ""} fullWidth sx={fieldSx}
      error={Boolean(errors[k])} helperText={errors[k] || undefined}
      onChange={(e) => set(k, e.target.value)}
      slotProps={{ inputLabel: { shrink: true } }} {...extra} />
  );
  const select = (k: string, label: string, options: [string, string][]) => (
    <Box key={k}>
      <Typography sx={{ fontSize: 13, fontWeight: 600, color: "var(--tw-text4)", mb: "5px" }}>{label}</Typography>
      <TwinSelect value={f[k] ?? ""} fullWidth aria-label={label} displayEmpty
        error={Boolean(errors[k])} onChange={(e) => set(k, String(e.target.value))}
        sx={{ borderRadius: "12px", backgroundColor: "var(--tw-fill)", fontSize: 15, minHeight: 48,
          "& .MuiOutlinedInput-notchedOutline": { borderColor: errors[k] ? "#D92D20" : "transparent" } }}>
        {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
      </TwinSelect>
      {errors[k] && <Typography sx={{ fontSize: 12, color: "#D92D20", mt: "4px" }}>{errors[k]}</Typography>}
    </Box>
  );
  const chips = (k: string, label: string, options: [string, string][]) => (
    <Box key={k}>
      <Typography sx={{ fontSize: 13, fontWeight: 600, color: "var(--tw-text4)", mb: "6px" }}>{label}</Typography>
      <Box sx={{ display: "flex", gap: "6px", flexWrap: "wrap" }} role="group" aria-label={label}>
        {options.map(([v, l]) => (
          <TwinButton key={v} size="small" variant="text" aria-pressed={f[k] === v}
            onClick={() => set(k, v)}
            sx={{ borderRadius: "999px", px: "14px", height: 36, fontSize: 14, fontWeight: 600,
              backgroundColor: f[k] === v ? "var(--tw-primary)" : "var(--tw-fill2)",
              color: f[k] === v ? "var(--tw-on-primary)" : "var(--tw-text2)",
              "&:hover": { backgroundColor: f[k] === v ? "var(--tw-primary)" : "var(--tw-selected)" } }}>{l}</TwinButton>
        ))}
      </Box>
      {errors[k] && <Typography sx={{ fontSize: 12, color: "#D92D20", mt: "4px" }}>{errors[k]}</Typography>}
    </Box>
  );
  const toggle = (k: string, label: string) => (
    <FormControlLabel key={k} label={label}
      sx={{ ml: 0, justifyContent: "space-between", width: "100%",
        "& .MuiFormControlLabel-label": { fontSize: 15, fontWeight: 550, color: "var(--tw-text)" } }}
      labelPlacement="start"
      control={<Switch checked={f[k] === "true"} onChange={(e) => set(k, String(e.target.checked))}
        slotProps={{ input: { "aria-label": label } }} />} />
  );
  const subjectOptions: [string, string][] = [["", "None"], ...subjects.map((s) => [s.id, s.name] as [string, string])];
  const teacherOptions: [string, string][] = [["", "None"], ...teachers.map((t) => [t.id, t.name] as [string, string])];

  const fields = () => {
    switch (kind) {
      case "task": return <>
        {chips("type", "Kind", [["homework", "Homework"], ["exam", "Exam"], ["reminder", "Reminder"], ["assignment", "Assignment"]])}
        {text("title", "Title *", { autoFocus: true, placeholder: "What needs doing?" })}
        {select("subject_id", "Subject", subjectOptions)}
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {text("due_date", "Date *", { type: "date" })}{text("due_time", "Time", { type: "time" })}
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {select("remind_minutes", "Remind me", [["", "No reminder"], ["0", "At due time"], ["15", "15 min before"],
            ["60", "1 hour before"], ["1440", "1 day before"]])}
          {select("recurrence_rule", "Repeat", [["", "Never"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]])}
        </Box>
        {chips("priority", "Priority", [["low", "Low"], ["medium", "Medium"], ["high", "High"]])}
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {text("category", "Category")}{text("duration_minutes", "Duration (min)", { type: "number" })}
        </Box>
        {text("link", "Attach link", { placeholder: "https://…" })}
        {text("subtask", "Subtask")}
        {text("notes", "Notes", { multiline: true, minRows: 2 })}
        {editing && <FormControlLabel label="Completed" sx={{ ml: 0 }}
          control={<Checkbox checked={f.is_completed === "true"}
            onChange={(e) => set("is_completed", String(e.target.checked))} />} />}
      </>;
      case "class": return <>
        {select("subject_id", "Subject *", subjectOptions)}
        {!f.subject_id && text("new_subject", "Or new subject name")}
        {chips("day", "Day", DAYS.map((d, i) => [String(i), d] as [string, string]))}
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {text("start_time", "Start *", { type: "time" })}{text("end_time", "End *", { type: "time" })}
        </Box>
        {text("room", "Room")}
        {select("teacher_id", "Teacher", teacherOptions)}
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {select("type", "Type", [["lecture", "Lecture"], ["lab", "Lab"], ["seminar", "Seminar"], ["tutorial", "Tutorial"]])}
          {select("recurrence", "Repeat", [["weekly", "Weekly"], ["biweekly", "Every 2 weeks"], ["custom", "Custom"]])}
        </Box>
        {text("notes", "Notes", { multiline: true, minRows: 2 })}
      </>;
      case "subject": return <>
        {text("name", "Name *", { autoFocus: true })}
        <Box>
          <Typography sx={{ fontSize: 13, fontWeight: 600, color: "var(--tw-text4)", mb: "6px" }}>Color</Typography>
          <Box sx={{ display: "flex", gap: "10px", flexWrap: "wrap" }} role="group" aria-label="Color">
            {COLORS.map((c) => (
              <Box key={c} component="button" aria-label={`Color ${c}`} aria-pressed={f.color === c}
                onClick={() => set("color", c)}
                sx={{ width: 34, height: 34, borderRadius: "50%", backgroundColor: c, cursor: "pointer",
                  border: f.color === c ? "3px solid #111111" : "3px solid transparent",
                  display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", p: 0 }}>
                {f.color === c && <Check sx={{ fontSize: 17 }} />}
              </Box>
            ))}
          </Box>
        </Box>
        {text("room", "Room")}
        {select("teacher_id", "Teacher", teacherOptions)}
      </>;
      case "teacher": return <>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {text("first_name", "First name *", { autoFocus: true })}{text("last_name", "Last name *")}
        </Box>
        {text("email", "Email", { type: "email" })}
        {text("phone", "Phone", { type: "tel" })}
        {text("office_hours", "Room / office hours")}
        {text("website", "Website")}
        {text("address", "Address / notes", { multiline: true, minRows: 2 })}
      </>;
      case "grade": return <>
        {select("subject_id", "Subject *", subjectOptions)}
        {terms.length > 0
          ? select("term_id", "Term *", terms.map((t) => [t.id, t.name] as [string, string]))
          : text("new_term", "New term name *")}
        {text("title", "Title")}
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
          {text("value", "Grade *", { type: "number" })}
          {text("max_score", "Max score", { type: "number" })}
          {text("weight", "Weight", { type: "number" })}
        </Box>
        {chips("type", "Category", [["written", "Written"], ["oral", "Oral"], ["project", "Practical"], ["participation", "Participation"]])}
        {text("date", "Date *", { type: "date" })}
        {text("notes", "Notes", { multiline: true, minRows: 2 })}
      </>;
      case "attendance": return <>
        {select("subject_id", "Subject *", subjectOptions)}
        {chips("status", "Status", [["present", "Present"], ["absent", "Absent"], ["tardy", "Late"], ["left_early", "Left early"]])}
        {text("date", "Date *", { type: "date" })}
        {toggle("excused", "Excused")}
        {text("notes", "Notes", { multiline: true, minRows: 2 })}
      </>;
      case "holiday": return <>
        {text("name", "Name *", { autoFocus: true })}
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {text("start_date", "Start *", { type: "date" })}{text("end_date", "End *", { type: "date" })}
        </Box>
        {toggle("push_schedule", "Push schedule")}
        {text("notes", "Notes", { multiline: true, minRows: 2 })}
      </>;
    }
  };

  const body = (
    <Box sx={{ display: "flex", flexDirection: "column", maxHeight: phone ? "92dvh" : "86dvh" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "8px", px: phone ? "20px" : "24px", pt: phone ? "18px" : "20px", pb: "12px" }}>
        <Typography component="h2" sx={{ fontSize: phone ? 20 : 18, fontWeight: 700, color: "var(--tw-text)", flex: 1 }}>
          {editing ? "Edit" : "New"} {TITLES[kind]}
        </Typography>
        {editing && (
          <TwinIconButton aria-label="More actions" onClick={(e) => setMenu(e.currentTarget)}
            sx={{ width: 38, height: 38, borderRadius: "50%", backgroundColor: "var(--tw-fill2)" }}>
            <MoreHoriz sx={{ fontSize: 20, color: "var(--tw-text2)" }} />
          </TwinIconButton>
        )}
        <TwinIconButton aria-label="Close" onClick={tryClose}
          sx={{ width: 38, height: 38, borderRadius: "50%", backgroundColor: "var(--tw-fill2)" }}>
          <Close sx={{ fontSize: 19, color: "var(--tw-text2)" }} />
        </TwinIconButton>
      </Box>
      <Box sx={{ overflowY: "auto", px: phone ? "20px" : "24px", pb: "16px", display: "grid", gap: "14px" }}>
        {banner && (
          <Typography role="alert" sx={{ fontSize: 14, fontWeight: 600, color: "#B42318",
            backgroundColor: "#FEF3F2", borderRadius: "12px", px: "14px", py: "10px" }}>{banner}</Typography>
        )}
        {fields()}
      </Box>
      <Box sx={{ display: "flex", gap: "10px", px: phone ? "20px" : "24px", py: "14px",
        borderTop: "1px solid var(--tw-border)", backgroundColor: "var(--tw-paper)" }}>
        <TwinButton variant="text" onClick={tryClose} disabled={busy}
          sx={{ flex: 1, height: 48, borderRadius: "999px", backgroundColor: "var(--tw-fill2)",
            color: "var(--tw-text)", fontSize: 15, fontWeight: 650 }}>Cancel</TwinButton>
        <TwinButton variant="text" onClick={() => run()} disabled={busy}
          startIcon={busy ? undefined : <Add sx={{ fontSize: 18 }} />}
          sx={{ flex: 1, height: 48, borderRadius: "999px", backgroundColor: "var(--tw-primary)",
            color: "var(--tw-on-primary)", fontSize: 15, fontWeight: 650,
            "&:hover": { backgroundColor: "var(--tw-text)" },
            "&.Mui-disabled": { backgroundColor: "var(--tw-faint)", color: "var(--tw-on-primary)" } }}>
          {busy ? "Saving…" : editing ? "Save" : "Create"}
        </TwinButton>
      </Box>
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        {(kind === "task" || kind === "class") && (
          <TwinMenuItem onClick={() => { setMenu(null); run(true); }}>
            <ContentCopyOutlined sx={{ fontSize: 17, mr: "10px" }} />Duplicate
          </TwinMenuItem>
        )}
        <TwinMenuItem sx={{ color: "#D92D20" }} onClick={() => { setMenu(null); setConfirm("delete"); }}>
          <DeleteOutlined sx={{ fontSize: 17, mr: "10px" }} />Delete
        </TwinMenuItem>
      </TwinMenu>
      <Dialog open={Boolean(confirm)} onClose={() => setConfirm(null)} aria-label="Confirm"
        slotProps={{ paper: { sx: { borderRadius: "16px", width: 400, maxWidth: "calc(100vw - 32px)", p: "8px" } } }}>
        <Box sx={{ px: "16px", pt: "14px" }}>
          <Typography sx={{ fontSize: 17, fontWeight: 700, color: "var(--tw-text)" }}>
            {confirm === "delete" ? `Delete this ${TITLES[kind].toLowerCase()}?` : "Discard changes?"}
          </Typography>
          <Typography sx={{ fontSize: 14, color: "var(--tw-text4)", mt: "6px" }}>
            {confirm === "delete" ? "This cannot be undone." : "Your edits have not been saved."}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: "10px", p: "16px" }}>
          <TwinButton variant="text" onClick={() => setConfirm(null)} disabled={busy}
            sx={{ flex: 1, height: 44, borderRadius: "999px", backgroundColor: "var(--tw-fill2)", color: "var(--tw-text)", fontWeight: 650 }}>
            {confirm === "delete" ? "Cancel" : "Keep editing"}
          </TwinButton>
          <TwinButton variant="text" disabled={busy}
            onClick={() => confirm === "delete" ? doDelete() : onClose()}
            sx={{ flex: 1, height: 44, borderRadius: "999px", backgroundColor: "#D92D20", color: "#FFFFFF",
              fontWeight: 650, "&:hover": { backgroundColor: "#B42318" } }}>
            {confirm === "delete" ? "Delete" : "Discard"}
          </TwinButton>
        </Box>
      </Dialog>
    </Box>
  );

  return phone ? (
    <Drawer anchor="bottom" open onClose={tryClose} aria-label={`${editing ? "Edit" : "New"} ${TITLES[kind]}`}
      slotProps={{ paper: { sx: { borderRadius: "20px 20px 0 0", backgroundColor: "var(--tw-paper)" } } }}>
      {body}
    </Drawer>
  ) : (
    <Dialog open onClose={tryClose} aria-label={`${editing ? "Edit" : "New"} ${TITLES[kind]}`}
      slotProps={{ paper: { sx: { borderRadius: "16px", width: 600, maxWidth: "calc(100vw - 32px)", backgroundColor: "var(--tw-paper)" } } }}>
      {body}
    </Dialog>
  );
}
