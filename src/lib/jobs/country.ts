// Country handling for job locations: ISO 3166-1 alpha-2 codes stored on
// Location.country, read from free text ("France", "FR", "Montréal, Canada").
// Names come from Intl.DisplayNames, so no country table needs maintaining
// beyond the list of codes.

export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

const CODE_SET = new Set(COUNTRY_CODES);

// Common names Intl does not give in these forms.
const ALIASES: Record<string, string> = {
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "royaume uni": "GB",
  usa: "US",
  "u s a": "US",
  "u s": "US",
  "united states of america": "US",
  america: "US",
  "etats unis": "US",
  "etats unis d amerique": "US",
  holland: "NL",
  "the netherlands": "NL",
  "republic of ireland": "IE",
  "south korea": "KR",
  "coree du sud": "KR",
  "ivory coast": "CI",
  uae: "AE",
  "emirats arabes unis": "AE",
};

// Lowercase, strip accents and punctuation: "États-Unis" -> "etats unis".
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

let nameIndex: Map<string, string> | null = null;

function getNameIndex(): Map<string, string> {
  if (nameIndex) return nameIndex;
  const index = new Map<string, string>();
  for (const locale of ["en", "fr", "de", "es", "it"]) {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    for (const code of COUNTRY_CODES) {
      const name = names.of(code);
      if (name && name !== code) index.set(fold(name), code);
    }
  }
  for (const [alias, code] of Object.entries(ALIASES)) index.set(alias, code);
  nameIndex = index;
  return index;
}

/** Returns the ISO alpha-2 code for a code or country name, or null. */
export function normalizeCountry(input?: string | null): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[A-Za-z]{2}$/.test(trimmed)) {
    const code = trimmed.toUpperCase();
    // "UK" is the common spelling of GB.
    if (code === "UK") return "GB";
    return CODE_SET.has(code) ? code : null;
  }
  return getNameIndex().get(fold(trimmed)) ?? null;
}

/**
 * Reads the country from a location label: the last comma, dash or
 * parenthesis part that names a country ("Montréal, QC, Canada" -> "CA",
 * "Remote (Germany)" -> "DE"). A city alone gives null: the caller decides
 * what an unknown country means.
 */
export function inferCountryFromLabel(label?: string | null): string | null {
  if (!label) return null;
  const parts = label
    .split(/[,;/()\u2013\u2014|]| - /)
    .map((p) => p.trim())
    .filter(Boolean)
    .reverse();
  for (const part of parts) {
    // Two-letter parts are often states or provinces ("Calgary, AB"), so
    // only the full names are trusted here.
    if (part.length <= 2) continue;
    const code = normalizeCountry(part);
    if (code) return code;
  }
  return null;
}

/** Display name of an ISO code, falling back to the code itself. */
export function countryName(code?: string | null, locale = "en"): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
