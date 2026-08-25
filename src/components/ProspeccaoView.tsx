import { useEffect, useMemo, useState } from "react";
import {
  Target,
  Search,
  Loader2,
  Globe,
  GlobeLock,
  Star,
  Phone,
  Copy,
  Check,
  Trash2,
  Download,
  Sparkles,
  KeyRound,
  AlertCircle,
  Inbox,
  MailCheck,
  RotateCcw,
  MessageCircle,
} from "lucide-react";
import { openPath } from "@/lib/open";
import { useStore } from "@/store/useStore";
import { ipc } from "@/lib/ipc";
import { clsx } from "@/lib/clsx";
import type { Lead, PlacesKeyStatus } from "@/lib/types";
import { EmptyHint } from "./EmptyHint";

const STATUSES = ["novo", "contatado", "respondido", "descartado"] as const;

function hasSite(l: Lead): boolean {
  return !!(l.website && l.website.trim());
}

function hasWhatsapp(l: Lead): boolean {
  return !!(l.whatsapp && l.whatsapp.trim());
}

export function ProspeccaoView() {
  const leads = useStore((s) => s.leads);
  const refreshLeads = useStore((s) => s.refreshLeads);
  const loadExampleLeads = useStore((s) => s.loadExampleLeads);
  const setLeadStatus = useStore((s) => s.setLeadStatus);
  const setLeadRequested = useStore((s) => s.setLeadRequested);
  const removeLead = useStore((s) => s.removeLead);
  const clearAllLeads = useStore((s) => s.clearAllLeads);
  const sendInNewChat = useStore((s) => s.sendInNewChat);

  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");
  const [onlyNoSite, setOnlyNoSite] = useState(true);
  const [onlyWhatsapp, setOnlyWhatsapp] = useState(false);
  const [excludeChains, setExcludeChains] = useState(true);
  const [useAi, setUseAi] = useState(true);
  const [autoEnrich, setAutoEnrich] = useState(false);
  const [provider, setProvider] = useState<"osm" | "google" | "claude">("osm");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // "full" = enriquecimento completo, "wa" = só WhatsApp. null = ocioso.
  const [enriching, setEnriching] = useState<null | "full" | "wa">(null);
  const [enrichMsg, setEnrichMsg] = useState<string | null>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // A aba vive no store: sair da Prospecção e voltar não pode "esconder" os
  // leads já trabalhados atrás da aba padrão.
  const tab = useStore((s) => s.prospectTab);
  const setTab = useStore((s) => s.setProspectTab);
  const [keyStatus, setKeyStatus] = useState<PlacesKeyStatus | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    void refreshLeads();
    void ipc.placesKeyStatus().then(setKeyStatus).catch(() => {});
  }, [refreshLeads]);

  const visible = useMemo(
    () =>
      leads.filter(
        (l) => (!onlyNoSite || !hasSite(l)) && (!onlyWhatsapp || hasWhatsapp(l)),
      ),
    [leads, onlyNoSite, onlyWhatsapp],
  );
  const noSiteCount = useMemo(() => leads.filter((l) => !hasSite(l)).length, [leads]);
  const whatsappCount = useMemo(() => leads.filter((l) => hasWhatsapp(l)).length, [leads]);

  // Abas: o que ainda não pedi mensagem ao Claude vs. o que já pedi.
  // Os filtros de caça ("só sem site", "só com WhatsApp") valem SÓ para a aba
  // "A abordar" — a aba "Já pedi mensagem" é a lista de trabalho e mostra tudo
  // que foi pedido (era aqui que leads contactados "sumiam" ao voltar à tela).
  const pending = useMemo(() => visible.filter((l) => !l.requested_at), [visible]);
  const done = useMemo(() => leads.filter((l) => !!l.requested_at), [leads]);
  const pendingTotal = useMemo(
    () => leads.filter((l) => !l.requested_at).length,
    [leads],
  );
  // Lista da aba ativa — é sobre ela que agem a seleção e o "selecionar tudo".
  const rows = tab === "pending" ? pending : done;

  async function doSearch() {
    setSearchError(null);
    if (!query.trim() || !location.trim()) {
      setSearchError("Preencha o nicho e a cidade para buscar.");
      return;
    }
    setSearching(true);
    try {
      const found = await ipc.searchPlaces({
        query: query.trim(),
        location: location.trim(),
        onlyNoSite,
        provider,
        excludeChains,
        useAi,
      });
      await refreshLeads();
      // Auto-buscar WhatsApp dos resultados sem contato (opt-in). Só faz sentido
      // para fontes que não trazem o número (OSM/Google); a fonte Claude já traz.
      // Neste modo a entrega é SÓ com zap: quem ficar sem WhatsApp é descartado.
      if (autoEnrich && provider !== "claude") {
        const foundIds = found.map((l) => l.id);
        const semContato = found
          .filter((l) => !hasWhatsapp(l) && !(l.phone && l.phone.trim()))
          .slice(0, 12) // teto para não estourar a cota numa busca grande
          .map((l) => l.id);
        setEnriching("wa");
        try {
          if (semContato.length) {
            setEnrichMsg(`Buscando WhatsApp de ${semContato.length} empresas…`);
            await ipc.enrichLeads(semContato, true);
            await refreshLeads();
          }
          // Remove dos resultados quem continua sem WhatsApp (inclui os que só
          // tinham telefone fixo e não foram enriquecidos).
          const removed = await dropLeadsWithoutWhatsapp(foundIds);
          const comZap = found.length - removed;
          setEnrichMsg(
            comZap > 0
              ? `${comZap} empresa${comZap === 1 ? "" : "s"} com WhatsApp` +
                  (removed > 0 ? ` · ${removed} sem zap descartada${removed === 1 ? "" : "s"}.` : ".")
              : "Nenhuma empresa com WhatsApp encontrada nesta busca.",
          );
        } catch {
          setEnrichMsg(null);
        } finally {
          setEnriching(null);
        }
      }
    } catch (e) {
      setSearchError(String(e instanceof Error ? e.message : e));
    } finally {
      setSearching(false);
    }
  }

  // No modo WhatsApp a entrega é SÓ quem tem zap: descarta (apaga) os leads do
  // conjunto informado que ficaram sem WhatsApp. Lê o estado fresco da store
  // (após o refresh) para saber quem foi enriquecido. Devolve quantos removeu.
  // NUNCA descarta lead já trabalhado (status mudado ou mensagem já pedida) —
  // uma nova busca não pode apagar quem você já está contactando.
  async function dropLeadsWithoutWhatsapp(ids: string[]): Promise<number> {
    const idSet = new Set(ids);
    const semZap = useStore
      .getState()
      .leads.filter(
        (l) =>
          idSet.has(l.id) &&
          !hasWhatsapp(l) &&
          l.status === "novo" &&
          !l.requested_at,
      );
    await Promise.all(semZap.map((l) => removeLead(l.id)));
    return semZap.length;
  }

  // Pede ao Claude (web) para preencher os contatos que faltam nos leads
  // selecionados, e atualiza a tabela. `mode` "wa" busca só o WhatsApp (rápido e
  // barato) e remove da lista quem continuar sem zap; "full" também tenta
  // site/Instagram e mantém todos. Roda em segundo plano.
  async function enrichSelected(mode: "full" | "wa") {
    if (!chosen.length || enriching) return;
    setEnrichMsg(null);
    setEnriching(mode);
    try {
      const ids = chosen.map((l) => l.id);
      const n = await ipc.enrichLeads(ids, mode === "wa");
      await refreshLeads();
      if (mode === "wa") {
        const removed = await dropLeadsWithoutWhatsapp(ids);
        setEnrichMsg(
          n > 0
            ? `WhatsApp encontrado em ${n} ${n === 1 ? "empresa" : "empresas"}` +
                (removed > 0 ? ` · ${removed} sem zap removida${removed === 1 ? "" : "s"}.` : ".")
            : removed > 0
              ? `Nenhum WhatsApp encontrado · ${removed} empresa${removed === 1 ? "" : "s"} sem zap removida${removed === 1 ? "" : "s"}.`
              : "Nenhum WhatsApp novo encontrado para a seleção.",
        );
      } else {
        setEnrichMsg(
          n > 0
            ? `Contatos atualizados em ${n} ${n === 1 ? "empresa" : "empresas"}.`
            : "Nenhum contato novo encontrado para a seleção.",
        );
      }
    } catch (e) {
      setEnrichMsg(String(e instanceof Error ? e.message : e));
    } finally {
      setEnriching(null);
    }
  }

  async function saveKey() {
    if (!keyInput.trim()) return;
    await ipc.setPlacesKey(keyInput.trim()).catch(() => {});
    setKeyInput("");
    setShowKey(false);
    await ipc.placesKeyStatus().then(setKeyStatus).catch(() => {});
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // "Selecionar tudo" marca/desmarca todos os leads da aba atual (sem mexer na
  // outra aba) — assim dá pra pegar uma leva nova e mandar tudo de uma vez.
  function toggleAll() {
    const ids = rows.map((l) => l.id);
    const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  }

  const chosen = useMemo(
    () => rows.filter((l) => selected.has(l.id)),
    [rows, selected],
  );

  // Monta um prompt profissional com os dados de cada empresa e manda o Claude
  // escrever uma abordagem consultiva para cada uma. Abre SEMPRE um chat novo
  // (não cai no último) e marca os leads escolhidos como "já pedi mensagem".
  async function generateMessages() {
    if (!chosen.length) return;
    const lines = chosen
      .map((l, i) => {
        const parts = [`${i + 1}. ${l.name}`];
        if (l.category) parts.push(`(${l.category})`);
        parts.push(hasSite(l) ? `— TEM site: ${l.website}` : "— SEM site");
        if (l.rating != null)
          parts.push(`, ${l.rating}★ (${l.user_ratings ?? 0} avaliações)`);
        if (l.whatsapp) parts.push(`, WhatsApp ${l.whatsapp}`);
        if (l.phone) parts.push(`, tel ${l.phone}`);
        if (l.address) parts.push(`, ${l.address}`);
        return parts.join(" ");
      })
      .join("\n");

    const prompt = `Atue como meu consultor de prospecção B2B. Presto serviço profissional de criação de sites para pequenos e médios negócios e vou abordar as empresas abaixo. Os dados vêm do OpenStreetMap e podem estar incompletos ou desatualizados.

ETAPA 1 — Verificação (faça antes de escrever; não invente dados, se não confirmar escreva "não confirmado"):
1. Confirme na web (Google, Instagram, redes) se a empresa REALMENTE não tem site. A lista marca "sem site", mas o OSM costuma não registrar o endereço — se existir um site, NÃO use o gancho de "não tem site"; em vez disso aponte uma melhoria concreta (site lento, sem versão para celular, sem Google Meu Negócio, design datado).
2. Priorize o WhatsApp como canal de contato. Quando houver um link wa.me na lista, use-o (o número já é celular/WhatsApp). Quando só houver telefone fixo, confirme na web se a empresa tem um WhatsApp comercial e prefira-o; só caia para ligação/Instagram se realmente não houver WhatsApp — e sinalize isso.
3. Levante um detalhe real e específico do negócio que sirva de gancho (especialidade, reputação, tempo de mercado, bairro).

ETAPA 2 — Escreva uma mensagem de primeiro contato para WhatsApp, uma por empresa:
- Tom profissional, consultivo e cordial — de empresa para empresa. Nada de "vendedor desesperado", genérico ou apelativo.
- 3 a 5 linhas, português impecável, sem erros e sem gírias. No máximo um emoji, e só se fizer sentido.
- Abra com algo específico e verdadeiro sobre o negócio (o gancho da Etapa 1), nunca com "Olá, tudo bem?".
- Ligue esse ponto a um benefício claro de ter ou melhorar o site: ser encontrado no Google, passar mais credibilidade, receber pedidos/orçamentos online.
- Feche com uma pergunta leve e de baixo compromisso (ex.: oferecer para mostrar um exemplo rápido), sem pressão.
- Assine como **Lucas** (meu nome). Nunca use placeholders como "[Seu nome]", "Seu nome" ou similares — escreva "Lucas" diretamente.
- Respeite a LGPD: tom respeitoso, sem spam, deixando fácil não dar continuidade.
- Pule grandes redes/franquias — não são bom público para um site sob medida.

FORMATO da resposta, para cada empresa:
**Nome da empresa**
- O que confirmei: (tem site? canal de contato? gancho escolhido)
- Mensagem: (texto pronto para copiar e colar)

Empresas:
${lines}`;

    const ids = chosen.map((l) => l.id);
    const titulo = `Prospecção — mensagens (${ids.length} ${ids.length === 1 ? "empresa" : "empresas"})`;
    // Marca como solicitado já (otimista) e move para o lado "já pedi".
    await Promise.all(ids.map((id) => setLeadRequested(id, true)));
    setSelected(new Set());
    await sendInNewChat(prompt, titulo);
  }

  function exportCsv() {
    // Exporta a aba atual (o que está visível na tela).
    const csvRows = [
      ["Nome", "Categoria", "Telefone", "WhatsApp", "Site", "Nota", "Avaliações", "Status", "Endereço"],
      ...rows.map((l) => [
        l.name,
        l.category ?? "",
        l.phone ?? "",
        l.whatsapp ?? "",
        l.website ?? "",
        l.rating != null ? String(l.rating) : "",
        l.user_ratings != null ? String(l.user_ratings) : "",
        l.status,
        l.address ?? "",
      ]),
    ];
    const csv = csvRows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `leads-${tab === "done" ? "ja-pedidos" : "a-abordar"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex h-full flex-col">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between border-b border-line px-6 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10">
            <Target className="h-4.5 w-4.5 text-accent" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">Prospecção</h2>
            <p className="text-xs text-muted">
              {leads.length} {leads.length === 1 ? "empresa" : "empresas"}
              {noSiteCount > 0 && (
                <span className="text-success"> · {noSiteCount} sem site 🎯</span>
              )}
              {whatsappCount > 0 && (
                <span className="text-success"> · {whatsappCount} com WhatsApp 📱</span>
              )}
              {pendingTotal > 0 && (
                <span className="text-accent"> · {pendingTotal} a abordar</span>
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-5xl space-y-5">
          {/* Chave da Places API */}
          <div className="surface rounded-lg p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-ink">
                <KeyRound className="h-4 w-4 text-accent" />
                Chave da Google Places API
                {keyStatus?.present ? (
                  <span className="chip text-[10px] text-success">
                    configurada ····{keyStatus.last4}
                  </span>
                ) : (
                  <span className="chip text-[10px] text-faint">não configurada</span>
                )}
              </div>
              <button className="btn-ghost h-7 text-xs" onClick={() => setShowKey((v) => !v)}>
                {keyStatus?.present ? "Trocar" : "Adicionar"}
              </button>
            </div>
            {showKey && (
              <div className="mt-3 flex items-center gap-2">
                <input
                  type="password"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="Cole a chave (fica guardada no cofre do sistema)"
                  className="w-full rounded-DEFAULT border border-line bg-elevated px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
                />
                <button className="btn-subtle h-8" onClick={() => void saveKey()}>
                  Salvar
                </button>
              </div>
            )}
            {!keyStatus?.present && (
              <p className="mt-2 text-[11px] text-faint">
                Sem a chave, a busca fica indisponível — mas você já pode testar todo o fluxo
                com <span className="text-muted">Carregar exemplos</span>.
              </p>
            )}
          </div>

          {/* Formulário de busca */}
          <div className="surface rounded-lg p-3.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void doSearch()}
                placeholder="Nicho (ex.: atendimento médico, varejo, advocacia, academias…)"
                className="rounded-DEFAULT border border-line bg-elevated px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
              />
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void doSearch()}
                placeholder="Cidade / região (ex.: Goiânia)"
                className="rounded-DEFAULT border border-line bg-elevated px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-line-strong focus:outline-none"
              />
              <button
                className="btn-accent h-[38px] px-4"
                onClick={() => void doSearch()}
                disabled={searching}
              >
                {searching ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                Buscar
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                {/* Fonte de dados */}
                <div className="flex rounded-DEFAULT border border-line bg-elevated p-0.5">
                  <button
                    onClick={() => setProvider("osm")}
                    className={clsx(
                      "rounded-[5px] px-2 py-1 text-xs transition-colors",
                      provider === "osm" ? "bg-accent/15 text-accent" : "text-muted hover:text-ink",
                    )}
                    title="OpenStreetMap — gratuito, sem chave"
                  >
                    Grátis (OSM)
                  </button>
                  <button
                    onClick={() => setProvider("google")}
                    className={clsx(
                      "rounded-[5px] px-2 py-1 text-xs transition-colors",
                      provider === "google" ? "bg-accent/15 text-accent" : "text-muted hover:text-ink",
                    )}
                    title="Google Places — exige chave e faturamento"
                  >
                    Google
                  </button>
                  <button
                    onClick={() => setProvider("claude")}
                    className={clsx(
                      "rounded-[5px] px-2 py-1 text-xs transition-colors",
                      provider === "claude" ? "bg-accent/15 text-accent" : "text-muted hover:text-ink",
                    )}
                    title="Claude pesquisa na web e já traz telefone/WhatsApp/site — mais lento"
                  >
                    Claude (web)
                  </button>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={onlyNoSite}
                    onChange={(e) => setOnlyNoSite(e.target.checked)}
                    className="accent-accent"
                  />
                  Só sem site
                </label>
                <label
                  className="flex cursor-pointer items-center gap-2 text-xs text-muted"
                  title="Mostra só empresas com WhatsApp (celular). Some empresas só têm telefone fixo."
                >
                  <input
                    type="checkbox"
                    checked={onlyWhatsapp}
                    onChange={(e) => setOnlyWhatsapp(e.target.checked)}
                    className="accent-accent"
                  />
                  Só com WhatsApp 📱
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={excludeChains}
                    onChange={(e) => setExcludeChains(e.target.checked)}
                    className="accent-accent"
                  />
                  Ocultar redes (foco em PMEs)
                </label>
                <label
                  className="flex cursor-pointer items-center gap-2 text-xs text-muted"
                  title="Quando o nicho não é reconhecido, o Claude interpreta o que você quis dizer (ex.: “lugares que cuidam de idosos”)."
                >
                  <input
                    type="checkbox"
                    checked={useAi}
                    onChange={(e) => setUseAi(e.target.checked)}
                    className="accent-accent"
                  />
                  Interpretar nicho com IA
                </label>
                <label
                  className="flex cursor-pointer items-center gap-2 text-xs text-muted"
                  title="Após buscar, o Claude procura na web o WhatsApp das empresas sem contato (até 12, para controlar a cota) e DESCARTA as que continuarem sem zap — a lista fica só com quem tem WhatsApp. A fonte Claude (web) já traz o número, então não se aplica a ela."
                >
                  <input
                    type="checkbox"
                    checked={autoEnrich}
                    onChange={(e) => setAutoEnrich(e.target.checked)}
                    className="accent-accent"
                  />
                  Buscar WhatsApp automaticamente 📱
                </label>
              </div>
              <button className="btn-ghost h-7 text-xs" onClick={() => void loadExampleLeads()}>
                <Sparkles className="h-3.5 w-3.5" />
                Carregar exemplos
              </button>
            </div>
            {/* Sugestões: aceita termos amplos, não só nichos exatos. */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-faint">Sugestões:</span>
              {[
                "Atendimento médico",
                "Advocacia",
                "Varejo",
                "Alimentação",
                "Beleza e estética",
                "Educação",
                "Automotivo",
                "Pequenas empresas",
              ].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setQuery(s)}
                  className="chip text-[11px] text-muted transition-colors hover:text-accent"
                >
                  {s}
                </button>
              ))}
            </div>
            {provider === "osm" && (
              <p className="mt-2 text-[11px] text-faint">
                OpenStreetMap é grátis e sem chave. Você pode buscar por categorias amplas
                (“atendimento médico”, “varejo”, “alimentação”) ou nichos específicos. Telefone/site
                costumam faltar — marque os leads e use{" "}
                <span className="text-muted">Gerar mensagens</span> para o Claude buscar o contato e
                escrever a abordagem.
              </p>
            )}
            {provider === "claude" && (
              <p className="mt-2 text-[11px] text-faint">
                O Claude pesquisa na web e já traz telefone, WhatsApp e site juntos — ótimo onde o
                OSM não tem dados. Usa o modelo <span className="text-muted">Haiku</span> (rápido e
                econômico), mas ainda consome um pouco da sua cota. Precisa do <code>claude</code>{" "}
                instalado e logado.
              </p>
            )}
            {searchError && (
              <div className="mt-3 flex items-start gap-2 rounded-DEFAULT border border-warn/30 bg-warn/10 p-2.5 text-xs text-warn">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{searchError}</span>
              </div>
            )}
          </div>

          {/* Abas: a abordar (novos) vs. já pedi mensagem ao Claude */}
          {leads.length > 0 && (
            <div className="flex w-fit items-center gap-0.5 rounded-DEFAULT border border-line bg-elevated p-0.5">
              <TabButton
                active={tab === "pending"}
                onClick={() => setTab("pending")}
                icon={<Inbox className="h-3.5 w-3.5" />}
                label="A abordar"
                count={pending.length}
              />
              <TabButton
                active={tab === "done"}
                onClick={() => setTab("done")}
                icon={<MailCheck className="h-3.5 w-3.5" />}
                label="Já pedi mensagem"
                count={done.length}
              />
            </div>
          )}

          {/* Barra de ações (age sobre a aba atual) */}
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="btn-accent h-8"
                onClick={() => void generateMessages()}
                disabled={!chosen.length}
                title="Abre um chat novo e o Claude escreve uma mensagem profissional para cada empresa selecionada"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Gerar mensagens ({chosen.length})
              </button>
              <button
                className="btn-subtle h-8"
                onClick={() => void enrichSelected("wa")}
                disabled={!chosen.length || !!enriching}
                title="O Claude faz uma varredura rápida e barata só pelo WhatsApp das empresas selecionadas e remove da lista as que continuarem sem zap"
              >
                {enriching === "wa" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MessageCircle className="h-3.5 w-3.5" />
                )}
                Encontrar WhatsApp ({chosen.length})
              </button>
              <button
                className="btn-subtle h-8"
                onClick={() => void enrichSelected("full")}
                disabled={!chosen.length || !!enriching}
                title="O Claude pesquisa na web e preenche telefone, WhatsApp, site e Instagram que faltam nas empresas selecionadas"
              >
                {enriching === "full" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Enriquecer tudo ({chosen.length})
              </button>
              <button
                className="btn-subtle h-8"
                onClick={toggleAll}
                title="Selecionar ou limpar todas as empresas desta aba"
              >
                <Check className="h-3.5 w-3.5" />
                {chosen.length === rows.length ? "Limpar seleção" : "Selecionar tudo"}
              </button>
              <button className="btn-subtle h-8" onClick={exportCsv}>
                <Download className="h-3.5 w-3.5" />
                Exportar CSV
              </button>
              <div className="flex-1" />
              <button
                className="btn-ghost h-8 text-danger"
                onClick={() => void clearAllLeads()}
                title="Apagar todos os leads"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpar tudo
              </button>
            </div>
          )}

          {enrichMsg && (
            <p className="text-xs text-muted">{enrichMsg}</p>
          )}

          {/* Tabela de leads (apenas a aba atual) */}
          {rows.length === 0 ? (
            leads.length === 0 ? (
              <EmptyHint
                title="Comece a prospectar"
                desc="Busque um nicho lá em cima ou carregue exemplos para ver como tudo funciona."
                actionLabel="Carregar exemplos"
                onAction={() => void loadExampleLeads()}
              />
            ) : (
              <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line text-center text-sm text-faint">
                <Target className="h-7 w-7 opacity-40" />
                <p>
                  {tab === "done"
                    ? "Você ainda não pediu mensagem para nenhuma empresa. Selecione na aba “A abordar” e clique em Gerar mensagens."
                    : done.length > 0
                      ? "Tudo abordado por aqui 🎉 As empresas já pedidas estão na aba “Já pedi mensagem”."
                      : "Nenhuma empresa sem site. Desmarque o filtro para ver todas."}
                </p>
              </div>
            )
          ) : (
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="bg-elevated text-left text-[11px] uppercase tracking-wide text-faint">
                  <tr>
                    <th className="w-8 px-3 py-2">
                      <input
                        type="checkbox"
                        checked={chosen.length === rows.length && rows.length > 0}
                        onChange={toggleAll}
                        className="accent-accent"
                      />
                    </th>
                    <th className="px-3 py-2">Empresa</th>
                    <th className="px-3 py-2">Reputação</th>
                    <th className="px-3 py-2">Site</th>
                    <th className="px-3 py-2">Contato</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="w-8 px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((l) => (
                    <LeadRow
                      key={l.id}
                      lead={l}
                      requested={tab === "done"}
                      checked={selected.has(l.id)}
                      onToggle={() => toggle(l.id)}
                      onStatus={(s) => void setLeadStatus(l.id, s)}
                      onDelete={() => void removeLead(l.id)}
                      onToggleRequested={() =>
                        void setLeadRequested(l.id, tab !== "done")
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Botão de aba (a abordar vs. já pedi mensagem), com contador.
function TabButton({
  active,
  onClick,
  icon,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  count: number;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "flex items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-xs transition-colors",
        active ? "bg-accent/15 text-accent" : "text-muted hover:text-ink",
      )}
    >
      {icon}
      {label}
      <span
        className={clsx(
          "rounded-full px-1.5 text-[10px]",
          active ? "bg-accent/20 text-accent" : "bg-overlay text-faint",
        )}
      >
        {count}
      </span>
    </button>
  );
}

function LeadRow({
  lead,
  requested,
  checked,
  onToggle,
  onStatus,
  onDelete,
  onToggleRequested,
}: {
  lead: Lead;
  requested: boolean;
  checked: boolean;
  onToggle: () => void;
  onStatus: (s: string) => void;
  onDelete: () => void;
  onToggleRequested: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const semSite = !hasSite(lead);

  function copyPhone() {
    if (!lead.phone) return;
    void navigator.clipboard.writeText(lead.phone);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <tr
      className={clsx(
        "border-t border-line/60 transition-colors hover:bg-elevated/40",
        semSite && "bg-success/[0.06]",
        requested && "opacity-55",
      )}
    >
      <td className="px-3 py-2.5 align-top">
        <input type="checkbox" checked={checked} onChange={onToggle} className="accent-accent" />
      </td>
      <td className="px-3 py-2.5 align-top">
        <div className="font-medium text-ink">{lead.name}</div>
        {lead.category && <div className="text-xs text-faint">{lead.category}</div>}
      </td>
      <td className="px-3 py-2.5 align-top">
        {lead.rating != null ? (
          <div className="flex items-center gap-1 text-xs text-muted">
            <Star className="h-3 w-3 fill-warn text-warn" />
            {lead.rating}
            <span className="text-faint">({lead.user_ratings ?? 0})</span>
          </div>
        ) : (
          <span className="text-xs text-faint">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 align-top">
        {semSite ? (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success"
            title="Sem site registrado no OpenStreetMap — o Claude confirma na web ao gerar a mensagem"
          >
            <GlobeLock className="h-3 w-3" />
            sem site*
          </span>
        ) : (
          <button
            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-accent"
            onClick={() => lead.website && void openPath(lead.website)}
            title={lead.website ?? ""}
          >
            <Globe className="h-3 w-3" />
            tem site
          </button>
        )}
      </td>
      <td className="px-3 py-2.5 align-top">
        <div className="flex flex-col items-start gap-1">
          {lead.whatsapp && (
            <button
              className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success hover:bg-success/25"
              onClick={() => lead.whatsapp && void openPath(lead.whatsapp)}
              title="Abrir conversa no WhatsApp"
            >
              <MessageCircle className="h-3 w-3" />
              WhatsApp
            </button>
          )}
          {lead.phone ? (
            <button
              className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink"
              onClick={copyPhone}
              title="Copiar telefone"
            >
              {copied ? (
                <Check className="h-3 w-3 text-success" />
              ) : (
                <Phone className="h-3 w-3" />
              )}
              {lead.phone}
              {!copied && <Copy className="h-2.5 w-2.5 opacity-50" />}
            </button>
          ) : (
            !lead.whatsapp && <span className="text-xs text-faint">—</span>
          )}
        </div>
      </td>
      <td className="px-3 py-2.5 align-top">
        <select
          value={lead.status}
          onChange={(e) => onStatus(e.target.value)}
          className="rounded-DEFAULT border border-line bg-elevated px-1.5 py-1 text-xs text-muted focus:border-line-strong focus:outline-none"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </td>
      <td className="px-3 py-2.5 align-top">
        <div className="flex items-center gap-1.5">
          <button
            className={clsx(
              "transition-colors",
              requested ? "text-accent hover:text-ink" : "text-faint hover:text-accent",
            )}
            onClick={onToggleRequested}
            title={
              requested
                ? "Mover de volta para “ainda não pedi”"
                : "Marcar como “já pedi mensagem ao Claude”"
            }
          >
            {requested ? (
              <RotateCcw className="h-3.5 w-3.5" />
            ) : (
              <MailCheck className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            className="text-faint hover:text-danger"
            onClick={onDelete}
            title="Remover lead"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}
