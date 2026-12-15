# Czy kupić czwarte auto?

Analiza floty i projekt systemu rezerwacji. Dane: tydzień 16–20.11.

## Werdykt: NIE

| Metryka | Wartość |
|---------|---------|
| Faktyczne wykorzystanie floty | **42,9%** |
| Rezerwacji to puste blokady | **33,4%** |
| Próśb z czatu dało się obsłużyć | **4/4** |
| Wykorzystanie przy pełnym popycie | **52,3%** |
| Czwarte auto | ok. 120 tys. zł |

Flota nie jest przeciążona, tylko źle zarządzana. Auta stoją na parkingu, a w arkuszu są „zajęte”.

## 1. Liczby

Pojemność: 3 auta × 10 h (8:00–18:00) × 5 dni = **150 h**.
Faktyczne = od początku rezerwacji do faktycznego zwrotu (np. #1: 8:00 → 12:30 = 4 h 30 m; spóźnienia #3 i #7 liczone w całości).
Puste blokady = czas od zwrotu do końca rezerwacji (#1: 12:30 → 18:00 = 5 h 30 m).
Popyt łączny = faktyczne + godziny próśb z czatu (wt: 3 h + 3 h, czw: 6 h + 2 h).

| Dzień | Zarezerw. | Faktyczne | Puste blokady | Nieobsł. (czat) | Popyt łączny |
|-------|-----------|-----------|---------------|-----------------|--------------|
| Pon 16.11 | 24 h | 18 h 20 m | 5 h 50 m | 0 h | 61,1% |
| Wt 17.11 | 30 h | 17 h 35 m | 12 h 25 m | 6 h | 78,6% |
| Śr 18.11 | 8 h | 7 h 50 m | 0 h 30 m | 0 h | 26,1% |
| Czw 19.11 | 30 h | 16 h 40 m | 13 h 20 m | 8 h | 82,2% |
| Pt 20.11 | 4 h | 4 h | 0 h | 0 h | 13,3% |
| **RAZEM** | **96 h (64,0%)** | **64 h 25 m (42,9%)** | **32 h 05 m (33,4%)** | **14 h** | **78 h 25 m (52,3%)** |

Wszystkie 4 prośby z czatu dało się obsłużyć obecnymi autami, bo auta wracały wcześniej:

| Prośba | Wolne auto | Od kiedy wolne |
|--------|-----------|----------------|
| wt Marek W. 13–16 | Octavia | 11:45 (#4) |
| wt Anna K. 14–17 | Corolla | 13:00 (#5) |
| czw Piotr M. 11–17 | Octavia | 10:30 (#9) |
| czw Kasia L. 13–15 | Transporter | 12:15 (#11) |

Czwarte auto obniżyłoby wykorzystanie do ok. **39%** (78 h 25 m z 200 h).

## 2. Przyczyna i rozwiązanie

**Przyczyna:** 5 krótkich wyjazdów zarezerwowano na cały dzień (#1, #4, #5, #9, #11) → 30 h pustych blokad, czyli 93,5% wszystkich strat (30 h z 32 h 05 m). Arkusz nie pokazuje zwrotu ani nie pozwala łatwo przedłużyć rezerwacji.

**Jak aplikacja usuwa problem:**

1. Zwrot zwalnia slot od razu (stan licznika w telefonie), a o wolnym aucie dowiaduje się pierwsza osoba z listy oczekujących albo, gdy nikt nie czeka, cała firma. W tygodniu z analizy wszystkie 4 prośby z czatu trafiłyby tak na auto oddane przed czasem.
2. Rezerwacja <30 s, krótkie domyślne przedziały, „Przedłuż o 30/60 min”.
3. Raport za tydzień, miesiąc lub rok: przebieg i wykorzystanie każdego auta, nieobsłużone prośby; dla każdego pracownika łączne km, każdy wyjazd (data, auto, cel, liczniki), godziny zarezerwowane vs faktyczne, nieodebrane rezerwacje.

## 3. Scenariusz awarii: 2 auta

Pojemność 2 aut: 100 h/tydzień. Popyt: 78 h 25 m (78,4%). Bez przesuwania godzin: ok. **81%** popytu; po przesunięciu do ~90%. Braki w 3 dni po 3,5–5,75 h → lista oczekujących + dowynajęcie na wt/czw, nie zakup 4. auta.

## 4. Przypadki brzegowe (MVP)

| # | Sytuacja | Zachowanie |
|---|----------|------------|
| 1 | Wcześniejszy zwrot | `actual_end` skraca blokadę, slot wolny od razu; pierwsza osoba z listy oczekujących dostaje ofertę, a gdy nikt nie czeka — wszyscy dostają powiadomienie „Zwolniło się auto” na resztę terminu |
| 2 | Spóźnienie, ktoś czeka | Przy „Odbierz” system sprawdza, czy auto wróciło. Jeśli nie, sam przenosi rezerwację na inne wolne auto (pracownik nie wybiera); gdy wolnego nie ma, blokuje odbiór z informacją, kto i do kiedy miał auto, i powiadamia spóźnionego oraz admina. Po zwrocie czekający dostaje „Auto wróciło”. Spóźnione auto nie jest oferowane jako wolne przez najbliższe 2 h. Zwrot zawsze się zapisuje, a karta z przyciskiem „Zwrot kluczyków” zostaje na ekranie aż do zwrotu |
| 3 | Spóźnienie, auto wolne | Przedłużenie jednym kliknięciem |
| 4 | Rezerwacja w tej samej sekundzie | Wygrywa pierwsza; druga odrzucona przez `EXCLUDE USING gist` |
| 5 | Rezerwacja kilkudniowa | Ciągła blokada `timestamptz`, raport wg okresu zakończenia, godziny tylko pn–pt 8–18 (bez nocy i weekendu) |
| 6 | Auto w serwisie | Wpis `maintenance`; zaplanowane wyjazdy w tym czasie anulowane automatycznie (trigger) z powodem i terminem serwisu; auto w trasie blokuje zapis serwisu |
| 7 | Admin anuluje cudzą | Status `cancelled`, kto/kiedy/dlaczego |
| 8 | Licznik cofnięty | Odrzucone w bazie; formularz podpowiada ostatni stan, a wyższy przy odbiorze prosi o potwierdzenie |
| 9 | No-show | Bez odbioru 30 min po starcie rezerwacja wygasa (`expired`), auto wraca do puli; odbiór i przedłużenie po czasie odrzucone w bazie |
| 10 | Konto spoza domeny | Odrzucone wg `ALLOWED_EMAIL_DOMAIN` |
| 11 | Odczyt cudzych przebiegów | Tylko własne `trip_logs` (+ admin) |
| 12 | Zwrot na przełomie miesiąca | Rozliczenie wg `actual_end`, bez dublowania km |
| 13 | Rezerwacja poza 8:00–18:00 lub w weekend | Odrzucona w bazie (trigger); serwis admina bez ograniczeń |
| 14 | Przedłużenie, gdy następna osoba już zarezerwowała | Odrzucone (`EXCLUDE`), czytelny komunikat w aplikacji |
| 15 | Kluczyk bez rezerwacji | Portier wydaje kluczyk tylko po zielonej przepustce w telefonie (od 15 min przed startem); żywy zegar utrudnia pokazanie zrzutu ekranu |
| 22 | Zwrot kluczyka bez wpisania licznika | „Zwrot kluczyków” najpierw prosi o licznik; ekran „PRZYJMIJ KLUCZYK” (przebieg i godzina) dla portiera pojawia się dopiero po jego zapisaniu |
| 23 | Stare powiadomienia zasłaniają nowe | Pracownik usuwa powiadomienia pojedynczo albo wszystkie (RLS: tylko własne) |
| 16 | Rezerwacja na jutro założona dziś wieczorem | Dozwolona: rezerwować można o każdej porze, termin musi mieścić się w pn–pt 8–18. Odbiór najwcześniej 15 min przed startem (RPC), więc nie da się wejść w cudzy przedział |
| 17 | Spór „kto anulował / przedłużył?” | Historia zmian rezerwacji w bazie (trigger): kto, kiedy, co; wygaśnięcie jako „System” |
| 18 | Wszystkie auta zajęte w wybranym terminie | Lista oczekujących: powiadomienie w aplikacji, gdy auto się zwolni (anulowanie, no-show, wcześniejszy zwrot); kolejka: auto czeka 10 min na pierwszą zapisaną osobę, potem przechodzi na następną (pozostali widzą to auto jako „Czeka na osobę z listy do HH:MM”) (spóźniony na koniec kolejki); rezerwacja jednym dotknięciem. Anulowanie i wcześniejszy zwrot dodatkowo powiadamiają wszystkich pozostałych — także tych, którzy nie zapisali się na listę |
| 19 | Odejście / zastępstwo administratora | Admin nadaje rolę innym w aplikacji; sobie roli nie odbierze, więc zawsze zostaje co najmniej jeden admin; konta demo nie mogą być adminem |
| 20 | Zmiana domeny firmy / zwolniony pracownik z innej domeny | Baza blokuje logowanie i odświeżanie sesji kontom spoza domeny i odbiera im uprawnienia admina; dane zostają, blokada znika, gdy domena wróci |
| 21 | Zmiana planów: wyjazd przesunięty na inną godzinę | Pracownik sam zmienia termin (lub auto) przed odbiorem, jeśli jest wolne — bez anulowania i ryzyka utraty auta; pasek wolnych godzin podpowiada termin; zwolniony stary termin powiadamia listę oczekujących |
| 24 | Ta sama osoba rezerwuje drugie auto na tę samą godzinę | Odrzucone w bazie z informacją o istniejącej rezerwacji; dotyczy też zmiany terminu, przedłużenia i listy oczekujących. Terminy stykające się są dozwolone, serwis nie podlega regule |

## 5. Model danych

SQL: `supabase/migrations/` (odtwarza bazę od zera, migracje idempotentne).

| Tabela | Najważniejsze pola |
|--------|--------------------|
| `profiles` | `id` (= `auth.users.id`), `email`, `full_name`, `role` (`employee`/`admin`) |
| `vehicles` | `name`, `plate_number`, `current_odometer_km`, `is_active` |
| `reservations` | `vehicle_id`, `user_id`, `type` (`trip`/`maintenance`), `status`, `planned_start/end`, `actual_start/end`, `effective_end` = `COALESCE(actual_end, planned_end)`, `cancelled_by`, `cancel_reason` |
| `trip_logs` | `reservation_id`, `user_id`, `vehicle_id`, `odometer_start_km`, `odometer_end_km`, `distance_km` (wyliczany) |
| `allowed_email_domains` | dozwolona domena (z `ALLOWED_EMAIL_DOMAIN`) |
| `reservation_events` | historia zmian: `reservation_id`, `action`, `actor_id`, `actor_role`, `details` (stare/nowe wartości) |
| `waitlist` | `user_id`, `vehicle_id` (opcjonalnie), termin, `status` (`waiting`/`booked`/`cancelled`/`expired`), `queued_at` (kolejność), `offered_vehicle_id` + `offer_expires_at` (oferta na 10 min) |
| `notifications` | `user_id`, `kind`, `title`, `body`, `vehicle_id`, `reservation_id`, `read_at` |

Kluczowe ograniczenia:

- `EXCLUDE USING gist` na `[planned_start, effective_end)` dla aktywnych rezerwacji tego samego auta. Wcześniejszy zwrot skraca `effective_end`, więc zwalnia auto od razu.
- Trigger: `odometer_start_km` ≥ `vehicles.current_odometer_km`, `odometer_end_km` ≥ `odometer_start_km`, licznika auta nie da się cofnąć.
- Trigger: wyjazd tylko pn–pt 8:00–18:00 (Europe/Warsaw).
- Trigger: jedna osoba ma najwyżej jedno auto w danym czasie (`enforce_one_car_per_person()`).
- Trigger na `auth.users`: konto spoza dozwolonej domeny nie powstaje.
- RLS: zajętość aut widzą wszyscy, liczniki i przebiegi tylko własne, admin wszystko.
- CHECK: role, statusy (`booked`, `in_progress`, `completed`, `cancelled`, `expired`), `planned_end > planned_start`.
- No-show: `expire_no_shows()` oznacza nieodebrane rezerwacje jako `expired` przed każdym INSERT (trigger) i przy odczycie w aplikacji; `pickup_vehicle`/`extend_reservation` odrzucają rezerwację po 30 min.
- Serwis: `maintenance_cancels_trips()` (trigger BEFORE INSERT/UPDATE) anuluje kolidujące wyjazdy `booked`, a przy wyjeździe `in_progress` odrzuca serwis.
- Zmiana terminu: `reschedule_reservation()` tylko dla właściciela lub admina i tylko przed odbiorem; kolizje i godziny pilnują te same reguły co przy rezerwacji.
- Historia i lista oczekujących: triggery zapisują każdą zmianę rezerwacji i powiadamiają czekających, gdy auto się zwolni.
- Kolejka: `enforce_waitlist_hold()` (trigger na `reservations`) nie pozwala nikomu poza osobą z ofertą zarezerwować auta przez 10 min; `waitlist_holds()` pokazuje innym takie auto jako zajęte, bez danych osoby.
- Spóźniony zwrot: `prepare_pickup()` przed odbiorem przenosi rezerwację na inne wolne auto albo blokuje odbiór; `pickup_vehicle()` odrzuca auto, które jest jeszcze w trasie.
- Ogłoszenie „Zwolniło się auto”: trigger przy anulowaniu i wcześniejszym zwrocie, wszystkim poza autorem zmiany.
- Powiadomienia: RLS na odczyt i usuwanie tylko własnych; publikacja Supabase Realtime.
- Konta spoza domeny (także istniejące po zmianie domeny) są blokowane w Supabase Auth.

## 6. Zakres MVP

**Budujemy:** logowanie Google (domena), rezerwacja <30 s o dowolnej porze na termin 8–18 (cel → dzień → godziny → dotknięcie wolnego auta = rezerwacja, z „Cofnij”; także kilkudniowa), prosty ekran pracownika w stylu aplikacji mobilnej, przepustka dla portiera w telefonie (przy zwrocie „Zwrot kluczyków”: ekran dla portiera dopiero po wpisaniu licznika), wydanie/zwrot z walidacją licznika, automatyczne wygasanie no-show, panel admina (zwalnianie auta kliknięciem w harmonogram, nadawanie ról), historia zmian rezerwacji, lista oczekujących jako kolejka (10 min dla pierwszej osoby) z powiadomieniem w aplikacji na żywo, ogłoszenie „Zwolniło się auto” przy anulowaniu i wcześniejszym zwrocie, usuwanie powiadomień, spóźniony zwrot: inne wolne auto albo blokada odbioru, raport per pracownik (km, cele, auta) + CSV dla Excela, zmiana terminu przed odbiorem, pasek wolnych godzin w formularzu, migracje, testy CI.

**Nie budujemy:** powiadomienia e-mail/push (tylko w aplikacji), GPS/OBD, paliwo/faktury/ubezpieczenia, Calendar/Slack, app natywna, akceptacja przełożonego, konto/rola dla portiera (wystarcza ekran w telefonie pracownika), skrytka na kluczyki.

## 7. Metryki po miesiącu

| Metryka | Teraz | Cel |
|---------|-------|-----|
| Puste rezerwacje | 33,4% | <10% |
| Nieobsłużone wyjazdy | 4 / tydzień | max 1 / miesiąc |
| Faktyczne wykorzystanie | 42,9% | <75–80% |
| Zgodność liczników | brak | 100% |
| Rezerwacja / zwrot | arkusz | <30 s / >90% w 15 min |

Powrót do tematu zakupu: wykorzystanie >80% przez 3 tygodnie przy pustych rezerwacjach <10% i powtarzających się odmowach.
