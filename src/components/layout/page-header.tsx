type Props = {
  title: string;
  description?: string;
  action?: React.ReactNode;
};

/** Jednolity nagłówek każdej strony: tytuł, opis, opcjonalna akcja po prawej. */
export function PageHeader({ title, description, action }: Props) {
  return (
    <header className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold tracking-tight text-zinc-900 md:text-3xl">
          {title}
        </h1>
        {description ? <p className="mt-1 text-sm text-zinc-500">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
