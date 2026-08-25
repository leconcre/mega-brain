import { useEffect, useState } from "react";
import { Gauge, AlertTriangle, Ban } from "lucide-react";
import { useStore } from "@/store/useStore";
import type { RateLimitInfo } from "@/lib/types";
import {
  friendlyType,
  formatReset,
  formatPercent,
  worstSeverity,
  windowTone,
  windowStatusLabel,
  activeLimits,
  isFableWindow,
} from "@/lib/ratelimit";
import { clsx } from "@/lib/clsx";

// Recalcula o "reseta em X" a cada minuto.
function useTick() {
  const [, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((n) => n + 1), 60000);
    return () => clearInterval(id);
  }, []);
}

// Ordem de exibição dos limites (5h primeiro, depois semanal, depois Fable).
const TYPE_ORDER = [
  "five_hour",
  "seven_day",
  "weekly",
  "daily",
  "seven_day_overage_included",
  "seven_day_opus",
  "seven_day_sonnet",
];

function orderedLimits(limits: Record<string, RateLimitInfo>): RateLimitInfo[] {
  const rank = (t: string) => {
    const i = TYPE_ORDER.indexOf(t);
    return i === -1 ? 99 : i;
  };
  return activeLimits(limits).sort(
    (a, b) => rank(a.limit_type) - rank(b.limit_type),
  );
}

// Nome curtinho da janela para o chip (o completo fica no tooltip).
function shortType(t: string): string {
  if (t === "five_hour") return "5h";
  if (t === "seven_day" || t === "weekly") return "Semana";
  if (t === "seven_day_overage_included") return "Fable";
  if (t === "seven_day_opus") return "Opus";
  if (t === "seven_day_sonnet") return "Sonnet";
  return "Uso";
}

/** Chips compactos no topo: um por janela de limite (5h e semanal), com %.
 *  Formato enxuto ("5h · 83%") para a barra nunca estourar — o detalhe
 *  completo (status, reset, overage) mora no tooltip; o "reseta em X" só
 *  aparece em telas bem largas. */
export function RateLimitChip() {
  useTick();
  const limits = useStore((s) => s.rateLimits);
  const list = orderedLimits(limits);
  if (list.length === 0) return null;

  return (
    <div className="flex items-center gap-1.5">
      {list.map((l) => {
        const sv = windowTone(l);
        const color =
          sv === "blocked"
            ? "border-danger/50 bg-danger/10 text-danger"
            : sv === "warning"
              ? "border-warn/50 bg-warn/10 text-warn"
              : sv === "off"
                ? "border-line bg-elevated text-faint"
                : "border-line bg-elevated text-muted";
        const pct = formatPercent(l.utilization);
        const reset = formatReset(l.resets_at);
        // O CLI não envia % de uso; mostramos a % só se existir, senão o status.
        const middle = pct ?? windowStatusLabel(l);
        const hint = isFableWindow(l.limit_type)
          ? " — os modelos do tier Fable usam créditos extras; “sem créditos” não afeta os outros modelos"
          : "";
        return (
          <div
            key={l.limit_type}
            className={clsx("chip border", color)}
            title={`Uso da sua conta Claude — ${friendlyType(l.limit_type)} · ${windowStatusLabel(
              l,
            )}${pct ? ` (${pct} usado)` : ""}${reset ? ` · ${reset}` : ""}${l.is_using_overage ? " · usando overage" : ""}${hint}`}
          >
            <Gauge className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap text-[11px]">
              {shortType(l.limit_type)} · {middle}
              {reset ? <span className="hidden 2xl:inline"> · {reset}</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Faixa de aviso quando o limite está próximo ou estourado. */
export function RateLimitBanner() {
  useTick();
  const limits = useStore((s) => s.rateLimits);
  const worst = worstSeverity(limits);
  if (worst === "ok") return null;

  // Só janelas reais do plano contam para o aviso (o Fable "sem créditos" e
  // entradas expiradas não bloqueiam a conta).
  const offending = activeLimits(limits).filter((l) => {
    const t = windowTone(l);
    return t === "blocked" || t === "warning";
  });

  const blocked = worst === "blocked";

  return (
    <div
      className={clsx(
        "flex items-center justify-center gap-2 border-b px-4 py-1.5 text-xs font-medium",
        blocked
          ? "border-danger/30 bg-danger/10 text-danger"
          : "border-warn/30 bg-warn/10 text-warn",
      )}
    >
      {blocked ? (
        <Ban className="h-3.5 w-3.5" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" />
      )}
      {blocked
        ? "Você atingiu o limite de uso do Claude."
        : "Você está chegando perto do limite de uso do Claude."}{" "}
      {offending.map((l) => {
        const pct = formatPercent(l.utilization);
        return (
          <span key={l.limit_type} className="font-normal opacity-90">
            {friendlyType(l.limit_type)}
            {pct ? ` ${pct}` : ""} ({formatReset(l.resets_at)}).
          </span>
        );
      })}
    </div>
  );
}
