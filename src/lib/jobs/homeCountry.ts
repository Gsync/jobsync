import prisma from "@/lib/db";
import type { UserSettingsData } from "@/models/userSettings.model";
import { inferCountryFromLabel, normalizeCountry } from "./country";

/** The user's home country (ISO alpha-2) from their settings, or null. */
export async function getHomeCountry(userId: string): Promise<string | null> {
  const row = await prisma.userSettings.findUnique({
    where: { userId },
    select: { settings: true },
  });
  if (!row) return null;
  try {
    const settings: Partial<UserSettingsData> = JSON.parse(row.settings);
    return normalizeCountry(settings.region?.homeCountry);
  } catch {
    return null;
  }
}

/**
 * Fills Location.country where it is empty and the label names a country.
 * Run when the home country is saved, so locations created before this
 * feature can be sorted into home and abroad. Returns how many were set.
 */
export async function backfillLocationCountries(userId: string): Promise<number> {
  const locations = await prisma.location.findMany({
    where: { createdBy: userId, country: null },
    select: { id: true, label: true },
  });
  let updated = 0;
  for (const location of locations) {
    const country = inferCountryFromLabel(location.label);
    if (!country) continue;
    await prisma.location.update({
      where: { id: location.id },
      data: { country },
    });
    updated++;
  }
  return updated;
}
