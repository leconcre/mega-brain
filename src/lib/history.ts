// Favoritos e tags das conversas — guardados nas settings (sem mexer no
// backend). `fav_convs` é um array de ids; `conv_tags` é um mapa id → tags.

export function parseIdList(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as string[]) : [];
  } catch {
    return [];
  }
}

export function parseTagMap(raw?: string | null): Record<string, string[]> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, string[]>)
      : {};
  } catch {
    return {};
  }
}
