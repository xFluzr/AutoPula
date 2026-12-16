"use client";

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { ResponsiveSheet } from "@/components/fleet/responsive-sheet";
import { VehicleImage } from "@/components/fleet/vehicle-image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCompany, fetchCompanies, removeVehiclePhoto, saveVehicle, setVehiclePhoto } from "@/lib/api";
import type { Company, Vehicle } from "@/types";

const NO_COMPANY = "";
const NEW_COMPANY = "new";

type Props = {
  open: boolean;
  /** Edytowane auto; null = dodajemy nowe. */
  vehicle: Vehicle | null;
  onClose: () => void;
  onSaved: () => void;
};

/** Dodanie auta do floty albo zmiana jego danych, firmy i zdjęcia (tylko admin, pilnuje RLS). */
export function VehicleFormSheet({ open, vehicle, onClose, onSaved }: Props) {
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={vehicle ? "Edytuj auto" : "Dodaj auto"}
      description={vehicle ? `${vehicle.name} · ${vehicle.plate_number}` : "Od razu będzie można je rezerwować."}
    >
      {open ? <VehicleForm key={vehicle?.id ?? "new"} vehicle={vehicle} onClose={onClose} onSaved={onSaved} /> : null}
    </ResponsiveSheet>
  );
}

function VehicleForm({ vehicle, onClose, onSaved }: Omit<Props, "open">) {
  const [name, setName] = useState(vehicle?.name ?? "");
  const [plate, setPlate] = useState(vehicle?.plate_number ?? "");
  const [odometer, setOdometer] = useState("");
  const [companies, setCompanies] = useState<Company[]>(vehicle?.company ? [vehicle.company] : []);
  const [companyId, setCompanyId] = useState(vehicle?.company?.id ?? NO_COMPANY);
  const [newCompany, setNewCompany] = useState("");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [photoPath, setPhotoPath] = useState(vehicle?.photo_path ?? null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    fetchCompanies()
      .then((list) => !stale && setCompanies(list))
      .catch((e: unknown) => !stale && setError(e instanceof Error ? e.message : "Nie udało się wczytać firm."));
    return () => {
      stale = true;
    };
  }, []);

  // Podgląd wybranego pliku: adres blob trzeba zwolnić przy zmianie i zamknięciu.
  useEffect(() => {
    if (!photo) return;
    return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  async function deletePhoto() {
    if (!vehicle || !photoPath) return;
    setBusy(true);
    const result = await removeVehiclePhoto(vehicle.id, photoPath);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPhotoPath(null);
    toast.success("Zdjęcie usunięte");
    onSaved();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (companyId === NEW_COMPANY && !newCompany.trim()) {
      setError("Wpisz nazwę nowej firmy.");
      return;
    }
    if (!vehicle && !/^\d{1,7}$/.test(odometer.trim())) {
      setError("Podaj stan licznika w km (same cyfry).");
      return;
    }
    setBusy(true);
    setError(null);

    let company = companyId === NO_COMPANY ? null : companyId;
    if (companyId === NEW_COMPANY) {
      const created = await createCompany(newCompany);
      if (!created.ok) {
        setBusy(false);
        setError(created.error);
        return;
      }
      // Firma już jest w bazie: gdy zapis auta się nie uda, ponowienie nie zakłada jej drugi raz.
      company = created.company.id;
      setCompanies((list) => [...list, created.company]);
      setCompanyId(created.company.id);
    }

    const saved = await saveVehicle({
      id: vehicle?.id ?? null,
      name,
      plate_number: plate,
      company_id: company,
      odometerKm: Number(odometer),
    });
    if (!saved.ok) {
      setBusy(false);
      setError(saved.error);
      return;
    }
    const uploaded = photo ? await setVehiclePhoto(saved.id, photo.file, photoPath) : null;
    setBusy(false);
    if (uploaded && !uploaded.ok) {
      toast.warning(vehicle ? "Dane zapisane, ale bez nowego zdjęcia" : "Auto dodane, ale bez zdjęcia", {
        description: `${uploaded.error} Zdjęcie dodasz przez „Edytuj”.`,
      });
    } else {
      toast.success(vehicle ? "Zmiany zapisane" : `${name.trim()} dodane do floty`);
    }
    onClose();
    onSaved();
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="relative h-24 w-32 shrink-0 overflow-hidden rounded-xl bg-zinc-100">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- podgląd lokalnego pliku (blob:)
            <img src={photo.url} alt="Podgląd zdjęcia" className="size-full object-cover" />
          ) : (
            <VehicleImage vehicle={{ id: vehicle?.id ?? "", photo_path: photoPath }} sizes="256px" />
          )}
        </span>
        <div className="min-w-0 space-y-1">
          <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => fileRef.current?.click()}>
            <Camera className="size-4" />
            {photo || photoPath ? "Zmień zdjęcie" : "Dodaj zdjęcie"}
          </Button>
          {photo || photoPath ? (
            <Button
              type="button"
              variant="ghost"
              className="h-9 text-rose-700"
              disabled={busy}
              onClick={() => {
                if (photo) {
                  setPhoto(null);
                  if (fileRef.current) fileRef.current.value = "";
                } else void deletePhoto();
              }}
            >
              {photo ? "Odrzuć wybrane" : "Usuń zdjęcie"}
            </Button>
          ) : null}
          <p className="text-xs text-zinc-500">JPG, PNG lub WebP. Zmniejszymy je automatycznie.</p>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            aria-label="Zdjęcie auta"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setPhoto({ file, url: URL.createObjectURL(file) });
            }}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="car-name">Marka i model</Label>
        <Input
          id="car-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="np. Fiat Ducato"
          maxLength={60}
          required
          className="h-11 rounded-xl"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="car-plate">Rejestracja</Label>
          <Input
            id="car-plate"
            value={plate}
            onChange={(e) => setPlate(e.target.value.toUpperCase())}
            placeholder="np. RZE 7G8H"
            maxLength={12}
            autoComplete="off"
            required
            className="h-11 rounded-xl font-mono"
          />
        </div>
        {!vehicle ? (
          <div className="space-y-2">
            <Label htmlFor="car-odometer">Licznik (km)</Label>
            <Input
              id="car-odometer"
              value={odometer}
              onChange={(e) => setOdometer(e.target.value)}
              inputMode="numeric"
              placeholder="np. 12500"
              maxLength={7}
              required
              className="h-11 rounded-xl tabular-nums"
            />
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="car-company">Firma</Label>
        <select
          id="car-company"
          value={companyId}
          onChange={(e) => setCompanyId(e.target.value)}
          className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-base md:text-sm"
        >
          <option value={NO_COMPANY}>Bez przypisanej firmy</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={NEW_COMPANY}>+ Nowa firma…</option>
        </select>
        {companyId === NEW_COMPANY ? (
          <Input
            value={newCompany}
            onChange={(e) => setNewCompany(e.target.value)}
            placeholder="Nazwa nowej firmy"
            aria-label="Nazwa nowej firmy"
            maxLength={80}
            autoFocus
            className="h-11 rounded-xl"
          />
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
          {error}
        </p>
      ) : null}

      <Button type="submit" size="touch" className="w-full" disabled={busy}>
        {busy ? "Zapisuję…" : vehicle ? "Zapisz zmiany" : "Dodaj auto"}
      </Button>
    </form>
  );
}
