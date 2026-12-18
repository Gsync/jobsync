import type { ContactInfo } from "@/models/profile.model";

export type ContactPart = { text: string; href?: string };

// Stored url1/url2 skip the form schema's scheme check, so a PDF links only
// http(s), like ContactInfoCard
export function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

// The one-line "email · phone · address · url1 · url2" assembly, shared by
// SimpleTemplate's header and the cover letter's letterhead. Professional's
// header is a different two-column layout and deliberately does not use this.
export function buildContactParts(
  contactInfo: ContactInfo | null | undefined,
): ContactPart[] {
  if (!contactInfo) return [];
  const stripScheme = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "");
  const urlPart = (url: string): ContactPart =>
    isHttpUrl(url) ? { text: stripScheme(url), href: url } : { text: url };

  return [
    contactInfo.email ? { text: contactInfo.email } : null,
    contactInfo.phone ? { text: contactInfo.phone } : null,
    contactInfo.address ? { text: contactInfo.address } : null,
    contactInfo.url1 ? urlPart(contactInfo.url1) : null,
    contactInfo.url2 ? urlPart(contactInfo.url2) : null,
  ].filter((p): p is ContactPart => p !== null);
}
