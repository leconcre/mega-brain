import { useEffect, useRef, useState } from "react";
import { ChevronDown, Cpu, Check } from "lucide-react";
import { useStore } from "@/store/useStore";
import { clsx } from "@/lib/clsx";
import { MODELS } from "@/lib/models";

export function ModelDropdown() {
  const model = useStore((s) => s.model);
  const setModel = useStore((s) => s.setModel);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const current = MODELS.find((m) => m.id === model) ?? MODELS[1];

  return (
    <div className="relative" ref={ref}>
      <button
        className="btn-subtle h-8"
        onClick={() => setOpen((o) => !o)}
        title="Escolher modelo"
      >
        <Cpu className="h-3.5 w-3.5 text-accent" />
        <span className="text-sm">{current.label}</span>
        <ChevronDown className="h-3.5 w-3.5 text-faint" />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1.5 w-56 animate-fade-in rounded-lg border border-line bg-elevated p-1 shadow-xl shadow-black/40">
          {MODELS.map((m) => (
            <button
              key={m.id || "default"}
              className={clsx(
                "flex w-full items-center justify-between rounded-DEFAULT px-2.5 py-2 text-left transition-colors duration-fast hover:bg-overlay",
                m.id === model && "bg-overlay",
              )}
              onClick={() => {
                setModel(m.id);
                setOpen(false);
              }}
            >
              <span className="flex flex-col">
                <span className="text-sm text-ink">{m.label}</span>
                <span className="text-xs text-faint">{m.hint}</span>
              </span>
              {m.id === model && <Check className="h-4 w-4 text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
