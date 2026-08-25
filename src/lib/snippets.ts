// Snippets de prompt reutilizáveis. Ficam salvos na setting `snippets` (JSON).
// No Composer, digitar "/" no início mostra um autocomplete; escolher um insere
// o corpo. Tudo frontend/local — sem backend.

export interface Snippet {
  id: string;
  trigger: string; // sem a barra, ex.: "revisar"
  title: string;
  body: string;
}

// Sugestões iniciais (aparecem até o usuário criar/editar os seus).
export const DEFAULT_SNIPPETS: Snippet[] = [
  {
    id: "revisar",
    trigger: "revisar",
    title: "Revisar código",
    body: "Revise o código atual em busca de bugs, falhas de segurança e melhorias de legibilidade. Liste os achados por prioridade.",
  },
  {
    id: "testes",
    trigger: "testes",
    title: "Escrever testes",
    body: "Escreva testes automatizados cobrindo os casos principais e de borda do módulo atual.",
  },
  {
    id: "commit",
    trigger: "commit",
    title: "Mensagem de commit",
    body: "Gere uma mensagem de commit clara e no padrão convencional para as mudanças atuais.",
  },
  {
    id: "explica",
    trigger: "explica",
    title: "Explicar de forma simples",
    body: "Explique de forma simples e didática como este código funciona, com uma analogia.",
  },
];

export function parseSnippets(raw?: string | null): Snippet[] {
  if (!raw) return DEFAULT_SNIPPETS;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as Snippet[]) : DEFAULT_SNIPPETS;
  } catch {
    return DEFAULT_SNIPPETS;
  }
}

export function serializeSnippets(list: Snippet[]): string {
  return JSON.stringify(list);
}

// Gera um id curto sem depender de Math.random/Date em escopos sensíveis.
export function newSnippetId(existing: Snippet[]): string {
  let n = existing.length + 1;
  const ids = new Set(existing.map((s) => s.id));
  while (ids.has(`snip-${n}`)) n++;
  return `snip-${n}`;
}
