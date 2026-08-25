import { useEffect, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  DollarSign,
  Database,
  MessagesSquare,
  CalendarDays,
  FolderOpen,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import {
  friendlyType,
  formatReset,
  formatPercent,
  windowTone,
  activeLimits,
  isFableWindow,
} from "@/lib/ratelimit";
import { ipc } from "@/lib/ipc";
import { sevenDaysAgoIso, basename } from "@/lib/weekly";
import type { UsageSummary } from "@/lib/types";

// Taxa só para uma referência aproximada em reais (o custo real é em USD).
const BRL_RATE = 5.4;

type Period = "7d" | "30d" | "all";

function sinceFor(p: Period): string | null {
  if (p === "all") return null;
  const days = p === "7d" ? 7 : 30;
  return new Date(Date.now() - days * 86400000).toISOString();
}

function fmt(n: number): string {
  return new Intl.NumberFormat("pt-BR").format(Math.round(n));
}

// "2026-06-19" → "19/06" para os eixos. Deixa passar valores inesperados.
function formatDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? "");
  return m ? `${m[3]}/${m[2]}` : day;
}

// Números compactos no eixo Y: 1234 → "1,2 mil", 1_500_000 → "1,5 mi".
function compact(n: number): string {
  return new Intl.NumberFormat("pt-BR", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
}

export function UsageDashboard() {
  const usage = useStore((s) => s.usage);
  const refreshUsage = useStore((s) => s.refreshUsage);
  const [period, setPeriod] = useState<Period>("30d");

  useEffect(() => {
    void refreshUsage(sinceFor(period));
  }, [period, refreshUsage]);

  const u = usage;

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 flex items-center justify-between">
          <p className="text-sm text-muted">
            Dados lidos do <span className="text-ink">stream-json real</span> do
            Claude Code — não são estimativas.
          </p>
          <div className="flex gap-1 rounded-DEFAULT border border-line bg-elevated p-0.5">
            {(["7d", "30d", "all"] as Period[]).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={clsx(
                  "rounded px-3 py-1 text-xs transition-colors",
                  period === p ? "bg-overlay text-ink" : "text-muted hover:text-ink",
                )}
              >
                {p === "7d" ? "7 dias" : p === "30d" ? "30 dias" : "Tudo"}
              </button>
            ))}
          </div>
        </div>

        {/* Resumo da semana (últimos 7 dias, independente do filtro acima) */}
        <WeeklySummaryCard />

        {/* Cartões de resumo */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard
            icon={<ArrowDownToLine className="h-4 w-4" />}
            label="Tokens de entrada"
            value={fmt(u?.total_input_tokens ?? 0)}
          />
          <StatCard
            icon={<ArrowUpFromLine className="h-4 w-4" />}
            label="Tokens de saída"
            value={fmt(u?.total_output_tokens ?? 0)}
          />
          <StatCard
            icon={<Database className="h-4 w-4" />}
            label="Cache (leitura)"
            value={fmt(u?.total_cache_read ?? 0)}
          />
          <StatCard
            icon={<DollarSign className="h-4 w-4" />}
            label="Custo total"
            value={`US$ ${(u?.total_cost_usd ?? 0).toFixed(2)}`}
            sub={`≈ R$ ${((u?.total_cost_usd ?? 0) * BRL_RATE).toFixed(2)}`}
            accent
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard
            icon={<MessagesSquare className="h-4 w-4" />}
            label="Mensagens"
            value={fmt(u?.total_messages ?? 0)}
          />
          <StatCard
            icon={<MessagesSquare className="h-4 w-4" />}
            label="Conversas"
            value={fmt(u?.total_conversations ?? 0)}
          />
          <StatCard
            icon={<Database className="h-4 w-4" />}
            label="Cache (criação)"
            value={fmt(u?.total_cache_creation ?? 0)}
          />
        </div>

        {/* Limites de uso da conta Claude (status oficial do CLI) */}
        <RateLimitPanel />

        {/* Gráfico de tokens por dia */}
        <Panel title="Tokens por dia">
          {u && u.by_day.length > 0 ? (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={u.by_day} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2DD4BF" stopOpacity={0.4} />
                    <stop offset="100%" stopColor="#2DD4BF" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8A8A8A" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#8A8A8A" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gCache" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366F1" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#6366F1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1a1a1a" vertical={false} />
                <XAxis dataKey="day" tickFormatter={formatDay} tick={axisTick} stroke="#222" />
                <YAxis tick={axisTick} stroke="#222" width={48} tickFormatter={compact} />
                <Tooltip content={<DarkTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11, color: "#8A8A8A" }} iconType="plainline" />
                <Area
                  type="monotone"
                  dataKey="input_tokens"
                  name="Entrada"
                  stroke="#2DD4BF"
                  fill="url(#gIn)"
                  strokeWidth={2}
                  dot={{ r: 2, fill: "#2DD4BF" }}
                />
                <Area
                  type="monotone"
                  dataKey="output_tokens"
                  name="Saída"
                  stroke="#8A8A8A"
                  fill="url(#gOut)"
                  strokeWidth={2}
                  dot={{ r: 2, fill: "#8A8A8A" }}
                />
                <Area
                  type="monotone"
                  dataKey="cache_tokens"
                  name="Cache"
                  stroke="#6366F1"
                  fill="url(#gCache)"
                  strokeWidth={2}
                  dot={{ r: 2, fill: "#6366F1" }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <Empty />
          )}
        </Panel>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Panel title="Custo por dia (US$)">
            {u && u.by_day.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={u.by_day} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke="#1a1a1a" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={formatDay} tick={axisTick} stroke="#222" />
                  <YAxis tick={axisTick} stroke="#222" width={48} />
                  <Tooltip content={<DarkTooltip money />} />
                  <Bar dataKey="cost_usd" name="Custo" fill="#2DD4BF" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Empty />
            )}
          </Panel>

          <Panel title="Ferramentas mais usadas">
            {u && u.top_tools.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={u.top_tools}
                  layout="vertical"
                  margin={{ top: 8, right: 8, left: 8, bottom: 0 }}
                >
                  <CartesianGrid stroke="#1a1a1a" horizontal={false} />
                  <XAxis type="number" tick={axisTick} stroke="#222" />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={axisTick}
                    stroke="#222"
                    width={84}
                  />
                  <Tooltip content={<DarkTooltip />} />
                  <Bar dataKey="count" name="Usos" fill="#14B8A6" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Empty />
            )}
          </Panel>
        </div>

        {/* Por modelo */}
        <Panel title="Uso por modelo">
          {u && u.by_model.length > 0 ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-faint">
                  <th className="pb-2 font-medium">Modelo</th>
                  <th className="pb-2 text-right font-medium">Entrada</th>
                  <th className="pb-2 text-right font-medium">Saída</th>
                  <th className="pb-2 text-right font-medium">Custo (US$)</th>
                </tr>
              </thead>
              <tbody>
                {u.by_model.map((m) => (
                  <tr key={m.model || "default"} className="border-t border-line">
                    <td className="py-2 font-mono text-xs text-ink">
                      {m.model || "padrão"}
                    </td>
                    <td className="py-2 text-right text-muted">{fmt(m.input_tokens)}</td>
                    <td className="py-2 text-right text-muted">{fmt(m.output_tokens)}</td>
                    <td className="py-2 text-right text-accent">
                      {m.cost_usd.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty />
          )}
        </Panel>

        {/* Custo por pasta de trabalho (cwd da conversa) */}
        <Panel title="Custo por pasta">
          {u && u.by_cwd.length > 0 ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-faint">
                  <th className="pb-2 font-medium">Pasta</th>
                  <th className="pb-2 text-right font-medium">Conversas</th>
                  <th className="pb-2 text-right font-medium">Tokens</th>
                  <th className="pb-2 text-right font-medium">Custo (US$)</th>
                </tr>
              </thead>
              <tbody>
                {u.by_cwd.map((p) => (
                  <tr key={p.cwd} className="border-t border-line">
                    <td className="py-2" title={p.cwd}>
                      <span className="flex items-center gap-1.5">
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-faint" />
                        <span className="truncate font-mono text-xs text-ink">
                          {basename(p.cwd)}
                        </span>
                      </span>
                    </td>
                    <td className="py-2 text-right text-muted">{fmt(p.conversations)}</td>
                    <td className="py-2 text-right text-muted">
                      {fmt(p.input_tokens + p.output_tokens)}
                    </td>
                    <td className="py-2 text-right text-accent">{p.cost_usd.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty />
          )}
        </Panel>
      </div>
    </div>
  );
}

// Cartão fixo no topo com o resumo dos últimos 7 dias (busca própria, sem
// depender do filtro de período do dashboard).
function WeeklySummaryCard() {
  const [week, setWeek] = useState<UsageSummary | null>(null);

  useEffect(() => {
    let alive = true;
    ipc
      .usageSummary(sevenDaysAgoIso())
      .then((s) => alive && setWeek(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const topProj = week?.by_cwd?.[0];
  const topTool = week?.top_tools?.[0]?.name;

  return (
    <div className="surface mb-3 rounded-lg p-4">
      <div className="mb-3 flex items-center gap-2">
        <CalendarDays className="h-4 w-4 text-accent" />
        <h3 className="text-sm font-medium text-ink">Resumo da semana</h3>
        <span className="text-xs text-faint">últimos 7 dias</span>
      </div>
      {week && week.total_messages > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="Custo" value={`US$ ${week.total_cost_usd.toFixed(2)}`} accent />
          <MiniStat label="Mensagens" value={fmt(week.total_messages)} />
          <MiniStat
            label="Pasta mais ativa"
            value={topProj ? basename(topProj.cwd) : "—"}
          />
          <MiniStat label="Ferramenta top" value={topTool ?? "—"} />
        </div>
      ) : (
        <p className="text-sm text-faint">
          Sem atividade nos últimos 7 dias. Converse com o Claude para gerar o resumo.
        </p>
      )}
    </div>
  );
}

function MiniStat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-DEFAULT border border-line bg-elevated p-2.5">
      <p className="text-[11px] text-faint">{label}</p>
      <p className={clsx("mt-0.5 truncate text-sm font-semibold", accent ? "text-accent" : "text-ink")}>
        {value}
      </p>
    </div>
  );
}

const axisTick = { fill: "#5A5A5A", fontSize: 11 };

function DarkTooltip({ active, payload, label, money }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-DEFAULT border border-line bg-overlay px-3 py-2 text-xs shadow-lg">
      {label && <p className="mb-1 font-mono text-faint">{formatDay(String(label))}</p>}
      {payload.map((p: any) => (
        <p key={p.name} className="text-ink">
          <span style={{ color: p.color }}>●</span> {p.name}:{" "}
          {money ? `US$ ${Number(p.value).toFixed(2)}` : fmt(p.value)}
        </p>
      ))}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="surface rounded-lg p-3.5">
      <div className="mb-2 flex items-center gap-1.5 text-faint">
        <span className={accent ? "text-accent" : ""}>{icon}</span>
        <span className="text-xs">{label}</span>
      </div>
      <p className={clsx("text-xl font-semibold", accent ? "text-accent" : "text-ink")}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs text-faint">{sub}</p>}
    </div>
  );
}

function RateLimitPanel() {
  const limits = useStore((s) => s.rateLimits);
  const refreshOfficial = useStore((s) => s.refreshOfficialUsage);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const list = activeLimits(limits);

  async function refresh() {
    setRefreshing(true);
    setErr(null);
    try {
      await refreshOfficial();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Panel title="Limites de uso da conta Claude">
      <div className="-mt-1 mb-3 flex items-center justify-between gap-2">
        <p className="text-xs text-faint">
          Número oficial da Anthropic (% das janelas de 5h e semanal), igual ao
          Claude Desktop — via token de assinatura.
        </p>
        <button
          className="btn-subtle h-7 shrink-0 text-xs"
          onClick={() => void refresh()}
          disabled={refreshing}
        >
          {refreshing ? "Atualizando…" : "Atualizar"}
        </button>
      </div>
      {err && (
        <p className="mb-2 rounded-DEFAULT border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
          {err}
        </p>
      )}
      {list.length === 0 ? (
        <p className="py-3 text-sm text-faint">
          Sem dados ainda. Clique em “Atualizar” para buscar o uso oficial da sua
          conta (janela de 5h e semanal).
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {list.map((l) => {
            const sv = windowTone(l);
            const color =
              sv === "blocked"
                ? "text-danger"
                : sv === "warning"
                  ? "text-warn"
                  : sv === "off"
                    ? "text-faint"
                    : "text-success";
            const label =
              sv === "blocked"
                ? "Limite atingido"
                : sv === "warning"
                  ? "Chegando perto"
                  : sv === "off"
                    ? "Sem créditos extras"
                    : "Disponível";
            const pct = formatPercent(l.utilization);
            const barColor =
              sv === "blocked"
                ? "bg-danger"
                : sv === "warning"
                  ? "bg-warn"
                  : "bg-accent";
            const frac = Math.max(0, Math.min(1, l.utilization ?? 0));
            return (
              <div
                key={l.limit_type}
                className="rounded-DEFAULT border border-line bg-elevated p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm text-ink">
                    {friendlyType(l.limit_type)}
                  </span>
                  <span className={clsx("text-xs font-medium", color)}>
                    {pct ? `${pct} · ${label}` : label}
                  </span>
                </div>
                {l.utilization != null && (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-overlay">
                    <div
                      className={clsx("h-full rounded-full", barColor)}
                      style={{ width: `${Math.round(frac * 100)}%` }}
                    />
                  </div>
                )}
                <p className="mt-1.5 text-xs text-faint">
                  {formatReset(l.resets_at) || "—"}
                  {l.is_using_overage ? " · usando excedente" : ""}
                </p>
                {isFableWindow(l.limit_type) && (
                  <p className="mt-1 text-xs text-faint">
                    Janela dos modelos do tier Fable (créditos extras). “Sem
                    créditos” não afeta o uso dos outros modelos.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="surface mt-3 rounded-lg p-4">
      <h3 className="mb-3 text-sm font-medium text-ink">{title}</h3>
      {children}
    </div>
  );
}

function Empty() {
  return (
    <div className="flex h-40 items-center justify-center text-sm text-faint">
      Sem dados no período. Converse com o Claude para gerar telemetria.
    </div>
  );
}
