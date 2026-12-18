"use client";

import AiSettings from "@/components/settings/AiSettings";
import ApiKeySettings from "@/components/settings/ApiKeySettings";
import DataSettings from "@/components/settings/DataSettings";
import DisplaySettings from "@/components/settings/DisplaySettings";
import McpAccessSettings from "@/components/settings/McpAccessSettings";
import RegionSettings from "@/components/settings/RegionSettings";
import SettingsSidebar, {
  SETTINGS_SECTION_IDS,
  type SettingsSection,
} from "@/components/settings/SettingsSidebar";
import { useTabQueryParam } from "@/hooks/useTabQueryParam";

function Settings() {
  const [rawSection, setActiveSection] = useTabQueryParam(SETTINGS_SECTION_IDS, "ai-provider");
  const activeSection = rawSection as SettingsSection;

  return (
    <div className="flex flex-col col-span-3">
      <h3 className="text-2xl font-semibold leading-none tracking-tight mb-4">
        Settings
      </h3>
      <div className="flex gap-3 sm:gap-6">
        <SettingsSidebar
          activeSection={activeSection}
          onSectionChange={setActiveSection}
        />
        <div className="flex-1 min-w-0">
          {activeSection === "ai-provider" && <AiSettings />}
          {activeSection === "api-keys" && <ApiKeySettings />}
          {activeSection === "appearance" && <DisplaySettings />}
          {activeSection === "region" && <RegionSettings />}
          {activeSection === "mcp-access" && <McpAccessSettings />}
          {activeSection === "data" && <DataSettings />}
        </div>
      </div>
    </div>
  );
}

export default Settings;
