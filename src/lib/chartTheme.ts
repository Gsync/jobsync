// Shared nivo theme so the dashboard and AI Usage charts match.
export function chartTheme(mode: "light" | "dark") {
  return {
    text: { fill: "#94A3B8" },
    grid: { line: { stroke: mode === "dark" ? "#1E293B" : "#E2E8F0" } },
    tooltip: { container: { background: "#1E293B", color: "#FFFFFF" } },
  };
}
