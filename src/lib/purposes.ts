// Najczęstsze cele z arkusza (ANALIZA.md) — podpowiedzi, gdy pracownik nie ma jeszcze historii.
export const COMMON_PURPOSES = [
  "Oddział firmy",
  "Klient w Tarnowie",
  "Klient w Rzeszowie",
  "Hurtownia Rzeszów",
  "Magazyn Krosno",
];

/** Ostatnie unikalne cele (lista od najnowszych), uzupełnione popularnymi do `limit`. */
export function recentPurposes(purposes: string[], limit = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of [...purposes, ...COMMON_PURPOSES]) {
    const key = p.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(p.trim());
    if (out.length === limit) break;
  }
  return out;
}
