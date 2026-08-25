import { ShieldQuestion, Check, X, FileEdit, Terminal, Wrench } from "lucide-react";
import { useStore } from "@/store/useStore";

function iconFor(name: string) {
  if (name === "Bash" || name === "PowerShell") return <Terminal className="h-3.5 w-3.5" />;
  if (name === "Write" || name === "Edit" || name === "MultiEdit")
    return <FileEdit className="h-3.5 w-3.5" />;
  return <Wrench className="h-3.5 w-3.5" />;
}

function detail(input: any): string {
  if (!input || typeof input !== "object") return "";
  return input.file_path ?? input.command ?? input.path ?? input.pattern ?? "";
}

export function ApprovalBanner() {
  const pending = useStore((s) => s.pendingApproval);
  const approve = useStore((s) => s.approveApproval);
  const deny = useStore((s) => s.denyApproval);
  const streaming = useStore((s) => s.streaming);
  if (!pending || streaming) return null;

  return (
    <div className="mx-auto mb-3 max-w-3xl animate-fade-in rounded-lg border border-warn/40 bg-warn/10 p-3">
      <div className="mb-2 flex items-center gap-2 text-warn">
        <ShieldQuestion className="h-4 w-4" />
        <span className="text-sm font-medium">
          O Claude precisa da sua permissão para continuar
        </span>
      </div>
      <div className="mb-3 space-y-1">
        {pending.tools.map((t, i) => (
          <div key={i} className="flex items-center gap-2 text-xs text-ink">
            <span className="text-warn">{iconFor(t.tool_name)}</span>
            <span className="font-mono font-medium">{t.tool_name}</span>
            <span className="min-w-0 truncate font-mono text-muted">{detail(t.input)}</span>
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn border border-line text-muted hover:text-danger" onClick={() => deny()}>
          <X className="h-3.5 w-3.5" />
          Negar
        </button>
        <button
          className="btn border border-warn/50 bg-warn/15 text-warn hover:bg-warn/25"
          onClick={() => void approve()}
        >
          <Check className="h-3.5 w-3.5" />
          Aprovar e continuar
        </button>
      </div>
    </div>
  );
}
