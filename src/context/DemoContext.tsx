"use client";

import { createContext, useContext } from "react";

const DemoContext = createContext(false);

export function DemoProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  return <DemoContext.Provider value={enabled}>{children}</DemoContext.Provider>;
}

export function useDemoMode(): boolean {
  return useContext(DemoContext);
}
