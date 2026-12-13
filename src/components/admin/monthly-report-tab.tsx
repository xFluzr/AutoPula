"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchMonthlyReport, fetchMonthlyTrips, type MonthlyTrip } from "@/lib/api";
import { formatKm } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MonthlyReportKpis, MonthlyVehicleSummary } from "@/types";

function currentMonthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
}

/** CSV pod polskiego Excela: średnik jako separator i BOM, żeby ogonki się nie rozsypały. */
function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";"))
    .join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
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
  km: number;
  trips: MonthlyTrip[];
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
          <span className="block text-[11px] text-zinc-400">łącznie</span>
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
                  <p className="text-[11px] tabular-nums text-zinc-400">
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

export function MonthlyReportTab() {
  const [month, setMonth] = useState(currentMonthValue);
  const [loading, setLoading] = useState(true);
  const [kpis, setKpis] = useState<MonthlyReportKpis | null>(null);
  const [byVehicle, setByVehicle] = useState<MonthlyVehicleSummary[]>([]);
  const [trips, setTrips] = useState<MonthlyTrip[]>([]);
  const [noShows, setNoShows] = useState<Record<string, number>>({});
  const [userFilter, setUserFilter] = useState("all");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([fetchMonthlyReport(month), fetchMonthlyTrips(month)])
      .then(([report, detail]) => {
        if (cancelled) return;
        setKpis(report.kpis);
        setByVehicle(report.byVehicle);
        setTrips(detail.trips);
        setNoShows(detail.noShows);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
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
  }, [month]);

  const users = useMemo<UserReport[]>(() => {
    const map = new Map<string, UserReport>();
    for (const t of trips) {
      const u = map.get(t.user_id) ?? {
        user_id: t.user_id,
        name: t.user_name,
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

  const visible = userFilter === "all" ? users : users.filter((u) => u.user_id === userFilter);
  const totalNoShows = Object.values(noShows).reduce((a, b) => a + b, 0);

  function exportCsv() {
    const rows: (string | number)[][] = [
      [`Raport przejazdów — ${monthLabel(month)}`],
      [],
      ["Pracownik", "Data", "Wydanie", "Zwrot", "Auto", "Rejestracja", "Cel", "Licznik start", "Licznik koniec", "Km"],
    ];
    for (const u of visible) {
      for (const t of u.trips) {
        rows.push([
          u.name,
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
      rows.push([`${u.name} — razem`, "", "", "", "", "", "", "", "", u.km]);
      rows.push([]);
    }
    rows.push(["Podsumowanie per auto"]);
    rows.push(["Auto", "Km", "Godziny zarezerwowane", "Godziny faktyczne"]);
    for (const v of byVehicle) rows.push([v.vehicle_name, v.distance_km, v.reserved_hours, v.actual_hours]);
    rows.push([]);
    rows.push(["Łączny przebieg floty", kpis?.total_distance_km ?? ""]);
    rows.push(["Wykorzystanie aut %", kpis?.utilization_pct ?? ""]);
    rows.push(["Puste blokady %", kpis?.empty_blocks_pct ?? ""]);
    rows.push(["Nieodebrane rezerwacje", totalNoShows]);
    downloadCsv(`autopula-raport-${month}.csv`, rows);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xs sm:flex-row sm:items-end">
        <label className="flex-1 space-y-1.5">
          <span className="text-xs font-medium text-zinc-500">Miesiąc</span>
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium"
          />
        </label>
        <label className="flex-1 space-y-1.5">
          <span className="text-xs font-medium text-zinc-500">Pracownik</span>
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium"
          >
            <option value="all">Wszyscy ({users.length})</option>
            {users.map((u) => (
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
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Przebieg floty" value={formatKm(kpis.total_distance_km)} hint={`${trips.length} wyjazdów`} />
          <Kpi label="Wykorzystanie aut" value={`${kpis.utilization_pct.toFixed(1)}%`} hint="faktyczne h / 8–18 w dni robocze" />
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
        </div>
      )}

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-zinc-900">Przejazdy pracowników</h3>
          <p className="text-xs text-zinc-500 first-letter:uppercase">{monthLabel(month)}</p>
        </div>
        {loading ? (
          <Skeleton className="h-40 rounded-2xl" />
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-12 text-center text-sm text-zinc-500">
            Brak zakończonych wyjazdów w tym miesiącu.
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
          {byVehicle.map((v) => (
            <div key={v.vehicle_id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
              <p className="font-semibold text-zinc-900">{v.vehicle_name}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatKm(v.distance_km)}</p>
              <div className="mt-3 space-y-1.5">
                <div className="flex justify-between text-xs text-zinc-500">
                  <span>Użyte {v.actual_hours} h</span>
                  <span>z {v.reserved_hours} h zarezerwowanych</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                  <div
                    className="h-full rounded-full bg-zinc-900"
                    style={{
                      width: `${v.reserved_hours > 0 ? Math.min(100, (v.actual_hours / v.reserved_hours) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
