import { ShieldQuestion, Check, X } from "lucide-react";
import { useStore } from "@/store/useStore";

export function PermissionRequestBanner() {
  const pending = useStore((s) => s.pendingPermission);
  const respond = useStore((s) => s.respondPermission);
  if (!pending) return null;

  const input = pending.input as any;
  const detail =
    input?.file_path ?? input?.command ?? input?.path ?? "";

  return (
    <div className="mx-auto mb-3 max-w-3xl animate-fade-in rounded-lg border border-accent/40 bg-accent-glow p-3">
      <div className="flex items-start gap-3">
        <ShieldQuestion className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink">
            O Claude quer usar a ferramenta{" "}
            <span className="font-mono font-semibold text-accent">
              {pending.toolName}
            </span>
          </p>
          {detail && (
            <p className="mt-0.5 truncate font-mono text-xs text-muted">{detail}</p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            className="btn border border-line text-muted hover:text-danger"
            onClick={() => void respond(false)}
          >
            <X className="h-3.5 w-3.5" />
            Negar
          </button>
          <button className="btn-accent" onClick={() => void respond(true)}>
            <Check className="h-3.5 w-3.5" />
            Permitir
          </button>
        </div>
      </div>
    </div>
  );
}
