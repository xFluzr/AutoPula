# AutoPula

System rezerwacji aut służbowych: trzy auta, kilkanaście osób, rezerwacja z telefonu w 30 sekund. Next.js 16 (App Router, TypeScript) i Supabase (Auth z Google, PostgreSQL z RLS), wdrożony na Vercel.

- **Aplikacja:** https://auto-pula.vercel.app
- **Repozytorium:** https://github.com/xFluzr/AutoPula
- **Analiza (część 1):** [ANALIZA.md](./ANALIZA.md)

## Dostęp do aplikacji

Logowanie kontem Google, tylko adresy `@jakubjaszcz.pl`. Przygotowane konta testowe:

| Konto | Rola |
|-------|------|
| `pracownik1@jakubjaszcz.pl` | pracownik |
| `pracownik2@jakubjaszcz.pl` | administrator (ma też widok pracownika) |

Hasła są w mailu z rozwiązaniem. Administrator może nadać rolę admina innym kontom z domeny: Administracja → Użytkownicy.

Co warto sprawdzić:
- **Raport** (`pracownik2` → Administracja → Raport → Tydzień 16–22.11.2026): dane z analizy (1521 km, wykorzystanie 42,9%, 4 nieobsłużone prośby). Także miesiąc i rok, eksport CSV.
- **Tydzień 14–18.12.2026 „żyje”:** konta demo odbierają i zwracają auta o zaplanowanych godzinach (co 5 min), więc w ciągu dnia widać auta w trasie, wcześniejsze zwroty, spóźnienie (pn 13:00, czw 12:00), no-show (śr 10:30), wyjazd kilkudniowy (śr–czw), serwis (czw) i anulowanie (czw 15:00).
- **Rezerwacja i zmiana terminu** (`pracownik1`): cel → dzień → godziny (pasek wolnych godzin) → auto; potem „Zmień termin” na karcie rezerwacji.
- **Lista oczekujących:** wt 15.12 rano wszystkie auta są zajęte → `pracownik1`: „Powiadom mnie, gdy auto się zwolni” (np. 12:00–14:00). Ok. 11:45 jedno auto wraca wcześniej → powiadomienie. Szybciej: `pracownik2` → Administracja → Rezerwacje → klik w pasek → „Zwolnij auto”.
- **7–11.12.2026:** zakończone wyjazdy, spóźniony zwrot, anulowanie, no-show, serwis; historia zmian po kliknięciu rezerwacji.

## Wymagania → realizacja

| # | Wymaganie | Gdzie |
|---|-----------|-------|
| 1 | Google + domena z ENV | `ALLOWED_EMAIL_DOMAIN`; sprawdzana w `/auth/callback`, `src/proxy.ts` i w bazie (migracje 0003, 0008, 0016) |
| 2 | Role, serwis, anulowanie cudzych | panel Administracja; serwis anuluje kolidujące wyjazdy (0011) |
| 3 | Rezerwacje kilkudniowe, brak nakładania w bazie | `EXCLUDE USING gist` (0001); testy „3.” |
| 4 | Wydanie/zwrot, wcześniejszy zwrot zwalnia auto, licznik się nie cofa | `effective_end`, triggery licznika (0001), spóźniony zwrot (0021); testy „4.”, „18.”, „19.” |
| 5 | RLS: zajętość dla wszystkich, przebiegi tylko swoje | polityki RLS (0002, 0003); testy „5.” |
| 6 | Raport miesięczny + CSV | `fleet_report()` (0014), dodatkowo tydzień i rok |
| 7 | Migracje i dane przykładowe | `supabase/migrations`, `supabase/seed.sql`, `supabase/demo/` |
| 8 | Testy w GitHub Actions przy każdym pushu | `tests/db/rules.test.mjs`, `.github/workflows/web-ci.yml` |
| 9 | Vercel, wygodnie na telefonie | mobile-first, dolna nawigacja, arkusze od dołu ekranu |
| + | Lista oczekujących jako kolejka (auto czeka 10 min na pierwszą osobę), powiadomienie o anulowaniu i wcześniejszym zwrocie dla wszystkich, powiadomienia na żywo i ich usuwanie, historia zmian | 0013, 0020, 0023, 0019, 0022, 0018, 0024, 0012 |

## Uruchomienie lokalne

### Docker (zalecane, bez kont Supabase i Google)

Wymaga: Docker, Node.js 20+, `make`, `bash` (Windows: WSL2). Wolne porty 3000 i 54321–54324.

```bash
npm ci
make local          # Supabase w Dockerze + migracje + dane + aplikacja w kontenerze
```

- Aplikacja: http://localhost:3000 (na `/login` przyciski kont testowych)
- Podgląd bazy (Supabase Studio): http://127.0.0.1:54323

Konta lokalne, hasło `test1234` (logowanie hasłem działa tylko lokalnie):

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

Zmienne dla lokalnego Supabase `make local` zapisuje sam w `.env.development.local`, a `make local-down` je usuwa.

Lokalnie zamiast „Zaloguj przez Google” są przyciski kont testowych: lokalny Supabase nie ma klienta Google OAuth (Client ID i Secret są tylko w projekcie produkcyjnym). Żeby sprawdzić Google lokalnie, użyj trybu „Z własnym projektem Supabase” niżej.

### Z własnym projektem Supabase

1. Utwórz projekt Supabase i skonfiguruj Google OAuth („Wdrożenie”, krok 1).
2. Wgraj schemat: `npx supabase db push --db-url "<SUPABASE_DB_URL>"`, potem w SQL Editorze `SELECT set_allowed_email_domain('twoja-domena.pl');`.
3. Skopiuj `.env.example` do `.env.local`, uzupełnij i uruchom `npm ci && npm run dev`.

## Zmienne środowiskowe

| Zmienna | Opis |
|---------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | URL projektu Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | klucz anon/publishable (publiczny, dostęp ogranicza RLS). Nigdy `service_role`. |
| `ALLOWED_EMAIL_DOMAIN` | domena firmy, np. `jakubjaszcz.pl` (można kilka po przecinku). Konto z tej domeny rejestruje się samo przy pierwszym logowaniu. Przy deployu trafia też do bazy (`allowed_email_domains`). |
| `NEXT_PUBLIC_DEV_LOGIN` | tylko lokalnie (`1`): przyciski kont testowych; działa wyłącznie z Supabase na localhost |

Pliki `.env*` (poza `.env.example`) są w `.gitignore`. Wartości produkcyjne są tylko w GitHubie (niżej).

## Testy

```bash
npm test            # reguły bazy na prawdziwym Postgresie (PGlite), bez Dockera
npm run lint && npx tsc --noEmit && npm run build
```

Testy uruchamiają wszystkie migracje od zera i sprawdzają reguły w SQL jako konkretni użytkownicy (z RLS): nakładanie się, licznik, wcześniejszy zwrot (z powiadomieniem dla wszystkich), uprawnienia, domena, no-show, serwis, historia, lista oczekujących i kolejka 10 min, zmiana terminu, anulowanie z powiadomieniem, spóźniony zwrot, usuwanie powiadomień, jedno auto na osobę. GitHub Actions (`Web CI`) uruchamia lint, typy, testy i build przy każdym pushu.

## Wdrożenie

Merge do `main` → `Web CI` → `Deploy`: najpierw migracje w Supabase (`supabase db push`) i lista domen, potem build na Vercel. Konfiguracja tylko w **GitHub → Settings → Secrets and variables → Actions**:

| Nazwa | Rodzaj | Wartość |
|-------|--------|---------|
| `ALLOWED_EMAIL_DOMAIN` | Variable | `jakubjaszcz.pl` |
| `NEXT_PUBLIC_SUPABASE_URL` | Variable | Supabase → Project Settings → Data API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Secret | klucz anon/publishable |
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

**Pracownik:** rezerwacja (cel → dzień → godziny → dotknięcie wolnego auta = rezerwacja z „Cofnij”, także kilkudniowa) z paskiem wolnych godzin danego dnia, zmiana terminu lub auta przed odbiorem, przepustka dla portiera przy odbiorze, „Zwrot kluczyków”: najpierw licznik w aplikacji, dopiero potem ekran „Przyjmij kluczyk” dla portiera, odbiór i zwrot z licznikiem (gdy poprzedni kierowca się spóźnia — automatycznie inne wolne auto), przedłużenie o 30/60 min, anulowanie (pozostali dostają powiadomienie „Zwolniło się auto”), lista oczekujących jako kolejka: zwolnione auto czeka 10 min na pierwszą osobę, potem przechodzi na następną (powiadomienie na żywo, rezerwacja jednym przyciskiem), historia własnych przejazdów i zmian, powiadomienia do usunięcia pojedynczo albo wszystkie (0024).

**Administrator:** harmonogram floty („Zwolnij auto” po kliknięciu paska), serwis (anuluje kolidujące rezerwacje), raport za tydzień / miesiąc / rok z eksportem CSV, historia zmian każdej rezerwacji, nadawanie roli admina.

## Najważniejsze decyzje techniczne

- **Reguły w bazie, nie w formularzu:** brak nakładania się (`EXCLUDE` na przedziale `[planned_start, effective_end)`), licznik nie cofa się, godziny pn–pt 8–18, no-show wygasa po 30 min, serwis anuluje kolidujące wyjazdy. Dwie osoby w tej samej sekundzie: wygrywa pierwsza, druga dostaje czytelny komunikat.
- **Jedna osoba, jedno auto naraz:** druga rezerwacja tej samej osoby w tym samym czasie jest odrzucana w bazie, także przy zmianie terminu, przedłużeniu i zapisie na listę oczekujących (0027). Trigger z blokadą wiersza osoby zamiast drugiego `EXCLUDE`, bo constraint sprawdzałby też istniejące dane i jedna stara podwójna rezerwacja zatrzymałaby wdrożenie.
- **Wcześniejszy zwrot zwalnia auto od razu:** `effective_end = COALESCE(actual_end, planned_end)`. Pierwsza osoba z listy oczekujących dostaje ofertę, a jeśli nikt nie czeka, wszyscy poza oddającym dostają „Zwolniło się auto” z wolnym terminem do planowanego końca (0022; bez powiadomienia, gdy zostało ≤ 15 min). Auto czekające 10 min na osobę z listy jest dla innych widoczne jako „Czeka na osobę z listy do HH:MM” (`waitlist_holds()`, 0023), a nie jako wolne.
- **Bez osobnego backendu:** Supabase (RLS + funkcje RPC `SECURITY DEFINER`) zamiast własnego API. Mniej elementów, darmowy plan, uprawnienia w jednym miejscu.
- **Uprawnienia w RLS i RPC:** każdy widzi zajętość wszystkich aut, ale liczniki i przebiegi tylko swoje; odbiór, zwrot, anulowanie, zmiana terminu i role tylko przez funkcje, które sprawdzają właściciela lub admina.
- **Domena wymuszana w bazie:** konto spoza `ALLOWED_EMAIL_DOMAIN` nie powstanie, a istniejące jest blokowane w Supabase Auth (dane i historia zostają).
- **Historia zmian rezerwacji** zapisywana triggerem (kto, kiedy, co) dla każdej ścieżki zapisu.
- **Prosto dla każdego:** dotknięcie wolnego auta od razu je rezerwuje (bez dodatkowego „Zatwierdź”), a pomyłkę cofa przycisk „Cofnij” w potwierdzeniu. Powiadomienie o zwolnionym aucie zostaje na ekranie do zamknięcia.
- **Lista oczekujących to kolejka:** zwolnione auto dostaje pierwsza osoba w kolejce, dla której pasuje cały termin. Przez 10 min nikt inny go nie zarezerwuje (trigger na `reservations`), potem oferta przechodzi dalej, a spóźniony trafia na koniec kolejki. Bez crona: przekazanie robi `expire_waitlist()` przy każdym odświeżeniu powiadomień (co 30 s), a sama blokada wygasa punktualnie, bo porównuje z `now()` (0020).
- **Spóźniony zwrot nie blokuje następnej osoby:** „Odbierz” najpierw woła `prepare_pickup()`. Auto jeszcze w trasie po terminie → rezerwacja sama przechodzi na inne wolne auto („weź Corollę”), a bez wolnego odbiór jest zablokowany, spóźniony i admin dostają powiadomienie, a czekający — „Auto wróciło” po zwrocie. `pickup_vehicle()` też odrzuca odbiór auta w trasie (0021).
- **Anulowanie i wcześniejszy zwrot widzą wszyscy:** gdy ktoś anuluje zaplanowany wyjazd albo odda auto przed czasem (0022), każdy poza nim dostaje powiadomienie z autem i terminem (0019). Pomijamy osoby z listy oczekujących (mają już własne), „Cofnij” zaraz po rezerwacji, miniony termin, anulowanie przez serwis (auto dalej zajęte) i auto przejęte przez kolejkę.
- **Powiadomienia na żywo:** Supabase Realtime na tabeli `notifications` (RLS: każdy dostaje tylko swoje); odpytywanie co 30 s zostaje jako zapas.
- **Raport liczy godziny pracy:** wyjazd kilkudniowy to tylko godziny pn–pt 8–18, bez nocy i weekendu, bo tak samo liczona jest pojemność auta (`work_hours()`, 0025). Wcześniej wyjazd pn–pt dawał 212% wykorzystania.
- **Licznik przy odbiorze:** niższy niż ostatni jest odrzucany, wyższy trzeba potwierdzić drugi raz. Ktoś mógł nie zapisać jazdy, ale częściej to literówka.
- **Testy na prawdziwym Postgresie w procesie (PGlite):** te same migracje co produkcja, szybkie w CI, bez Dockera.
- **Wdrożenie tylko z GitHuba:** migracje i build w jednym workflow, sekrety w jednym miejscu.

## Zmiany względem analizy

| Pierwsza wersja analizy | Aplikacja | Dlaczego |
|-------------------------|-----------|----------|
| Osobne API | Tylko Supabase (RLS + RPC) | Mniej ruchomych części, uprawnienia w jednym miejscu |
| No-show: admin anuluje ręcznie | Automatyczne wygasanie po 30 min | Ręczne zwalnianie zostawiało ten sam problem co rezerwacje „na wszelki wypadek” |
| Lista oczekujących i historia zmian „po MVP” | W MVP | Wszystkie 4 nieobsłużone prośby z tygodnia mieściły się w czasie zwolnionym przez wcześniejsze zwroty — trzeba o tym powiadomić czekających |
| Raport miesięczny | Tydzień / miesiąc / rok | Tydzień z analizy da się porównać 1:1 z arkuszem |
| Portier bez roli w systemie | Przepustka w telefonie pracownika, odbiór najwcześniej 15 min przed startem; przy zwrocie ekran „Przyjmij kluczyk” pojawia się dopiero po wpisaniu licznika | Portier sprawdza wzrokowo, bez osobnego konta; zwrot kluczyka wymusza wpisanie przebiegu |
| Liczniki aut jawne dla wszystkich | Kolumny publiczne + `vehicle_odometers()` | Wymaganie 5: liczniki tylko swoje |
| Konto spoza domeny tylko nie powstaje | Istniejące konta spoza domeny są blokowane | Zmiana `ALLOWED_EMAIL_DOMAIN` musi działać także wstecz |
| Lista oczekujących: powiadomienie dla wszystkich czekających naraz | Kolejka: auto czeka 10 min na pierwszą osobę, potem przechodzi dalej | Przy dwóch osobach na ten sam termin wygrywał szybszy telefon, a nie ten, kto zapisał się wcześniej |
| Powiadomienie o zwolnionym aucie tylko dla listy oczekujących | Anulowanie i wcześniejszy zwrot ogłaszane wszystkim | Kto się nie zapisał, nie wiedział, że auto stoi wolne |
| Spóźnienie: ostrzeżenie dla następnej osoby i admina | Przy odbiorze: automatycznie inne wolne auto, a bez niego blokada + powiadomienie dla spóźnionego i admina | Ostrzeżenie samo nie daje auta; następna osoba ma od razu dostać inne, bez wybierania |
| Jedna osoba mogła zarezerwować kilka aut na tę samą godzinę | Jedno auto na osobę w danym czasie | Jedna osoba mogła zablokować całą flotę „na wszelki wypadek” |

Doszła też zmiana terminu przez pracownika: przy „anuluj i zarezerwuj od nowa” auto mógł w międzyczasie zająć ktoś inny.

## Znane ograniczenia

- Powiadomienia tylko w otwartej aplikacji (na żywo, w zapasie co 30 s), bez e-maila i pusha.
- Spóźnienie wykrywamy dopiero, gdy następna osoba naciśnie „Odbierz” (bez crona). Wcześniej harmonogram pokazuje rezerwację spóźnionego do planowanej godziny końca.
- Oferta z kolejki przechodzi na następną osobę przy najbliższym odświeżeniu u kogokolwiek z otwartą aplikacją (do 30 s po upływie 10 min); gdy nikt nie ma jej otwartej, następna osoba dowie się później. Blokada auta wygasa jednak punktualnie.
- Gdy nikt z kolejki nie weźmie auta, pozostali nie dostają ogłoszenia „Zwolniło się auto” — widzą je jako wolne na pulpicie.
- Wygasanie no-show bez crona: przy odczycie i przy nowej rezerwacji.
- Raport liczy godziny pn–pt 8–18 bez świąt (0025); cały przejazd wlicza się do okresu zwrotu.
- Przepustka to kontrola wzrokowa, nie zastępuje skrytki na kluczyki.
- Testy automatyczne obejmują reguły w bazie; interfejs sprawdzany ręcznie, bez testów end-to-end.

## Korzystanie z AI

Aplikację budowałem z Claude Code (agent w terminalu, model Claude Opus), który pracował bezpośrednio w repozytorium. Analiza, decyzje produktowe i zakres były moje. Na start agent dostał moje zasady pracy (reguły w bazie, migracje idempotentne, bez `any`, testy i build po każdej zmianie, mobile-first, komunikaty po polsku), a potem kolejne zadania: konkretne funkcje, poprawki po moich testach na telefonie i na produkcji, dane demo, wdrożenie.

Jak pilnowałem jakości:
- każda zmiana na osobnym branchu i przez pull request, push dopiero po mojej akceptacji;
- każda reguła biznesowa w migracji SQL z testem w `tests/db/rules.test.mjs`;
- przed commitem lint, `tsc`, testy i build, a CI powtarza to przy każdym pushu;
- funkcje sprawdzane ręcznie lokalnie (Docker) i na produkcji kontami testowymi.
