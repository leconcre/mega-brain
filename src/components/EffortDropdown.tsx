import { useEffect, useRef, useState } from "react";
import { ChevronDown, Gauge, Check } from "lucide-react";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import { EFFORTS } from "@/lib/models";

// Seletor do nível de esforço/raciocínio do modelo (flag --effort).
export function EffortDropdown() {
  const effort = useStore((s) => s.effort);
  const setEffort = useStore((s) => s.setEffort);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const current = EFFORTS.find((e) => e.id === effort) ?? EFFORTS[0];

  return (
    <div className="relative" ref={ref}>
      <button
        className="btn-subtle h-8"
        onClick={() => setOpen((o) => !o)}
        title="Escolher o esforço (raciocínio) do modelo"
      >
        <Gauge className="h-3.5 w-3.5 text-accent" />
        {/* O prefixo "Esforço:" só em telas largas — em janelas menores o
            rótulo curto evita a barra estourar. */}
        <span className="whitespace-nowrap text-sm">
          <span className="hidden xl:inline">Esforço: </span>
          {current.label}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-faint" />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1.5 w-64 animate-fade-in rounded-lg border border-line bg-elevated p-1 shadow-xl shadow-black/40">
          {EFFORTS.map((e) => (
            <button
              key={e.id || "default"}
              className={clsx(
                "flex w-full items-center justify-between rounded-DEFAULT px-2.5 py-2 text-left transition-colors duration-fast hover:bg-overlay",
                e.id === effort && "bg-overlay",
              )}
              onClick={() => {
                setEffort(e.id);
                setOpen(false);
              }}
            >
              <span className="flex flex-col">
                <span className="text-sm text-ink">{e.label}</span>
                <span className="text-xs text-faint">{e.hint}</span>
              </span>
              {e.id === effort && <Check className="h-4 w-4 text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
