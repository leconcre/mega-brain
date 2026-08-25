import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Paperclip,
  Square,
  X,
  Users,
  Check,
  Mic,
  Volume2,
  VolumeX,
  Headphones,
  ImagePlus,
  Bookmark,
  Plus,
  Trash2,
  Pencil,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import {
  createDictation,
  voiceSupport,
  cancel as cancelVoice,
  type IDictation,
} from "@/lib/voice";
import {
  parseSnippets,
  serializeSnippets,
  newSnippetId,
  type Snippet,
} from "@/lib/snippets";

interface PendingImage {
  id: string;
  media_type: string;
  data: string; // base64 sem o prefixo data:
}

// Lê um File de imagem como base64 (separa o media_type do payload).
function fileToBase64(file: File): Promise<{ media_type: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      const header = result.slice(0, comma); // ex.: data:image/png;base64
      const media = header.slice(5, header.indexOf(";")) || file.type || "image/png";
      resolve({ media_type: media, data: result.slice(comma + 1) });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function Composer() {
  const send = useStore((s) => s.send);
  const stop = useStore((s) => s.stop);
  const streaming = useStore((s) => s.streaming);
  const queued = useStore((s) => s.queued);
  const queueMessage = useStore((s) => s.queueMessage);
  const removeQueued = useStore((s) => s.removeQueued);
  const conversationMode = useStore((s) => s.conversationMode);
  const ttsEnabled = useStore((s) => s.ttsEnabled);
  const composerDraft = useStore((s) => s.composerDraft);
  const clearComposerDraft = useStore((s) => s.clearComposerDraft);
  const snippetsRaw = useStore((s) => s.settings.snippets);
  const snippets = useMemo(() => parseSnippets(snippetsRaw), [snippetsRaw]);
  const [text, setText] = useState("");
  const [slashIdx, setSlashIdx] = useState(0);
  const [slashClosed, setSlashClosed] = useState(false);
  const [attachments, setAttachments] = useState<string[]>([]);
  const [images, setImages] = useState<PendingImage[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [listening, setListening] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const dictationRef = useRef<IDictation | null>(null);
  const voiceFlowRef = useRef(false);
  const support = useRef(voiceSupport()).current;

  function grow() {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 220) + "px";
  }

  // Autocomplete de snippets: "/" no começo do texto lista os atalhos cujo
  // gatilho casa com o que foi digitado.
  const slashMatch = /^\/([\w-]*)$/.exec(text);
  const slashMatches =
    slashMatch && !slashClosed
      ? snippets.filter((s) =>
          s.trigger.toLowerCase().startsWith(slashMatch[1].toLowerCase()),
        )
      : [];
  const showSlash = !streaming && slashMatch != null && slashMatches.length > 0;

  // Sempre que o texto muda, volta a seleção pro topo da lista.
  useEffect(() => setSlashIdx(0), [text]);

  function insertSnippet(s: Snippet) {
    setText(s.body);
    setSlashClosed(true);
    voiceFlowRef.current = false;
    requestAnimationFrame(() => {
      grow();
      const ta = taRef.current;
      if (ta) {
        ta.focus();
        ta.selectionStart = ta.selectionEnd = ta.value.length;
      }
    });
  }

  // Recebe texto vindo de outras telas (ex.: catálogo de Comandos) e o injeta no
  // campo, deixando o cursor pronto para o usuário revisar e enviar.
  useEffect(() => {
    if (composerDraft == null) return;
    setText(composerDraft);
    voiceFlowRef.current = false;
    clearComposerDraft();
    requestAnimationFrame(() => {
      grow();
      const ta = taRef.current;
      if (ta) {
        ta.focus();
        ta.selectionStart = ta.selectionEnd = ta.value.length;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composerDraft]);

  async function submit() {
    const trimmed = text.trim();
    // Permite enviar só imagem(ns) sem texto.
    if (!trimmed && images.length === 0) return;
    const atts = attachments;
    const imgs = images.map(({ media_type, data }) => ({ media_type, data }));
    setText("");
    setAttachments([]);
    setImages([]);
    requestAnimationFrame(grow);
    // Turno em andamento: entra na fila e sai sozinha quando ele terminar.
    if (streaming) {
      queueMessage(
        trimmed,
        atts.length ? atts : undefined,
        imgs.length ? imgs : undefined,
      );
      return;
    }
    const ok = await send(
      trimmed,
      atts.length ? atts : undefined,
      imgs.length ? imgs : undefined,
    );
    // Envio falhou: devolve o que o usuário digitou para ele tentar de novo.
    if (!ok) {
      setText(trimmed);
      setAttachments(atts);
      setImages(
        imgs.map((im, i) => ({ id: `restored-${i}-${performance.now()}`, ...im })),
      );
      requestAnimationFrame(grow);
    }
  }

  async function attach() {
    const selected = await open({ multiple: true });
    if (Array.isArray(selected)) setAttachments((a) => [...a, ...selected]);
    else if (typeof selected === "string") setAttachments((a) => [...a, selected]);
  }

  // Lê arquivos de imagem para base64 e adiciona à lista de pré-visualização.
  async function addImageFiles(files: Iterable<File>) {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    for (const file of list) {
      try {
        const { media_type, data } = await fileToBase64(file);
        setImages((imgs) => [
          ...imgs,
          { id: `${file.name}-${imgs.length}-${performance.now()}`, media_type, data },
        ]);
      } catch {
        // ignora arquivo inválido
      }
    }
  }

  function onPaste(e: React.ClipboardEvent) {
    const files: File[] = [];
    for (const item of e.clipboardData.items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault(); // não cola o "caminho"/ruído no campo
      void addImageFiles(files);
    }
  }

  function onDrop(e: React.DragEvent) {
    setDragOver(false);
    const imgFiles = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (imgFiles.length) {
      e.preventDefault();
      void addImageFiles(imgFiles);
    }
  }

  function basename(p: string) {
    return p.split(/[\\/]/).pop() ?? p;
  }

  function startListening() {
    if (!support.stt || streaming) return;
    cancelVoice();
    dictationRef.current = createDictation();
    voiceFlowRef.current = true;
    setListening(true);
    dictationRef.current.start(
      (partial) => {
        setText(partial);
        requestAnimationFrame(grow);
      },
      (final) => {
        setListening(false);
        if (final && conversationMode) {
          // Modo conversa: envia sozinho ao terminar de falar.
          setText("");
          void send(final);
        } else if (final) {
          setText(final);
          requestAnimationFrame(grow);
        }
      },
    );
  }

  function stopListening() {
    dictationRef.current?.stop();
    setListening(false);
  }

  // Modo conversa hands-free: ao terminar a resposta (sem leitura em voz, para
  // evitar o microfone captar o próprio áudio), volta a ouvir automaticamente.
  useEffect(() => {
    if (
      !streaming &&
      conversationMode &&
      !ttsEnabled &&
      voiceFlowRef.current &&
      !listening
    ) {
      const t = setTimeout(() => startListening(), 500);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming, conversationMode, ttsEnabled]);

  return (
    <div
      className={clsx(
        "border-t border-line bg-base px-4 py-3 transition-colors",
        dragOver && "bg-accent/5 ring-1 ring-inset ring-accent/40",
      )}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes("Files")) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <input
        ref={imgInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void addImageFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <TeamSelector />
          <SnippetMenu />
        </div>
        <VoiceControls />
      </div>

      {/* Fila de mensagens: enviadas durante um turno, saem sozinhas ao fim. */}
      {queued.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wide text-faint">
            Na fila
          </span>
          {queued.map((q, i) => (
            <span
              key={q.id}
              className="chip max-w-[260px] border-accent/30 bg-accent/10 text-accent"
              title={q.text}
            >
              <span className="text-[10px] text-accent/70">{i + 1}</span>
              <span className="min-w-0 truncate">{q.text || "(só imagens)"}</span>
              <button
                onClick={() => removeQueued(q.id)}
                className="text-accent/60 hover:text-danger"
                title="Tirar da fila"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Pré-visualização das imagens coladas/anexadas */}
      {images.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {images.map((img) => (
            <div key={img.id} className="group relative">
              <img
                src={`data:${img.media_type};base64,${img.data}`}
                alt="anexo"
                className="h-16 w-16 rounded-DEFAULT border border-line object-cover"
              />
              <button
                onClick={() => setImages((list) => list.filter((x) => x.id !== img.id))}
                className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-base text-faint hover:text-danger"
                title="Remover imagem"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((a) => (
            <span key={a} className="chip" title={a}>
              <Paperclip className="h-3 w-3" />
              <span className="max-w-[160px] truncate">{basename(a)}</span>
              <button
                onClick={() =>
                  setAttachments((list) => list.filter((x) => x !== a))
                }
                className="text-faint hover:text-danger"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        {/* Autocomplete de snippets ("/atalho") aberto acima do campo. */}
        {showSlash && (
          <div className="absolute bottom-full left-0 z-30 mb-2 w-full max-w-md animate-fade-in overflow-hidden rounded-lg border border-line bg-elevated shadow-xl shadow-black/40">
            <div className="px-3 py-1.5 text-[10px] uppercase tracking-wide text-faint">
              Snippets — Enter ou Tab insere
            </div>
            {slashMatches.map((s, i) => (
              <button
                key={s.id}
                onMouseEnter={() => setSlashIdx(i)}
                onClick={() => insertSnippet(s)}
                className={clsx(
                  "flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors",
                  i === Math.min(slashIdx, slashMatches.length - 1)
                    ? "bg-overlay"
                    : "hover:bg-overlay/60",
                )}
              >
                <span className="flex items-center gap-2">
                  <span className="font-mono text-xs text-accent">/{s.trigger}</span>
                  <span className="text-xs font-medium text-ink">{s.title}</span>
                </span>
                <span className="truncate text-[11px] text-faint">{s.body}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-lg border border-line bg-surface p-2 focus-within:border-line-strong">
        <button
          className="btn-ghost h-9 w-9 shrink-0 p-0"
          onClick={() => void attach()}
          title="Anexar arquivos"
        >
          <Paperclip className="h-4 w-4" />
        </button>

        <button
          className="btn-ghost h-9 w-9 shrink-0 p-0"
          onClick={() => imgInputRef.current?.click()}
          title="Anexar imagem (ou cole com Ctrl+V)"
        >
          <ImagePlus className="h-4 w-4" />
        </button>

        {support.stt && (
          <button
            className={clsx(
              "h-9 w-9 shrink-0 rounded-DEFAULT p-0 transition-colors",
              listening
                ? "bg-danger/15 text-danger"
                : "text-muted hover:bg-elevated hover:text-ink",
            )}
            onClick={() => (listening ? stopListening() : startListening())}
            title={listening ? "Parar de ouvir" : "Ditar por voz"}
          >
            <Mic className={clsx("mx-auto h-4 w-4", listening && "animate-pulse-soft")} />
          </button>
        )}

        <textarea
          ref={taRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            voiceFlowRef.current = false; // digitou manualmente
            setSlashClosed(false);
            grow();
          }}
          onKeyDown={(e) => {
            // Com o menu de snippets aberto, as setas navegam e Enter/Tab insere.
            if (showSlash) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSlashIdx((i) => (i + 1) % slashMatches.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSlashIdx((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                insertSnippet(slashMatches[Math.min(slashIdx, slashMatches.length - 1)]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setSlashClosed(true);
                return;
              }
            }
            // `isComposing`: não envia no Enter que confirma uma composição IME.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          onPaste={onPaste}
          rows={1}
          placeholder={
            streaming
              ? "Respondendo… Enter adiciona à fila para o próximo turno"
              : "Converse com o Claude Code…  (Enter envia, Shift+Enter quebra linha · cole imagens com Ctrl+V)"
          }
          className="selectable max-h-[220px] flex-1 resize-none bg-transparent py-1.5 text-[15px] text-ink placeholder:text-faint focus:outline-none"
        />

        {streaming ? (
          <button
            className="btn-danger h-9 w-9 shrink-0 p-0"
            onClick={() => void stop()}
            title="Parar"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            className="btn-accent h-9 w-9 shrink-0 p-0 disabled:bg-elevated disabled:text-faint"
            onClick={() => void submit()}
            disabled={!text.trim() && images.length === 0}
            title="Enviar"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
        </div>
      </div>
    </div>
  );
}

// Controles de voz: leitura em voz (TTS) e modo conversa hands-free.
function VoiceControls() {
  const ttsEnabled = useStore((s) => s.ttsEnabled);
  const setTts = useStore((s) => s.setTts);
  const conversationMode = useStore((s) => s.conversationMode);
  const setConversationMode = useStore((s) => s.setConversationMode);
  const support = useRef(voiceSupport()).current;

  if (!support.tts && !support.stt) {
    return (
      <span className="text-[11px] text-faint">
        Voz indisponível neste webview
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      {support.tts && (
        <button
          className={clsx(
            "btn h-7 border text-xs",
            ttsEnabled
              ? "border-accent/40 bg-accent/10 text-accent"
              : "border-line bg-elevated text-muted hover:text-ink",
          )}
          onClick={() => {
            if (ttsEnabled) cancelVoice();
            setTts(!ttsEnabled);
          }}
          title="Ler as respostas em voz"
        >
          {ttsEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          Voz
        </button>
      )}
      {support.stt && (
        <button
          className={clsx(
            "btn h-7 border text-xs",
            conversationMode
              ? "border-accent/40 bg-accent/10 text-accent"
              : "border-line bg-elevated text-muted hover:text-ink",
          )}
          onClick={() => setConversationMode(!conversationMode)}
          title="Modo conversa — envia automaticamente ao terminar de falar"
        >
          <Headphones className="h-3.5 w-3.5" />
          Conversa
        </button>
      )}
    </div>
  );
}

// Seletor do "modo time": escolhe quais especialistas devem entrar na tarefa.
function TeamSelector() {
  const agents = useStore((s) => s.agents);
  const team = useStore((s) => s.team);
  const setTeam = useStore((s) => s.setTeam);
  const refreshAgents = useStore((s) => s.refreshAgents);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  function toggle(name: string) {
    setTeam(
      team.includes(name) ? team.filter((n) => n !== name) : [...team, name],
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button
        className={clsx(
          "btn h-7 border text-xs",
          team.length
            ? "border-accent/40 bg-accent/10 text-accent"
            : "border-line bg-elevated text-muted hover:text-ink",
        )}
        onClick={() => {
          if (!open && agents.length === 0) void refreshAgents();
          setOpen((o) => !o);
        }}
        title="Modo time — escolher especialistas para a tarefa"
      >
        <Users className="h-3.5 w-3.5" />
        {team.length ? `Time (${team.length})` : "Modo time"}
      </button>
      {open && (
        <div className="absolute bottom-9 left-0 z-30 w-72 animate-fade-in rounded-lg border border-line bg-elevated p-1 shadow-xl shadow-black/40">
          {agents.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-faint">
              Nenhum especialista. Crie ou semeie os padrões na aba Especialistas.
            </p>
          ) : (
            <>
              <div className="px-2.5 py-1.5 text-[10px] uppercase tracking-wide text-faint">
                A orquestração delega aos escolhidos
              </div>
              {agents.map((a) => (
                <button
                  key={a.name}
                  className="flex w-full items-start gap-2.5 rounded-DEFAULT px-2.5 py-2 text-left transition-colors hover:bg-overlay"
                  onClick={() => toggle(a.name)}
                >
                  <span
                    className={clsx(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                      team.includes(a.name)
                        ? "border-accent bg-accent text-base"
                        : "border-line",
                    )}
                  >
                    {team.includes(a.name) && <Check className="h-3 w-3" />}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-mono text-xs text-ink">{a.name}</span>
                    <span className="truncate text-[11px] text-faint">
                      {a.description}
                    </span>
                  </span>
                </button>
              ))}
              {team.length > 0 && (
                <button
                  className="mt-1 w-full rounded-DEFAULT px-2.5 py-1.5 text-left text-xs text-muted hover:bg-overlay hover:text-ink"
                  onClick={() => setTeam([])}
                >
                  Limpar seleção
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Gerenciador de snippets de prompt: criar/editar/excluir os atalhos usados via
// "/atalho" no campo. Persistidos na setting `snippets`.
function SnippetMenu() {
  const snippetsRaw = useStore((s) => s.settings.snippets);
  const saveSetting = useStore((s) => s.saveSetting);
  const snippets = useMemo(() => parseSnippets(snippetsRaw), [snippetsRaw]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Snippet | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setEditing(null);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  function persist(list: Snippet[]) {
    void saveSetting("snippets", serializeSnippets(list));
  }
  function save(s: Snippet) {
    const trigger = s.trigger.trim().replace(/^\//, "").replace(/\s+/g, "-").toLowerCase();
    if (!trigger || !s.body.trim()) return;
    const clean: Snippet = { ...s, trigger, title: s.title.trim() || trigger };
    const exists = snippets.some((x) => x.id === s.id);
    persist(exists ? snippets.map((x) => (x.id === s.id ? clean : x)) : [...snippets, clean]);
    setEditing(null);
  }

  return (
    <div className="relative" ref={ref}>
      <button
        className={clsx(
          "btn h-7 border text-xs",
          open
            ? "border-accent/40 bg-accent/10 text-accent"
            : "border-line bg-elevated text-muted hover:text-ink",
        )}
        onClick={() => setOpen((o) => !o)}
        title="Snippets de prompt (use com /atalho)"
      >
        <Bookmark className="h-3.5 w-3.5" />
        Snippets
      </button>
      {open && (
        <div className="absolute bottom-9 left-0 z-30 w-80 animate-fade-in rounded-lg border border-line bg-elevated p-1 shadow-xl shadow-black/40">
          {editing ? (
            <SnippetForm draft={editing} onCancel={() => setEditing(null)} onSave={save} />
          ) : (
            <>
              <div className="flex items-center justify-between px-2.5 py-1.5">
                <span className="text-[10px] uppercase tracking-wide text-faint">
                  Insira no campo com /atalho
                </span>
                <button
                  className="text-faint hover:text-accent"
                  onClick={() => setEditing({ id: newSnippetId(snippets), trigger: "", title: "", body: "" })}
                  title="Novo snippet"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto">
                {snippets.length === 0 && (
                  <p className="px-3 py-4 text-center text-xs text-faint">Nenhum snippet ainda.</p>
                )}
                {snippets.map((s) => (
                  <div
                    key={s.id}
                    className="group flex items-start gap-2 rounded-DEFAULT px-2.5 py-2 hover:bg-overlay"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs text-accent">/{s.trigger}</span>
                        <span className="truncate text-xs text-ink">{s.title}</span>
                      </span>
                      <p className="truncate text-[11px] text-faint">{s.body}</p>
                    </div>
                    <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        className="text-faint hover:text-ink"
                        onClick={() => setEditing(s)}
                        title="Editar"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        className="text-faint hover:text-danger"
                        onClick={() => persist(snippets.filter((x) => x.id !== s.id))}
                        title="Excluir"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SnippetForm({
  draft,
  onSave,
  onCancel,
}: {
  draft: Snippet;
  onSave: (s: Snippet) => void;
  onCancel: () => void;
}) {
  const [trigger, setTrigger] = useState(draft.trigger);
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const inputCls =
    "w-full rounded-DEFAULT border border-line bg-surface px-2 py-1.5 text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none";
  return (
    <div className="space-y-2 p-2">
      <input
        value={trigger}
        onChange={(e) => setTrigger(e.target.value)}
        placeholder="atalho (ex.: revisar)"
        className={inputCls}
      />
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="título"
        className={inputCls}
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="texto do prompt"
        rows={4}
        className={clsx(inputCls, "resize-none")}
      />
      <div className="flex justify-end gap-2">
        <button className="btn-ghost h-7 text-xs" onClick={onCancel}>
          Cancelar
        </button>
        <button
          className="btn-accent h-7 text-xs"
          onClick={() => onSave({ ...draft, trigger, title, body })}
        >
          Salvar
        </button>
      </div>
    </div>
  );
}
