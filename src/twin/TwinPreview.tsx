import { useMemo, useState } from "react";
import "@fontsource-variable/nunito";
export const TWIN_FONTS: Record<string,string> = {
  nunito: "'Nunito Variable', Nunito, sans-serif",
  "nunito-sans": "'Nunito Sans Variable', 'Nunito Sans', sans-serif",
  quicksand: "'Quicksand Variable', Quicksand, sans-serif",
  cabin: "'Cabin Variable', Cabin, sans-serif",
  karla: "'Karla Variable', Karla, sans-serif",
  rubik: "'Rubik Variable', Rubik, sans-serif",
  assistant: "'Assistant Variable', Assistant, sans-serif",
  heebo: "'Heebo Variable', Heebo, sans-serif",
  hind: "Hind, sans-serif", barlow: "Barlow, sans-serif",
  fira: "'Fira Sans', sans-serif", pt: "'PT Sans', sans-serif", ubuntu: "Ubuntu, sans-serif",
  roboto: "'Roboto Variable', Roboto, sans-serif",
  "open-sans": "'Open Sans Variable', 'Open Sans', sans-serif",
  "noto-sans": "'Noto Sans Variable', 'Noto Sans', sans-serif",
  instrument: "'Instrument Sans Variable', 'Instrument Sans', sans-serif",
  "roboto-flex": "'Roboto Flex Variable', 'Roboto Flex', sans-serif",
  sf: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif",
};
import {
  Box, Checkbox, CssBaseline, IconButton, List, MenuItem, ThemeProvider, Typography, useMediaQuery,
} from "@mui/material";
import {
  Add, Assignment, CalendarMonth, Check, ChevronRight, Close, DarkMode, EventNote, ExpandMore, FolderOpen,
  CalendarMonthOutlined, CheckBox, CheckBoxOutlineBlank, CheckCircle, CircleOutlined, FormatListBulleted, GridView, HolidayVillage, Home, HomeOutlined, LightMode, MenuBook, MoreHoriz, Person, School, Search, TableChartOutlined, ViewWeekOutlined,
  Settings, SettingsOutlined, TableChart, ViewColumn, ViewList, ViewModule, ViewModuleOutlined, GridViewOutlined, UnfoldMore, EditNoteOutlined, HelpOutlined, Login, ViewSidebarOutlined, EmojiEventsOutlined, MenuBookOutlined, AssignmentOutlined, BeachAccessOutlined, PersonOutlined, AttachFile,
} from "@mui/icons-material";
import { createTwinTheme, twinTokens, type TwinMode } from "./theme";
import TwinAppImpl from "./TwinApp";
const requireTwinApp = () => TwinAppImpl;
import {
  DialogActions, DialogContent, DialogTitle, NavRow, PastelCard, SectionLabel, SettingsCard, SettingsRow,
  TwinBottomAction, TwinBottomNavigation, TwinButton, TwinChip, TwinDialog, TwinDrawer, TwinIconButton,
  TwinMenu, TwinMenuItem, TwinPopover, TwinSelect, TwinSkeleton, TwinSnackbar, TwinSwitch, TwinTab,
  TwinTabs, TwinTextField, TwinToggle, TwinToggleGroup,
} from "./primitives";

// Thin outline icons (1.5 stroke) matching reference nav/topbar, own paths.
const Thin = ({ d, size = 24, stroke = "1.6" }: { d: React.ReactNode; size?: number; stroke?: string }) => (
  <svg width={size} height={size} style={{ width: size, height: size, flexShrink: 0, display: "block" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ThinHome = () => <Thin stroke="1.9" size={27} d={<><path d="M2.8 11.2 12 3.8l9.2 7.4" /><path d="M4.8 9.6V19.2A1.6 1.6 0 0 0 6.4 20.8h11.2a1.6 1.6 0 0 0 1.6-1.6V9.6" /><path d="M9.2 20.8v-4.4a2.8 2.8 0 0 1 5.6 0v4.4" /></>} />;
const ThinCalendar = () => <Thin stroke="1.8" size={26} d={<><rect x="3.5" y="5" width="17" height="16" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4M7.5 14h.01M12 14h.01M16.5 14h.01M7.5 17.5h.01M12 17.5h.01" strokeWidth="2" /></>} />;
const ThinTimetable = () => <Thin stroke="1.8" size={25} d={<><rect x="4" y="4.5" width="16" height="16" rx="1.8" /><path d="M4 9.2h16M4 14.8h16M9.3 4.5v16M14.7 4.5v16" /></>} />;
const ThinBrowse = () => <Thin stroke="1.8" size={25} d={<><rect x="4.8" y="4.8" width="5.8" height="5.8" rx="1.4" /><rect x="13.4" y="4.8" width="5.8" height="5.8" rx="1.4" /><rect x="4.8" y="13.4" width="5.8" height="5.8" rx="1.4" /><rect x="13.4" y="13.4" width="5.8" height="5.8" rx="1.4" /></>} />;
const ThinSearch = () => <Thin size={23} stroke="1.6" d={<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>} />;
const ThinGear = () => <Thin size={21} stroke="1.5" d={<><circle cx="12" cy="12" r="3" />{[0,45,90,135,180,225,270,315].map((a) => <path key={a} d="M12 3.2v2.6" strokeWidth="2.1" transform={`rotate(${a} 12 12)`} />)}<circle cx="12" cy="12" r="5.6" /></>} />;
const ThinList = () => <Thin size={22} stroke="1.6" d={<><path d="M9.5 6h10M9.5 12h10M9.5 18h10" /><path d="M4.8 6h.01M4.8 12h.01M4.8 18h.01" strokeWidth="2.6" /></>} />;
const ThinBoard = () => <Thin size={23} stroke="2" d={<><rect x="4.5" y="5" width="15" height="14" rx="1.4" /><path d="M9.5 5v14M14.5 5v14" /></>} />;
const ThinDots = () => <Thin size={20} d={<><path d="M4.8 12h.01M12 12h.01M19.2 12h.01" strokeWidth="2.8" /></>} />;
const ThinChevron = () => <Thin size={18} stroke="2.2" d={<path d="m6 9 6 6 6-6" />} />;
const ThinPlus = ({ size = 20 }: { size?: number }) => <Thin size={size} d={<path d="M12 5v14M5 12h14" strokeWidth="1.6" />} />;

const DIcon = ({ d }: { d: React.ReactNode }) => <Thin size={17} stroke="1.5" d={d} />;
const IconToggle = () => <DIcon d={<><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9.5 5v14"/></>} />;
const IconEdit = () => <DIcon d={<><path d="M12 20h8"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></>} />;
const IconHouse = () => <DIcon d={<><path d="M4 11 12 4l8 7"/><path d="M6 9.5V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9.5"/></>} />;
const IconCal = () => <DIcon d={<><rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></>} />;
const IconGridDots = () => <DIcon d={<><rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01M16 17.5h.01" strokeWidth="2"/></>} />;
const IconTrophy = () => <DIcon d={<><path d="M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M7 5H4a3 3 0 0 0 3.2 3M17 5h3a3 3 0 0 1-3.2 3M12 14v3M8.5 20h7M10 17h4l.7 3H9.3Z"/></>} />;
const IconCap = () => <DIcon d={<><path d="m2.5 9 9.5-4 9.5 4-9.5 4Z"/><path d="M6.5 11v5c0 1.5 2.5 3 5.5 3s5.5-1.5 5.5-3v-5M21.5 9v5"/></>} />;
const IconCalCheck = () => <DIcon d={<><rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4m-6 8 2.5 2.5L15 14"/></>} />;
const IconPalm = () => <DIcon d={<><path d="M12 21c0-5 .5-9 2-12"/><path d="M14 9c-2-3-6-4-9-2 3 0 5 1 6.5 3M14 9c0-3.5 2.5-6 6-6-1 3-3 5-6 6M14 9c2.5-2 6-2 8 0-3 .5-5.5.5-8 0"/></>} />;
const IconPeople = () => <DIcon d={<><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 20c.6-3.2 2.7-5 5.5-5s4.9 1.8 5.5 5M16 5.8a3.2 3.2 0 0 1 0 5.6M17.5 15.3c1.7.7 2.7 2.2 3 4.7"/></>} />;
const IconClip = () => <DIcon d={<path d="m19 12.5-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8L11 5a3.7 3.7 0 0 1 5.2 5.2l-8.2 8.2a1.8 1.8 0 0 1-2.6-2.6L12.5 8.7"/>} />;
const IconCloudOff = () => <DIcon d={<><path d="m4 4 16 16"/><path d="M7 18h9a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.5 8.6"/></>} />;
const IconHelp = () => <DIcon d={<><circle cx="12" cy="12" r="9"/><path d="M9.5 9.2A2.6 2.6 0 1 1 12 12.4V14M12 17.2h.01" strokeWidth="2"/></>} />;
const IconGearD = () => <DIcon d={<><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></>} />;

const NAV = [
  ["Upcoming", <EventNote key="i" />], ["Calendar", <CalendarMonth key="i" />],
  ["Timetable", <TableChart key="i" />], ["Grades", <School key="i" />],
  ["Subjects", <MenuBook key="i" />], ["Attendance", <Assignment key="i" />],
  ["Holidays", <HolidayVillage key="i" />], ["Teachers", <Person key="i" />],
  ["Attachments", <FolderOpen key="i" />],
] as const;

type Item = { time: string; title: string; phoneTitle: string; room: string; kind: "class" | "task"; color: number; accent: string; bg?: string; done?: boolean };
const DAYS: { label: string; items: Item[] }[] = [
  { label: "Today · Thursday, Dec 31", items: [
    { time: "9:00 – 9:55 AM", title: "Business Research - CR-5", phoneTitle: "Business Research Methodology", room: "CR-5", kind: "class", color: 1, accent: "#2563EB" },
    { time: "10:00 – 10:55 AM", title: "Cost Accounting - CR-5", phoneTitle: "Cost Accounting for\u00a0Managerial Decision", room: "CR-5", kind: "class", color: 0, accent: "#C2502E" },
    { time: "11:00 – 11:55 AM", title: "Strategic Management - CR-5", phoneTitle: "Strategic Management", room: "CR-5", kind: "class", color: 2, accent: "#2E7D4F" },
  ] },
  { label: "Tomorrow · Friday, Jan 1, 2027", items: [] },
  { label: "Saturday, Jan 2, 2027", items: [] }, { label: "Sunday, Jan 3, 2027", items: [] },
  { label: "Monday, Jan 4, 2027", items: [] }, { label: "Tuesday, Jan 5, 2027", items: [] },
  { label: "Wednesday, Jan 6, 2027", items: [] }, { label: "Thursday, Jan 7, 2027", items: [] },
  { label: "Friday, Jan 8, 2027", items: [] }, { label: "Saturday, Jan 9, 2027", items: [] },
];

const cls = (time: string, phoneTitle: string, bg: string, accent: string, color: number): Item =>
  ({ time, title: phoneTitle, phoneTitle, room: "CR-5", kind: "class", color, accent, bg });
const PHONE_DAYS: { label: string; items: Item[] }[] = [
  { label: "Today\u00a0·\u00a0Thursday, Dec 31", items: [
    cls("9:00 AM\u00a0–\u00a09:55 AM", "Cost Accounting for\u00a0Managerial Decision", "#FDE9E0", "#B84A1B", 0),
    cls("10:00 AM\u00a0–\u00a010:55 AM", "Business Research Methodology", "#ECEEFB", "#4F46A8", 1),
    cls("11:00 AM\u00a0–\u00a011:55 AM", "Strategic Management", "#EBF8FE", "#3D7CA8", 2),
  ] },
  { label: "Tomorrow\u00a0·\u00a0Friday, Jan 1, 2027", items: [] },
  { label: "Saturday, Jan 2, 2027", items: [] },
  { label: "Sunday, Jan 3, 2027", items: [
    cls("2:00 PM\u00a0–\u00a02:40 PM", "Cost Accounting for\u00a0Managerial Decision", "#FDE9E0", "#B84A1B", 0),
    cls("2:40 PM\u00a0–\u00a03:20 PM", "Quantitative Business Analysis", "#F7E8F9", "#9D4AA8", 3),
    cls("3:20 PM\u00a0–\u00a04:00 PM", "Strategic Management", "#EBF8FE", "#3D7CA8", 2),
  ] },
  { label: "Monday, Jan 4, 2027", items: [
    cls("2:00 PM\u00a0–\u00a02:40 PM", "Strategic Management", "#EBF8FE", "#3D7CA8", 2),
    cls("2:40 PM\u00a0–\u00a03:20 PM", "Organization Behavior", "#FBEED3", "#B45309", 4),
    cls("3:20 PM\u00a0–\u00a04:00 PM", "Quantitative Business Analysis", "#F7E8F9", "#9D4AA8", 3),
  ] },
  { label: "Tuesday, Jan 5, 2027", items: [
    cls("2:00 PM\u00a0–\u00a02:40 PM", "Business Research Methodology", "#ECEEFB", "#4F46A8", 1),
    cls("2:40 PM\u00a0–\u00a03:20 PM", "Quantitative Business Analysis", "#F7E8F9", "#9D4AA8", 3),
    cls("3:20 PM\u00a0–\u00a04:00 PM", "Organization Behavior", "#FBEED3", "#B45309", 4),
  ] },
  { label: "Wednesday, Jan 6, 2027", items: [
    cls("9:00 AM\u00a0–\u00a09:55 AM", "Business Research Methodology", "#ECEEFB", "#4F46A8", 1),
    cls("10:00 AM\u00a0–\u00a010:55 AM", "Cost Accounting for\u00a0Managerial Decision", "#FDE9E0", "#B84A1B", 0),
    cls("11:00 AM\u00a0–\u00a011:55 AM", "Organization Behavior", "#FBEED3", "#B45309", 4),
  ] },
  { label: "Thursday, Jan 7, 2027", items: [] },
  { label: "Friday, Jan 8, 2027", items: [] },
  { label: "Saturday, Jan 9, 2027", items: [] },
];

function ShowChip({ label, on, onClick, phone }: { label: string; on: boolean; onClick: () => void; phone?: boolean }) {
  return <TwinChip label={label} onClick={onClick} aria-pressed={on}
    icon={on ? <CheckCircle sx={{ fontSize: phone ? 17 : 16, color: "#2563EB !important" }} /> : <CircleOutlined sx={{ fontSize: phone ? 17 : 16, color: "text.secondary !important" }} />}
    sx={{ height: phone ? 34 : 26, px: "1px", fontSize: phone ? 15 : 12, "& .MuiChip-icon": phone ? { ml: "8px", mr: "-4px" } : undefined, "& .MuiChip-label": phone ? { px: "7px" } : undefined, "@media (max-width: 420px)": phone ? { fontSize: 13.5, height: 34, "& .MuiChip-icon": { fontSize: 18, ml: "6px", mr: "-3px" }, "& .MuiChip-label": { px: "7px" } } : { fontSize: 10.5, height: 23, "& .MuiChip-icon": { fontSize: 13, ml: "4px", mr: "-2px" }, "& .MuiChip-label": { px: "5px" } }, fontWeight: phone ? 500 : 600, border: "none", borderColor: "divider", boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
      backgroundColor: on ? "background.paper" : "action.hover", color: on ? "text.primary" : "text.secondary" }} />;
}

function Upcoming({ phone, onNewTask, notify }: { phone: boolean; onNewTask: () => void; notify: (m: string) => void }) {
  const [view, setView] = useState("list");
  const [menu, setMenu] = useState<null | HTMLElement>(null);
  const [itemMenu, setItemMenu] = useState<null | HTMLElement>(null);
  const [showClasses, setShowClasses] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [showCompleted, setShowCompleted] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState<Record<string, boolean>>({});
  const days = phone ? PHONE_DAYS : DAYS;
  const visible = (d: (typeof DAYS)[number]) => d.items.filter((i) =>
    (i.kind === "class" ? showClasses : showTasks) && (showCompleted || !i.done));
  const controls = (
    <Box sx={{ display: "flex", alignItems: "center", gap: phone ? "10px" : "8px", flexWrap: "nowrap" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "3px", backgroundColor: "#EFEFEF", borderRadius: "999px", p: "3px" }}>
        <ShowChip phone={phone} label="Classes" on={showClasses} onClick={() => setShowClasses(!showClasses)} />
        <ShowChip phone={phone} label="Tasks" on={showTasks} onClick={() => setShowTasks(!showTasks)} />
      </Box>
      <TwinToggleGroup exclusive size="small" value={view} onChange={(_, v) => v && setView(v)} aria-label="Layout"
        sx={{ backgroundColor: "#EFEFEF", borderRadius: "999px", p: "3px",
          "& .MuiToggleButton-root": { border: 0, borderRadius: "999px !important", width: phone ? 43 : 36, height: phone ? 36 : 26, px: 0 },
          "& .MuiToggleButton-root.Mui-selected": { backgroundColor: "background.paper", boxShadow: "0 1px 2px rgba(0,0,0,0.07)" } }}>
        <TwinToggle value="list" aria-label="List"><ThinList /></TwinToggle>
        <TwinToggle value="board" aria-label="Board"><ThinBoard /></TwinToggle>
      </TwinToggleGroup>
      <TwinIconButton aria-label="View options" onClick={(e) => setMenu(e.currentTarget)}
        sx={{ width: phone ? 40 : 30, height: phone ? 40 : 30, flexShrink: 0, borderRadius: "50%", border: "1px solid", borderColor: "divider",
          backgroundColor: "background.paper", boxShadow: "0 1px 3px rgba(0,0,0,0.08)" }}>
        <MoreHoriz sx={{ fontSize: 20, color: "#111111" }} />
      </TwinIconButton>
    </Box>
  );
  const dayHeader = (d: (typeof DAYS)[number], idx = 0) => (
    <Box sx={{ display: "flex", alignItems: "center", gap: "6px", mt: phone ? (idx === 0 ? "41px" : idx === 3 ? "2px" : idx === 1 ? "44px" : idx === 2 ? "10px" : "23px") : idx === 0 ? "36px" : "19px", mb: phone ? "12px" : "7px", pl: phone ? "6px" : 0 }}>
      <Typography variant="subtitle1" sx={phone ? { fontSize: 20.6, fontWeight: "var(--twin-hw,650)" as never, letterSpacing: "var(--twin-ls,-0.005em)", fontFamily: "var(--twin-hfont)", fontStretch: "var(--twin-stretch,100%)" as never } : { fontSize: 17, fontWeight: "var(--twin-hw,650)" as never, letterSpacing: "-0.01em", fontFamily: "var(--twin-hfont)" }}>{d.label}</Typography>
      {!phone && visible(d).length > 0 && <Typography sx={{ fontSize: 12, color: "text.secondary", ml: "2px" }}>{visible(d).length}</Typography>}
      <Box sx={{ flex: 1 }} />
      <TwinIconButton aria-label={`Options for ${d.label}`} sx={{ width: 28, height: 28, color: phone ? "#111111" : "#BBBBBB", "& svg": { width: phone ? 20 : 16, height: phone ? 20 : 16 } }} onClick={(e) => setItemMenu(e.currentTarget)}><ThinDots /></TwinIconButton>
      <TwinIconButton aria-label={`${collapsed[d.label] ? "Expand" : "Collapse"} ${d.label}`} sx={{ width: 28, height: 28, color: "#888888" }}
        onClick={() => setCollapsed({ ...collapsed, [d.label]: !collapsed[d.label] })}>
        {phone && !collapsed[d.label] ? <ThinChevron /> : collapsed[d.label] ? <ChevronRight sx={{ fontSize: 18 }} /> : <ExpandMore sx={{ fontSize: 18 }} />}
      </TwinIconButton>
    </Box>
  );
  const newTaskRow = <TwinButton size="small" variant="text" startIcon={<Add sx={{ fontSize: phone ? 19 : 16 }} />}
    sx={{ color: phone ? "#666666" : "text.secondary", fontWeight: phone ? 450 : undefined, mt: phone ? "6px" : "2px", ml: phone ? "12px" : "7px", px: "2px", minHeight: phone ? 32 : 28, fontSize: phone ? 17 : 14, "& .MuiButton-startIcon": phone ? { mr: "14px" } : undefined }} onClick={onNewTask}>New Task</TwinButton>;
  return (
    <Box>
      {phone ? (
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: "14px", ml: "-5px" }}>
            <IconButton aria-label="New" onClick={onNewTask} sx={{ width: 44, height: 44, flexShrink: 0, borderRadius: "50%", border: "1px solid", borderColor: "#EDEDED", backgroundColor: "background.paper", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
              <Add sx={{ fontSize: 22, color: "#111111", "& path": { strokeWidth: 2 } }} />
            </IconButton>
            <Typography component="h1" sx={{ fontSize: 20.6, fontWeight: "var(--twin-hw,650)" as never, letterSpacing: "var(--twin-ls,-0.02em)", fontFamily: "var(--twin-hfont)", fontStretch: "var(--twin-stretch,100%)" as never, whiteSpace: "nowrap" }}>Upcoming</Typography>
          </Box>
          <Box sx={{ mt: "3px", ml: "-5px" }}>{controls}</Box>
        </Box>
      ) : (
        <Box sx={{ display: "flex", alignItems: "center", gap: "10px", pl: "24px", pr: "22px", pt: "14px" }}>
          <IconButton aria-label="New" onClick={onNewTask} sx={{ width: 30, height: 30, borderRadius: "50%", border: "1px solid", borderColor: "#E8E8E8", backgroundColor: "background.paper", boxShadow: "none" }}>
            <Add sx={{ fontSize: 19 }} />
          </IconButton>
          <Typography component="h1" sx={{ fontSize: 18, fontWeight: "var(--twin-hw,650)" as never, fontFamily: "var(--twin-hfont)", letterSpacing: "-0.01em" }}>Upcoming</Typography>
          <Box sx={{ flex: 1 }} /><Box>{controls}</Box>
        </Box>
      )}
      <Box sx={phone ? { px: 0, pb: "24px" } : view === "board" ? { pb: "48px" } : { maxWidth: 692, mx: "auto", px: 0, pb: "48px", transform: "translateX(-9px)" }}>
        {view === "board" ? (
          <Box sx={{ display: "flex", gap: "24px", overflowX: "auto", pt: phone ? "22px" : "24px", px: phone ? 0 : "27px", pb: "12px" }}>
            {days.map((d) => (
              <Box key={d.label} sx={{ width: twinTokens.layout.boardColumn, flexShrink: 0 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "6px", mb: "10px" }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>{d.label}</Typography>
                  <Typography sx={{ fontSize: 11, color: "text.secondary" }}>{visible(d).length}</Typography>
                </Box>
                <Box sx={{ display: "grid", gap: "10px" }}>
                  {visible(d).map((i) => <PastelCard key={i.title + i.time} title={phone ? i.phoneTitle : i.title} time={phone ? i.time : undefined} room={phone ? i.room : undefined} colorIndex={i.color} accent={i.accent} onClick={() => notify(i.title)} />)}
                </Box>
                {newTaskRow}
              </Box>
            ))}
          </Box>
        ) : days.map((d) => (
          <Box key={d.label}>
            {dayHeader(d, days.indexOf(d))}
            {!collapsed[d.label] && (phone ? (
              <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                {visible(d).map((i) => <PastelCard key={i.title + i.time} phone title={i.phoneTitle} time={i.time} room={i.room} colorIndex={i.color} accent={i.accent} bg={i.bg} onClick={() => notify(i.title)} />)}
              </Box>
            ) : (
              <Box>{visible(d).map((i) => (
                <Box key={i.title + i.time} sx={{ height: 31, display: "flex", alignItems: "center", gap: "8px", px: 0, borderRadius: "6px",
                  "&:hover": { backgroundColor: "action.hover" }, "&:hover .row-more": { opacity: 1 } }}>
                  <Checkbox size="small" checked={Boolean(done[i.title] ?? i.done)} icon={<Box sx={{ width: 15, height: 15, border: "1.5px solid #999999", borderRadius: "4px", boxSizing: "border-box" }} />}
                    checkedIcon={<CheckBox sx={{ fontSize: 18 }} />} sx={{ p: "3px", width: 24, height: 24 }}
                    slotProps={{ input: { "aria-label": i.title } }} onChange={(e) => { setDone({ ...done, [i.title]: e.target.checked }); notify(e.target.checked ? "Marked completed" : "Marked not completed"); }} />
                  <Typography sx={{ fontSize: 14, fontWeight: 500, flex: 1, minWidth: 0, textDecoration: i.done ? "line-through" : "none" }} noWrap>{i.title}</Typography>
                  <TwinIconButton className="row-more" aria-label={`More actions for ${i.title}`} sx={{ width: 28, height: 28, opacity: 0 }} onClick={(e) => setItemMenu(e.currentTarget)}><MoreHoriz sx={{ fontSize: 18 }} /></TwinIconButton>
                </Box>
              ))}</Box>
            ))}
            {!collapsed[d.label] && newTaskRow}
          </Box>
        ))}
      </Box>
      <TwinMenu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <TwinMenuItem onClick={() => setShowCompleted(!showCompleted)}><Box sx={{ flex: 1 }}>Show completed</Box>{showCompleted && <Check sx={{ fontSize: 16, color: "#2563EB" }} />}</TwinMenuItem>
        <TwinMenuItem onClick={() => { setView("list"); setMenu(null); }}>List layout</TwinMenuItem>
        <TwinMenuItem onClick={() => { setView("board"); setMenu(null); }}>Board layout</TwinMenuItem>
      </TwinMenu>
      <TwinMenu anchorEl={itemMenu} open={Boolean(itemMenu)} onClose={() => setItemMenu(null)}>
        <TwinMenuItem onClick={() => { setItemMenu(null); notify("Open in Stage 3"); }}>Open</TwinMenuItem>
        <TwinMenuItem onClick={() => { setItemMenu(null); notify("Marked completed"); }}>Mark as completed</TwinMenuItem>
        <TwinMenuItem onClick={() => setItemMenu(null)} sx={{ color: "error.main" }}>Delete</TwinMenuItem>
      </TwinMenu>
    </Box>
  );
}

function States({ phone, mode, setMode, notify }: { phone: boolean; mode: TwinMode; setMode: (m: TwinMode) => void; notify: (m: string) => void }) {
  const [tab, setTab] = useState(0);
  const [pop, setPop] = useState<null | HTMLElement>(null);
  const [drawer, setDrawer] = useState(false);
  const [sw, setSw] = useState(true);
  const [drawerSel, setDrawerSel] = useState(0);
  return (
    <Box sx={{ maxWidth: phone ? "none" : twinTokens.layout.contentWidth, mx: "auto", px: phone ? "8px" : "24px", py: "32px", pb: phone ? "120px" : "48px" }}>
      <Typography variant="subtitle1">Component states</Typography>
      <Box sx={{ display: "flex", gap: 1, mt: "14px", flexWrap: "wrap", alignItems: "center" }}>
        <TwinChip label="Disabled" disabled />
        <TwinButton size="small" variant="outlined" onClick={(e) => setPop(e.currentTarget)}>Popover</TwinButton>
        <TwinButton size="small" variant="text" onClick={() => setDrawer(true)}>Drawer</TwinButton>
        <TwinButton size="small" variant="text" onClick={() => notify("Task created")}>Snackbar</TwinButton>
        <TwinButton size="small" variant="text" startIcon={mode === "light" ? <DarkMode /> : <LightMode />}
          onClick={() => setMode(mode === "light" ? "dark" : "light")}>{mode === "light" ? "Dark" : "Light"}</TwinButton>
      </Box>
      <TwinTabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mt: "24px" }} aria-label="Preview tabs">
        <TwinTab label="Agenda" /><TwinTab label="Month" /><TwinTab label="Week" />
      </TwinTabs>
      <Typography sx={{ fontSize: 12, color: "text.secondary", mt: "6px" }}>{["Agenda view", "Month view", "Week view"][tab]}</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: phone ? "1fr" : "1fr 1fr", gap: "12px", mt: "20px" }}>
        <TwinTextField label="Title" defaultValue="TEST-TWIN task" />
        <TwinSelect defaultValue="homework" aria-label="Kind">
          <MenuItem value="homework">Homework</MenuItem><MenuItem value="exam">Exam</MenuItem><MenuItem value="reminder">Reminder</MenuItem>
        </TwinSelect>
      </Box>
      <Box sx={{ mt: "20px" }}><SettingsCard>
        <SettingsRow label="Notifications"><TwinSwitch checked={sw} onChange={(e) => setSw(e.target.checked)} slotProps={{ input: { "aria-label": "Notifications" } }} /></SettingsRow>
        <SettingsRow label="Appearance"><Typography sx={{ fontSize: 12, color: "text.secondary" }}>{mode === "light" ? "Light" : "Dark"}</Typography></SettingsRow>
        <SettingsRow label="Start of week"><Typography sx={{ fontSize: 12, color: "text.secondary" }}>Sunday</Typography></SettingsRow>
      </SettingsCard></Box>
      <Box sx={{ mt: "20px", display: "grid", gap: "12px" }}>
        <TwinSkeleton variant="rounded" height={30} /><TwinSkeleton variant="rounded" height={30} width="70%" />
      </Box>
      <Box sx={{ mt: "16px", display: "flex", gap: 1 }}>
        <TwinButton variant="contained" onClick={() => notify("Task created")}>Create</TwinButton>
        <TwinButton variant="outlined" onClick={() => notify("Cancelled")}>Cancel</TwinButton>
        <TwinButton variant="contained" disabled>Disabled</TwinButton>
      </Box>
      <TwinPopover open={Boolean(pop)} anchorEl={pop} onClose={() => setPop(null)}>
        <Box sx={{ p: 2, width: 220 }}><Typography sx={{ fontSize: 13 }}>Popover content</Typography></Box>
      </TwinPopover>
      <TwinDrawer anchor="left" open={drawer} onClose={() => setDrawer(false)}>
        <Box sx={{ width: twinTokens.layout.sidebar, pt: 2 }}>
          <SectionLabel>Planner</SectionLabel>
          <List disablePadding>{NAV.map(([label, icon], i) => <NavRow key={label} label={label} icon={icon} selected={i === drawerSel} onClick={() => { setDrawerSel(i); setDrawer(false); }} />)}</List>
        </Box>
      </TwinDrawer>
    </Box>
  );
}

export default function TwinPreview() {
  const sectionParam = new URLSearchParams(window.location.search).get("section");
  if (sectionParam && ["upcoming", "calendar", "timetable", "browse", "grades", "subjects", "attendance", "holidays", "teachers", "attachments", "settings"].includes(sectionParam)) {
    const TwinApp = requireTwinApp();
    return <TwinApp section={sectionParam as never} sample />;
  }
  const params = new URLSearchParams(window.location.search);
  const [mode, setMode] = useState<TwinMode>(params.get("theme") === "dark" ? "dark" : "light");
  const showStates = params.get("states") === "1";
  const bodyFont = TWIN_FONTS[params.get("font") ?? "nunito"] ?? TWIN_FONTS.nunito;
  const headFont = TWIN_FONTS[params.get("hfont") ?? params.get("font") ?? "nunito"] ?? bodyFont;
  const theme = useMemo(() => createTwinTheme(mode, bodyFont), [mode, bodyFont]);
  const fontVars = { "--twin-hfont": headFont, "--twin-hw": params.get("hw") ?? "650",
    "--twin-ls": params.get("ls") ? `${params.get("ls")}em` : undefined,
    "--twin-stretch": params.get("stretch") ? `${params.get("stretch")}%` : "100%" } as React.CSSProperties;
  const phone = useMediaQuery(theme.breakpoints.down("md"));
  const [nav, setNav] = useState(0);
  const [navSel, setNavSel] = useState(0);
  const [dialog, setDialog] = useState(false);
  const [snack, setSnack] = useState("");
  const c = twinTokens[mode];
  const notify = (m: string) => setSnack(m);
  const deskNav: [string, React.ReactNode, number?][] = [
    ["Upcoming", <IconHouse key="i" />, 3],
    ["Calendar", <IconCal key="i" />],
    ["Timetable", <IconGridDots key="i" />],
    ["Grades", <IconTrophy key="i" />],
    ["Subjects", <IconCap key="i" />],
    ["Attendance", <IconCalCheck key="i" />],
    ["Holidays", <IconPalm key="i" />],
    ["Teachers", <IconPeople key="i" />],
    ["Attachments", <IconClip key="i" />],
  ];
  const deskRow = (label: string, icon: React.ReactNode, idx: number, count?: number) => (
    <Box key={label} component="button" onClick={() => { setNavSel(idx); if (idx !== 0) notify(`${label} screen in Stage 3`); }}
      sx={{ display: "flex", alignItems: "center", gap: "9px", width: "calc(100% - 16px)", mx: "8px", height: 31, px: "10px",
        border: 0, borderRadius: "8px", cursor: "pointer", font: "inherit", textAlign: "left", color: "#5A5A5A",
        backgroundColor: navSel === idx ? "#E6E6E6" : "transparent", "&:hover": { backgroundColor: "#E6E6E6" } }}>
      <Box sx={{ display: "flex", color: "#8A8A8A" }}>{icon}</Box>
      <Typography sx={{ fontSize: 13.5, fontWeight: 500, flex: 1 }}>{label}</Typography>
      {count !== undefined && <Typography sx={{ fontSize: 12, color: "#888888" }}>{count}</Typography>}
    </Box>
  );
  const sidebarBody = (
    <Box sx={{ width: twinTokens.layout.sidebar, flexShrink: 0, display: "flex", flexDirection: "column",
      height: `calc(100dvh - ${twinTokens.layout.desktopTopbar}px)`, position: "sticky", top: twinTokens.layout.desktopTopbar }}>
      <Box sx={{ overflowY: "auto", flex: 1, pt: "2px" }}>
        <Box component="button" onClick={() => notify("Planner switcher in Stage 5")}
          sx={{ display: "flex", alignItems: "center", gap: "8px", mx: "14px", px: "4px", height: 34, border: 0, background: "none", cursor: "pointer", font: "inherit", color: "inherit" }}>
          <School sx={{ color: "#15803d", fontSize: 23 }} />
          <Typography sx={{ fontSize: 14, fontWeight: 700 }}>My Planner</Typography>
          <UnfoldMore sx={{ fontSize: 15, color: "#888888", ml: "-4px" }} />
        </Box>
        <Box component="button" onClick={() => setDialog(true)}
          sx={{ display: "flex", alignItems: "center", gap: "9px", width: "calc(100% - 16px)", mx: "8px", height: 34, px: "10px", border: 0, borderRadius: "8px", background: "none", cursor: "pointer", font: "inherit", color: "#555555", "&:hover": { backgroundColor: "#E6E6E6" } }}>
          <IconEdit />
          <Typography sx={{ fontSize: 13.5, fontWeight: 550 }}>New Task</Typography>
        </Box>
        <Box sx={{ mx: "18px", mt: "6px", mb: "6px", borderTop: "1px solid #DDDDDD" }} />
        <Box>
          {deskNav.slice(0, 3).map(([label, icon, count], i) => deskRow(label, icon, i, count))}
        </Box>
        <Box sx={{ mx: "18px", my: "7px", borderTop: "1px solid #DDDDDD" }} />
        {deskNav.slice(3).map(([label, icon], i) => deskRow(label, icon, i + 3))}
        <Typography sx={{ fontSize: 13.5, fontWeight: 750, px: "18px", pt: "14px", pb: "4px" }}>Terms</Typography>
        {["Term 1", "Term 2"].map((t, i) => deskRow(t, <IconCal />, 100 + i))}
      </Box>
      <Box sx={{ mx: "18px", borderTop: "1px solid #DDDDDD" }} />
      <Box sx={{ display: "flex", alignItems: "center", px: "14px", py: "8px" }}>
        <TwinIconButton aria-label="Settings" onClick={() => notify("Settings screen in Stage 5")} sx={{ width: 28, height: 28, color: "#777777" }}><SettingsOutlined sx={{ fontSize: 18 }} /></TwinIconButton>
        <TwinIconButton aria-label="Help" onClick={() => notify("Help in Stage 5")} sx={{ width: 28, height: 28, color: "#777777" }}><IconHelp /></TwinIconButton>
        <Box sx={{ flex: 1 }} />
        <Box component="button" onClick={() => notify("Sign in stays Firebase Auth")}
          sx={{ display: "flex", alignItems: "center", gap: "6px", border: 0, background: "none", cursor: "pointer", font: "inherit", color: "#777777", px: "4px" }}>
          <IconCloudOff />
          <Typography sx={{ fontSize: 13, fontWeight: 550 }}>Sign In</Typography>
        </Box>
      </Box>
    </Box>
  );
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box style={fontVars} sx={{ minHeight: "100dvh", backgroundColor: c.shell, color: c.text, fontStretch: "var(--twin-stretch,100%)" as never }}>
        {phone ? (<>
          <Box sx={{ height: twinTokens.layout.phoneTopbar, display: "flex", alignItems: "center", gap: "8px", px: "16px", pr: "13px",
            position: "sticky", top: 0, zIndex: 10, backgroundColor: c.shell }}>
            <School sx={{ color: "#15803d", fontSize: 27 }} />
            <Typography sx={{ fontSize: 16.5, fontWeight: 750, letterSpacing: "-0.012em", flex: 1 }}>Campus Duty</Typography>
            <TwinIconButton aria-label="Search" onClick={() => notify("Search opens in Stage 5 Quick Open")} sx={{ color: "text.secondary" }}><ThinSearch /></TwinIconButton>
            <TwinIconButton aria-label="Settings" onClick={() => notify("Settings screen in Stage 5")} sx={{ color: "text.secondary" }}><SettingsOutlined sx={{ fontSize: 19 }} /></TwinIconButton>
          </Box>
          <Box sx={{ mx: "7px", mb: "64px", px: "15px", pt: "10px", backgroundColor: c.panel, borderRadius: "2px 2px 0 0",
            border: `1px solid ${c.divider}`, minHeight: "calc(100dvh - 116px)" }}>
            <Upcoming phone onNewTask={() => setDialog(true)} notify={notify} />
            {showStates && <States phone mode={mode} setMode={setMode} notify={notify} />}
          </Box>
          <TwinBottomNavigation value={nav} onChange={(_, v) => { setNav(v); if (v !== 0) notify("Screen in Stage 3"); }} showLabels
            sx={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 10 }}>
            <TwinBottomAction sx={{ "& svg": { width: 52, height: 52 }, color: "#777777" }} label="Upcoming" icon={<ThinHome />} />
            <TwinBottomAction sx={{ "& svg": { width: 52, height: 52 }, color: "#777777" }} label="Calendar" icon={<ThinCalendar />} />
            <TwinBottomAction sx={{ "& svg": { width: 52, height: 52 }, color: "#777777" }} label="Timetable" icon={<ThinTimetable />} />
            <TwinBottomAction sx={{ "& svg": { width: 52, height: 52 }, color: "#777777" }} label="Browse" icon={<ThinBrowse />} />
          </TwinBottomNavigation>
        </>) : (<>
          <Box sx={{ height: twinTokens.layout.desktopTopbar, display: "flex", alignItems: "center", px: "13px" }}>
            <School sx={{ color: "#15803d", fontSize: 19 }} />
            <Typography sx={{ fontSize: 13.5, fontWeight: 650, ml: "7px" }}>Campus Duty</Typography>
            <Box sx={{ width: 140 }} />
            <TwinIconButton aria-label="Toggle sidebar" onClick={() => notify("Sidebar toggle in Stage 3")} sx={{ width: 30, height: 30, color: "#666666" }}>
              <IconToggle />
            </TwinIconButton>
            <Box sx={{ width: 30 }} />
            <TwinIconButton aria-label="Home" onClick={() => notify("Home")} sx={{ width: 30, height: 30, color: "#555555" }}>
              <HomeOutlined sx={{ fontSize: 17 }} />
            </TwinIconButton>
            <Box sx={{ display: "flex", alignItems: "center", gap: "7px", backgroundColor: c.paper, borderRadius: "9px", pl: "13px", pr: "13px", height: 31, ml: "6px", boxShadow: "0 1px 2px rgba(0,0,0,0.04)" }}>
              <Close sx={{ fontSize: 12, color: "#555555" }} />
              <Typography sx={{ fontSize: 13, fontWeight: 550 }}>Upcoming</Typography>
            </Box>
            <TwinIconButton aria-label="New tab" onClick={() => notify("Tabs in Stage 5")} sx={{ width: 30, height: 30, color: "#555555", ml: "4px" }}>
              <Add sx={{ fontSize: 16 }} />
            </TwinIconButton>
            <Box sx={{ flex: 1 }} />
            <TwinIconButton aria-label="Search" onClick={() => notify("Search opens in Stage 5 Quick Open")} sx={{ width: 30, height: 30, color: "#666666" }}>
              <Search sx={{ fontSize: 17 }} />
            </TwinIconButton>
          </Box>
          <Box sx={{ display: "flex", alignItems: "flex-start" }}>
            {sidebarBody}
            <Box sx={{ flex: 1, minWidth: 0, backgroundColor: c.panel, borderRadius: `${twinTokens.layout.panelRadius}px`,
              border: `1px solid ${c.divider}`, ml: "2px", mr: `${twinTokens.layout.panelGutter}px`, mb: `${twinTokens.layout.panelGutter}px`,
              height: `calc(100dvh - ${twinTokens.layout.desktopTopbar + 8}px)`, overflowY: "scroll", scrollbarWidth: "thin", scrollbarColor: "#CFCFCF transparent", "&::-webkit-scrollbar": { width: 8 }, "&::-webkit-scrollbar-track": { backgroundColor: "transparent" }, "&::-webkit-scrollbar-thumb": { backgroundColor: "#C8C8C8", borderRadius: 4, border: "2px solid #FAFAFA" } }}>
              <Upcoming phone={false} onNewTask={() => setDialog(true)} notify={notify} />
              {showStates && <States phone={false} mode={mode} setMode={setMode} notify={notify} />}
            </Box>
          </Box>
        </>)}
        <TwinDialog open={dialog} onClose={() => setDialog(false)} aria-label="New task">
          <DialogTitle sx={{ fontSize: 15, fontWeight: 600 }}>New Task</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: "12px", pt: "8px !important" }}>
            <TwinTextField label="Title" autoFocus />
            <TwinTextField label="Notes" multiline minRows={2} />
          </DialogContent>
          <DialogActions sx={{ p: "16px 24px" }}>
            <TwinButton variant="outlined" onClick={() => setDialog(false)}>Cancel</TwinButton>
            <TwinButton variant="contained" onClick={() => { setDialog(false); notify("Task created"); }}>Create</TwinButton>
          </DialogActions>
        </TwinDialog>
        <TwinSnackbar open={Boolean(snack)} autoHideDuration={2500} onClose={() => setSnack("")} message={snack} />
      </Box>
    </ThemeProvider>
  );
}
