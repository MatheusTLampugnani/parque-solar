import React, { useEffect, useRef, useState } from 'react';
import { Cloud, CloudOff, Gamepad2, Home, LogOut, Play, RotateCcw, Save, Volume2, VolumeX } from 'lucide-react';
import { GamepadLabels } from '../game/gamepad';
import { GameMode } from '../game/types';
import { CloudUserInfo } from './TitleScreen';

interface PauseModalProps {
  activeSlot: number;
  gameMode: GameMode;
  muted: boolean;
  gamepadConnected?: boolean;
  gamepadLabels?: GamepadLabels;
  cloudEnabled?: boolean;
  cloudUser?: CloudUserInfo | null;
  cloudSyncing?: boolean;
  onSignInGoogle?: () => void;
  onSignOutCloud?: () => void;
  onResume: () => void;
  onSave: () => void;
  onToggleMute: () => void;
  onNewPark: (mode: GameMode) => void;
  onBackToTitle: () => void;
}

const PauseModalComponent: React.FC<PauseModalProps> = ({
  activeSlot,
  gameMode,
  muted,
  gamepadConnected = false,
  gamepadLabels,
  cloudEnabled = false,
  cloudUser = null,
  cloudSyncing = false,
  onSignInGoogle,
  onSignOutCloud,
  onResume,
  onSave,
  onToggleMute,
  onNewPark,
  onBackToTitle,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const resumeButtonRef = useRef<HTMLButtonElement | null>(null);

  // Modal de verdade: foco inicial no "Continuar", Tab preso dentro do
  // diálogo e foco devolvido a quem abriu ao fechar.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    resumeButtonRef.current?.focus();
    return () => {
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, []);

  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#1F2937]/45 p-3 sm:p-4 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-dialog-title"
        onKeyDown={handleDialogKeyDown}
        data-gamepad-scope="pause"
        className="park-panel rounded-2xl landscape-short:rounded-xl w-full max-w-md landscape-short:max-w-lg max-h-[92dvh] overflow-y-auto touch-scroll-y p-5 sm:p-6 landscape-short:p-3.5 flex flex-col gap-4 sm:gap-5 landscape-short:gap-2.5"
      >
        <div>
          <h2 id="pause-dialog-title" className="font-display font-bold text-2xl landscape-short:text-lg text-[#2B2A27]">Jogo Pausado</h2>
          <p className="text-sm landscape-short:text-xs text-[#6E695E] mt-1 landscape-short:mt-0.5">
            Espaço {activeSlot} · {gameMode === 'sandbox' ? 'Modo Livre' : 'Modo Carreira'} — salvo automaticamente a cada 30s.
          </p>
        </div>

        {cloudEnabled && (
          <div
            className={`rounded-xl px-3 py-2.5 border flex items-center justify-between gap-2 ${
              cloudUser
                ? 'bg-[#F0FDF4] border-[#86EFAC]'
                : 'bg-[#FAF6EC] border-[#D7CEBC]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {cloudUser ? (
                <Cloud className="w-4 h-4 text-[#15803D] shrink-0" />
              ) : (
                <CloudOff className="w-4 h-4 text-[#8A8375] shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#2B2A27] truncate">
                  {cloudUser
                    ? cloudUser.email || cloudUser.name || 'Conta Google conectada'
                    : 'Não conectado ao Google'}
                </div>
                <div className="text-[11px] text-[#6E695E] truncate">
                  {cloudUser
                    ? cloudSyncing
                      ? 'Sincronizando na nuvem...'
                      : 'Save sincronizado na nuvem'
                    : 'Progresso salvo apenas neste aparelho'}
                </div>
              </div>
            </div>
            {cloudUser ? (
              onSignOutCloud && (
                <button
                  type="button"
                  onClick={onSignOutCloud}
                  className="park-btn h-8 px-2.5 rounded-lg hover:bg-[#DCFCE7] text-[#15803D] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sair</span>
                </button>
              )
            ) : (
              onSignInGoogle && (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="park-btn h-8 px-2.5 rounded-lg bg-[#FFFDF7] hover:bg-[#EFE9DA] border border-[#D7CEBC] text-[#2B2A27] text-xs font-bold shrink-0 cursor-pointer"
                >
                  Entrar
                </button>
              )
            )}
          </div>
        )}

        <div className="flex flex-col gap-2.5 landscape-short:grid landscape-short:grid-cols-2 landscape-short:gap-2">
          <button
            ref={resumeButtonRef}
            type="button"
            onClick={onResume}
            className="park-btn h-12 sm:h-11 landscape-short:h-9 landscape-short:col-span-2 rounded-xl landscape-short:rounded-lg bg-[#E54D3C] hover:bg-[#D13F2F] text-[#FFFDF7] font-display font-semibold text-base landscape-short:text-sm inline-flex items-center justify-center gap-2 shadow-[0_3px_0_#A62D20] cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Continuar
          </button>

          <button
            type="button"
            onClick={() => {
              onSave();
              onResume();
            }}
            className="park-btn h-11 landscape-short:h-9 rounded-xl landscape-short:rounded-lg bg-[#22A06B] hover:bg-[#1B8759] text-[#FFFDF7] font-semibold text-sm landscape-short:text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
            Salvar Progresso Agora
          </button>

          <button
            type="button"
            aria-pressed={!muted}
            aria-label={muted ? 'Som desativado. Ativar som' : 'Som ativado. Desativar som'}
            onClick={onToggleMute}
            className="park-btn h-11 landscape-short:h-9 rounded-xl landscape-short:rounded-lg bg-[#F5EFE2] hover:bg-[#EAE1CE] text-[#2B2A27] border border-[#D7CEBC] font-semibold text-sm landscape-short:text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5 text-[#8A8375]" /> : <Volume2 className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5 text-[#2563EB]" />}
            <span className="truncate">{muted ? 'Som desativado' : 'Som ativado'}</span>
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="park-btn h-11 landscape-short:h-9 rounded-xl landscape-short:rounded-lg bg-[#F5EFE2] hover:bg-[#EAE1CE] text-[#2B2A27] border border-[#D7CEBC] font-semibold text-sm landscape-short:text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              Reiniciar este Espaço
            </button>
          ) : (
            <div className="landscape-short:col-span-2 rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-3 landscape-short:p-2.5 flex flex-col gap-2">
              <p className="text-xs font-semibold text-[#991B1B]">
                Tem certeza? O parque do Espaço {activeSlot} será substituído por um novo terreno.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onNewPark('career');
                  }}
                  className="park-btn h-10 sm:h-9 landscape-short:h-8 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold cursor-pointer"
                >
                  Novo Carreira
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onNewPark('sandbox');
                  }}
                  className="park-btn h-10 sm:h-9 landscape-short:h-8 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                >
                  Novo Modo Livre
                </button>
              </div>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="park-btn h-9 sm:h-8 rounded-lg bg-[#FFFDF7] text-[#2B2A27] border border-[#D7CEBC] text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onBackToTitle}
            className="park-btn h-11 sm:h-10 landscape-short:h-9 rounded-xl landscape-short:rounded-lg hover:bg-[#F5EFE2] text-[#5C574D] font-semibold text-sm landscape-short:text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Home className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
            Voltar à Tela Inicial
          </button>
        </div>

        {/* Gamepad Controls Reference (shown when controller is connected) */}
        {gamepadConnected && gamepadLabels && (
          <div className="pt-3 landscape-short:pt-2 border-t border-[#E6DFCE] space-y-1.5 text-xs landscape-short:text-[11px] text-[#5C574D]">
            <div className="font-bold text-[#2B2A27] inline-flex items-center gap-1.5">
              <Gamepad2 className="w-3.5 h-3.5 text-[#E54D3C]" />
              <span>Controles no Gamepad</span>
            </div>
            <div className="grid grid-cols-2 gap-y-1 gap-x-3">
              <div>
                <span className="font-mono-num font-bold text-[#2B2A27]">Esq. / Dir.</span> Câmera / Zoom
              </div>
              <div>
                <span className="font-mono-num font-bold text-[#2B2A27]">{gamepadLabels.confirm} / {gamepadLabels.cancel}</span> Ação / Voltar
              </div>
              <div>
                <span className="font-mono-num font-bold text-[#2B2A27]">{gamepadLabels.rotate} / {gamepadLabels.category}</span> Girar / Categoria
              </div>
              <div>
                <span className="font-mono-num font-bold text-[#2B2A27]">{gamepadLabels.lb} / {gamepadLabels.rb}</span> Terreno / Preço
              </div>
              <div>
                <span className="font-mono-num font-bold text-[#2B2A27]">D-Pad</span> Itens e velocidade
              </div>
              <div>
                <span className="font-mono-num font-bold text-[#2B2A27]">{gamepadLabels.lt} / {gamepadLabels.rt}</span> Painéis do parque
              </div>
            </div>
          </div>
        )}

        {/* Mobile Touch Controls Reference */}
        <div className="sm:hidden touch-device:block desktop-device:hidden pt-3 landscape-short:pt-2 border-t border-[#E6DFCE] space-y-1 text-xs landscape-short:text-[11px] text-[#5C574D]">
          <div>
            <span className="font-bold text-[#2B2A27]">Arrastar com 1 ou 2 dedos:</span> Mover a câmera
          </div>
          <div>
            <span className="font-bold text-[#2B2A27]">Pinça com 2 dedos:</span> Aproximar ou afastar
          </div>
          <div>
            <span className="font-bold text-[#2B2A27]">Toque rápido:</span> Inspecionar, construir ou expandir terreno
          </div>
        </div>

        {/* Desktop Controls Reference */}
        <div className="hidden sm:grid touch-device:hidden desktop-device:grid pt-3 landscape-short:pt-2 border-t border-[#E6DFCE] grid-cols-2 gap-y-1.5 gap-x-3 text-xs landscape-short:text-[11px] text-[#5C574D]">
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">WASD / Setas</span> Mover câmera
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">, / .</span> Girar terreno
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">R</span> Girar construção
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">C / Scroll</span> Centralizar / Zoom
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">Q / 1–9 / M / X</span> Ferramentas
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">B / Tab</span> Categoria / Navegar painéis
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">F / O</span> Finanças / Missões
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">P / E / V</span> Níveis / Equipe / Notas
          </div>
          <div>
            <span className="font-mono-num font-bold text-[#2B2A27]">Espaço</span> Pausar / retomar o tempo
          </div>
        </div>
      </div>
    </div>
  );
};

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const PauseModal = React.memo(PauseModalComponent);
