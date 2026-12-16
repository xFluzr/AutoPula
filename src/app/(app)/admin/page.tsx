"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CompaniesTab } from "@/components/admin/companies-tab";
import { FleetServiceTab } from "@/components/admin/fleet-service-tab";
import { FleetReportTab } from "@/components/admin/fleet-report-tab";
import { ReservationsTab } from "@/components/admin/reservations-tab";
import { UsersTab } from "@/components/admin/users-tab";
import { PageHeader } from "@/components/layout/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/auth-context";
import { toast } from "sonner";
import { expireNoShows, fetchReservations, fetchVehicles } from "@/lib/api";
import type { ReservationWithMeta, Vehicle } from "@/types";

export default function AdminPage() {
  const { user, isAdmin, loading } = useAuth();
  const router = useRouter();
  const [reservations, setReservations] = useState<ReservationWithMeta[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      await expireNoShows();
      const [r, v] = await Promise.all([fetchReservations(), fetchVehicles()]);
      setReservations(r);
      setVehicles(v);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nie udało się wczytać rezerwacji.");
    } finally {
      setDataLoading(false);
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
        description="Raport dla księgowości, rezerwacje, serwis floty i uprawnienia."
      />

      <Tabs defaultValue="report">
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="report" className="py-2">Raport</TabsTrigger>
          <TabsTrigger value="reservations" className="py-2">Rezerwacje</TabsTrigger>
          <TabsTrigger value="fleet" className="py-2">Flota</TabsTrigger>
          <TabsTrigger value="companies" className="py-2">Firmy</TabsTrigger>
          <TabsTrigger value="users" className="py-2">Użytkownicy</TabsTrigger>
        </TabsList>
        <TabsContent value="fleet" className="mt-4">
          <FleetServiceTab adminId={user.id} onChanged={reload} />
        </TabsContent>
        <TabsContent value="reservations" className="mt-4">
          <ReservationsTab
            reservations={reservations}
            vehicles={vehicles}
            loading={dataLoading}
            viewerId={user.id}
            onChanged={reload}
          />
        </TabsContent>
        <TabsContent value="report" className="mt-4">
          <FleetReportTab />
        </TabsContent>
        <TabsContent value="companies" className="mt-4">
          <CompaniesTab onChanged={reload} />
        </TabsContent>
        <TabsContent value="users" className="mt-4">
          <UsersTab viewerId={user.id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
