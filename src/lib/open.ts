// Abre arquivo, pasta ou URL com o app padrão do sistema.
//
// O `open` do plugin shell valida a string e SÓ aceita URLs http/mailto/tel —
// caminhos de arquivo eram rejeitados em silêncio (a nota do vault "não
// abria"). Este helper decide: URL vai pelo plugin; o resto (e qualquer
// falha) vai pelo comando nativo `open_path` do backend.

import { open as shellOpen } from "@tauri-apps/plugin-shell";
import { invoke } from "@tauri-apps/api/core";

export async function openPath(target: string): Promise<void> {
  let t = target.trim();
  if (!t) return;
  // Site sem esquema (comum em dados do OSM): trata como https.
  if (/^www\./i.test(t)) t = `https://${t}`;
  if (/^(https?:|mailto:|tel:)/i.test(t)) {
    try {
      await shellOpen(t);
      return;
    } catch {
      // validação recusou: cai para o comando nativo
    }
  }
  await invoke("open_path", { target: t });
}
