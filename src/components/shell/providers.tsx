"use client";

import { ThemeProvider, useTheme } from "next-themes";
import { Toaster } from "sonner";
import * as Tooltip from "@radix-ui/react-tooltip";
import "./shell.css";

function Notifications() {
  const { resolvedTheme } = useTheme();
  return <Toaster theme={resolvedTheme === "dark" ? "dark" : "light"} position="bottom-right"
    offset={24} mobileOffset={16} visibleToasts={3} duration={4000}
    toastOptions={{ style: { background: "var(--surface)", color: "var(--text)", borderColor: "var(--border)", borderRadius: 12, boxShadow: "var(--popup-shadow)" } }} />;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="data-theme" disableTransitionOnChange>
      <Tooltip.Provider delayDuration={400}>{children}</Tooltip.Provider>
      <Notifications />
    </ThemeProvider>
  );
}
