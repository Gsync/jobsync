import { AiProvider } from "./ai.model";
import type { GoalTargetsByMonth } from "./dailyGoals.model";

export interface AiSettings {
  provider: AiProvider;
  model: string | undefined;
}

export interface DisplaySettings {
  theme: "light" | "dark" | "system";
}

export interface RegionSettings {
  // ISO 3166-1 alpha-2 code of the country the user lives in (e.g. "FR").
  homeCountry?: string;
}

export interface GoalSettings {
  targets: GoalTargetsByMonth;
}

export interface UserSettingsData {
  ai: AiSettings;
  display: DisplaySettings;
  goals?: GoalSettings;
  region?: RegionSettings;
}

export interface UserSettings {
  userId: string;
  settings: UserSettingsData;
}

export const defaultUserSettings: UserSettingsData = {
  ai: {
    provider: AiProvider.OLLAMA,
    model: undefined,
  },
  display: {
    theme: "system",
  },
};
