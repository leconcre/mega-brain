import { useEffect, useState, memo } from "react";
import { Copy, Check } from "lucide-react";

function CodeBlockImpl({
  code,
  lang,
  streaming = false,
}: {
  code: string;
  lang: string;
  // Durante o streaming o código cresce a cada token; destacar a cada keystroke
  // é o que travava a tela. Aqui mostramos texto puro e só destacamos quando o
  // bloco para de mudar (fim do turno / mensagem persistida).
  streaming?: boolean;
}) {
  const [html, setHtml] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (streaming) {
      setHtml(""); // mantém o texto puro enquanto chega
      return;
    }
    let active = true;
    // Import dinâmico: todo o peso do Shiki (motor + gramáticas) fica fora do
    // bundle inicial e só carrega quando aparece o primeiro bloco de código.
    import("@/lib/highlighter")
      .then(({ highlight }) => highlight(code, lang || "text"))
      .then((out) => {
        if (active) setHtml(out);
      })
      .catch(() => {
        if (active) setHtml("");
      });
    return () => {
      active = false;
    };
  }, [code, lang, streaming]);

  function copy() {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="group relative my-3">
      <div className="flex items-center justify-between rounded-t-lg border border-b-0 border-line bg-[#0c0c0c] px-3 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wide text-faint">
          {lang || "texto"}
        </span>
        <button
          className="flex items-center gap-1 text-[11px] text-faint transition-colors hover:text-ink"
          onClick={copy}
        >
          {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
      {html ? (
        <div
          className="shiki-host selectable overflow-x-auto rounded-b-lg border border-line text-[13px] [&_pre]:!m-0 [&_pre]:!rounded-none [&_pre]:!bg-[#0c0c0c] [&_pre]:p-3"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre className="selectable overflow-x-auto rounded-b-lg border border-line bg-[#0c0c0c] p-3 font-mono text-[13px] text-ink">
          {code}
        </pre>
      )}
    </div>
  );
}

// Memoizado: blocos de código de mensagens antigas não re-renderizam a cada
// token durante o streaming.
export const CodeBlock = memo(CodeBlockImpl);
