# AutoPula

System rezerwacji aut służbowych. Next.js 16 + Supabase (PostgreSQL z RLS), wdrożony na Vercel.

- **Aplikacja:** https://auto-pula.vercel.app
- **Analiza (część 1):** [ANALIZA.md](./ANALIZA.md)

## Logowanie (produkcja)

Logowanie przez Google, tylko konta `@jakubjaszcz.pl`.

| Konto | Rola |
|-------|------|
| `pracownik1@jakubjaszcz.pl` | pracownik |
| `pracownik2@jakubjaszcz.pl` | administrator (ma też widok pracownika) |

Hasła są w mailu z rozwiązaniem. Admin może nadać rolę innym kontom z domeny: Administracja → Użytkownicy.

Co warto sprawdzić:
- **Raport** (Administracja → Raport, Tydzień): 16–22.11.2026 = dane z analizy (1521 km, wykorzystanie 42,9%, 4 nieobsłużone prośby).
- **Tydzień 14–18.12.2026 „żyje”:** pracownicy demo odbierają i zwracają auta o zaplanowanych godzinach (co 5 min), więc w ciągu dnia widać auta w trasie, wcześniejsze zwroty, spóźnienie (pn 13:00, czw 12:00), no-show (śr 10:30), wyjazd kilkudniowy (śr–czw), serwis (czw) i anulowanie (czw 15:00). Raport tygodnia rośnie na bieżąco.
- **Rezerwacja i zmiana terminu** (`pracownik1`): pasek wolnych godzin w formularzu, potem „Zmień termin” na karcie rezerwacji.
- **Lista oczekujących:** wt 15.12 rano wszystkie auta są zajęte → `pracownik1`: „Powiadom mnie, gdy auto się zwolni” (np. 12:00–14:00). Ok. 11:45 jedno auto wraca wcześniej → powiadomienie. Szybciej: `pracownik2` → Administracja → Rezerwacje → klik w pasek → „Zwolnij auto”.
- **7–11.12.2026:** zakończone wyjazdy, spóźniony zwrot, anulowanie, no-show, serwis; historia zmian po kliknięciu rezerwacji.

## Uruchomienie lokalne (Docker)

Bez konta Supabase i Google. Wymaga: Docker, Node.js 20+, `make`, `bash` (Windows: WSL2). Wolne porty 3000 i 54321–54324.

```bash
npm ci
make local          # Supabase w Dockerze + migracje + dane + aplikacja w kontenerze
```

- Aplikacja: http://localhost:3000 (na `/login` przyciski kont testowych)
- Podgląd bazy (Supabase Studio): http://127.0.0.1:54323

Konta lokalne, hasło `test1234`:

| E-mail | Rola |
|--------|------|
| `admin@firma.pl` | administrator |
| `anna.k@firma.pl`, `piotr.m@firma.pl`, `marek.w@firma.pl`, `ewa.s@firma.pl` | pracownik |

| Polecenie | Co robi |
|-----------|---------|
| `make local` | Start wszystkiego |
| `make local-down` | Stop |
| `make local-reset` | Baza od zera |
| `make local-up` + `npm run dev` | Sam Supabase w Dockerze, aplikacja z hosta (szybkie przeładowanie przy zmianach) |
| `make local-logs` | Logi aplikacji |
| `make scenario S=<nazwa> [U=piotr]` | Gotowa sytuacja „teraz”, niezależnie od dnia i godziny |

Scenariusze (najlepiej pojedynczo, po `make local-reset`): `odbior` (rezerwacja od teraz → przepustka → zwrot), `w-trasie`, `spoznienie`, `noshow`, `zajete`, `jutro`.

## Testy

```bash
npm test            # reguły bazy na prawdziwym Postgresie (PGlite), bez Dockera
npm run lint && npx tsc --noEmit && npm run build
```

GitHub Actions uruchamia to samo przy każdym pushu.

## Wdrożenie

Merge do `main` → `Web CI` → `Deploy`: najpierw migracje w Supabase (`supabase db push`) i lista domen, potem build na Vercel. Konfiguracja tylko w **GitHub → Settings → Secrets and variables → Actions**:

| Nazwa | Rodzaj | Wartość |
|-------|--------|---------|
| `ALLOWED_EMAIL_DOMAIN` | Variable | `jakubjaszcz.pl` (można kilka po przecinku) |
| `NEXT_PUBLIC_SUPABASE_URL` | Variable | Supabase → Project Settings → Data API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Secret | klucz anon/publishable (nigdy `service_role`) |
| `SUPABASE_DB_URL` | Secret | Supabase → Connect → Session pooler (z hasłem) |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Secret | token Vercel + `.vercel/project.json` |

Jednorazowo:
1. **Google OAuth:** klient „Web application” w Google Cloud z redirectem `https://<projekt>.supabase.co/auth/v1/callback`; w Supabase → Authentication → Providers → Google wklej Client ID i Secret; Site URL i Redirect URLs = adres aplikacji.
2. **Pierwszy admin** (po jego pierwszym logowaniu, SQL Editor). Kolejnych nadaje się w Administracja → Użytkownicy.
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'pracownik2@jakubjaszcz.pl';
   ```
3. **Dane demo** (SQL Editor, po nadaniu admina; oba można uruchamiać wielokrotnie):
   - `supabase/demo/produkcja.sql`: konta demo, listopad z analizy, grudzień 7–18.12;
   - `supabase/demo/tydzien.sql`: odbiory i zwroty kont demo w tygodniu 14–18.12 (pg_cron co 5 min, samo się wyłącza po 19.12). Stan: `SELECT * FROM demo.plan ORDER BY at;`

## Funkcje

**Pracownik:** rezerwacja (cel → dzień → godziny → wolne auto, także kilkudniowa) z paskiem wolnych godzin danego dnia, zmiana terminu lub auta przed odbiorem (jeśli wolne), przepustka dla portiera, odbiór i zwrot z licznikiem, przedłużenie o 30/60 min, anulowanie, lista oczekujących z powiadomieniem w aplikacji, historia własnych przejazdów i zmian.

**Administrator:** harmonogram floty („Zwolnij auto” po kliknięciu paska), serwis (anuluje kolidujące rezerwacje), raport za tydzień / miesiąc / rok z eksportem CSV, historia zmian każdej rezerwacji, nadawanie roli admina.

## Najważniejsze decyzje

- **Reguły w bazie, nie w formularzu:** brak nakładania się (`EXCLUDE` na przedziale czasu), licznik nie cofa się, godziny pn–pt 8–18, no-show wygasa po 30 min, serwis anuluje kolidujące wyjazdy. Wszystko pokryte testami.
- **Wcześniejszy zwrot zwalnia auto od razu**, a osoby z listy oczekujących dostają powiadomienie.
- **Uprawnienia w RLS i funkcjach RPC:** pracownik widzi tylko swoje przebiegi; role zmienia tylko `set_user_role()` (admin nie odbierze roli sobie).
- **Domena wymuszana w bazie:** konto spoza `ALLOWED_EMAIL_DOMAIN` nie powstanie, a istniejące jest blokowane w Supabase Auth (dane zostają).
- **Historia zmian rezerwacji** zapisywana triggerem (kto, kiedy, co) dla każdej ścieżki zapisu.
- **Bez osobnego backendu:** Supabase (RLS + RPC) zamiast API w Go z analizy: mniej elementów, uprawnienia w jednym miejscu.

## Ograniczenia

- Powiadomienia tylko w aplikacji (odświeżanie co 30 s), bez e-maila i pusha.
- Lista oczekujących powiadamia wszystkich naraz: auto bierze, kto pierwszy zarezerwuje.
- Wygasanie no-show bez crona: przy odczycie i przy nowej rezerwacji.
- Raport liczy dni robocze pn–pt bez świąt; przejazd wlicza się do okresu zwrotu.
- Przepustka to kontrola wzrokowa, nie zastępuje skrytki na kluczyki.

## Korzystanie z AI

_(Opisz własnymi słowami, z jakich narzędzi korzystałeś i do czego.)_ Przykład: asystent AI pomagał przy szkielecie UI, SQL i testach. Każdą zmianę weryfikowałem przez `tsc`, ESLint, testy bazy i build, a reguły biznesowe (nakładanie się, licznik, RLS) są pokryte testami uruchamianymi w CI.
