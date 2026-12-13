// Szybkie logowanie kontami demo — wyłącznie lokalne środowisko testowe (make local-up).
// Dwa warunki naraz: flaga z .env.development.local ORAZ Supabase na localhost,
// więc przypadkowo ustawiona flaga na produkcji niczego nie pokaże.

const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

export function isDevLoginEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_DEV_LOGIN !== "1") return false;
  try {
    const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
    return LOCAL_HOSTS.includes(host);
  } catch {
    return false;
  }
}

export const DEV_PASSWORD = "test1234";

export const DEV_ACCOUNTS = [
  { email: "anna.k@firma.pl", name: "Anna K.", role: "pracownik" },
  { email: "piotr.m@firma.pl", name: "Piotr M.", role: "pracownik" },
  { email: "marek.w@firma.pl", name: "Marek W.", role: "pracownik" },
  { email: "ewa.s@firma.pl", name: "Ewa S.", role: "pracownik" },
  { email: "admin@firma.pl", name: "Admin Biura", role: "administrator" },
] as const;
