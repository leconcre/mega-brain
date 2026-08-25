import type { RateLimitInfo } from "./types";

export type Severity = "ok" | "warning" | "blocked";

/** A janela dos modelos por créditos extras (tier Fable). O CLI a chama de
 *  "seven_day_overage_included" — é o limite que governa o uso do Fable.
 *  Nela, "rejected" significa "sem créditos extras disponíveis", e NÃO que a
 *  conta atingiu o limite do plano. */
export function isFableWindow(limitType: string): boolean {
  return limitType === "seven_day_overage_included";
}

/** Janela cujo reset já passou: dado velho persistido de uma sessão anterior.
 *  Não deve ser exibida nem contar como limite — eventos novos do CLI e o uso
 *  oficial repopulam com números frescos. */
export function isExpired(l: RateLimitInfo): boolean {
  return !!l.resets_at && l.resets_at * 1000 < Date.now();
}

export function severity(status: string): Severity {
  const s = (status || "").toLowerCase();
  if (s === "allowed" || s === "ok" || s === "") return "ok";
  if (s.includes("warn") || s.includes("approach")) return "warning";
  return "blocked"; // rejected / blocked / reached / exceeded...
}

/** Tom visual de UMA janela: como `severity`, mas o "rejected" da janela do
 *  Fable vira "off" (indisponível, neutro) em vez de vermelho — não é um
 *  limite estourado, é o uso extra desativado/esgotado. */
export type Tone = Severity | "off";
export function windowTone(l: RateLimitInfo): Tone {
  const sv = severity(l.status);
  if (isFableWindow(l.limit_type) && sv === "blocked") return "off";
  return sv;
}

/** Rótulo curto do estado do limite (o CLI não envia %, só este status). */
export function friendlyStatus(status: string): string {
  switch (severity(status)) {
    case "blocked":
      return "Atingido";
    case "warning":
      return "Perto do limite";
    default:
      return "OK";
  }
}

/** Rótulo do estado JÁ considerando o tipo da janela: na janela do Fable,
 *  "rejected" é "sem créditos", não "atingido". */
export function windowStatusLabel(l: RateLimitInfo): string {
  if (windowTone(l) === "off") return "Sem créditos";
  return friendlyStatus(l.status);
}

export function friendlyType(limitType: string): string {
  switch (limitType) {
    case "five_hour":
      return "Janela de 5h";
    case "seven_day":
    case "weekly":
      return "Semanal";
    case "daily":
      return "Diário";
    case "seven_day_overage_included":
      return "Limite do Fable";
    case "seven_day_opus":
      return "Semanal (Opus)";
    case "seven_day_sonnet":
      return "Semanal (Sonnet)";
    case "seven_day_oauth_apps":
      return "Semanal (apps conectados)";
    default:
      return limitType || "Uso";
  }
}

/** Texto amigável do tempo até o reset (a partir de um timestamp unix em s). */
export function formatReset(resetsAt: number): string {
  if (!resetsAt) return "";
  const ms = resetsAt * 1000 - Date.now();
  if (ms <= 0) return "renovando…";
  const mins = Math.floor(ms / 60000);
  const h = Math.floor(mins / 60);
  const d = Math.floor(h / 24);
  if (d >= 1) return `reseta em ${d}d ${h % 24}h`;
  if (h >= 1) return `reseta em ${h}h ${mins % 60}min`;
  return `reseta em ${mins}min`;
}

/** "91%" a partir da fração 0–1, ou null se desconhecido. */
export function formatPercent(utilization: number | null | undefined): string | null {
  if (utilization == null || Number.isNaN(utilization)) return null;
  return `${Math.round(utilization * 100)}%`;
}

/** Janelas exibíveis: descarta as expiradas (dado velho de sessões passadas). */
export function activeLimits(
  limits: Record<string, RateLimitInfo>,
): RateLimitInfo[] {
  return Object.values(limits).filter((l) => !isExpired(l));
}

/** A severidade mais crítica entre os limites REAIS do plano. A janela do
 *  Fable não entra: "sem créditos extras" não bloqueia a conta — sem esta
 *  exceção, o banner vermelho "limite atingido" ficava aceso para sempre. */
export function worstSeverity(limits: Record<string, RateLimitInfo>): Severity {
  let worst: Severity = "ok";
  for (const l of activeLimits(limits)) {
    const sv = windowTone(l);
    if (sv === "blocked") return "blocked";
    if (sv === "warning") worst = "warning";
  }
  return worst;
}
