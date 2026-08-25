import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";

interface Props {
  children: ReactNode;
  // Rótulo da área protegida (ex.: "a esfera de memória").
  label?: string;
}

interface State {
  error: Error | null;
}

// Limite de erro: impede que uma exceção de render (ex.: WebGL/3D) derrube a
// árvore inteira e deixe a tela preta. Mostra a mensagem do erro de forma
// legível e oferece um botão para tentar de novo.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Fica visível no console do webview para diagnóstico.
    console.error("ErrorBoundary capturou:", error, info);
  }

  reset = () => this.setState({ error: null });

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 bg-black px-6 text-center">
          <AlertCircle className="h-7 w-7 text-danger" />
          <div>
            <p className="text-sm font-medium text-ink">
              Não foi possível carregar {this.props.label ?? "este conteúdo"}.
            </p>
            <p className="mt-1 max-w-md break-words font-mono text-xs text-faint">
              {this.state.error.message}
            </p>
          </div>
          <button className="btn-subtle h-8" onClick={this.reset}>
            Tentar de novo
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
