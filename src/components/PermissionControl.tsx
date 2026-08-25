import { useEffect, useRef, useState } from "react";
import { ChevronDown, Shield, ShieldCheck, ShieldAlert, Check, AlertTriangle } from "lucide-react";
import { useStore } from "@/store/useStore";
import type { PermissionLevel } from "@/lib/types";
import { clsx } from "@/lib/clsx";

const LEVELS: {
  id: PermissionLevel;
  label: string;
  hint: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "ask",
    label: "Perguntar sempre",
    hint: "Lê livremente; pede aprovação para escrever ou rodar comandos",
    icon: <Shield className="h-3.5 w-3.5" />,
  },
  {
    id: "auto_read",
    label: "Auto-aprovar edições",
    hint: "Lê e edita arquivos sozinho; pede aprovação para rodar comandos",
    icon: <ShieldCheck className="h-3.5 w-3.5 text-accent" />,
  },
  {
    id: "autonomous",
    label: "Autônomo total",
    hint: "Não pergunta nada — cria, edita e roda comandos sozinho",
    icon: <ShieldAlert className="h-3.5 w-3.5 text-warn" />,
  },
];

export function PermissionControl() {
  const permission = useStore((s) => s.permission);
  const setPermission = useStore((s) => s.setPermission);
  const settings = useStore((s) => s.settings);
  const saveSetting = useStore((s) => s.saveSetting);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const current = LEVELS.find((l) => l.id === permission) ?? LEVELS[0];

  function choose(level: PermissionLevel) {
    setOpen(false);
    if (level === "autonomous" && settings.autonomous_ack !== "true") {
      setConfirming(true);
      return;
    }
    setPermission(level);
  }

  function confirmAutonomous() {
    void saveSetting("autonomous_ack", "true");
    setPermission("autonomous");
    setConfirming(false);
  }

  return (
    <div className="relative" ref={ref}>
      <button
        className={clsx(
          "btn h-8 border",
          permission === "autonomous"
            ? "border-warn/50 bg-warn/10 text-warn"
            : "border-line bg-elevated text-ink hover:border-line-strong",
        )}
        onClick={() => setOpen((o) => !o)}
        title="Modo de permissão (Modo Autônomo)"
      >
        {current.icon}
        {/* Em janelas estreitas fica só o escudo (a cor já diz o modo). */}
        <span className="hidden whitespace-nowrap text-sm lg:inline">
          {current.label}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-faint" />
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-1.5 w-72 animate-fade-in rounded-lg border border-line bg-elevated p-1 shadow-xl shadow-black/40">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              className={clsx(
                "flex w-full items-start gap-2.5 rounded-DEFAULT px-2.5 py-2 text-left transition-colors duration-fast hover:bg-overlay",
                l.id === permission && "bg-overlay",
              )}
              onClick={() => choose(l.id)}
            >
              <span className="mt-0.5">{l.icon}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm text-ink">{l.label}</span>
                <span className="text-xs text-faint">{l.hint}</span>
              </span>
              {l.id === permission && <Check className="mt-0.5 h-4 w-4 text-accent" />}
            </button>
          ))}
        </div>
      )}

      {confirming && (
        <ConfirmAutonomous
          onCancel={() => setConfirming(false)}
          onConfirm={confirmAutonomous}
        />
      )}
    </div>
  );
}

function ConfirmAutonomous({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-[440px] animate-fade-in rounded-xl border border-warn/30 bg-surface p-6 shadow-2xl">
        <div className="mb-3 flex items-center gap-2.5 text-warn">
          <AlertTriangle className="h-5 w-5" />
          <h2 className="text-base font-semibold">Ligar o Modo Autônomo total?</h2>
        </div>
        <p className="text-sm leading-relaxed text-muted">
          Neste modo o Claude poderá{" "}
          <span className="text-ink">criar, editar e apagar arquivos</span> e{" "}
          <span className="text-ink">rodar comandos no seu sistema sem pedir
          confirmação</span>{" "}
          a cada passo. Ele age dentro do diretório de trabalho atual. Use com
          cuidado — não há rede de proteção.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={onCancel}>
            Cancelar
          </button>
          <button
            className="btn border border-warn/50 bg-warn/15 text-warn hover:bg-warn/25"
            onClick={onConfirm}
          >
            Entendo, ligar mesmo assim
          </button>
        </div>
      </div>
    </div>
  );
}
