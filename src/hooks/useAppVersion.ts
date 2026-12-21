import { useState, useEffect } from "react";
import { AppVersionInfo } from "@/models/version.model";
import { useDemoMode } from "@/context/DemoContext";

export function useAppVersion() {
  const demoMode = useDemoMode();
  const [version, setVersion] = useState<AppVersionInfo | null>(null);

  useEffect(() => {
    if (demoMode) return;
    let active = true;

    fetch("/api/version")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AppVersionInfo | null) => {
        if (active) setVersion(data);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [demoMode]);

  return demoMode ? null : version;
}
