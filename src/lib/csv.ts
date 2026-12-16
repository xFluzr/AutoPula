/**
 * Komórka CSV bezpieczna dla Excela. Tekst zaczynający się od =, +, -, @ (także po spacjach)
 * arkusz wykonałby jako formułę, np. cel wyjazdu „=HYPERLINK(…)” wpisany przez pracownika.
 * Apostrof na początku wymusza tekst. Liczby zostają liczbami, żeby dało się je sumować.
 */
export function csvCell(cell: string | number): string {
  if (typeof cell === "number") return `"${cell}"`;
  const safe = /^[\s\u0000]*[=+\-@＝＋－＠]|^[\t\r\n]/.test(cell) ? `'${cell}` : cell;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** CSV pod polskiego Excela: średnik jako separator. */
export function toCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
}
