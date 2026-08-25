export interface ModelOption {
  id: string;
  label: string;
  hint: string;
}

// Aliases aceitos pelo Claude Code em --model. "" usa o padrão da conta.
export const MODELS: ModelOption[] = [
  { id: "fable", label: "Fable", hint: "Claude 5 — o mais inteligente" },
  { id: "opus", label: "Opus", hint: "Muito capaz" },
  { id: "sonnet", label: "Sonnet", hint: "Equilibrado" },
  { id: "haiku", label: "Haiku", hint: "Rápido e barato" },
  { id: "", label: "Padrão da conta", hint: "Definido no Claude Code" },
];

export interface EffortOption {
  id: string;
  label: string;
  hint: string;
}

// Nível de esforço/raciocínio do modelo (flag --effort do Claude Code).
// "" = deixa o Claude Code decidir (padrão).
export const EFFORTS: EffortOption[] = [
  { id: "", label: "Padrão", hint: "O Claude Code decide" },
  { id: "low", label: "Baixo", hint: "Respostas rápidas, menos raciocínio" },
  { id: "medium", label: "Médio", hint: "Equilíbrio entre rapidez e profundidade" },
  { id: "high", label: "Alto", hint: "Raciocina mais antes de responder" },
  { id: "xhigh", label: "Muito alto", hint: "Raciocínio extenso para tarefas difíceis" },
  { id: "max", label: "Máximo", hint: "Esforço máximo — mais lento e mais caro" },
];
