import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createTwinTheme, twinTokens } from "@/twin/theme";
import TwinPreview from "@/twin/TwinPreview";

describe("twin stage2 foundation", () => {
  it("measured desktop tokens", () => {
    expect(twinTokens.light.shell).toBe("#ECECEC");
    expect(twinTokens.light.selected).toBe("#E3E3E3");
    expect(twinTokens.light.panel).toBe("#FAFAFA");
    expect(twinTokens.layout.sidebar).toBe(304);
    expect(twinTokens.layout.navRow).toBe(30);
    expect(twinTokens.layout.panelRadius).toBe(14);
    expect(twinTokens.layout.contentWidth).toBe(745);
    expect(twinTokens.layout.phoneTopbar).toBe(58);
    expect(twinTokens.layout.phoneBottomNav).toBe(66);
    expect(twinTokens.layout.dialogRadius).toBe(16);
    expect(twinTokens.layout.menuWidth).toBe(200);
    expect(twinTokens.type.row).toBe(13);
  });
  it("light and dark themes differ, typography scale fixed", () => {
    const light = createTwinTheme("light");
    const dark = createTwinTheme("dark");
    expect(light.palette.mode).toBe("light");
    expect(dark.palette.mode).toBe("dark");
    expect(light.palette.background.default).not.toBe(dark.palette.background.default);
    expect(light.typography.body1.fontSize).toBe(13);
    expect(light.typography.caption.fontSize).toBe(11);
  });
  it("preview is clean Upcoming, toggles board, opens dialog", async () => {
    window.history.replaceState({}, "", "/twin-preview");
    render(<TwinPreview />);
    expect(screen.getAllByText("Upcoming")[0]).toBeTruthy();
    expect(screen.getByText("Today · Thursday, Dec 31")).toBeTruthy();
    expect(screen.getByText("Tomorrow · Friday, Jan 1, 2027")).toBeTruthy();
    expect(screen.getByText("Saturday, Jan 9, 2027")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Popover" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Drawer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Snackbar" })).toBeNull();
    expect(screen.queryByText("Component states")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Board/ }));
    expect(screen.getByText(/Business Research/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /New Task/ })[0]);
    expect(await screen.findByRole("dialog", {}, { timeout: 10000 })).toBeTruthy();
  }, 20000);
  it("states only with ?states=1", () => {
    window.history.replaceState({}, "", "/twin-preview?states=1");
    render(<TwinPreview />);
    expect(screen.getByText("Component states")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Popover" })).toBeTruthy();
    window.history.replaceState({}, "", "/twin-preview");
  }, 20000);
});
