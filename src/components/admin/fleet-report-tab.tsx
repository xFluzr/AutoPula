"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchCompanies, fetchFleetReport, fetchReportTrips, type ReportTrip } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { formatKm } from "@/lib/format";
import {
  REPORT_PERIODS,
  dayParam,
  periodBounds,
  periodLabel,
  shiftPeriod,
  type ReportPeriod,
} from "@/lib/report-period";
import { cn } from "@/lib/utils";
import type { Company, ReportKpis, ReportPeriodInfo, ReportVehicleSummary } from "@/types";

/** BOM: bez niego Excel psuje polskie znaki. */
function downloadCsv(filename: string, rows: (string | number)[][]) {
  const blob = new Blob(["﻿" + toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const dateFmt = (iso: string) =>
  new Date(iso).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", weekday: "short" });
const timeFmt = (iso: string) =>
  new Date(iso).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });

type UserReport = {
  user_id: string;
  name: string;
  companyId: string | null;
  km: number;
  trips: ReportTrip[];
  cars: { name: string; km: number }[];
  noShows: number;
};

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
      <p className="text-xs font-medium text-zinc-500">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight text-zinc-900", tone)}>{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-zinc-400">{hint}</p> : null}
    </div>
  );
}

function UserCard({ report, defaultOpen }: { report: UserReport; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <li className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-4 text-left hover:bg-zinc-50"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-sm font-semibold text-white">
          {report.name.slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-zinc-900">{report.name}</span>
          <span className="block truncate text-xs text-zinc-500">
            {report.trips.length} {report.trips.length === 1 ? "wyjazd" : "wyjazdy"} ·{" "}
            {report.cars.map((c) => c.name).join(", ") || "—"}
            {report.noShows > 0 ? (
              <span className="text-rose-600"> · nieodebrane: {report.noShows}</span>
            ) : null}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-lg font-semibold tabular-nums text-zinc-900">{formatKm(report.km)}</span>
          <span className="block text-[0.6875rem] text-zinc-400">łącznie</span>
        </span>
        <ChevronDown className={cn("size-5 shrink-0 text-zinc-400 transition-transform", open && "rotate-180")} />
      </button>

      {open ? (
        <div className="border-t border-zinc-100">
          {/* Telefon: wiersze-karty. Desktop: tabela. */}
          <ul className="divide-y divide-zinc-100 md:hidden">
            {report.trips.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-900">{t.purpose}</p>
                  <p className="text-xs text-zinc-500">
                    {dateFmt(t.actual_start)} · {timeFmt(t.actual_start)}–{timeFmt(t.actual_end)}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {t.vehicle_name} <span className="font-mono">{t.plate_number}</span>
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold tabular-nums">{formatKm(t.distance_km)}</p>
                  <p className="text-[0.6875rem] tabular-nums text-zinc-400">
                    {t.odometer_start_km.toLocaleString("pl-PL")}→{t.odometer_end_km.toLocaleString("pl-PL")}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-sm md:table">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-2 font-medium">Data</th>
                <th className="px-4 py-2 font-medium">Godziny</th>
                <th className="px-4 py-2 font-medium">Cel</th>
                <th className="px-4 py-2 font-medium">Auto</th>
                <th className="px-4 py-2 text-right font-medium">Licznik</th>
                <th className="px-4 py-2 text-right font-medium">Km</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {report.trips.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2.5 whitespace-nowrap">{dateFmt(t.actual_start)}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-zinc-600">
                    {timeFmt(t.actual_start)}–{timeFmt(t.actual_end)}
                  </td>
                  <td className="px-4 py-2.5">{t.purpose}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {t.vehicle_name} <span className="font-mono text-xs text-zinc-400">{t.plate_number}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums text-zinc-500">
                    {t.odometer_start_km.toLocaleString("pl-PL")} → {t.odometer_end_km.toLocaleString("pl-PL")}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatKm(t.distance_km)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-50 px-4 py-2.5 text-sm">
            <span className="text-zinc-500">
              {report.cars.map((c) => `${c.name}: ${formatKm(c.km)}`).join(" · ")}
            </span>
            <span className="font-semibold">Razem {formatKm(report.km)}</span>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** Raport floty: przebiegi i wykorzystanie aut za tydzień, miesiąc albo rok. */
export function FleetReportTab() {
  const [period, setPeriod] = useState<ReportPeriod>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<ReportPeriodInfo | null>(null);
  const [kpis, setKpis] = useState<ReportKpis | null>(null);
  const [byVehicle, setByVehicle] = useState<ReportVehicleSummary[]>([]);
  const [trips, setTrips] = useState<ReportTrip[]>([]);
  const [noShows, setNoShows] = useState<Record<string, number>>({});
  const [userFilter, setUserFilter] = useState("all");
  /** "all", id firmy albo "none" (bez firmy). */
  const [companyFilter, setCompanyFilter] = useState("all");
  const [companies, setCompanies] = useState<Company[]>([]);

  useEffect(() => {
    fetchCompanies()
      .then(setCompanies)
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Nie udało się wczytać firm."));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const { from, to } = periodBounds(period, anchor);
    Promise.all([fetchFleetReport(period, dayParam(from)), fetchReportTrips(from, to)])
      .then(([report, detail]) => {
        if (cancelled) return;
        setInfo(report.period);
        setKpis(report.kpis);
        setByVehicle(report.byVehicle);
        setTrips(detail.trips);
        setNoShows(detail.noShows);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setInfo(null);
        setKpis(null);
        setByVehicle([]);
        setTrips([]);
        setNoShows({});
        toast.error(e instanceof Error ? e.message : "Nie udało się wczytać raportu.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period, anchor]);

  const label = periodLabel(period, anchor);
  const isCurrent = periodBounds(period, anchor).from.getTime() === periodBounds(period, new Date()).from.getTime();

  const users = useMemo<UserReport[]>(() => {
    const map = new Map<string, UserReport>();
    for (const t of trips) {
      const u = map.get(t.user_id) ?? {
        user_id: t.user_id,
        name: t.user_name,
        companyId: t.user_company_id,
        km: 0,
        trips: [],
        cars: [],
        noShows: noShows[t.user_id] ?? 0,
      };
      u.km += t.distance_km;
      u.trips.push(t);
      const car = u.cars.find((c) => c.name === t.vehicle_name);
      if (car) car.km += t.distance_km;
      else u.cars.push({ name: t.vehicle_name, km: t.distance_km });
      map.set(t.user_id, u);
    }
    return [...map.values()].sort((a, b) => b.km - a.km);
  }, [trips, noShows]);

  const inCompany = (id: string | null) => companyFilter === "all" || (id ?? "none") === companyFilter;
  const companyUsers = users.filter((u) => inCompany(u.companyId));
  const visible = userFilter === "all" ? companyUsers : companyUsers.filter((u) => u.user_id === userFilter);
  const visibleCars = byVehicle.filter((v) => inCompany(v.company_id));
  const companyName = (id: string | null) => companies.find((c) => c.id === id)?.name ?? "Bez firmy";

  // Zużycie według firmy, do której przypisane jest auto (kto nim jechał, nie ma znaczenia).
  const byCompany = useMemo(() => {
    const map = new Map<string, { name: string; cars: number; km: number; trips: number; hours: number; capacity: number }>();
    for (const v of byVehicle) {
      const key = v.company_id ?? "none";
      const c = map.get(key) ?? {
        name: v.company_name ?? "Bez firmy", cars: 0, km: 0, trips: 0, hours: 0, capacity: 0,
      };
      c.cars += 1;
      c.km += v.distance_km;
      c.trips += v.trips;
      c.hours += v.actual_hours;
      c.capacity += v.capacity_hours;
      map.set(key, c);
    }
    return [...map.entries()]
      .map(([id, c]) => ({ id, ...c, pct: c.capacity > 0 ? (c.hours / c.capacity) * 100 : 0 }))
      .sort((a, b) => b.km - a.km);
  }, [byVehicle]);
  const visibleCompanies = byCompany.filter((c) => companyFilter === "all" || c.id === companyFilter);
  const totalNoShows = Object.values(noShows).reduce((a, b) => a + b, 0);

  function exportCsv() {
    const rows: (string | number)[][] = [
      [`Raport floty — ${label}`],
      [],
      ["Pracownik", "Firma pracownika", "Data", "Wydanie", "Zwrot", "Auto", "Rejestracja", "Cel", "Licznik start", "Licznik koniec", "Km"],
    ];
    for (const u of visible) {
      for (const t of u.trips) {
        rows.push([
          u.name,
          companyName(u.companyId),
          new Date(t.actual_start).toLocaleDateString("pl-PL"),
          timeFmt(t.actual_start),
          timeFmt(t.actual_end),
          t.vehicle_name,
          t.plate_number,
          t.purpose,
          t.odometer_start_km,
          t.odometer_end_km,
          t.distance_km,
        ]);
      }
      rows.push([`${u.name} — razem`, "", "", "", "", "", "", "", "", "", u.km]);
      rows.push([]);
    }
    rows.push(["Zużycie per firma (według auta)"]);
    rows.push(["Firma", "Auta", "Km", "Wyjazdy", "Godziny faktyczne", "Wykorzystanie %"]);
    for (const c of visibleCompanies) {
      rows.push([c.name, c.cars, c.km, c.trips, Number(c.hours.toFixed(1)), Number(c.pct.toFixed(1))]);
    }
    rows.push([]);
    rows.push(["Podsumowanie per auto"]);
    rows.push(["Auto", "Firma", "Km", "Wyjazdy", "Godziny zarezerwowane", "Godziny faktyczne", "Wykorzystanie %"]);
    for (const v of visibleCars) {
      rows.push([v.vehicle_name, v.company_name ?? "Bez firmy", v.distance_km, v.trips, v.reserved_hours, v.actual_hours, v.utilization_pct]);
    }
    rows.push([]);
    rows.push(["Cała flota"]);
    rows.push(["Łączny przebieg floty", kpis?.total_distance_km ?? ""]);
    rows.push(["Wykorzystanie aut %", kpis?.utilization_pct ?? ""]);
    rows.push(["Puste blokady %", kpis?.empty_blocks_pct ?? ""]);
    rows.push(["Nieodebrane rezerwacje", totalNoShows]);
    rows.push(["Nieobsłużone prośby (lista oczekujących)", kpis?.unserved_requests ?? ""]);
    downloadCsv(`autopula-raport-${period}-${dayParam(periodBounds(period, anchor).from)}.csv`, rows);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xs lg:flex-row lg:items-end">
        <div className="flex-1 space-y-1.5">
          <span className="text-xs font-medium text-zinc-500">Okres</span>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div role="radiogroup" aria-label="Okres raportu" className="grid grid-cols-3 rounded-xl bg-zinc-100 p-1 sm:w-64">
              {REPORT_PERIODS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={period === p.id}
                  onClick={() => setPeriod(p.id)}
                  className={cn(
                    "h-9 rounded-lg text-sm font-medium transition-colors",
                    period === p.id ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex flex-1 items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="size-11 shrink-0 rounded-xl"
                aria-label="Poprzedni okres"
                onClick={() => setAnchor((a) => shiftPeriod(period, a, -1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <button
                type="button"
                onClick={() => setAnchor(new Date())}
                title="Wróć do bieżącego okresu"
                className="h-11 min-w-0 flex-1 truncate rounded-xl px-2 text-sm font-semibold text-zinc-900 first-letter:uppercase hover:bg-zinc-50"
              >
                {label}
                {isCurrent ? <span className="ml-1.5 font-normal text-zinc-400">(bieżący)</span> : null}
              </button>
              <Button
                variant="outline"
                size="icon"
                className="size-11 shrink-0 rounded-xl"
                aria-label="Następny okres"
                onClick={() => setAnchor((a) => shiftPeriod(period, a, 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
        <label className="flex-1 space-y-1.5">
          <span className="text-xs font-medium text-zinc-500">Firma</span>
          <select
            value={companyFilter}
            onChange={(e) => {
              setCompanyFilter(e.target.value);
              setUserFilter("all");
            }}
            className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium"
          >
            <option value="all">Wszystkie firmy</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="none">Bez firmy</option>
          </select>
        </label>
        <label className="flex-1 space-y-1.5">
          <span className="text-xs font-medium text-zinc-500">Pracownik</span>
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium"
          >
            <option value="all">Wszyscy ({companyUsers.length})</option>
            {companyUsers.map((u) => (
              <option key={u.user_id} value={u.user_id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <Button size="touch" className="h-11 sm:w-auto" onClick={exportCsv} disabled={loading || !kpis}>
          <Download className="size-4" />
          Eksport CSV
        </Button>
      </div>

      {loading || !kpis ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Kpi label="Przebieg floty" value={formatKm(kpis.total_distance_km)} hint={`${kpis.trips} wyjazdów`} />
          <Kpi
            label="Wykorzystanie aut"
            value={`${kpis.utilization_pct.toFixed(1)}%`}
            hint={info ? `jazda / ${info.capacity_hours} h dostępnych (${info.workdays} dni rob. × 8–18)` : undefined}
          />
          <Kpi
            label="Puste blokady"
            value={`${kpis.empty_blocks_pct.toFixed(1)}%`}
            hint="zarezerwowane, ale nieużyte"
            tone="text-amber-700"
          />
          <Kpi
            label="Nieodebrane"
            value={String(totalNoShows)}
            hint="rezerwacje wygasłe po 30 min"
            tone={totalNoShows > 0 ? "text-rose-700" : undefined}
          />
          <Kpi
            label="Nieobsłużone prośby"
            value={String(kpis.unserved_requests)}
            hint={
              kpis.unserved_requests > 0
                ? `${kpis.unserved_hours} h popytu bez auta (lista oczekujących)`
                : "lista oczekujących: wszyscy obsłużeni"
            }
            tone={kpis.unserved_requests > 0 ? "text-rose-700" : undefined}
          />
        </div>
      )}

      {!loading && visibleCompanies.length > 0 ? (
        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">Zużycie według firm</h3>
            <p className="text-xs text-zinc-500">
              Liczone według firmy, do której auto jest przypisane teraz. Kafelki wyżej dotyczą całej floty.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleCompanies.map((c) => (
              <div key={c.id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
                <p className="truncate font-semibold text-zinc-900">{c.name}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{formatKm(c.km)}</p>
                <p className="text-xs text-zinc-500">
                  Auta: {c.cars} · wyjazdy: {c.trips} · wykorzystanie {c.pct.toFixed(1)}% (
                  {c.hours.toLocaleString("pl-PL", { maximumFractionDigits: 1 })} h z {c.capacity} h)
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-zinc-900">Przejazdy pracowników</h3>
          <p className="text-xs text-zinc-500 first-letter:uppercase">{label}</p>
        </div>
        {loading ? (
          <Skeleton className="h-40 rounded-2xl" />
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-12 text-center text-sm text-zinc-500">
            Brak zakończonych wyjazdów w tym okresie.
          </div>
        ) : (
          <ul className="space-y-3">
            {visible.map((u) => (
              <UserCard key={u.user_id} report={u} defaultOpen={userFilter !== "all"} />
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-zinc-900">Auta</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {visibleCars.map((v) => (
            <div key={v.vehicle_id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate font-semibold text-zinc-900">{v.vehicle_name}</p>
                <p className="shrink-0 text-xs text-zinc-500">{v.trips} wyjazdów</p>
              </div>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatKm(v.distance_km)}</p>
              <div className="mt-3 space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-zinc-900">Wykorzystanie {v.utilization_pct.toFixed(1)}%</span>
                  <span className="text-zinc-500">
                    {v.actual_hours} h z {v.capacity_hours} h
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                  <div
                    className="h-full rounded-full bg-zinc-900"
                    style={{ width: `${Math.min(100, v.utilization_pct)}%` }}
                  />
                </div>
                <p className="text-xs text-zinc-400">
                  Zarezerwowane {v.reserved_hours} h, użyte {v.actual_hours} h
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
