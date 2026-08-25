import { MascotPixel } from "./MascotPixel";
import { useMascotTone } from "@/lib/useMascot";

// Estado vazio caracterizado: o mascote + um título, descrição e um CTA opcional.
// Usado nas views que podem começar sem dados (Prospecção, Playbooks, Studio…).
export function EmptyHint({
  title,
  desc,
  actionLabel,
  onAction,
}: {
  title: string;
  desc: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const tone = useMascotTone();
  return (
    <div className="flex w-full flex-col items-center justify-center px-6 py-12 text-center">
      <div className="relative mb-4">
        <div className="absolute inset-0 -z-10 animate-glow-pulse rounded-full bg-accent/15 blur-2xl" />
        <div className="animate-float">
          <MascotPixel state="idle" tone={tone} interactive className="h-16 w-auto" />
        </div>
      </div>
      <h3 className="animate-fade-in text-base font-semibold tracking-tight text-ink">
        {title}
      </h3>
      <p className="mt-1.5 max-w-sm animate-fade-in text-sm leading-relaxed text-muted">
        {desc}
      </p>
      {actionLabel && onAction && (
        <button className="btn-accent mt-4" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
