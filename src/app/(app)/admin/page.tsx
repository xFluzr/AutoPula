"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FleetServiceTab } from "@/components/admin/fleet-service-tab";
import { MonthlyReportTab } from "@/components/admin/monthly-report-tab";
import { ReservationsTab } from "@/components/admin/reservations-tab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/auth-context";
import { toast } from "sonner";
import { expireNoShows, fetchReservations } from "@/lib/api";
import type { ReservationWithMeta } from "@/types";

export default function AdminPage() {
  const { user, isAdmin, loading } = useAuth();
  const router = useRouter();
  const [reservations, setReservations] = useState<ReservationWithMeta[]>([]);

  const reload = useCallback(async () => {
    try {
      await expireNoShows();
      setReservations(await fetchReservations());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nie udało się wczytać rezerwacji.");
    }
  }, []);

  useEffect(() => {
    if (!loading && !isAdmin) router.replace("/");
  }, [loading, isAdmin, router]);

  useEffect(() => {
    if (isAdmin) void reload();
  }, [isAdmin, reload]);

  if (!isAdmin || !user) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Panel administratora
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Flota, rezerwacje i raport miesięczny dla księgowości.
        </p>
      </div>

      <Tabs defaultValue="fleet">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="fleet">Flota i serwis</TabsTrigger>
          <TabsTrigger value="reservations">Wszystkie rezerwacje</TabsTrigger>
          <TabsTrigger value="report">Raport miesięczny</TabsTrigger>
        </TabsList>
        <TabsContent value="fleet" className="mt-4">
          <FleetServiceTab adminId={user.id} onChanged={reload} />
        </TabsContent>
        <TabsContent value="reservations" className="mt-4">
          <ReservationsTab reservations={reservations} onChanged={reload} />
        </TabsContent>
        <TabsContent value="report" className="mt-4">
          <MonthlyReportTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
