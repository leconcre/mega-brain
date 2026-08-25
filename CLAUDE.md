# CLAUDE.md — Mega Brain

Cliente desktop **all-black** para o **Claude Code**: uma GUI (estilo Linear / Vercel /
Raycast) por cima do binário `claude`, em **português brasileiro**, com streaming token a
token, dashboard de uso real, seleção de modelo por GUI e Modo Autônomo.

> **Idioma:** todo código, comentário, commit, UI e resposta ao usuário é em **pt-BR**.
> Mantenha esse padrão — não escreva comentários nem strings de UI em inglês.

## Stack

- **Frontend:** React 18 + TypeScript (strict) + Vite 6 + Tailwind 3 + Zustand 5.
  Ícones `lucide-react`. Markdown `react-markdown` + `remark-gfm`. Syntax highlight `shiki`.
  Gráficos `recharts`. 3D `three` / `react-force-graph-3d`.
- **Backend:** Rust + **Tauri 2**. SQLite via `rusqlite`. Async com `tokio`.
- **Modelo de execução:** o backend pilota o binário `claude` em modo headless
  (`-p --output-format stream-json`). **Um processo `claude` por turno**; a continuidade
  vem do `session_id` persistido (`--resume`). Nada de servidor remoto próprio — tudo local.

## Comandos

Frontend (raiz do projeto):

```bash
npm install          # instalar dependências
npm run app:dev      # app completo (janela Tauri) — modo dev
npm run dev          # só o frontend no navegador (sem shell Tauri)
npm run typecheck    # tsc --noEmit  ← rode SEMPRE após mexer no TS
npm run lint         # ESLint
npm run build        # tsc && vite build (bundle do frontend)
npm run app:build    # instalador/executável de produção (Tauri)
```

Backend Rust (dentro de `src-tauri/`):

```bash
cargo check          # checagem rápida  ← rode após mexer no Rust
cargo clippy         # lint
cargo build          # compila o crate
```

**Antes de concluir qualquer tarefa:** rode `npm run typecheck` (TS) e/ou `cargo check`
(Rust) conforme o que você tocou. Não deixe warnings de variável não usada — o tsconfig usa
`noUnusedLocals`/`noUnusedParameters` e o ESLint avisa (prefixe com `_` o que for intencional).

## Arquitetura

```
Mega Brain/
├─ src/                      # frontend React + TS + Tailwind
│  ├─ components/            # Sidebar, ChatView, Composer, TopBar, UsageDashboard…
│  ├─ store/useStore.ts      # estado global (Zustand) + handler do streaming
│  └─ lib/                   # ipc.ts (ponte p/ comandos Tauri), types.ts, utilitários
└─ src-tauri/src/            # backend Rust (Tauri 2)
   ├─ llm/
   │  ├─ mod.rs              # trait LLMBackend, StreamEvent, PermissionLevel, Usage
   │  └─ claude_cli.rs       # ClaudeCodeCliBackend: monta args, parseia stream-json
   ├─ session.rs             # SessionManager: 1 processo `claude` por turno + streaming
   ├─ commands.rs            # comandos #[tauri::command] expostos à UI
   ├─ store.rs               # SQLite (conversas, mensagens, telemetria, settings)
   ├─ runner.rs              # processos longos (Remotion/dev server) + abrir terminal
   ├─ mcp.rs                 # config MCP (extensões Desktop, native fs dirs)
   ├─ vault.rs / secrets.rs / voice.rs / stt.rs / prospect.rs / usage_api.rs / agents*.rs
   └─ main.rs / lib.rs       # bootstrap do app Tauri
```

### Fluxo de um turno (o coração do app)

1. UI chama `ipc.sendMessage(...)` → comando Tauri em `commands.rs`.
2. `SessionManager::start_turn` (`session.rs`) sobe um processo `claude` com os args de
   `ClaudeCodeCliBackend::build_args` (`claude_cli.rs`).
3. A mensagem do usuário vai pelo **stdin** em `stream-json`; os eventos voltam pelo
   **stdout**, são parseados por `parse_line` em `StreamEvent`s e emitidos via o evento
   Tauri `claude:stream`.
4. `useStore.ts` (`handleStream`) consome esses eventos e atualiza a UI.
5. No evento `result`, a telemetria (`usage`, `total_cost_usd`) é gravada no SQLite.

## Convenções

- **Alias de import:** use `@/` para `src/` (ex.: `import { useStore } from "@/store/useStore"`).
  Nunca caminhos relativos longos tipo `../../lib`.
- **Estado:** todo estado global vive no Zustand (`useStore`). Componentes leem com selectors
  (`useStore((s) => s.x)`) — não desestruture o store inteiro (evita re-render desnecessário).
- **Performance do streaming:** deltas de texto são bufferizados e aplicados via
  `requestAnimationFrame` (ver `scheduleFlush`/`drainLive`). Mensagens antigas são
  memoizadas (`RenderedMessage`). Preserve esse padrão — `set()` por token trava a tela.
- **A UI nunca vê flags de CLI.** Toda tradução (modelo, permissão, effort) acontece no
  backend, atrás da trait `LLMBackend`. Se for adicionar uma capacidade do `claude`, exponha
  via `build_args`/comando Tauri — não vaze flags para o React.
- **Tailwind:** use os tokens semânticos do tema all-black (`bg-base`, `bg-surface`,
  `bg-elevated`, `text-ink`, `text-muted`, `text-faint`, `border-line`, `text-accent`,
  `text-warn`, `text-danger`, `text-success`). **Não** use cores cruas do Tailwind
  (`bg-gray-800`, `text-red-500`) — quebram o tema. Veja `tailwind.config.ts`.
- **Comandos Tauri:** definidos com `#[tauri::command]` em `commands.rs` e registrados no
  `invoke_handler`. O lado TS correspondente fica em `src/lib/ipc.ts`. Ao adicionar um
  comando, atualize **os dois lados** e os tipos em `src/lib/types.ts`.
- **Windows-first.** O app é desenvolvido e empacotado no Windows (MSVC). Cuidado com:
  executáveis npm são shims `.cmd` (ver `build_command` em `runner.rs`), e processos usam
  a flag `CREATE_NO_WINDOW` para não piscar console.
- **Erros:** backend retorna `Result<_, String>` nos comandos; no front, trate e mostre de
  forma amigável (o app tem mascote/feedback visual). Nada de `panic!`/`unwrap()` em caminho
  de runtime — use `?`/`anyhow` e propague.

## Onde ficam os dados

SQLite local em `%APPDATA%/com.megabrain.app/megabrain.db` (conversas, mensagens, telemetria,
settings). A Memória opcional exporta conversas como notas Markdown num vault Obsidian
(subpasta `Mega Brain/`). Segredos via `secrets.rs`/`vault.rs`.

## Status

Fases 1–4 concluídas (chat+streaming, Memória Obsidian, Especialistas/Skills+multiagente,
Voz+Studio de vídeo Remotion+web 3D). Detalhes e roadmap no `README.md`.
