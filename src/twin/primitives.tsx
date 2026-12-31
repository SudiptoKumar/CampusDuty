import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  BottomNavigation, BottomNavigationAction, Box, Button, Chip, Dialog, DialogActions,
  DialogContent, DialogTitle, Drawer, IconButton, List, ListItemButton, ListItemIcon,
  ListItemText, Menu, MenuItem, Popover, Select, Skeleton, Snackbar, Switch, Tab, Tabs,
  TextField, ToggleButton, ToggleButtonGroup, Typography, useTheme,
  type ButtonProps, type ChipProps, type DialogProps, type DrawerProps, type IconButtonProps,
  type MenuProps, type PopoverProps, type SelectProps, type SkeletonProps, type SnackbarProps,
  type SwitchProps, type TabsProps, type TextFieldProps,
} from "@mui/material";
import { twinTokens } from "./theme";

// Thin wrappers: MUI behaviour (ripple, focus trap, dismissal) with measured twin geometry.
export const TwinButton = (p: ButtonProps) => <Button {...p} />;
export const TwinIconButton = (p: IconButtonProps) => <IconButton {...p} />;
export const TwinTextField = (p: TextFieldProps) => <TextField {...p} />;
export const TwinSelect = (p: SelectProps) => <Select {...p} />;
export const TwinMenu = (p: MenuProps) => <Menu {...p} />;
export const TwinMenuItem = MenuItem;
export const TwinDialog = (p: DialogProps) => <Dialog {...p} />;
export const TwinDrawer = (p: DrawerProps) => <Drawer {...p} />;
export const TwinPopover = (p: PopoverProps) => <Popover {...p} />;
export const TwinSnackbar = (p: SnackbarProps) => <Snackbar {...p} />;
export const TwinSkeleton = (p: SkeletonProps) => <Skeleton {...p} />;
export const TwinSwitch = (p: SwitchProps) => <Switch {...p} />;
export const TwinChip = (p: ChipProps) => <Chip {...p} />;
export const TwinTabs = (p: TabsProps) => <Tabs {...p} />;
export const TwinTab = Tab;
export const TwinToggleGroup = ToggleButtonGroup;
export const TwinToggle = ToggleButton;
export const TwinBottomNavigation = BottomNavigation;
export const TwinBottomAction = BottomNavigationAction;
export { DialogActions, DialogContent, DialogTitle };

export function NavRow({ icon, label, selected, onClick }: {
  icon: ReactNode; label: string; selected?: boolean; onClick?: () => void;
}) {
  return (
    <ListItemButton selected={selected} onClick={onClick} sx={{ mx: "12px", width: "calc(100% - 24px)" }}>
      <ListItemIcon sx={{ minWidth: 24, color: "inherit", "& svg": { fontSize: twinTokens.layout.navIcon } }}>{icon}</ListItemIcon>
      <ListItemText primary={label} />
    </ListItemButton>
  );
}

export function PastelCard({ title, meta, colorIndex = 0, phone = false, time, room, accent, bg, onClick }: {
  title: string; meta?: string; colorIndex?: number; phone?: boolean;
  time?: string; room?: string; accent?: string; bg?: string; onClick?: () => void;
}) {
  const theme = useTheme();
  const palette = theme.palette.mode === "dark" ? twinTokens.pastelsDark : twinTokens.pastelsLight;
  const titleRef = useRef<HTMLParagraphElement>(null);
  const [label, setLabel] = useState(title);
  useLayoutEffect(() => {
    if (!phone) { setLabel(title); return; }
    const el = titleRef.current; if (!el) return;
    const measure = () => {
      const w = el.clientWidth; if (!w) return;
      const ctx = document.createElement("canvas").getContext("2d"); if (!ctx) return;
      ctx.font = "700 15.9px 'Nunito Variable', Nunito, sans-serif";
      if (ctx.measureText(title).width <= w) { setLabel(title); return; }
      let lo = 1, hi = title.length;
      const fits = (n: number) => {
        const cut = title.slice(0, n).trimEnd();
        const sep = title[n] === " " || title[n - 1] === " " ? " ..." : "...";
        return ctx.measureText(cut + sep).width <= w * (sep === " ..." ? 1.02 : 0.97);
      };
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
      const cut = title.slice(0, lo).trimEnd();
      setLabel(cut + (title[lo] === " " || title[lo - 1] === " " ? " ..." : "..."));
    };
    measure();
    document.fonts?.ready.then(measure).catch(() => {});
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [phone, title]);
  return (
    <Box component={onClick ? "button" : "div"} onClick={onClick} sx={{
      backgroundColor: theme.palette.mode === "light" && bg ? bg : palette[colorIndex % palette.length], textAlign: "left", font: "inherit", color: "inherit",
      cursor: onClick ? "pointer" : "default", width: "100%",
      borderRadius: phone ? `${twinTokens.layout.phoneCardRadius}px` : `${twinTokens.layout.boardCardRadius}px`,
      border: phone ? "5px solid" : "1px solid", borderColor: phone && theme.palette.mode === "light" ? "#FFFFFF" : "divider", p: phone ? "4px 10px 6px" : "12px", minHeight: phone ? 86 : twinTokens.layout.boardCardHeight,
      boxShadow: phone ? "0 2px 6px rgba(0,0,0,0.09), 0 0 0 1px rgba(0,0,0,0.03)" : "0 1px 2px rgba(0,0,0,0.06)", minWidth: 0,
    }}>
      {time && <Typography sx={{ fontSize: phone ? 14.2 : 12, fontWeight: 700, letterSpacing: "var(--twin-ls,-0.01em)", fontFamily: "var(--twin-hfont)", fontStretch: "var(--twin-stretch,100%)" as never, color: accent ?? "secondary.main" }} noWrap>{time}</Typography>}
      <Typography ref={titleRef} sx={{ fontSize: phone ? 15.9 : 13, fontWeight: 700, letterSpacing: "var(--twin-ls,0em)", fontFamily: "var(--twin-hfont)", fontStretch: "var(--twin-stretch,100%)" as never, lineHeight: 1.18, color: phone ? "var(--tw-text)" : "#333", mt: time ? "0px" : 0, maxWidth: phone ? "calc(100% - 1px)" : undefined }} noWrap>{phone ? label : title}</Typography>
      {(room ?? meta) && <Typography sx={{ fontSize: phone ? 13.5 : 12, color: phone ? "var(--tw-muted)" : "var(--tw-muted)", lineHeight: 1.15, mt: "0px", fontWeight: phone ? 550 : 400 }} noWrap>{room ?? meta}</Typography>}
    </Box>
  );
}

export function SettingsCard({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const c = twinTokens[theme.palette.mode];
  return (
    <Box sx={{ backgroundColor: c.settingsCard, borderRadius: `${twinTokens.layout.settingsCardRadius}px`, p: "12px" }}>
      <List disablePadding>{children}</List>
    </Box>
  );
}

export function SettingsRow({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <Box sx={{ minHeight: twinTokens.layout.settingsRow, display: "flex", alignItems: "center",
      justifyContent: "space-between", gap: 2, "& + &": { borderTop: "1px solid", borderColor: "divider" } }}>
      <Typography sx={{ fontSize: 13 }}>{label}</Typography>
      {children}
    </Box>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <Typography variant="overline" sx={{ color: "text.secondary", display: "block", px: "22px", pt: "14px", pb: "4px" }}>{children}</Typography>;
}
