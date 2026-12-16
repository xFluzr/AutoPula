import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Vehicle } from "@/types";

/** Bucket Supabase Storage ze zdjęciami dodanymi przez admina (migracja 0028). */
export const VEHICLE_PHOTO_BUCKET = "vehicles";

/** Zdjęcia początkowej floty — lokalne pliki w /public/vehicles. */
const BY_ID: Record<string, string> = {
  "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa": "/vehicles/octavia.jpg",
  "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb": "/vehicles/corolla.jpg",
  "cccccccc-cccc-cccc-cccc-cccccccccccc": "/vehicles/transporter.jpg",
};

/** Zdjęcie z panelu admina, inaczej z /public; null = auto bez zdjęcia. */
export function vehicleImageSrc(vehicle: Pick<Vehicle, "id" | "photo_path">): string | null {
  if (vehicle.photo_path) {
    return getSupabaseBrowserClient().storage.from(VEHICLE_PHOTO_BUCKET).getPublicUrl(vehicle.photo_path)
      .data.publicUrl;
  }
  return BY_ID[vehicle.id] ?? null;
}

const MAX_PHOTO_SIDE = 1600;

/**
 * Zmniejsza zdjęcie przed wysłaniem (z telefonu bywa po kilkanaście MB) i zapisuje jako JPEG.
 * Przerysowanie usuwa też metadane, w tym lokalizację. null = przeglądarka nie czyta tego pliku.
 */
export async function preparePhoto(file: File): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // JPEG nie ma przezroczystości: bez tła przezroczysty PNG byłby czarny.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}
