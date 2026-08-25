// Mini utilitário para compor classes condicionais (sem dependência externa).
export type ClassValue = string | number | false | null | undefined;

export function clsx(...values: ClassValue[]): string {
  return values.filter(Boolean).join(" ");
}
