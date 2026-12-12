/** Zdjęcia floty — lokalne pliki w /public/vehicles. */

const BY_ID: Record<string, string> = {
  "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa": "/vehicles/octavia.jpg",
  "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb": "/vehicles/corolla.jpg",
  "cccccccc-cccc-cccc-cccc-cccccccccccc": "/vehicles/transporter.jpg",
};

const BY_NAME: Record<string, string> = {
  "škoda octavia": "/vehicles/octavia.jpg",
  "skoda octavia": "/vehicles/octavia.jpg",
  "toyota corolla": "/vehicles/corolla.jpg",
  "vw transporter": "/vehicles/transporter.jpg",
  "volkswagen transporter": "/vehicles/transporter.jpg",
};

export function vehicleImageSrc(vehicle: {
  id: string;
  name: string;
}): string {
  return (
    BY_ID[vehicle.id] ??
    BY_NAME[vehicle.name.trim().toLowerCase()] ??
    "/vehicles/octavia.jpg"
  );
}
