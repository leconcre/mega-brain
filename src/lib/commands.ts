// Catálogo dos comandos do Claude Code, explicados em português, para uso pela
// interface gráfica (tela "Comandos"). Cada item sabe COMO deve ser acionado:
//
//  - "send":   envia o comando como mensagem para o Claude no chat atual.
//  - "insert": coloca o comando no compositor para o usuário completar os
//              argumentos antes de enviar (ex.: /review <número do PR>).
//  - "new":    aciona uma função nativa do app equivalente (ex.: nova conversa).
//  - "view":   abre uma tela do próprio Mega Brain que cobre o comando.
//  - "info":   só referência — é um comando interativo do CLI; o app já oferece
//              o mesmo de outro jeito (mostramos onde encontrar).

import type { View } from "@/store/useStore";

export type CommandAction = "send" | "insert" | "new" | "view" | "info";

export interface SlashCommand {
  cmd: string;
  title: string;
  desc: string;
  action: CommandAction;
  /** Tela do app aberta quando action === "view". */
  view?: View;
  /** Texto colocado no compositor quando action === "insert" (default: cmd + " "). */
  template?: string;
  /** Observação extra (usada principalmente em "info"). */
  note?: string;
}

export interface CommandGroup {
  category: string;
  commands: SlashCommand[];
}

export const COMMAND_GROUPS: CommandGroup[] = [
  {
    category: "Sessão & contexto",
    commands: [
      {
        cmd: "/clear",
        title: "Limpar contexto",
        desc: "Começa do zero, sem o histórico anterior. No Mega Brain isso equivale a abrir uma nova conversa (cada conversa é uma sessão limpa).",
        action: "new",
      },
      {
        cmd: "/compact",
        title: "Compactar histórico",
        desc: "Resume a conversa atual para liberar espaço de contexto, preservando o essencial. Útil em conversas longas que começam a ficar lentas ou a esquecer detalhes.",
        action: "send",
      },
      {
        cmd: "/context",
        title: "Ver uso de contexto",
        desc: "Mostra quanto da janela de contexto já está ocupada na sessão atual.",
        action: "send",
      },
      {
        cmd: "/cost",
        title: "Custo da sessão",
        desc: "Mostra tokens e custo acumulados. No Mega Brain o Dashboard de uso traz isso em detalhe, lido do stream-json real.",
        action: "view",
        view: "dashboard",
      },
      {
        cmd: "/export",
        title: "Exportar conversa",
        desc: "Salva a conversa atual. O Mega Brain já exporta automaticamente para o seu vault Obsidian (veja a tela Memória).",
        action: "view",
        view: "memory",
      },
      {
        cmd: "/rewind",
        title: "Voltar/retomar",
        desc: "Volta a conversa a um ponto anterior. No Mega Brain, escolha a conversa desejada na barra lateral.",
        action: "info",
        note: "Use a lista de conversas na lateral esquerda.",
      },
    ],
  },
  {
    category: "Código & revisão",
    commands: [
      {
        cmd: "/init",
        title: "Gerar CLAUDE.md",
        desc: "Analisa o projeto no diretório atual e cria um arquivo CLAUDE.md documentando estrutura, comandos e convenções — vira contexto permanente para o Claude.",
        action: "send",
      },
      {
        cmd: "/review",
        title: "Revisar Pull Request",
        desc: "Faz a revisão de um pull request. Informe o número ou a URL do PR após o comando.",
        action: "insert",
        template: "/review ",
      },
      {
        cmd: "/security-review",
        title: "Revisão de segurança",
        desc: "Revisa as mudanças pendentes no branch atual em busca de vulnerabilidades (injeção, segredos expostos, authn/authz etc.).",
        action: "send",
      },
      {
        cmd: "/pr-comments",
        title: "Comentários do PR",
        desc: "Busca e mostra os comentários de um pull request do GitHub. Informe o número/URL do PR.",
        action: "insert",
        template: "/pr-comments ",
      },
    ],
  },
  {
    category: "Especialistas, memória & skills",
    commands: [
      {
        cmd: "/agents",
        title: "Especialistas (subagentes)",
        desc: "Cria e gerencia subagentes especializados. No Mega Brain isso é a tela Especialistas, com criação visual e modo time.",
        action: "view",
        view: "specialists",
      },
      {
        cmd: "/memory",
        title: "Memória",
        desc: "Edita os arquivos de memória/CLAUDE.md do projeto. No Mega Brain, a tela Memória mostra o vault e as notas das conversas.",
        action: "view",
        view: "memory",
      },
      {
        cmd: "/mcp",
        title: "Servidores MCP",
        desc: "Lista e gerencia conexões com servidores MCP (ferramentas externas). Comando interativo do CLI.",
        action: "send",
      },
    ],
  },
  {
    category: "Configuração",
    commands: [
      {
        cmd: "/model",
        title: "Trocar modelo",
        desc: "Escolhe o modelo (Opus, Sonnet, Haiku…). No Mega Brain, use o seletor de Modelo na barra superior.",
        action: "info",
        note: "Seletor de Modelo no topo da janela.",
      },
      {
        cmd: "/effort",
        title: "Nível de esforço",
        desc: "Ajusta quanto o modelo raciocina (baixo → máximo). No Mega Brain, use o seletor Esforço na barra superior.",
        action: "info",
        note: "Seletor de Esforço no topo da janela.",
      },
      {
        cmd: "/permissions",
        title: "Permissões",
        desc: "Controla o que o Claude pode fazer sem pedir. No Mega Brain, use o controle de Permissão na barra superior (Perguntar / Auto-aprovar / Autônomo).",
        action: "info",
        note: "Controle de Permissão no topo da janela.",
      },
      {
        cmd: "/config",
        title: "Configurações",
        desc: "Abre as configurações do Claude Code. No Mega Brain, veja a tela Configurações.",
        action: "view",
        view: "settings",
      },
      {
        cmd: "/hooks",
        title: "Hooks",
        desc: "Configura automações disparadas por eventos (antes/depois de ferramentas etc.). Comando interativo do CLI.",
        action: "info",
        note: "Recurso avançado — configure pelo CLI ou settings.json.",
      },
    ],
  },
  {
    category: "Conta, ajuda & diagnóstico",
    commands: [
      {
        cmd: "/help",
        title: "Ajuda",
        desc: "Lista os comandos disponíveis e como usá-los.",
        action: "send",
      },
      {
        cmd: "/status",
        title: "Status",
        desc: "Mostra o status da conta, autenticação, versão e configuração da sessão.",
        action: "send",
      },
      {
        cmd: "/doctor",
        title: "Diagnóstico",
        desc: "Verifica a saúde da instalação do Claude Code (atualizador, MCP etc.).",
        action: "send",
      },
      {
        cmd: "/release-notes",
        title: "Novidades da versão",
        desc: "Mostra as novidades e mudanças das versões recentes do Claude Code.",
        action: "send",
      },
      {
        cmd: "/login",
        title: "Entrar / trocar conta",
        desc: "Autentica no Claude Code. É um fluxo interativo: rode `claude` no terminal (botão de terminal na barra superior).",
        action: "info",
        note: "Fluxo interativo — use o terminal.",
      },
    ],
  },
];
