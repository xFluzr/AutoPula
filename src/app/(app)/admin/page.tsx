"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FleetServiceTab } from "@/components/admin/fleet-service-tab";
import { MonthlyReportTab } from "@/components/admin/monthly-report-tab";
import { ReservationsTab } from "@/components/admin/reservations-tab";
import { PageHeader } from "@/components/layout/page-header";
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
      <PageHeader
        title="Administracja"
        description="Raport dla księgowości, rezerwacje i serwis floty."
      />

      <Tabs defaultValue="report">
        <TabsList className="grid h-auto w-full grid-cols-3 sm:inline-flex sm:w-auto">
          <TabsTrigger value="report" className="py-2">Raport</TabsTrigger>
          <TabsTrigger value="reservations" className="py-2">Rezerwacje</TabsTrigger>
          <TabsTrigger value="fleet" className="py-2">Flota</TabsTrigger>
        </TabsList>
        <TabsContent value="fleet" className="mt-4">
          <FleetServiceTab adminId={user.id} onChanged={reload} />
        </TabsContent>
        <TabsContent value="reservations" className="mt-4">
          <ReservationsTab reservations={reservations} viewerId={user.id} onChanged={reload} />
        </TabsContent>
        <TabsContent value="report" className="mt-4">
          <MonthlyReportTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
