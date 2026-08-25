import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./CodeBlock";

function MarkdownImpl({
  content,
  streaming = false,
}: {
  content: string;
  // Repassado ao CodeBlock: enquanto true, não roda o Shiki (mostra texto puro).
  streaming?: boolean;
}) {
  return (
    <div className="prose-mb selectable">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const isBlock = className?.includes("language-");
            const text = String(children).replace(/\n$/, "");
            if (isBlock) {
              return (
                <CodeBlock
                  code={text}
                  lang={match?.[1] ?? "text"}
                  streaming={streaming}
                />
              );
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

// Memoizado: mensagens já finalizadas não re-parseiam o markdown a cada token
// de uma resposta nova que esteja chegando.
export const Markdown = memo(MarkdownImpl);
