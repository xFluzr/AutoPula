// Dostęp mają konta Google z domen w ALLOWED_EMAIL_DOMAIN — jedna domena albo lista
// po przecinku (np. "firma.pl,oddzial.firma.pl"). Pierwsza to domena firmy pokazywana w UI.
// Każdy z dozwolonej domeny jest rejestrowany automatycznie przy pierwszym logowaniu Google.
// Serwer (proxy, /auth/callback) czyta ALLOWED_EMAIL_DOMAIN; UI dostaje ją przy buildzie (next.config.ts).
// Baza ma własną kopię reguły (allowed_email_domains, synchronizowana przy deployu).

/** Domyślna domena firmy, gdy zmienna nie jest ustawiona. */
const DEFAULT_DOMAINS = ["firma.pl"];

function parseDomains(value: string | undefined): string[] | null {
  const domains = (value ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter((d) => d.length > 0);
  return domains.length > 0 ? [...new Set(domains)] : null;
}

/** Domeny do komunikatów w UI (dostępne także w przeglądarce). */
export function getAllowedEmailDomains(): string[] {
  return parseDomains(process.env.NEXT_PUBLIC_ALLOWED_EMAIL_DOMAIN) ?? DEFAULT_DOMAINS;
}

/** Np. "@firma.pl" albo "@firma.pl lub @oddzial.firma.pl". */
export function formatAllowedDomains(domains: readonly string[]): string {
  return domains.map((d) => `@${d}`).join(" lub ");
}

/** Tylko po stronie serwera. */
export function getServerAllowedEmailDomains(): string[] {
  return parseDomains(process.env.ALLOWED_EMAIL_DOMAIN) ?? getAllowedEmailDomains();
}

function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  return at > 0 ? email.slice(at + 1).trim().toLowerCase() : null;
}

/** Tylko po stronie serwera: czy adres należy do jednej z dozwolonych domen. */
export function isEmailAllowed(email: string | null | undefined): boolean {
  if (!email) return false;
  const domain = emailDomain(email);
  return domain !== null && getServerAllowedEmailDomains().includes(domain);
}

export const DOMAIN_ERROR = "unauthorized_domain";
