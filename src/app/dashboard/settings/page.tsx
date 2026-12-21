"use client";

import { useEffect, useState } from "react";
import { getAdministrationSettings } from "@/actions/instanceSettings.actions";
import type { RegistrationPolicy } from "@/lib/instance/policy";
import AdministrationSettings from "@/components/settings/AdministrationSettings";
import AiSettings from "@/components/settings/AiSettings";
import ApiKeySettings from "@/components/settings/ApiKeySettings";
import DataSettings from "@/components/settings/DataSettings";
import DisplaySettings from "@/components/settings/DisplaySettings";
import McpAccessSettings from "@/components/settings/McpAccessSettings";
import SecuritySettings from "@/components/settings/SecuritySettings";
import SettingsSidebar, {
  SETTINGS_SECTION_IDS,
  type SettingsSection,
} from "@/components/settings/SettingsSidebar";
import { useTabQueryParam } from "@/hooks/useTabQueryParam";
import { useDemoMode } from "@/context/DemoContext";
import { DemoUnavailable } from "@/components/DemoUnavailable";

function Settings() {
  const demoMode = useDemoMode();
  const [rawSection, setActiveSection] = useTabQueryParam(SETTINGS_SECTION_IDS, "ai-provider");
  const activeSection = rawSection as SettingsSection;
  // Non-null only for administrators; hides the section from everyone else
  const [adminPolicy, setAdminPolicy] = useState<RegistrationPolicy | null>(
    null,
  );

  useEffect(() => {
    getAdministrationSettings().then((result) => {
      if (result.success) setAdminPolicy(result.data);
    });
  }, []);

  return (
    <div className="flex flex-col col-span-3">
      <h3 className="text-2xl font-semibold leading-none tracking-tight mb-4">
        Settings
      </h3>
      <div className="flex gap-3 sm:gap-6">
        <SettingsSidebar
          activeSection={activeSection}
          onSectionChange={setActiveSection}
          showAdministration={adminPolicy !== null}
        />
        <div className="flex-1 min-w-0">
          {activeSection === "ai-provider" && <AiSettings />}
          {activeSection === "api-keys" && (demoMode ? <DemoUnavailable /> : <ApiKeySettings />)}
          {activeSection === "appearance" && <DisplaySettings />}
          {activeSection === "mcp-access" && (demoMode ? <DemoUnavailable /> : <McpAccessSettings />)}
          {activeSection === "data" && (demoMode ? <DemoUnavailable /> : <DataSettings />)}
          {activeSection === "security" && (demoMode ? <DemoUnavailable /> : <SecuritySettings />)}
          {activeSection === "administration" && adminPolicy && (
            <AdministrationSettings policy={adminPolicy} onPolicyChange={setAdminPolicy} />
          )}
        </div>
      </div>
    </div>
  );
}

export default Settings;
