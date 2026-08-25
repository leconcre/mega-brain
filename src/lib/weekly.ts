// Resumo semanal de uso. Mostra um cartão no Dashboard e dispara uma
// notificação nativa no máximo uma vez por semana (controlado pela setting
// `weekly_notify_at`).

import { ipc } from "./ipc";
import { sendNativeNotification } from "./notify";
import type { UsageSummary } from "./types";

const WEEK_MS = 7 * 86400000;

export function sevenDaysAgoIso(): string {
  return new Date(Date.now() - WEEK_MS).toISOString();
}

// Só o nome final da pasta (mais legível que o caminho inteiro).
export function basename(p: string): string {
  if (!p || p === "(sem pasta)") return "(sem pasta)";
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

// Monta o texto curto do resumo da semana; null se não houve uso no período.
export function buildWeeklyDigest(s: UsageSummary): string | null {
  if ((s.total_messages ?? 0) === 0) return null;
  const parts = [
    `US$ ${s.total_cost_usd.toFixed(2)}`,
    `${s.total_messages} msgs`,
  ];
  const topProj = s.by_cwd?.[0];
  if (topProj) parts.push(`pasta ativa: ${basename(topProj.cwd)}`);
  const topTool = s.top_tools?.[0]?.name;
  if (topTool) parts.push(`ferramenta: ${topTool}`);
  return `Últimos 7 dias — ${parts.join(" · ")}`;
}

// Chamada no boot: se passou uma semana desde o último aviso, notifica o resumo.
export async function maybeNotifyWeekly(
  settings: Record<string, string>,
  saveSetting: (key: string, value: string) => Promise<void>,
): Promise<void> {
  if (settings.notify_enabled === "false") return;
  if (settings.weekly_summary === "false") return;

  const last = Number(settings.weekly_notify_at || 0);
  const now = Date.now();
  if (last && now - last < WEEK_MS) return;

  let digest: string | null = null;
  try {
    const summary = await ipc.usageSummary(sevenDaysAgoIso());
    digest = buildWeeklyDigest(summary);
  } catch {
    // sem telemetria acessível: não trava o boot
  }

  // Marca o carimbo mesmo sem uso, para não checar a cada abertura.
  await saveSetting("weekly_notify_at", String(now));
  if (digest) {
    await sendNativeNotification(
      "Mega Brain — resumo da semana",
      digest,
      settings.notify_sound === "true",
    );
  }
}
