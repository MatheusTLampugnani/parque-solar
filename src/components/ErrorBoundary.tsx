import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Última linha de defesa contra tela branca: qualquer erro de renderização
 * vira uma mensagem amigável em pt-BR com botão de recarregar, em vez de
 * derrubar o jogo inteiro sem explicação. O save fica no aparelho/nuvem e
 * não é tocado aqui.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Erro inesperado na interface do Parque Solar:', error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.error) return this.props.children;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#CBE7F5] p-4">
        <div
          role="alert"
          className="park-panel rounded-2xl w-full max-w-md p-6 flex flex-col items-center text-center gap-3"
        >
          <div className="text-4xl" aria-hidden="true">
            🎡
          </div>
          <h1 className="font-display font-bold text-xl text-[#2B2A27]">
            Ops! Algo deu errado no parque
          </h1>
          <p className="text-sm text-[#5C574D] leading-relaxed">
            O jogo encontrou um erro inesperado e precisou parar para não corromper nada. Seu
            progresso salvo continua guardado neste aparelho
            {typeof window !== 'undefined' ? ' (e na nuvem, se você entrou com o Google)' : ''}.
            Recarregue a página para continuar de onde parou.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              autoFocus
              className="park-btn h-11 px-5 rounded-xl bg-[#E54D3C] hover:bg-[#D13F2F] text-[#FFFDF7] font-display font-semibold text-sm shadow-[0_3px_0_#A62D20] cursor-pointer"
            >
              Recarregar a página
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              className="park-btn h-11 px-4 rounded-xl bg-[#F5EFE2] hover:bg-[#EAE1CE] text-[#2B2A27] border border-[#D7CEBC] font-semibold text-sm cursor-pointer"
            >
              Tentar de novo sem recarregar
            </button>
          </div>
          <p className="text-[11px] text-[#8A8375]">
            Se o erro repetir, tente outro navegador ou desative extensões que bloqueiam scripts.
          </p>
        </div>
      </div>
    );
  }
}
