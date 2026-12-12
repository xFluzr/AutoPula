// Dopuszcza tylko ścieżki względne w obrębie aplikacji (ochrona przed open redirect).
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/";
  }
  return value;
}
