"use client";
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { toastError, toastSuccess } from "@/lib/toast";
import {
  getUserSettings,
  updateRegionSettings,
} from "@/actions/userSettings.actions";
import { COUNTRY_CODES, countryName } from "@/lib/jobs/country";

const NONE = "none";

function RegionSettings() {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [homeCountry, setHomeCountry] = useState<string>(NONE);

  const countries = useMemo(
    () =>
      COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort(
        (a, b) => a.name.localeCompare(b.name),
      ),
    [],
  );

  useEffect(() => {
    getUserSettings()
      .then((result) => {
        const saved = result?.data?.settings?.region?.homeCountry;
        if (saved) setHomeCountry(saved);
      })
      .catch((error) => console.error("Error fetching region settings:", error))
      .finally(() => setIsLoading(false));
  }, []);

  const save = async () => {
    setIsSaving(true);
    try {
      const result = await updateRegionSettings(
        homeCountry === NONE ? null : homeCountry,
      );
      if (result?.success) {
        const filled = result.backfilled
          ? ` Country set on ${result.backfilled} existing location${result.backfilled === 1 ? "" : "s"}.`
          : "";
        toastSuccess(`Region saved.${filled}`);
      } else {
        toastError(result?.message || "Failed to save region settings.");
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-medium">Region</h3>
        <p className="text-sm text-muted-foreground">
          Your home country splits the jobs list into home and international
          jobs (Filter &gt; Region). A job counts as international when its
          location names another country, for example &quot;Montréal,
          Canada&quot;. A city on its own counts as home.
        </p>
      </div>
      {isLoading ? (
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading settings...</span>
        </div>
      ) : (
        <div className="max-w-sm space-y-4">
          <div className="space-y-2">
            <Label htmlFor="home-country">Home country</Label>
            <Select value={homeCountry} onValueChange={setHomeCountry}>
              <SelectTrigger id="home-country" aria-label="Home country">
                <SelectValue placeholder="Not set" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value={NONE}>Not set</SelectItem>
                {countries.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={save} disabled={isSaving}>
            {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

export default RegionSettings;
