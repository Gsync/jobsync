import {
  COUNTRY_CODES,
  countryName,
  inferCountryFromLabel,
  normalizeCountry,
} from "@/lib/jobs/country";

describe("country", () => {
  describe("normalizeCountry", () => {
    it("accepts ISO codes in any case", () => {
      expect(normalizeCountry("fr")).toBe("FR");
      expect(normalizeCountry(" CA ")).toBe("CA");
    });

    it("maps UK to GB and rejects unknown codes", () => {
      expect(normalizeCountry("UK")).toBe("GB");
      expect(normalizeCountry("ZZ")).toBeNull();
    });

    it("reads English and French names, accents and case ignored", () => {
      expect(normalizeCountry("Germany")).toBe("DE");
      expect(normalizeCountry("Allemagne")).toBe("DE");
      expect(normalizeCountry("états-unis")).toBe("US");
      expect(normalizeCountry("Royaume-Uni")).toBe("GB");
      expect(normalizeCountry("Suisse")).toBe("CH");
    });

    it("returns null for blanks and non-countries", () => {
      expect(normalizeCountry(undefined)).toBeNull();
      expect(normalizeCountry("  ")).toBeNull();
      expect(normalizeCountry("Paris")).toBeNull();
    });
  });

  describe("inferCountryFromLabel", () => {
    it("reads the country part of a location", () => {
      expect(inferCountryFromLabel("Montréal, QC, Canada")).toBe("CA");
      expect(inferCountryFromLabel("Remote (Germany)")).toBe("DE");
      expect(inferCountryFromLabel("Londres - Royaume-Uni")).toBe("GB");
      expect(inferCountryFromLabel("Genève, Suisse")).toBe("CH");
    });

    it("does not take two-letter states for countries", () => {
      // AB is Alberta here, not a country code.
      expect(inferCountryFromLabel("Calgary, AB")).toBeNull();
      expect(inferCountryFromLabel("Austin, TX, USA")).toBe("US");
    });

    it("gives null for a city alone", () => {
      expect(inferCountryFromLabel("Lyon")).toBeNull();
      expect(inferCountryFromLabel("Paris (75)")).toBeNull();
      expect(inferCountryFromLabel("")).toBeNull();
    });
  });

  describe("countryName", () => {
    it("names every code", () => {
      for (const code of COUNTRY_CODES) {
        expect(countryName(code)).toBeTruthy();
      }
      expect(countryName("FR", "fr")).toBe("France");
      expect(countryName(null)).toBe("");
    });
  });
});
