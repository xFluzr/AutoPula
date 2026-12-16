"use client";

import { useState } from "react";
import { minutesLabel, parseClock } from "@/lib/reservation-time";
import { cn } from "@/lib/utils";

type Props = {
  id: string;
  label: string;
  /** Obowiązująca godzina w minutach od północy. */
  value: number;
  /** Komunikat, gdy godzina jest niedozwolona; null = w porządku. */
  validate: (minutes: number) => string | null;
  onChange: (minutes: number) => void;
  error: string | null;
  /**
   * Błąd trzyma formularz i blokuje nim zapis. Zgłaszany przy każdym znaku, nie dopiero po
   * wyjściu z pola: na iOS dotknięcie przycisku nie zabiera fokusu, więc rezerwacja poszłaby
   * na poprzednią godzinę.
   */
  onError: (error: string | null) => void;
};

/** Godzina wpisywana z klawiatury, co do minuty: „9”, „9:15”, „915”. */
export function TimeField({ id, label, value, validate, onChange, error, onError }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  // W trakcie pisania („14:3”) nie straszymy błędem.
  const shown = focused ? null : error;

  function change(text: string) {
    setDraft(text);
    const minutes = parseClock(text);
    const problem = minutes === null ? "Wpisz godzinę, np. 9:15." : validate(minutes);
    onError(problem);
    if (minutes !== null && !problem) onChange(minutes);
  }

  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-zinc-500">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={5}
        value={draft ?? minutesLabel(value)}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          setFocused(false);
          // Poprawny wpis pokazujemy w pełnym zapisie: „9” → „9:00”.
          if (!error) setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        aria-invalid={Boolean(shown)}
        aria-describedby={shown ? `${id}-error` : undefined}
        className={cn(
          "h-12 w-full rounded-xl border bg-white px-3 text-base font-medium tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20",
          shown ? "border-rose-400" : "border-zinc-200",
        )}
      />
      {shown ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-rose-700">
          {shown}
        </p>
      ) : null}
    </div>
  );
}
