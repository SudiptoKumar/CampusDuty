import { createTheme, type Theme } from "@mui/material/styles";

// Stage 2 measured tokens (reference audit Dec 31, phone + desktop guest).
// Dark values are inferred equivalents: dark rendering NOT VERIFIED in audit.
export const twinTokens = {
  layout: {
    desktopTopbar: 53, sidebar: 304, sidebarMin: 220, panelRadius: 14,
    panelGutter: 8, contentWidth: 745, contentMin: 700, pagePadding: 36,
    navRow: 30, navInset: 12, navRadius: 6, navIcon: 16,
    phoneTopbar: 58, phoneBottomNav: 66, phoneInset: 8, phoneCardRadius: 22,
    boardColumn: 260, boardGap: 24, boardCardHeight: 48, boardCardRadius: 12,
    dialogWidth: 600, dialogRadius: 16, menuWidth: 200, menuRadius: 12, menuRow: 30,
    settingsCardRadius: 12, settingsRow: 36, switchWidth: 44, switchHeight: 26,
    onboardingWidth: 560, onboardingRadius: 20, quickOpenWidth: 620,
  },
  type: { title: 16, dateHeader: 15, row: 13, meta: 12, section: 11, onboardingTitle: 28 },
  light: {
    shell: "#ECECEC", panel: "#FAFAFA", paper: "#FFFFFF", selected: "#E3E3E3",
    hover: "#F0F0F0", settingsCard: "#F3F3F3", text: "#202020", secondary: "#757575",
    divider: "#E4E4E4", primary: "#111111", onPrimary: "#FFFFFF", accent: "#2E7CF6",
    error: "#D92D20", inputFill: "#F3F3F3",
  },
  dark: {
    shell: "#1B1B1D", panel: "#232325", paper: "#2B2B2E", selected: "#3A3A3E",
    hover: "#303033", settingsCard: "#2E2E31", text: "#F5F5F5", secondary: "#A8A8AD",
    divider: "#3A3A3E", primary: "#F5F5F5", onPrimary: "#111111", accent: "#6EA8FE",
    error: "#FF7A6B", inputFill: "#2E2E31",
  },
  pastelsLight: ["#FDE8E0", "#E3F0FF", "#E6F6E9", "#FFF3D6", "#F1E8FF", "#FFE8F1", "#E0F5F2", "#F3EAD9"],
  pastelsDark: ["#4A322A", "#32325A", "#23405A", "#452A52", "#4A3F22", "#4A2A3A", "#234240", "#443A2A"],
} as const;

export type TwinMode = "light" | "dark";

export function createTwinTheme(mode: TwinMode, fontFamily?: string): Theme {
  const c = twinTokens[mode];
  const L = twinTokens.layout;
  return createTheme({
    palette: {
      mode,
      primary: { main: c.primary, contrastText: c.onPrimary },
      secondary: { main: c.accent },
      error: { main: c.error },
      background: { default: c.shell, paper: c.paper },
      text: { primary: c.text, secondary: c.secondary },
      divider: c.divider,
      action: { hover: c.hover, selected: c.selected, focus: c.accent },
    },
    typography: {
      fontFamily: fontFamily ?? "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
      fontSize: 13,
      h1: { fontSize: 28, fontWeight: 600, lineHeight: 1.25 },
      h2: { fontSize: 20, fontWeight: 600 },
      h3: { fontSize: 16, fontWeight: 600 },
      subtitle1: { fontSize: 15, fontWeight: 600 },
      body1: { fontSize: 13, fontWeight: 400, lineHeight: 1.45, letterSpacing: "-0.006em" },
      body2: { fontSize: 12, lineHeight: 1.45 },
      caption: { fontSize: 11, lineHeight: 1.4 },
      button: { fontSize: 13, fontWeight: 500, letterSpacing: "-0.006em", textTransform: "none" },
      overline: { fontSize: 11, fontWeight: 600, letterSpacing: "0.04em" },
    },
    shape: { borderRadius: 12 },
    spacing: 4,
    breakpoints: { values: { xs: 0, sm: 600, md: 900, lg: 1200, xl: 1536 } },
    shadows: [
      "none",
      "0 1px 2px rgba(0,0,0,0.06)",
      "0 2px 8px rgba(0,0,0,0.08)",
      "0 4px 16px rgba(0,0,0,0.10)",
      "0 8px 28px rgba(0,0,0,0.14)",
      ...Array.from({ length: 20 }, () => "0 12px 40px rgba(0,0,0,0.18)"),
    ] as Theme["shadows"],
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: { backgroundColor: c.shell, color: c.text, WebkitTapHighlightColor: "transparent",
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
          },
          "*:focus-visible": { outline: `2px solid ${c.accent}`, outlineOffset: 2, borderRadius: 8 },
          "@media (prefers-reduced-motion: reduce)": {
            "*, *::before, *::after": { animationDuration: "0.01ms !important",
              transitionDuration: "0.01ms !important", scrollBehavior: "auto !important" },
          },
          "@keyframes twinFadeIn": { from: { opacity: 0 }, to: { opacity: 1 } },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: { borderRadius: 999, minHeight: 34, paddingInline: 16, boxShadow: "none",
            transition: "background-color 140ms ease, transform 90ms ease, opacity 140ms ease",
            "&:active": { transform: "scale(0.98)" } },
          contained: { backgroundColor: c.primary, color: c.onPrimary, "&:hover": { backgroundColor: c.primary, opacity: 0.88 } },
          outlined: { borderColor: c.divider, color: c.text, backgroundColor: c.paper },
          text: { color: c.text },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: { width: 32, height: 32, borderRadius: 8, color: c.text,
            transition: "background-color 140ms ease, transform 90ms ease",
            "&:hover": { backgroundColor: c.hover }, "&:active": { transform: "scale(0.94)" } },
        },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" }, rounded: { borderRadius: L.panelRadius } } },
      MuiCard: { styleOverrides: { root: { borderRadius: L.boardCardRadius, border: `1px solid ${c.divider}`, boxShadow: "0 1px 2px rgba(0,0,0,0.06)" } } },
      MuiTextField: { defaultProps: { size: "small", fullWidth: true } },
      MuiOutlinedInput: {
        styleOverrides: {
          root: { borderRadius: 10, backgroundColor: c.inputFill, minHeight: 40, fontSize: 13,
            "& fieldset": { borderColor: "transparent" },
            "&:hover fieldset": { borderColor: c.divider },
            "&.Mui-focused fieldset": { borderColor: c.accent, borderWidth: 1.5 } },
          input: { padding: "10px 12px" },
        },
      },
      MuiInputLabel: { styleOverrides: { root: { fontSize: 13 } } },
      MuiSelect: { styleOverrides: { select: { fontSize: 13, paddingBlock: 10 } } },
      MuiMenu: {
        defaultProps: { transitionDuration: { enter: 140, exit: 100 } },
        styleOverrides: { paper: { width: L.menuWidth, borderRadius: L.menuRadius, boxShadow: "0 8px 28px rgba(0,0,0,0.14)", padding: 4 } },
      },
      MuiMenuItem: {
        styleOverrides: { root: { minHeight: L.menuRow, fontSize: 13, borderRadius: 6, paddingInline: 10,
          "&:hover, &.Mui-selected": { backgroundColor: c.selected } } },
      },
      MuiDialog: {
        defaultProps: { transitionDuration: { enter: 190, exit: 140 } },
        styleOverrides: { paper: { width: `min(${L.dialogWidth}px, calc(100vw - 32px))`, borderRadius: L.dialogRadius, margin: 16 } },
      },
      MuiDrawer: { defaultProps: { transitionDuration: { enter: 240, exit: 180 } }, styleOverrides: { paper: { backgroundColor: c.shell, border: 0 } } },
      MuiPopover: { styleOverrides: { paper: { borderRadius: L.menuRadius, boxShadow: "0 8px 28px rgba(0,0,0,0.14)" } } },
      MuiSnackbar: { styleOverrides: { root: { bottom: 24 } } },
      MuiSnackbarContent: { styleOverrides: { root: { borderRadius: 12, fontSize: 13, backgroundColor: c.primary, color: c.onPrimary } } },
      MuiSkeleton: { styleOverrides: { root: { borderRadius: 8, backgroundColor: c.selected } } },
      MuiSwitch: {
        styleOverrides: {
          root: { width: L.switchWidth, height: L.switchHeight, padding: 0 },
          switchBase: { padding: 3, "&.Mui-checked": { transform: "translateX(18px)", color: "#fff" },
            "&.Mui-checked + .MuiSwitch-track": { backgroundColor: c.accent, opacity: 1 } },
          thumb: { width: 20, height: 20, boxShadow: "0 1px 3px rgba(0,0,0,0.25)" },
          track: { borderRadius: 999, backgroundColor: c.selected, opacity: 1 },
        },
      },
      MuiChip: {
        styleOverrides: { root: { height: 28, borderRadius: 999, fontSize: 12, backgroundColor: c.settingsCard },
          filled: { "&.MuiChip-colorPrimary": { backgroundColor: c.primary, color: c.onPrimary } } },
      },
      MuiTabs: { styleOverrides: { indicator: { backgroundColor: c.accent, height: 2 } } },
      MuiTab: { styleOverrides: { root: { fontSize: 13, textTransform: "none", minHeight: 36, "&.Mui-selected": { color: c.accent } } } },
      MuiToggleButtonGroup: {
        styleOverrides: { root: { backgroundColor: c.selected, borderRadius: 8, padding: 2, gap: 2 } },
      },
      MuiToggleButton: {
        styleOverrides: { root: { border: 0, borderRadius: "6px !important", fontSize: 13, textTransform: "none",
          padding: "3px 12px", minHeight: 24, color: c.secondary,
          "&.Mui-selected": { backgroundColor: c.paper, color: c.text, boxShadow: "0 1px 2px rgba(0,0,0,0.10)" },
          "&.Mui-selected:hover": { backgroundColor: c.paper } } },
      },
      MuiBottomNavigation: {
        styleOverrides: { root: { height: L.phoneBottomNav, backgroundColor: c.shell, borderTop: `1px solid ${c.divider}`,
          paddingBottom: "env(safe-area-inset-bottom)" } },
      },
      MuiBottomNavigationAction: {
        styleOverrides: { root: { minWidth: 0, color: c.secondary, "& svg": { fontSize: 26 }, "&.Mui-selected": { color: c.accent } },
          label: { fontSize: 13.5, fontWeight: 500, letterSpacing: "-0.01em", marginTop: 2, "&.Mui-selected": { fontSize: 13.5, fontWeight: 600 } } },
      },
      MuiListItemButton: {
        styleOverrides: { root: { minHeight: L.navRow, borderRadius: L.navRadius, paddingInline: 10, gap: 8,
          "&:hover, &.Mui-selected": { backgroundColor: c.selected } } },
      },
      MuiListItemText: { styleOverrides: { primary: { fontSize: 13 }, secondary: { fontSize: 12 } } },
      MuiCheckbox: { styleOverrides: { root: { padding: 4, color: c.secondary, "&.Mui-checked": { color: c.accent } } } },
      MuiTooltip: { styleOverrides: { tooltip: { fontSize: 11, borderRadius: 6 } } },
    },
  });
}
