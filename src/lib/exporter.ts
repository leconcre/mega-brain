// Exportação de conversas para Markdown ou HTML (este último, estilizado e
// pronto para "imprimir → salvar em PDF"). Constrói o texto a partir das
// mensagens já carregadas e grava via o comando Rust `save_text_file`.

import { save } from "@tauri-apps/plugin-dialog";
import { ipc } from "./ipc";
import type { Message } from "./types";

function roleLabel(role: string): string {
  if (role === "user") return "Você";
  if (role === "assistant") return "Claude";
  return "Ferramenta";
}

// Resume uma tool call (cujo content é JSON) em uma linha legível.
function toolSummary(content: string): string {
  try {
    const parsed = JSON.parse(content);
    const name = parsed.name ?? "ferramenta";
    const input =
      typeof parsed.input === "object"
        ? JSON.stringify(parsed.input)
        : String(parsed.input ?? "");
    const short = input.length > 200 ? input.slice(0, 200) + "…" : input;
    return `🔧 ${name}${short ? ` — ${short}` : ""}`;
  } catch {
    return "🔧 ferramenta";
  }
}

export function conversationToMarkdown(title: string, messages: Message[]): string {
  const lines: string[] = [`# ${title}`, ""];
  for (const m of messages) {
    if (m.role === "tool_use") {
      lines.push(`> ${toolSummary(m.content)}`, "");
      continue;
    }
    lines.push(`## ${roleLabel(m.role)}`, "", m.content.trim(), "");
  }
  return lines.join("\n");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function conversationToHtml(title: string, messages: Message[]): string {
  const blocks = messages
    .map((m) => {
      if (m.role === "tool_use") {
        return `<div class="tool">${escapeHtml(toolSummary(m.content))}</div>`;
      }
      const cls = m.role === "user" ? "user" : "assistant";
      return `<div class="msg ${cls}"><div class="who">${roleLabel(
        m.role,
      )}</div><div class="body">${escapeHtml(m.content.trim())}</div></div>`;
    })
    .join("\n");

  // Documento autossuficiente, tema escuro (combina com o app) e ajustes de
  // impressão para virar um PDF bonito com Ctrl+P.
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
    max-width: 760px; margin: 40px auto; padding: 0 20px; line-height: 1.6;
    background: #0A0A0A; color: #EDEDED; }
  h1 { font-size: 24px; border-bottom: 1px solid #222; padding-bottom: 12px; }
  .msg { margin: 20px 0; }
  .who { font-size: 12px; text-transform: uppercase; letter-spacing: .04em;
    color: #2DD4BF; margin-bottom: 4px; font-weight: 600; }
  .msg.user .who { color: #8A8A8A; }
  .body { white-space: pre-wrap; word-wrap: break-word; }
  .msg.user .body { background: #1A1A1A; border: 1px solid #222; border-radius: 10px;
    padding: 10px 14px; }
  .tool { font-family: ui-monospace, monospace; font-size: 12px; color: #8A8A8A;
    border-left: 2px solid #2DD4BF; padding: 4px 10px; margin: 10px 0; }
  @media print { body { background: #fff; color: #111; } .msg.user .body { background: #f4f4f4; } }
</style></head>
<body><h1>${escapeHtml(title)}</h1>
${blocks}
</body></html>`;
}

function safeName(title: string): string {
  return (title || "conversa").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80);
}

// Abre o diálogo "salvar como" e grava em Markdown ou HTML conforme a extensão
// escolhida. Retorna o caminho salvo (ou null se o usuário cancelou).
export async function exportConversation(
  title: string,
  messages: Message[],
): Promise<string | null> {
  const path = await save({
    defaultPath: `${safeName(title)}.md`,
    filters: [
      { name: "Markdown", extensions: ["md"] },
      { name: "HTML (para PDF)", extensions: ["html"] },
    ],
  });
  if (!path) return null;
  const isHtml = /\.html?$/i.test(path);
  const content = isHtml
    ? conversationToHtml(title, messages)
    : conversationToMarkdown(title, messages);
  await ipc.saveTextFile(path, content);
  return path;
}
