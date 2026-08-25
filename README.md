# Mega Brain

Cliente desktop **all-black** e minimalista para o **Claude Code**. Uma interface
gráfica bonita (padrão Linear / Vercel / Raycast) por cima do CLI `claude`, em
**português brasileiro**, com streaming token a token, dashboard de uso real,
seleção de modelo por GUI e **Modo Autônomo** com um clique.

> **Status: projeto pessoal em desenvolvimento.** Roda e é usado pelo autor no
> Windows; não é produto lançado, não tem instalador distribuído nem suporte.
> As Fases 1 a 4 do [Roadmap](#roadmap) estão concluídas.

![Interface do Mega Brain](docs/capturas/interface.png)

---

## O que já funciona (Fase 1)

- 🎨 **Tema all-black premium** — fundo quase-preto real, camadas por elevação,
  uma única cor de acento (ciano/verde-água), tipografia Inter + JetBrains Mono.
- 💬 **Chat em streaming** com o Claude Code — texto token a token, render de
  Markdown, blocos de código com *syntax highlight* e botão copiar, raciocínio
  (*thinking*) recolhível.
- 🔧 **Tool calls visíveis** — cada ferramenta usada aparece expansível, com
  input, resultado e **diff** colorido para `Edit`/`Write`.
- 🧠 **Seleção de modelo por GUI** — Opus / Sonnet / Haiku num dropdown, sem
  comando nem flag.
- 📊 **Dashboard de uso real** — tokens (entrada/saída/cache), custo (US$ + ≈R$),
  mensagens, ferramentas mais usadas e uso por modelo. Os dados vêm do
  `stream-json` real do Claude — **não são estimativas**.
- 🗂️ **Histórico** — conversas com busca, título auto-gerado e retomada de sessão
  (via `--resume`).
- 🛡️ **Modo Autônomo** (feature de primeira classe) — três níveis num toggle:
  1. **Perguntar sempre** (padrão) — você aprova cada ferramenta numa faixa
     inline (Permitir/Negar).
  2. **Auto-aprovar leituras** — leituras livres; escrita/comando ainda pedem ok.
  3. **Autônomo total** — não pergunta nada. Mostra um **aviso na primeira vez**,
     um **indicador persistente** no topo, e há um **botão de parada** sempre
     visível.
- ⌘ **Paleta de comandos** (`Ctrl/Cmd + K`) — nova conversa, trocar modelo,
  navegar, buscar conversas.

## Memória Obsidian (Fase 2)

- 📝 **Salvamento automático** — cada conversa vira uma nota Markdown estruturada
  (frontmatter com data, modelo, tags, resumo + o corpo) na subpasta
  `Mega Brain/` do seu vault, atualizada ao fim de cada turno.
- 🔎 **Recuperação sob demanda (não "memória infinita")** — com a recuperação
  ligada, o Claude recebe acesso de leitura ao vault e usa `Grep`/`Read` para
  buscar notas antigas quando o contexto passado é útil.
- 👁️ **Transparência** — como a recuperação acontece por *tool calls* nativas, a
  UI mostra exatamente quais notas o Claude consultou (com um selo **memória**).
- 🗂️ **Painel de Memória** — lista as notas salvas, abre o vault, e permite
  salvar a conversa atual manualmente.

> A **v2 semântica** (embeddings locais via Ollama + índice vetorial) está
> planejada como evolução — a v1 atual usa os primitivos nativos do Claude Code,
> sem depender de servidor externo.

## Especialistas & Skills (Fase 3)

- 👥 **Especialistas = subagentes nativos** em `~/.claude/agents/`. Conjunto
  inicial autoral (Copywriter, Designer de UI, Arquiteto de Software, Web
  Interativa/3D, Pesquisador, Especialista em Vídeo). Crie/edite/apague pela UI
  (formulário gráfico que gera o `.md`).
- ✨ **Skills nativas** em `~/.claude/skills/` (video-remotion, copywriting,
  design-ui, dev-fullstack, web-interativa-3d) — autorais e revisáveis, disparam
  automaticamente quando a descrição casa com a tarefa.
- 🔭 **Orquestração visível** — quando o Claude delega a um especialista (via a
  ferramenta `Task`), a UI renderiza um card **“Especialista acionado”** com o
  papel, a tarefa delegada e o resultado.
- 🧩 **Modo time** — no compositor, escolha explicitamente quais especialistas
  devem entrar na tarefa; o app instrui a orquestração a delegar a eles.

> Skills são **autorais** — nada é baixado de fontes desconhecidas (decisão de
> segurança da especificação).

## Voz, Vídeo e Web 3D (Fase 4)

- 🎙️ **Modo de voz** — dite mensagens (STT) e ouça as respostas (TTS) em pt-BR,
  via Web Speech API do webview. **Modo conversa** hands-free: ao terminar de
  falar, a mensagem é enviada sozinha.
- 🎬 **Studio de vídeo (Remotion)** — descreva tema, duração, cenas, paleta e
  trilha; o Claude gera o projeto Remotion no diretório; o app inicia o
  **Remotion Studio** e mostra o **preview ao vivo num iframe**, e renderiza o
  **`.mp4`** exibido no próprio app.
- 🧊 **Studio web 3D** — o Claude gera um site com **fundo 3D animado** (Three.js)
  em `site/index.html`, com **preview ao vivo** no app. Suporta também iniciar um
  dev server (Vite etc.) para projetos com bundler.
- 🖥️ **Abrir no terminal** — botão que abre um terminal no diretório atual,
  retomando a sessão do Claude (`claude --resume`).

> Voz usa a Web Speech API como atalho v1 (sem sidecar/Whisper). Os previews de
> vídeo/site usam o **asset protocol** do Tauri e processos `npx`/`npm` rodados no
> diretório do projeto.

---

## Requisitos

| Ferramenta | Versão testada | Observação |
|---|---|---|
| **Claude Code** (`claude`) | 2.1+ | **Instalado e autenticado.** Rode `claude` uma vez no terminal e faça login. |
| **Node.js** | 20+ (testado em 24) | Para o frontend (Vite/React). |
| **Rust** | stable-msvc (1.77+) | Backend Tauri. Instale via [rustup](https://rustup.rs). |
| **WebView2** | — | Já vem no Windows 10/11 atualizado. |
| Build Tools | MSVC (VS Build Tools) | Toolchain C++ exigida pelo Tauri no Windows. |

O app detecta a instalação do `claude` automaticamente (`Configurações →
Claude Code → Verificar`).

---

## Como rodar

```bash
# 1. Instalar dependências do frontend
npm install

# 2. Rodar em modo desenvolvimento (abre a janela do app)
npm run app:dev
```

Outros comandos úteis:

```bash
npm run dev          # só o frontend no navegador (sem o shell Tauri)
npm run typecheck    # checagem de tipos (tsc)
npm run lint         # ESLint
npm run app:build    # gera o instalador/executável de produção
```

No backend Rust (dentro de `src-tauri/`):

```bash
cargo check          # checagem rápida
cargo clippy         # lint do Rust
```

---

## Arquitetura

```
Mega Brain/
├─ src/                     # frontend React + TypeScript + Tailwind
│  ├─ components/           # Sidebar, ChatView, Composer, UsageDashboard…
│  ├─ store/useStore.ts     # estado global (Zustand) + handler do streaming
│  └─ lib/                  # ipc (comandos Tauri), tipos, utilitários
└─ src-tauri/               # backend Rust (Tauri 2)
   └─ src/
      ├─ llm/               # abstração LLMBackend + ClaudeCodeCliBackend
      ├─ session.rs         # 1 processo `claude` por turno + streaming
      ├─ store.rs           # SQLite (conversas, mensagens, telemetria)
      └─ commands.rs        # comandos expostos à UI
```

### Como o app pilota o Claude Code

O backend Rust executa o binário `claude` em modo headless de streaming:

```
claude -p --output-format stream-json --input-format stream-json \
       --include-partial-messages --verbose --model <modelo> [permissão] --add-dir <cwd>
```

- **Um processo por turno.** A mensagem do usuário é enviada pelo `stdin` em
  `stream-json`; os eventos chegam pelo `stdout` e são traduzidos em eventos
  semânticos para a UI (`claude:stream`).
- **Continuidade** via `session_id` persistido (`--resume`).
- **Telemetria** lida do evento `result` (`total_cost_usd`, `usage`) — gravada no
  SQLite.
- **Permissões**: os três níveis da UI são traduzidos para os modos do Claude
  Code (`default` + ponte de aprovação via *control protocol*, `--allowedTools`
  para leituras, `bypassPermissions` para o autônomo total). A UI **nunca** vê
  uma flag de CLI — tudo passa pela interface `LLMBackend`, que no futuro pode
  apontar para a API da Anthropic sem reescrever a UI.

### Onde ficam os dados

Banco local em `%APPDATA%/com.megabrain.app/megabrain.db` (conversas, mensagens,
telemetria e configurações). Nada é enviado para nenhum servidor além do próprio
Claude Code.

---

## Roadmap

- **Fase 1 — Fundação visual + chat funcional.** ✅
- **Fase 2 — Memória Obsidian.** ✅ Salvamento automático + recuperação por acesso
  nativo ao vault. (v2 com embeddings locais fica para depois.)
- **Fase 3 — Multiagente e especialistas.** ✅ Subagentes nativos + skills
  autorais + visualização da orquestração (`Task`) + modo time.
- **Fase 4 — Voz + vídeo (Remotion) + sites interativos 3D.** ✅ Modo de voz,
  Studio de vídeo com preview/render e Studio web 3D com preview ao vivo.

NotebookLM fica como "futuro" (sem API pública adequada hoje).

### Evoluções já mapeadas (pós-roadmap)

- Memória **v2 semântica** (embeddings locais via Ollama + índice vetorial).
- Voz com **Whisper local** via sidecar (alternativa à Web Speech API).
- Vídeo/3D com **sidecar Node empacotado** (em vez de depender do `npx` do
  projeto).

---

## Notas

- Tudo roda **local**, sem servidor remoto próprio.
- O custo é exibido em **US$** (valor real do Claude) e em **R$ aproximado**
  apenas como referência (taxa fixa).
- "Memória infinita" **não existe**: o que haverá na Fase 2 é recuperação
  semântica sob demanda sobre o seu vault Obsidian.
