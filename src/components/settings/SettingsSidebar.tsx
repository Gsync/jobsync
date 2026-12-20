"use client";

import { Bot, Database, Key, Palette, Plug, ShieldCheck, UserCog } from "lucide-react";
import { Button } from "../ui/button";
import { cn } from "@/lib/utils";

export type SettingsSection =
  | "ai-provider"
  | "api-keys"
  | "appearance"
  | "mcp-access"
  | "data"
  | "security"
  | "administration";

const SETTINGS_SECTIONS: {
  id: SettingsSection;
  label: string;
  icon: typeof Bot;
}[] = [
  { id: "ai-provider", label: "AI Provider", icon: Bot },
  { id: "api-keys", label: "API Keys", icon: Key },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "mcp-access", label: "Access Tokens", icon: Plug },
  { id: "data", label: "Data", icon: Database },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "administration", label: "Administration", icon: UserCog },
];

export const SETTINGS_SECTION_IDS = SETTINGS_SECTIONS.map((s) => s.id);

interface SettingsSidebarProps {
  activeSection: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  showAdministration: boolean;
}

export default function SettingsSidebar({
  activeSection,
  onSectionChange,
  showAdministration,
}: SettingsSidebarProps) {
  const sections = SETTINGS_SECTIONS.filter(
    (s) => showAdministration || s.id !== "administration",
  );
  return (
    <nav className="flex flex-col gap-1 w-10 sm:w-48 shrink-0">
      {sections.map((section) => {
        const Icon = section.icon;
        const isActive = activeSection === section.id;
        return (
          <Button
            key={section.id}
            variant="ghost"
            title={section.label}
            aria-label={section.label}
            className={cn(
              "justify-center sm:justify-start gap-2 rounded-none border-l-2 px-0 sm:px-4",
              isActive
                ? "border-l-primary bg-muted font-medium"
                : "border-l-transparent hover:border-l-muted-foreground/25",
            )}
            onClick={() => onSectionChange(section.id)}
          >
            <Icon className="h-4 w-4" />
            <span className="hidden sm:inline">{section.label}</span>
          </Button>
        );
      })}
    </nav>
  );
}
