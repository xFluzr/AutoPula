"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatKm } from "@/lib/format";
import { toast } from "sonner";
import { fetchMonthlyReport } from "@/lib/api";
import type {
  MonthlyReportKpis,
  MonthlyUserSummary,
  MonthlyVehicleSummary,
} from "@/types";

function currentMonthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((r) =>
      r.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","),
    )
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function MonthlyReportTab() {
  const [month, setMonth] = useState(currentMonthValue);
  const [loading, setLoading] = useState(true);
  const [kpis, setKpis] = useState<MonthlyReportKpis | null>(null);
  const [byVehicle, setByVehicle] = useState<MonthlyVehicleSummary[]>([]);
  const [byUser, setByUser] = useState<MonthlyUserSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchMonthlyReport(month)
      .then((data) => {
        if (cancelled) return;
        setKpis(data.kpis);
        setByVehicle(data.byVehicle);
        setByUser(data.byUser);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setKpis(null);
        setByVehicle([]);
        setByUser([]);
        toast.error(e instanceof Error ? e.message : "Nie udało się wczytać raportu.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  function exportCsv() {
    const rows: string[][] = [
      ["Sekcja", "Nazwa", "Przebieg km", "Godziny zarezerwowane", "Godziny faktyczne"],
      ...byVehicle.map((v) => [
        "Auto",
        v.vehicle_name,
        String(v.distance_km),
        String(v.reserved_hours),
        String(v.actual_hours),
      ]),
      ...byUser.map((u) => [
        "Pracownik",
        u.full_name,
        String(u.distance_km),
        String(u.reserved_hours),
        String(u.actual_hours),
      ]),
      [],
      ["KPI", "Łączny przebieg", String(kpis?.total_distance_km ?? ""), "", ""],
      ["KPI", "% wykorzystania", String(kpis?.utilization_pct ?? ""), "", ""],
      ["KPI", "% pustych blokad", String(kpis?.empty_blocks_pct ?? ""), "", ""],
    ];
    downloadCsv(`autopula-raport-${month}.csv`, rows);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Label htmlFor="month">Miesiąc</Label>
          <Input
            id="month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="w-full sm:w-48"
          />
        </div>
        <Button onClick={exportCsv} disabled={loading || !kpis}>
          <Download className="size-4" />
          Eksportuj do CSV
        </Button>
      </div>

      {loading || !kpis ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="border-zinc-200 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-zinc-500">
                Łączny przebieg floty
              </CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">
              {formatKm(kpis.total_distance_km)}
            </CardContent>
          </Card>
          <Card className="border-zinc-200 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-zinc-500">
                Wykorzystanie
              </CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">
              {kpis.utilization_pct.toFixed(1)}%
            </CardContent>
          </Card>
          <Card className="border-zinc-200 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-zinc-500">
                Puste blokady
              </CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold text-amber-700">
              {kpis.empty_blocks_pct.toFixed(1)}%
            </CardContent>
          </Card>
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Podsumowanie per auto</h3>
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Auto</TableHead>
                <TableHead>Przebieg</TableHead>
                <TableHead>Zarezerwowane</TableHead>
                <TableHead>Faktyczne</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byVehicle.map((v) => (
                <TableRow key={v.vehicle_id}>
                  <TableCell className="font-medium">{v.vehicle_name}</TableCell>
                  <TableCell>{formatKm(v.distance_km)}</TableCell>
                  <TableCell>{v.reserved_hours} h</TableCell>
                  <TableCell>{v.actual_hours} h</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Podsumowanie per pracownik</h3>
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Osoba</TableHead>
                <TableHead>Przebieg</TableHead>
                <TableHead>Zarezerwowane</TableHead>
                <TableHead>Faktyczne</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byUser.map((u) => (
                <TableRow key={u.user_id}>
                  <TableCell className="font-medium">{u.full_name}</TableCell>
                  <TableCell>{formatKm(u.distance_km)}</TableCell>
                  <TableCell>{u.reserved_hours} h</TableCell>
                  <TableCell>{u.actual_hours} h</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
