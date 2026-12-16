"use client";

import { useCallback, useEffect, useState } from "react";
import { Car, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  createCompany,
  deleteCompany,
  fetchCompanies,
  fetchCompanyDetails,
  fetchUsers,
  fetchVehicles,
  saveCompanyDetails,
  setUserCompany,
  type Result,
} from "@/lib/api";
import type { Company, CompanyDetails, Profile, Vehicle } from "@/types";

type Data = { companies: Company[]; details: CompanyDetails[]; users: Profile[]; vehicles: Vehicle[] };

const FIELDS = [
  { key: "brand", label: "Marka", max: 80 },
  { key: "tax_id", label: "NIP", max: 13 },
  { key: "address", label: "Adres", max: 200 },
  { key: "email", label: "E-mail", max: 120 },
  { key: "phone", label: "Telefon", max: 30 },
  { key: "notes", label: "Uwagi", max: 1000 },
] as const;

const emptyDetails = (companyId: string): CompanyDetails => ({
  company_id: companyId, brand: "", tax_id: "", address: "", email: "", phone: "", notes: "",
});

/** Firmy: marka i dane (tylko dla admina), pracownicy i auta. Przypisanie auta zmienia się w zakładce Flota. */
export function CompaniesTab({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [removing, setRemoving] = useState<Company | null>(null);

  const reload = useCallback(async () => {
    try {
      const [companies, details, users, vehicles] = await Promise.all([
        fetchCompanies(),
        fetchCompanyDetails(),
        fetchUsers(),
        fetchVehicles(),
      ]);
      setData({ companies, details, users, vehicles });
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Nie udało się wczytać firm.");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function run(action: () => Promise<Result>, done: string): Promise<boolean> {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    toast.success(done);
    await reload();
    onChanged();
    return true;
  }

  if (loadError) return <p role="alert" className="text-sm text-rose-700">{loadError}</p>;
  if (!data) return <Skeleton className="h-48 rounded-2xl" />;

  const detailsOf = (id: string) => data.details.find((d) => d.company_id === id) ?? emptyDetails(id);

  return (
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          void run(() => createCompany(name), "Firma dodana").then((ok) => ok && setName(""));
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nazwa nowej firmy"
          aria-label="Nazwa nowej firmy"
          maxLength={80}
          className="h-11 rounded-xl sm:max-w-xs"
        />
        <Button type="submit" className="h-11 rounded-xl px-4" disabled={busy || !name.trim()}>
          <Plus className="size-4" />
          Dodaj firmę
        </Button>
      </form>

      {data.companies.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-10 text-center text-sm text-zinc-500">
          Nie ma jeszcze żadnej firmy.
        </p>
      ) : null}

      <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {data.companies.map((c) => {
          const staff = data.users.filter((u) => u.company_id === c.id);
          const others = data.users.filter((u) => u.company_id !== c.id);
          const cars = data.vehicles.filter((v) => v.company?.id === c.id);
          const filled = FIELDS.filter((f) => detailsOf(c.id)[f.key]);
          return (
            <li key={c.id} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <h3 className="min-w-0 break-words text-lg font-semibold text-zinc-900">{c.name}</h3>
                <div className="flex shrink-0 gap-2">
                  <Button variant="outline" onClick={() => setEditing(c)}>
                    <Pencil className="size-4" />
                    Dane
                  </Button>
                  <Button variant="destructive" onClick={() => setRemoving(c)}>
                    <Trash2 className="size-4" />
                    Usuń
                  </Button>
                </div>
              </div>

              {filled.length > 0 ? (
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                  {filled.map((f) => (
                    <div key={f.key} className="contents">
                      <dt className="text-zinc-500">{f.label}</dt>
                      <dd className="break-words whitespace-pre-line text-zinc-900">{detailsOf(c.id)[f.key]}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-zinc-500">Brak marki i danych firmy.</p>
              )}

              <section className="space-y-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-500">
                  <Car className="size-4" />
                  Auta ({cars.length})
                </h4>
                <p className="text-sm text-zinc-900">
                  {cars.map((v) => `${v.name} (${v.plate_number})`).join(", ") || "Przypiszesz je w zakładce Flota."}
                </p>
              </section>

              <section className="space-y-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-500">
                  <Users className="size-4" />
                  Pracownicy ({staff.length})
                </h4>
                <ul className="flex flex-wrap gap-1.5">
                  {staff.map((u) => (
                    <li key={u.id} className="flex items-center gap-1 rounded-full bg-zinc-100 py-0.5 pl-3 pr-1 text-sm">
                      {u.full_name}
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Usuń z firmy: ${u.full_name}`}
                        title="Usuń z firmy"
                        className="rounded-full p-1.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900"
                        onClick={() => void run(() => setUserCompany(u.id, null), `${u.full_name}: usunięto z firmy`)}
                      >
                        <X className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                <select
                  value=""
                  disabled={busy || others.length === 0}
                  aria-label={`Dodaj pracownika do firmy ${c.name}`}
                  onChange={(e) => {
                    const user = others.find((u) => u.id === e.target.value);
                    if (user) void run(() => setUserCompany(user.id, c.id), `${user.full_name}: dodano do ${c.name}`);
                  }}
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm"
                >
                  <option value="">+ Dodaj pracownika…</option>
                  {others.map((u) => {
                    const current = data.companies.find((x) => x.id === u.company_id)?.name;
                    return (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.email}){current ? ` — teraz: ${current}` : ""}
                      </option>
                    );
                  })}
                </select>
              </section>
            </li>
          );
        })}
      </ul>

      <ResponsiveSheet
        open={Boolean(editing)}
        onOpenChange={(o) => !o && setEditing(null)}
        title="Marka i dane firmy"
        description={editing ? `${editing.name} · widoczne tylko dla administratorów` : ""}
      >
        {editing ? (
          <DetailsForm
            key={editing.id}
            initial={detailsOf(editing.id)}
            busy={busy}
            onSave={(d) =>
              void run(() => saveCompanyDetails(d), "Dane firmy zapisane").then((ok) => ok && setEditing(null))
            }
          />
        ) : null}
      </ResponsiveSheet>

      <ResponsiveSheet
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Usunąć firmę?"
        description={removing?.name}
      >
        <div className="space-y-4">
          <p className="text-sm text-zinc-600">
            Marka i dane firmy znikną na stałe. Jej auta i pracownicy zostaną, ale bez przypisanej firmy.
          </p>
          <Button
            variant="destructive"
            size="touch"
            className="w-full"
            disabled={busy}
            onClick={() => {
              if (!removing) return;
              void run(() => deleteCompany(removing.id), "Firma usunięta").then((ok) => ok && setRemoving(null));
            }}
          >
            Usuń firmę
          </Button>
        </div>
      </ResponsiveSheet>
    </div>
  );
}

function DetailsForm({
  initial,
  busy,
  onSave,
}: {
  initial: CompanyDetails;
  busy: boolean;
  onSave: (details: CompanyDetails) => void;
}) {
  const [details, setDetails] = useState(initial);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        // NIP bywa wpisany z kreskami: 813-000-00-00.
        onSave({ ...details, tax_id: details.tax_id.replace(/[\s-]/g, "") });
      }}
    >
      {FIELDS.map((f) => (
        <div key={f.key} className="space-y-1.5">
          <Label htmlFor={`company-${f.key}`}>{f.label}</Label>
          {f.key === "notes" ? (
            <textarea
              id="company-notes"
              value={details.notes}
              maxLength={f.max}
              rows={3}
              onChange={(e) => setDetails({ ...details, notes: e.target.value })}
              className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-base md:text-sm"
            />
          ) : (
            <Input
              id={`company-${f.key}`}
              type={f.key === "email" ? "email" : "text"}
              inputMode={f.key === "tax_id" ? "numeric" : f.key === "phone" ? "tel" : undefined}
              value={details[f.key]}
              maxLength={f.max}
              onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })}
              className="h-11 rounded-xl"
            />
          )}
        </div>
      ))}
      <Button type="submit" size="touch" className="w-full" disabled={busy}>
        Zapisz
      </Button>
    </form>
  );
}
