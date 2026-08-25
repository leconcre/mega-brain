// Controle de processos de longa duração (preview/render/dev) no frontend.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface ProcOutput {
  id: string;
  line: string;
  stream: string;
}

export interface ProcExit {
  id: string;
  code: number | null;
}

export const proc = {
  start: (program: string, args: string[], cwd: string, label: string) =>
    invoke<string>("start_process", { program, args, cwd, label }),
  stop: (id: string) => invoke<void>("stop_process", { id }),
  openInTerminal: (cwd: string, resumeSession?: string | null) =>
    invoke<void>("open_in_terminal", { cwd, resumeSession: resumeSession ?? null }),
};

export function onProcOutput(
  handler: (p: ProcOutput) => void,
): Promise<UnlistenFn> {
  return listen<ProcOutput>("proc:output", (e) => handler(e.payload));
}

export function onProcExit(handler: (p: ProcExit) => void): Promise<UnlistenFn> {
  return listen<ProcExit>("proc:exit", (e) => handler(e.payload));
}

// Detecta uma URL de servidor local na saída de um processo.
export function detectLocalUrl(line: string): string | null {
  const m = line.match(/https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?[^\s)'"]*/i);
  return m ? m[0] : null;
}
