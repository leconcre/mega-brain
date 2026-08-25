// Notificação nativa do SO ao terminar a tarefa (Bloco "Notificação ao terminar").
//
// Disparada no fim do turno (evento `done`). Respeita as Configurações:
// ligar/desligar, só notificar com a janela em segundo plano, e som opcional.

import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { getCurrentWindow } from "@tauri-apps/api/window";

let permState: boolean | null = null;

async function ensurePermission(): Promise<boolean> {
  if (permState !== null) return permState;
  try {
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    permState = granted;
  } catch {
    permState = false;
  }
  return permState;
}

/** Envia uma notificação nativa, garantindo permissão antes. Best-effort. */
export async function sendNativeNotification(
  title: string,
  body: string,
  sound = false,
) {
  if (!(await ensurePermission())) return;
  try {
    sendNotification({ title, body, ...(sound ? { sound: "Default" } : {}) });
  } catch {
    // falha silenciosa
  }
}

/** Limpa o markdown e encurta o texto para o corpo da notificação. */
function shorten(text: string, max = 140): string {
  const clean = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_>`|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}

export async function notifyTurnDone(
  settings: Record<string, string>,
  finalText: string,
) {
  // Ligado por padrão (só desativa se explicitamente "false").
  if (settings.notify_enabled === "false") return;

  // "Só em segundo plano" é o padrão: se a janela está em foco, não notifica.
  if (settings.notify_only_bg !== "false") {
    try {
      if (await getCurrentWindow().isFocused()) return;
    } catch {
      // sem API de janela: segue e notifica
    }
  }

  if (!(await ensurePermission())) return;

  const body = shorten(finalText) || "A resposta do Claude está pronta.";
  try {
    sendNotification({
      title: "Mega Brain — tarefa concluída",
      body,
      ...(settings.notify_sound === "true" ? { sound: "Default" } : {}),
    });
  } catch {
    // falha silenciosa: notificação é best-effort
  }
}
