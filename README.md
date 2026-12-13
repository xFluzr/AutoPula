# AutoPula

System rezerwacji aut służbowych: **Next.js** (App Router, TypeScript) + **Supabase** (Auth Google, PostgreSQL z RLS), wdrożony na **Vercel**. Mobile-first.

- Analiza (część 1): [ANALIZA.md](./ANALIZA.md)
- Aplikacja: https://auto-pula.vercel.app

## Stack

| Warstwa | Technologia |
|---------|-------------|
| Frontend | Next.js 16 (App Router), TypeScript, Tailwind, shadcn/ui |
| Auth | Supabase Auth, Google OAuth (PKCE), sesja w cookies (`@supabase/ssr`) |
| Baza | PostgreSQL w Supabase: constrainty, triggery, RLS, funkcje RPC |
| Testy | `node:test` + PGlite (prawdziwy Postgres w WASM) |
| Lokalnie | Docker: Supabase CLI (ten sam stos co produkcja) + kontener aplikacji |
| CI/CD | GitHub Actions: `Web CI` (lint, typy, testy, build) przy każdym pushu, `Deploy` (Supabase + Vercel) po udanym CI na `main` |

## Struktura

```
src/                     aplikacja Next.js
  proxy.ts               odświeża sesję, wpuszcza tylko zalogowanych z dozwolonej domeny
  app/auth/callback/     wymiana kodu OAuth na sesję
  lib/api.ts             zapytania i wywołania RPC
  components/admin/      raport, rezerwacje + harmonogram, flota/serwis, użytkownicy
supabase/
  migrations/            schemat bazy od zera, 0001 → 0016 (idempotentne)
  seed.sql               dane przykładowe: 3 auta, tydzień z analizy, prośby z czatu
  demo/produkcja.sql     dane demo dla produkcji (ręcznie, SQL Editor)
  local/dev.sql          tylko lokalnie: hasła kont testowych i scenariusze
  config.jsonc           konfiguracja lokalnego Supabase (Supabase CLI)
docker/, docker-compose.yml   aplikacja w kontenerze do lokalnych testów
scripts/local.sh         make local / local-up / local-reset / scenario …
tests/db/                testy reguł bazy (PGlite)
```

## Uruchomienie lokalne (Docker)

Wszystko na własnym komputerze, bez konta Supabase i bez Google: baza Supabase i aplikacja działają w Dockerze, logowanie kontami testowymi z hasłem. Bazę można psuć i resetować bez ruszania produkcji.

**Wymagania:** Docker (Docker Desktop albo Docker Engine), Node.js 20+ (`npx supabase` z devDependencies), `make` i `bash` (na Windows: WSL2). `psql` nie jest potrzebny. Wolne porty: 3000 (aplikacja), 54321–54324 (Supabase).

```bash
npm ci          # m.in. Supabase CLI
make local      # Supabase w Dockerze (migracje + seed + konta testowe) i aplikacja w kontenerze
```

Pierwsze uruchomienie pobiera obrazy (kilka minut), kolejne trwa kilkanaście sekund. Potem:

- **Aplikacja:** http://localhost:3000. Na `/login` są przyciski kont testowych (hasło `test1234`): pracownicy Anna K., Piotr M., Marek W., Ewa S. oraz **Admin Biura** (`admin@firma.pl`).
- **Podgląd bazy (Supabase Studio):** http://127.0.0.1:54323.

| Polecenie | Co robi |
|-----------|---------|
| `make local` | Wszystko: Supabase + aplikacja w Dockerze |
| `make local-up` | Sam Supabase; aplikację uruchamiasz z hosta: `npm run dev` (szybsze przeładowanie przy zmianach w kodzie) |
| `make local-app` | Sama aplikacja w kontenerze (przebudowuje obraz po zmianach w kodzie) |
| `make local-logs` | Logi aplikacji w kontenerze |
| `make local-reset` | Baza od zera: migracje, seed, konta testowe |
| `make local-status` | Adresy i klucze lokalnego Supabase |
| `make local-down` | Zatrzymuje wszystko; `npm run dev` wraca do `.env.local` |

Scenariusze ustawiają „teraz” niezależnie od dnia i godziny (także w weekend i wieczorem). Każdy zajmuje auta, więc najlepiej uruchamiać je pojedynczo, po `make local-reset`:

| Polecenie | Co testuje |
|-----------|------------|
| `make scenario S=odbior` | Rezerwacja od teraz → przepustka → licznik → zwrot |
| `make scenario S=w-trasie` | Auto w trasie: zwrot, przedłużenie |
| `make scenario S=spoznienie` | Spóźniony zwrot, gdy na auto czeka Piotr M. |
| `make scenario S=noshow` | Rezerwacja bez odbioru wygasa, auto wraca do puli |
| `make scenario S=zajete` | Wszystkie auta zajęte przez innych. W dzień roboczy 8–18 można się zapisać na listę oczekujących, a jako admin zwolnić auto kliknięciem w harmonogram: przyjdzie powiadomienie |
| `make scenario S=jutro` | Rezerwacja na najbliższy wolny termin w dzień roboczy, odbiór jeszcze zablokowany |

Domyślnie scenariusz dotyczy Anny K.; inna osoba: `U=piotr` (anna, piotr, marek, tomasz, ewa, kasia, admin).

**Jak to działa.** `make local-up` uruchamia Supabase CLI (`supabase/config.jsonc`), wgrywa migracje i `seed.sql`, potem `supabase/local/dev.sql` (hasła kont testowych i scenariusze) i zapisuje klucze lokalnego Supabase do `.env.development.local`. Kontener aplikacji (`docker/Dockerfile`, `next dev`) działa w sieci Dockera Supabase i ma tunel `127.0.0.1:54321` → Supabase, więc przeglądarka i serwer Next używają tego samego adresu. Logowanie hasłem pokazuje się tylko przy `NEXT_PUBLIC_DEV_LOGIN=1` **i** Supabase na localhost; `dev.sql` nie jest w seedzie ani w migracjach, więc nie trafi na produkcję. Klucze w `.env.development.local` to publiczne klucze demo Supabase CLI, nie produkcyjne.

Testy (bez Dockera, Postgres działa w procesie):

```bash
npm test
```

## Własny projekt Supabase (jak produkcja)

1. **Baza.** Utwórz projekt w Supabase i w **SQL Editor** uruchom po kolei pliki z `supabase/migrations/` (0001 → 0016), potem `supabase/seed.sql`. Albo z Supabase CLI: `supabase db push --include-seed`.
2. **Domena firmy.** W SQL Editor (ta sama wartość co `ALLOWED_EMAIL_DOMAIN`):
   ```sql
   SELECT public.set_allowed_email_domain('jakubjaszcz.pl');
   -- kilka domen naraz, np. na czas prac:
   SELECT public.set_allowed_email_domain('jakubjaszcz.pl,gmail.com');
   ```
3. **Logowanie Google:** patrz [Konfiguracja Google OAuth i Supabase](#konfiguracja-google-oauth-i-supabase).
4. **Aplikacja.** Utwórz plik `.env.local` (git go ignoruje) ze zmiennymi z tabeli niżej, potem `npm ci && npm run dev`.
5. **Admin.** Zaloguj się raz przez Google, potem nadaj sobie rolę (niżej).

## Zmienne środowiskowe

| Zmienna | Gdzie | Opis |
|---------|-------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | GitHub Variables, `.env.local` | URL projektu Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | GitHub Secrets, `.env.local` | Klucz anon (albo nowszy `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). Publiczny, dostęp ogranicza RLS. **Nigdy `service_role`.** |
| `ALLOWED_EMAIL_DOMAIN` | GitHub Variables, `.env.local` | Domena firmy, np. `jakubjaszcz.pl`: konta Google z tej domeny mają dostęp i są rejestrowane automatycznie przy pierwszym logowaniu. Można podać listę po przecinku; pierwsza domena jest pokazywana w UI. |
| `NEXT_PUBLIC_DEV_LOGIN` | tylko `.env.development.local` (pisze go `make local-up`) | `1` = przyciski kont testowych na `/login`. Działa wyłącznie z Supabase na localhost. |

Dla własnego projektu wartości są w `.env.local` (lokalny Docker pisze własny `.env.development.local`, który `next dev` czyta przed `.env.local`); `.env`, `.env.*` i `.env*.local` są w `.gitignore`. Produkcyjne wartości trzymamy wyłącznie w GitHubie — workflow `Deploy` kopiuje je do Vercela i bazy (niżej).

Reguła dostępu jest sprawdzana w trzech miejscach:
1. `/auth/callback` po wymianie kodu: adres spoza domeny → `signOut()` i `/login?error=unauthorized_domain`.
2. `src/proxy.ts` (w Next.js 16 zastępuje `middleware.ts`) przy każdym żądaniu: brak sesji → `/login`, sesja nieuprawnionego adresu → wylogowanie i ten sam komunikat.
3. Baza: trigger `on_auth_user_created` nie założy konta spoza `allowed_email_domains`, a kontom już istniejącym zmiana listy domen nakłada blokadę Supabase Auth i kasuje sesje (migracja 0016). Działa to także przy wołaniu API Supabase z pominięciem aplikacji.

## Wdrożenie (GitHub → Supabase + Vercel)

Cała konfiguracja produkcji jest w **GitHub → Settings → Secrets and variables → Actions**. Workflow [`deploy.yml`](./.github/workflows/deploy.yml) uruchamia się po udanym `Web CI` na `main` (albo ręcznie: **Actions → Deploy → Run workflow**) i:

1. **Supabase:** `supabase db push` wgrywa migracje, których jeszcze nie ma w bazie (historia w `supabase_migrations.schema_migrations`), potem `set_allowed_email_domain(ALLOWED_EMAIL_DOMAIN)`. Bez seeda: dane demo wgrywa się raz, ręcznie.
2. **Vercel:** dopiero po udanym kroku bazy (nowy kod może wymagać nowych funkcji) kopiuje zmienne z GitHuba do projektu Vercel (production + preview), buduje i wdraża produkcję przez Vercel CLI.

Nowa migracja trafia więc na produkcję po samym merge’u do `main`. Jeśli krok bazy się nie uda, Vercel się nie wdraża i produkcja zostaje na poprzedniej wersji.

Automatyczne deploye Vercela z gita są wyłączone w `vercel.json`, żeby produkcję zawsze budował ten workflow z aktualnymi zmiennymi. Zmiany zmiennych **nie** wprowadza się w panelu Vercela, tylko w GitHubie (panel zostanie nadpisany przy kolejnym deployu).

| Nazwa | Rodzaj | Skąd wziąć |
|-------|--------|------------|
| `ALLOWED_EMAIL_DOMAIN` | Variable | Domeny firmy po przecinku; na produkcji `jakubjaszcz.pl` |
| `NEXT_PUBLIC_SUPABASE_URL` | Variable | Supabase → Project Settings → Data API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Secret | Supabase → Project Settings → API Keys → publishable / anon (**nie** `service_role`) |
| `SUPABASE_DB_URL` | Secret | Supabase → Connect → Session pooler → URI (z hasłem bazy). Potrzebny do migracji i ustawienia domen |
| `VERCEL_TOKEN` | Secret | Vercel → Account Settings → Tokens |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Secret | `npx vercel link` lokalnie → plik `.vercel/project.json` (`orgId`, `projectId`) |

Site URL, Redirect URLs i klucze Google ustawiasz raz ręcznie w panelu Supabase (sekcja niżej).

**Zmiana domen bez SQL i bez panelu Vercela:** zmień `ALLOWED_EMAIL_DOMAIN` w GitHub Variables → **Actions → Deploy → Run workflow**.

## Konfiguracja Google OAuth i Supabase

1. **Google Cloud Console** → APIs & Services (Google Auth Platform):
   - **Branding:** nazwa aplikacji i e-mail kontaktowy.
   - **Audience:** w trybie *Testing* zalogują się tylko adresy z listy *Test users*; po **Publish app** (*In production*) każdy (aplikacja prosi tylko o email/profil, weryfikacja Google nie jest potrzebna). Kto faktycznie wejdzie, decyduje i tak `ALLOWED_EMAIL_DOMAIN`. Przy Google Workspace można też ustawić *Internal*, wtedy Google sam ogranicza logowanie do kont firmy.
   - **Clients → Create client → Web application:**
     - Authorized JavaScript origins: `https://<twoja-aplikacja>.vercel.app`, `http://localhost:3000`
     - Authorized redirect URIs: `https://<projekt>.supabase.co/auth/v1/callback`
2. **Supabase → Authentication → Sign In / Providers → Google:** włącz, wklej Client ID i Client Secret. Logowanie e-mail/hasło można na produkcji wyłączyć: używa go tylko lokalne środowisko testowe.
3. **Supabase → Authentication → URL Configuration:**
   - **Site URL:** `https://<twoja-aplikacja>.vercel.app`
   - **Redirect URLs:** `https://<twoja-aplikacja>.vercel.app/**`, `http://localhost:3000/**`
4. **Rola admin po pierwszym logowaniu.** Pierwsze logowanie zakłada profil z rolą `employee`. W SQL Editor:
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'ty@twojadomena.pl';
   ```
   Odśwież aplikację: pojawi się panel administratora. SQL potrzebny jest tylko dla pierwszego admina; kolejnym rolę nadaje się w aplikacji: **Administracja → Użytkownicy**.

## Dane przykładowe (`supabase/seed.sql`)

- 3 auta z analizy i 12 wyjazdów z tygodnia 16–20.11.2026 (zakończone, z licznikami), więc raport za listopad 2026 pokazuje dane z analizy (raport tygodniowy za 16–22.11: 1521 km, wykorzystanie 42,9%).
- 4 prośby z czatu z 17 i 19.11, których nikt nie obsłużył (Marek W., Anna K., Piotr M., Kasia L.): wpisy listy oczekujących ze statusem „wygasła”. Raport pokazuje je jako „Nieobsłużone prośby” (4, łącznie 14 h popytu), czyli KPI z analizy „4 / tydzień → max 1 / miesiąc”.
- Konta demo `@firma.pl`: Anna K., Piotr M., Marek W., Tomasz R., Ewa S., Kasia L. oraz `admin@firma.pl` (admin). W seedzie służą tylko jako historia rezerwacji: nie mają hasła ani tożsamości Google. Hasło `test1234` dostają wyłącznie w lokalnym Dockerze (`supabase/local/dev.sql`). Celowo są na domenie spoza `ALLOWED_EMAIL_DOMAIN`: gdyby leżały na domenie firmy, prawdziwa osoba o tym samym adresie po zalogowaniu przez Google mogłaby przejąć konto demo (Supabase łączy tożsamości po adresie e-mail), łącznie z rolą admina.
- Zaplanowany tydzień 14–18.12.2026 w tym samym układzie co listopad (12 rezerwacji `booked`, w tym całodniowe „na wszelki wypadek”). Konta demo nikt nie odbiera, więc 30 min po starcie każda rezerwacja wygasa i auto wraca do puli: tak widać regułę no-show w działaniu.
- Seed jest idempotentny; historia nie jest dodawana do bazy, w której auta mają już inny stan licznika.

**Produkcja: `supabase/demo/produkcja.sql`** (raz, ręcznie w SQL Editor; nie jest migracją). Usuwa konta `@firma.pl` z seeda i zakłada konta demo na domenie firmy z prefiksem `demo.` (np. `demo.anna@jakubjaszcz.pl`; konta demo z wcześniejszej wersji na `cepixel.com`/`jobiren.com` przenosi na nią razem z historią): prefiks chroni przed przejęciem konta przez prawdziwą osobę o tym samym adresie, a żadne konto demo nie jest adminem. Dogrywa listopad 16–20.11 z zadania oraz dwa tygodnie grudnia do testowania wszystkich funkcji: 7–11.12 (zakończone, spóźniony zwrot, kilkudniowy, anulowany, no-show, serwis) i 14–18.12 (zaplanowane, 15.12 wszystkie auta zajęte, kilkudniowy, serwis). Prawdziwych rezerwacji nie rusza (kolidujące demo pomija), liczniki aut tylko podnosi. Uruchom go po nadaniu ról adminów: serwis demo zapisuje się na pierwszego admina. Pokryty testem.

## Dostęp dla rekrutacji

Dostęp mają wyłącznie konta Google z domeny `jakubjaszcz.pl` (`ALLOWED_EMAIL_DOMAIN`); konto spoza niej nie zostanie założone, a już istniejące baza blokuje (nie zaloguje się ani nie odświeży sesji) i aplikacja wylogowuje.

Konta testowe (Google Workspace, hasła przekazane osobno): `pracownik1@jakubjaszcz.pl` i `pracownik2@jakubjaszcz.pl`, oba z rolą administratora (kolejne osoby z domeny awansuje się w Administracja → Użytkownicy). Administrator ma też widok pracownika (Start, Moje przejazdy), więc jednym kontem sprawdzisz rezerwację, a drugim listę oczekujących i powiadomienia.

Zmiana domeny nie usuwa kont: rezerwacje, przejazdy i raporty zostają, a konta spoza domeny tracą dostęp (w zakładce Użytkownicy oznaczone „poza domeną”). Gdy domena wróci na listę, blokada zdejmuje się sama.

## Role

- **Pracownik:** widzi zajętość wszystkich aut, rezerwuje (także na kilka dni), odbiera i zwraca auto z odczytem licznika, przedłuża o 30/60 min, anuluje własne rezerwacje. Widzi tylko własne przebiegi.
- **Administrator:** dodatkowo przenosi auto do serwisu na wybrany okres (zaplanowane wyjazdy w tym czasie anulują się same, z powodem; w zakładce Flota widzi status każdego auta i zaplanowany serwis), zwalnia auto (anuluje cudzą rezerwację albo serwis, z powodem) jednym kliknięciem w pasek na harmonogramie floty, który pokazuje też szczegóły i historię zmian; nadaje i odbiera rolę administratora innym (zakładka Użytkownicy), widzi wszystkie przebiegi i raport floty za tydzień, miesiąc albo rok (przełącznik i strzałki ‹ ›): przebieg i wykorzystanie każdego auta (faktyczne godziny jazdy / dni robocze × 10 h), puste blokady, nieodebrane rezerwacje i nieobsłużone prośby z listy oczekujących; dla każdego pracownika łączne km i lista wyjazdów (data, auto, cel, liczniki), nieodebrane rezerwacje, eksport CSV (średnik + BOM, otwiera się poprawnie w polskim Excelu).

## Najważniejsze decyzje techniczne

- **Reguły w bazie, nie w formularzu.** Zakaz nakładania się rezerwacji to `EXCLUDE USING gist` na `tstzrange(planned_start, effective_end)`. Dwie osoby w tej samej sekundzie: jedna dostaje auto, druga błąd `23P01`.
- **Wcześniejszy zwrot zwalnia auto od razu.** `effective_end = COALESCE(actual_end, planned_end)` jest kolumną wyliczaną, więc zwrot skraca blokadę w tym samym zapisie.
- **Licznik nie cofa się.** Trigger przy wydaniu sprawdza stan względem poprzedniego zwrotu (z `SELECT … FOR UPDATE` przeciw wyścigom), CHECK pilnuje, by zwrot ≥ wydanie, a drugi trigger blokuje ręczne cofnięcie licznika auta.
- **Wydanie i zwrot przez funkcje RPC** (`SECURITY DEFINER`, sprawdzają `auth.uid()` i rolę), a nie przez bezpośredni `UPDATE` z klienta.
- **Prywatność liczników.** Tabela `vehicles` jest czytelna tylko w kolumnach publicznych. Stan licznika zwraca `vehicle_odometers()`: adminowi wszystkie, pracownikowi tylko auta, które ma zarezerwowane.
- **Domena wymuszana w bazie, nie tylko w aplikacji** (migracja 0016). Trigger na `auth.users` nie tworzy konta spoza domeny. Każda zmiana listy domen (Deploy, skrypt demo) i zmiana adresu konta nakłada kontom spoza listy blokadę Supabase Auth (`banned_until`) i kasuje ich sesje, więc nie odświeżą tokenu nawet z pominięciem aplikacji; `is_admin()` wymaga domeny, więc uprawnienia admina znikają od razu. Gdy domena wraca, blokada zdejmuje się sama (ręczny ban z panelu Supabase zostaje). Dodatkowo proxy i callback wylogowują sesję spoza `ALLOWED_EMAIL_DOMAIN`.
- **No-show wygasa po 30 min.** Status `expired` (odróżniony od `cancelled`, do statystyk). Usuwa główną przyczynę braku aut z analizy: rezerwacje na cały dzień „na wszelki wypadek”.
- **Rezerwacja o dowolnej porze, termin 8–18.** Formularz: cel → dzień → godzina → na ile → wolne auto (zajętość liczona dla wybranego przedziału). Odbiór najwcześniej 15 min przed startem (migracja 0010), żeby rezerwacja na jutro nie pozwalała zabrać auta dziś.
- **Widok pracownika jak aplikacja mobilna.** Pracownik ma jeden prosty ekran. RWD: telefon (<768 px) jak aplikacja z dolną nawigacją; od 768 px zwykła strona z nawigacją w górnym pasku; od 1024 px dwie kolumny (wyszukiwarka i rezerwacja obok ostatnich celów). Na ekranie: „Dokąd jedziesz?”, ostatnie cele jednym dotknięciem, a gdy ma rezerwację — karta z jedną główną akcją (przepustka / zwrot). Zakładka „Przejazdy” to lista jak historia kursów. Lista floty, harmonogram i statystyki zostają w widoku admina: pracownikowi nie są potrzebne do zarezerwowania auta.
- **Przepustka dla portiera.** Pełnoekranowy ekran w telefonie: zielony (wydaj kluczyk), pomarańczowy (za wcześnie), czerwony (wygasła). Bez trzeciej roli w systemie.
- **Godziny wydawania aut.** Wyjazd tylko pn–pt 8:00–18:00 (Europe/Warsaw), wymuszone triggerem. Serwis bez ograniczeń.
- **Lista oczekujących z powiadomieniem** (migracja 0013). Gdy w wybranym terminie wszystkie auta są zajęte, formularz zamiast „Zarezerwuj” proponuje „Powiadom mnie, gdy auto się zwolni”; baza odrzuca zapis, jeśli jakieś auto jest wolne, termin minął albo jest poza 8–18. Gdy auto się zwolni (anulowanie, no-show, wcześniejszy zwrot, skrócenie), trigger zapisuje powiadomienie każdemu, dla kogo auto jest teraz wolne w całym jego terminie. Pracownik rezerwuje z powiadomienia jednym dotknięciem (`claim_waitlist`: pierwsze wolne auto); rezerwacja z formularza też zamyka wpis. Reguła „godziny 8–18” jest teraz jedną funkcją `trip_hours_violation()` dla rezerwacji i listy. Odpowiedź na brak aut z analizy, zamiast zakupu czwartego auta.
- **Role nadawane w aplikacji** (migracja 0015). Rola zmienia się tylko przez `set_user_role()`; bezpośredni `UPDATE` na `profiles` jest odebrany, więc zasad nie da się obejść z przeglądarki. Admin nie odbierze roli sobie (blokada wierszy chroni też przed dwoma adminami odbierającymi sobie role naraz), więc w bazie zawsze zostaje admin. Konto demo (`demo.…`) nie zostanie adminem. Profil zapisuje, kto i kiedy ostatnio zmienił rolę.
- **Zwalnianie auta z harmonogramu.** Paski na wykresie dnia są przyciskami: admin klika rezerwację, widzi szczegóły i historię, podaje powód i zwalnia auto. To ta sama funkcja `cancel_reservation()` co z listy, więc lista oczekujących dostaje powiadomienie tak samo.
- **Raport za tydzień / miesiąc / rok** (migracja 0014). Jedna funkcja `fleet_report(okres, dzień)` liczy wszystkie skale; granice okresu w czasie `Europe/Warsaw`, tydzień od poniedziałku. Wykorzystanie = faktyczne godziny jazdy / (aktywne auta × dni robocze × 10 h), jak w analizie, więc tydzień 16–22.11 daje dokładnie 42,9%. `monthly_report` zostaje jako nakładka dla zgodności.
- **Historia zmian rezerwacji** (migracja 0012). Trigger na `reservations` zapisuje w `reservation_events` każdą zmianę: utworzenie, odbiór i zwrot z licznikiem, przedłużenie, zmianę terminu, anulowanie z powodem, wygaśnięcie. Trigger zamiast logowania w aplikacji, bo obejmuje każdą ścieżkę zapisu (RPC, serwis, bezpośredni UPDATE admina). Autor to `auth.uid()` z rolą w chwili zmiany; wygasanie no-show jest oznaczone jako „System”, a nie jako użytkownik, którego zapytanie je uruchomiło. Historię widzi właściciel rezerwacji (dotknięcie przejazdu) i admin (klik w pasek harmonogramu albo „Szczegóły” na liście); klient nie może jej dopisać ani zmienić.
- **Serwis anuluje kolidujące rezerwacje** (migracja 0011). Trigger przy zapisie lub wydłużeniu serwisu ustawia zaplanowanym wyjazdom w tym czasie `cancelled`, `cancelled_by` = admin i powód „Auto w serwisie od–do”, który pracownik widzi na liście wyjazdów. Auta w trasie nie da się wysłać na serwis: zapis jest odrzucany, dopóki wyjazd się nie skończy albo admin go nie anuluje. Przed zapisem admin widzi listę rezerwacji do anulowania.
- **Testy na prawdziwym Postgresie.** PGlite uruchamia te same migracje co produkcja, bez Dockera, także w GitHub Actions przy każdym pushu.
- **Lokalne środowisko w Dockerze.** Supabase CLI daje ten sam stos co produkcja (Postgres, GoTrue, PostgREST), więc migracje i RLS działają lokalnie identycznie. Aplikacja ma osobny kontener tylko do testów; produkcję buduje Vercel.

## Zmiany względem analizy

| Analiza | Aplikacja | Dlaczego |
|---------|-----------|----------|
| Osobne API w Go | Tylko Supabase (RLS + RPC) | Mniej ruchomych części, uprawnienia w jednym miejscu (baza), darmowy plan |
| Domena wpisana w SQL | Domena z ENV (`ALLOWED_EMAIL_DOMAIN`) + `set_allowed_email_domain()` | Wymaganie 1: domena w zmiennej środowiskowej |
| Licznik auta jawny dla wszystkich | Kolumny publiczne + `vehicle_odometers()` | Wymaganie 5: liczniki tylko swoje |
| Brak reguły godzin | Trigger pn–pt 8:00–18:00 | Treść zadania: auta dostępne w dni robocze 8–18. Ogranicza blokady „na wszelki wypadek” po godzinach |
| No-show: admin anuluje ręcznie | Automatyczne wygasanie po 30 min (migracja 0009) | Ręczne zwalnianie nie skaluje się i nie usuwa przyczyny; reguła w bazie działa zawsze |
| Jawne uprawnienia tabel nie były potrzebne | Migracja 0005 z GRANT | Nowy projekt Supabase nie nadał ich domyślnie (błąd 403 na `profiles`) |

## Znane ograniczenia

- Powiadomienia tylko w aplikacji (dzwonek + komunikat po jej otwarciu, odświeżanie co 30 s). Bez e-maila i pusha: wymagałyby zewnętrznej usługi i kluczy.
- Lista oczekujących powiadamia wszystkich pasujących naraz („kto pierwszy, ten jedzie”), bez czasowej blokady auta dla pierwszej osoby z kolejki — blokada wymagałaby crona do jej zwalniania.
- Historia zmian obejmuje zmiany od migracji 0012; starsze rezerwacje nie mają wpisów (tabela `reservations` nie zapisywała daty utworzenia).
- Wygasanie no-show działa bez crona: przy nowej rezerwacji (trigger) i przy odczycie w aplikacji. Do statystyk w czasie rzeczywistym można dodać `pg_cron` co 5 min.
- Przepustka dla portiera to kontrola wzrokowa; nie zastępuje skrytki na kluczyki.
- Godziny pracy w UI liczone w strefie przeglądarki. Rozstrzyga baza (Europe/Warsaw).
- Pracownik spoza domeny z ważnym tokenem dostępu (do 1 h od ostatniego odświeżenia) może do jego wygaśnięcia czytać przez API własne dane; nowego tokenu już nie dostanie, a uprawnienia admina traci od razu.
- Rezerwacja pt → pn jest dozwolona (początek i koniec w dni robocze), więc auto może być poza firmą w weekend.
- Raport rozlicza przejazd w okresie (tydzień / miesiąc / rok) faktycznego zwrotu. Dni robocze to poniedziałek–piątek, bez świąt.

## Korzystanie z AI

_(Opisz własnymi słowami, z jakich narzędzi korzystałeś i do czego.)_ Przykład: asystent AI pomagał przy szkielecie UI, SQL i testach. Każdą zmianę weryfikowałem przez `tsc`, ESLint, testy bazy i build, a reguły biznesowe (nakładanie się, licznik, RLS) są pokryte testami uruchamianymi w CI.
