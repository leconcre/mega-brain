import { clsx } from "@/lib/clsx";

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-DEFAULT border border-line bg-elevated px-3 py-2.5">
      <span className="flex min-w-0 flex-col">
        <span className="text-sm text-ink">{label}</span>
        {hint && <span className="text-xs text-faint">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-fast",
          checked ? "bg-accent" : "bg-overlay",
        )}
      >
        {/* `left-0.5` ancora a bolinha na esquerda do trilho — sem isso, a
            posição estática (centralizada pelo <button>) somada ao translate
            jogava a bolinha para FORA do trilho no estado ligado. */}
        <span
          className={clsx(
            "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-base transition-transform duration-fast",
            checked ? "translate-x-4" : "translate-x-0",
          )}
        />
      </button>
    </label>
  );
}
