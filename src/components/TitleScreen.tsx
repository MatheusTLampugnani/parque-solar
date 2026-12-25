import React, { useState } from 'react';
import { Cloud, Compass, Gamepad2, LogOut, Play, Sparkles, Trash2 } from 'lucide-react';
import { GamepadLabels } from '../game/gamepad';
import { GameMode, SaveSlotSummary } from '../game/types';

export interface CloudUserInfo {
  id: string;
  email?: string;
  name?: string;
}

interface TitleScreenProps {
  slots: SaveSlotSummary[];
  selectedSlot?: number;
  onSelectSlot?: (slot: number) => void;
  gamepadConnected?: boolean;
  gamepadLabels?: GamepadLabels;
  cloudEnabled: boolean;
  cloudUser: CloudUserInfo | null;
  cloudSyncing: boolean;
  cloudError: string | null;
  onSignInGoogle: () => void;
  onSignOutCloud: () => void;
  onContinueSlot: (slot: number) => void;
  onNewSlot: (slot: number, mode: GameMode) => void;
  onDeleteSlot: (slot: number) => void;
}

const TitleScreenComponent: React.FC<TitleScreenProps> = ({
  slots,
  selectedSlot: controlledSlot,
  onSelectSlot,
  gamepadConnected = false,
  gamepadLabels,
  cloudEnabled,
  cloudUser,
  cloudSyncing,
  cloudError,
  onSignInGoogle,
  onSignOutCloud,
  onContinueSlot,
  onNewSlot,
  onDeleteSlot,
}) => {
  const defaultSlot = slots.find((s) => s.exists)?.slot ?? 1;
  const [internalSlot, setInternalSlot] = useState<number>(defaultSlot);
  const selectedSlot = controlledSlot ?? internalSlot;
  const setSelectedSlot = (slot: number) => {
    setConfirmRestart(null);
    setInternalSlot(slot);
    onSelectSlot?.(slot);
  };
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState<number | null>(null);
  // Reiniciar apaga o parque do slot: exige segundo clique de confirmação.
  const [confirmRestart, setConfirmRestart] = useState<{ slot: number; mode: GameMode } | null>(
    null
  );
  const handleRestartClick = (mode: GameMode) => {
    if (confirmRestart?.slot === selectedSlot && confirmRestart.mode === mode) {
      setConfirmRestart(null);
      onNewSlot(selectedSlot, mode);
    } else {
      setConfirmRestart({ slot: selectedSlot, mode });
    }
  };

  const activeSummary = slots.find((s) => s.slot === selectedSlot) ?? slots[0];

  return (
    <div className="fixed inset-0 z-30 flex items-start overflow-y-auto touch-scroll-y pointer-events-auto sm:pointer-events-none landscape-short:pointer-events-auto">
      {/* Measured directional scrim on desktop & landscape + readable full scrim on portrait mobile */}
      <div
        className="fixed inset-0 pointer-events-none sm:hidden landscape-short:hidden bg-[#F7FBFD]/88"
        aria-hidden="true"
      />
      <div
        className="fixed inset-0 pointer-events-none hidden sm:block landscape-short:block"
        style={{
          background:
            'linear-gradient(95deg, rgba(247, 251, 253, 0.95) 0%, rgba(247, 251, 253, 0.88) 38%, rgba(247, 251, 253, 0.22) 66%, rgba(247, 251, 253, 0) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 my-auto w-full max-w-[520px] landscape-short:max-w-[460px] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:pl-[max(2.75rem,env(safe-area-inset-left))] sm:pr-[max(2.75rem,env(safe-area-inset-right))] landscape-short:pl-[max(1.25rem,calc(env(safe-area-inset-left)+0.5rem))] landscape-short:pr-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:py-[max(1.5rem,env(safe-area-inset-top))] landscape-short:pt-[max(0.625rem,env(safe-area-inset-top))] landscape-short:pb-[max(0.625rem,env(safe-area-inset-bottom))] flex flex-col items-start gap-4 sm:gap-5 landscape-short:gap-2 pointer-events-auto">
        {/* Bespoke inline SVG Title Lockup */}
        <div className="flex flex-col landscape-short:flex-row items-start landscape-short:items-center gap-2 sm:gap-2.5 landscape-short:gap-3 w-full">
          <svg
            viewBox="0 0 360 92"
            className="w-56 sm:w-82 landscape-short:w-36 h-auto shrink-0 overflow-visible"
            aria-label="Parque Solar"
            role="img"
          >
            <circle cx="44" cy="46" r="34" fill="#F7C948" />
            <circle cx="44" cy="46" r="24" fill="none" stroke="#FFFDF7" strokeWidth="3.5" />
            <g stroke="#FFFDF7" strokeWidth="2.4" strokeLinecap="round">
              <line x1="44" y1="22" x2="44" y2="70" />
              <line x1="20" y1="46" x2="68" y2="46" />
              <line x1="27" y1="29" x2="61" y2="63" />
              <line x1="61" y1="29" x2="27" y2="63" />
            </g>
            <path
              d="M32 76 L44 46 L56 76"
              fill="none"
              stroke="#2B2A27"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="44" cy="22" r="4.5" fill="#E54D3C" />
            <circle cx="68" cy="46" r="4.5" fill="#2E86DE" />
            <circle cx="20" cy="46" r="4.5" fill="#22A06B" />
            <circle cx="44" cy="46" r="5" fill="#E54D3C" stroke="#FFFDF7" strokeWidth="2" />

            <text
              x="92"
              y="47"
              fill="#2B2A27"
              fontFamily="Fredoka, sans-serif"
              fontWeight="700"
              fontSize="40"
              letterSpacing="-0.5"
            >
              Parque
            </text>
            <text
              x="92"
              y="82"
              fill="#E54D3C"
              fontFamily="Fredoka, sans-serif"
              fontWeight="700"
              fontSize="40"
              letterSpacing="-0.5"
            >
              Solar
            </text>
          </svg>

          <p className="text-[13.5px] sm:text-[14.5px] landscape-short:text-[11px] leading-relaxed landscape-short:leading-tight text-[#4A4740] max-w-md landscape-short:max-w-none">
            Construa atrações, expanda terrenos, cumpra missões e transforme o parque dia e noite.
          </p>
        </div>

        {/* Google Cloud Sync Bar */}
        {cloudEnabled && (
          <div className="w-full">
            {cloudUser ? (
              <div className="rounded-xl bg-[#ECFDF5] border-2 border-[#22A06B] px-3 py-2.5 flex items-center justify-between gap-2 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#22A06B] text-white flex items-center justify-center shrink-0">
                    <Cloud className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span aria-live="polite" className="text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#22A06B] text-white shrink-0">
                        {cloudSyncing ? 'Sincronizando...' : 'Google Conectado'}
                      </span>
                      <span className="text-xs font-bold text-[#14532D] truncate">
                        {cloudUser.name || cloudUser.email}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#166534] truncate mt-0.5">
                      {cloudUser.email
                        ? `${cloudUser.email} · Saves na nuvem ativos`
                        : 'Saves sincronizados na nuvem entre dispositivos'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSignOutCloud}
                  className="park-btn h-8 px-2.5 rounded-lg bg-white/80 hover:bg-white border border-[#A7F3D0] text-[#14532D] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  title="Desconectar conta Google"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sair</span>
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="park-btn w-full h-10 rounded-xl bg-[#FFFDF7] hover:bg-[#F5EFE2] border border-[#D7CEBC] text-[#2B2A27] text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
                    />
                  </svg>
                  <span>Entrar com Google para salvar na nuvem</span>
                </button>
              </div>
            )}
            {cloudError && (
              <p role="alert" className="text-[11px] font-semibold text-[#DC2626] mt-1.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-2.5 py-1.5">
                {cloudError}
              </p>
            )}
          </div>
        )}

        {/* 3 Save Slots Selector */}
        <div className="w-full space-y-2 landscape-short:space-y-1">
          <div className="text-xs landscape-short:text-[11px] font-bold text-[#5C574D]">Escolha um espaço de parque</div>
          <div className="flex flex-col gap-2 landscape-short:gap-1.5">
            {slots.map((s) => {
              const isSelected = s.slot === selectedSlot;
              const isDeleting = confirmDeleteSlot === s.slot;
              return (
                <div
                  key={s.slot}
                  className={`rounded-xl landscape-short:rounded-lg px-3.5 py-2.5 landscape-short:px-2.5 landscape-short:py-1.5 min-h-[56px] landscape-short:min-h-[38px] border-2 transition-colors flex items-center justify-between gap-2 ${isSelected
                      ? 'bg-[#FFFDF7] border-[#E54D3C] shadow-[0_3px_0_rgba(229,77,60,0.18)]'
                      : 'bg-[#FFFDF7]/92 border-[#DED5C3] hover:border-[#C5B9A2]'
                    }`}
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={
                      s.exists
                        ? `Selecionar Espaço ${s.slot}, ${s.mode === 'sandbox' ? 'Modo Livre' : 'Carreira'}, dia ${s.day}, nível ${s.parkLevel}`
                        : `Selecionar Espaço ${s.slot}, terreno vazio`
                    }
                    onClick={() => {
                      setSelectedSlot(s.slot);
                      setConfirmDeleteSlot(null);
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer rounded-lg"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-display font-bold text-sm landscape-short:text-xs text-[#2B2A27]">
                        Espaço {s.slot}
                      </span>
                      {s.exists && (
                        <span className="text-[11px] landscape-short:text-[10px] font-semibold text-[#6E695E]">
                          · {s.mode === 'sandbox' ? 'Modo Livre' : 'Carreira'}
                          {s.parkStars > 0 ? ` · ★ ${s.parkStars}/5` : ''}
                          {s.prestigeCount > 0 ? ` · P${s.prestigeCount}` : ''}
                        </span>
                      )}
                    </div>
                    {s.exists ? (
                      <div className="text-xs landscape-short:text-[10.5px] text-[#5C574D] mt-0.5 landscape-short:mt-0 font-mono-num truncate">
                        Dia {s.day} · Nv.{s.parkLevel} · R$ {s.money.toLocaleString('pt-BR')} ·{' '}
                        {s.buildingCount} obras
                      </div>
                    ) : (
                      <div className="text-xs landscape-short:text-[10.5px] text-[#8A8375] mt-0.5 landscape-short:mt-0">Terreno vazio</div>
                    )}
                  </button>

                  {s.exists && (
                    <div className="shrink-0">
                      {isDeleting ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Confirmar apagar o Espaço ${s.slot} e todo o progresso dele`}
                            onClick={() => {
                              onDeleteSlot(s.slot);
                              setConfirmDeleteSlot(null);
                            }}
                            className="park-btn h-9 sm:h-7 landscape-short:h-6 px-2.5 sm:px-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs sm:text-[11px] landscape-short:text-[10px] font-bold cursor-pointer"
                          >
                            Apagar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSlot(null)}
                            className="park-btn h-9 sm:h-7 landscape-short:h-6 px-2.5 sm:px-2 rounded-lg bg-[#EFE9DA] text-[#2B2A27] text-xs sm:text-[11px] landscape-short:text-[10px] font-semibold cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSlot(s.slot)}
                          title="Apagar espaço salvo"
                          aria-label={`Apagar espaço ${s.slot}`}
                          className="park-btn h-10 w-10 sm:h-8 sm:w-8 landscape-short:h-7 landscape-short:w-7 rounded-lg hover:bg-[#FEE2E2] text-[#8A8375] hover:text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Primary CTA row for selected slot */}
        <div className="w-full sm:w-auto flex flex-col sm:flex-row sm:flex-wrap landscape-short:flex-row landscape-short:flex-wrap items-stretch sm:items-center landscape-short:items-center gap-2.5 landscape-short:gap-1.5 pt-0.5 landscape-short:pt-0">
          {activeSummary?.exists ? (
            <>
              <button
                type="button"
                onClick={() => onContinueSlot(selectedSlot)}
                className="park-btn w-full sm:w-auto landscape-short:w-auto justify-center inline-flex items-center gap-2.5 landscape-short:gap-1.5 px-6 landscape-short:px-3.5 min-h-[48px] landscape-short:min-h-[34px] py-3 landscape-short:py-1.5 rounded-xl landscape-short:rounded-lg bg-[#E54D3C] hover:bg-[#D13F2F] text-[#FFFDF7] font-display font-semibold text-base landscape-short:text-xs shadow-[0_4px_0_#A62D20] landscape-short:shadow-[0_2px_0_#A62D20] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B2A27]"
              >
                <Play className="w-4.5 h-4.5 landscape-short:w-3.5 landscape-short:h-3.5 fill-current" />
                Continuar Espaço {selectedSlot}
              </button>
              <div className="grid grid-cols-2 sm:flex landscape-short:flex gap-2 landscape-short:gap-1.5">
                <button
                  type="button"
                  onClick={() => handleRestartClick('career')}
                  className="park-btn justify-center inline-flex items-center gap-1.5 px-3.5 landscape-short:px-2.5 min-h-[44px] landscape-short:min-h-[34px] py-2.5 sm:py-3 landscape-short:py-1.5 rounded-xl landscape-short:rounded-lg bg-[#FFFDF7] hover:bg-[#F5EFE2] text-[#2B2A27] border-2 border-[#D7CEBC] font-semibold text-xs landscape-short:text-[11px] shadow-[0_3px_0_rgba(43,42,39,0.1)] landscape-short:shadow-[0_2px_0_rgba(43,42,39,0.1)] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Compass className="w-3.5 h-3.5 text-[#D97706]" />
                  {confirmRestart?.slot === selectedSlot && confirmRestart.mode === 'career'
                    ? 'Apagar e reiniciar?'
                    : 'Reiniciar Carreira'}
                </button>
                <button
                  type="button"
                  onClick={() => handleRestartClick('sandbox')}
                  className="park-btn justify-center inline-flex items-center gap-1.5 px-3.5 landscape-short:px-2.5 min-h-[44px] landscape-short:min-h-[34px] py-2.5 sm:py-3 landscape-short:py-1.5 rounded-xl landscape-short:rounded-lg bg-[#FFFDF7] hover:bg-[#F5EFE2] text-[#2B2A27] border-2 border-[#D7CEBC] font-semibold text-xs landscape-short:text-[11px] shadow-[0_3px_0_rgba(43,42,39,0.1)] landscape-short:shadow-[0_2px_0_rgba(43,42,39,0.1)] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
                  {confirmRestart?.slot === selectedSlot && confirmRestart.mode === 'sandbox'
                    ? 'Apagar e reiniciar?'
                    : 'Reiniciar Livre'}
                </button>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-1 sm:flex landscape-short:flex gap-2.5 landscape-short:gap-1.5 w-full sm:w-auto landscape-short:w-auto">
              <button
                type="button"
                onClick={() => onNewSlot(selectedSlot, 'career')}
                className="park-btn justify-center inline-flex items-center gap-2 landscape-short:gap-1.5 px-6 landscape-short:px-4 min-h-[48px] landscape-short:min-h-[34px] py-3 landscape-short:py-1.5 rounded-xl landscape-short:rounded-lg bg-[#E54D3C] hover:bg-[#D13F2F] text-[#FFFDF7] font-display font-semibold text-base landscape-short:text-xs shadow-[0_4px_0_#A62D20] landscape-short:shadow-[0_2px_0_#A62D20] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B2A27]"
              >
                <Play className="w-4.5 h-4.5 landscape-short:w-3.5 landscape-short:h-3.5 fill-current" />
                Modo Carreira
              </button>
              <button
                type="button"
                onClick={() => onNewSlot(selectedSlot, 'sandbox')}
                title="R$ 50.000, tudo desbloqueado e todo o terreno liberado"
                className="park-btn justify-center inline-flex items-center gap-2 landscape-short:gap-1.5 px-5 landscape-short:px-3.5 min-h-[48px] landscape-short:min-h-[34px] py-3 landscape-short:py-1.5 rounded-xl landscape-short:rounded-lg bg-[#FFFDF7] hover:bg-[#F5EFE2] text-[#2B2A27] border-2 border-[#D7CEBC] font-display font-semibold text-base landscape-short:text-xs shadow-[0_3px_0_rgba(43,42,39,0.12)] landscape-short:shadow-[0_2px_0_rgba(43,42,39,0.12)] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B2A27]"
              >
                <Sparkles className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5 text-[#2563EB]" />
                Modo Livre
              </button>
            </div>
          )}
        </div>

        {/* Single flat control-hint line tailored to gamepad, touch, or desktop */}
        {gamepadConnected && gamepadLabels ? (
          <p className="text-xs landscape-short:text-[10.5px] font-semibold text-[#3D3A34] tracking-tight inline-flex items-center gap-1.5 flex-wrap">
            <Gamepad2 className="w-3.5 h-3.5 text-[#E54D3C] shrink-0" />
            <span>
              D-Pad / Analógico Escolher espaço · {gamepadLabels.confirm}{' '}
              {activeSummary?.exists ? 'Continuar' : 'Modo Carreira'}
              {!activeSummary?.exists ? ` · ${gamepadLabels.category} Modo Livre` : ''}
            </span>
          </p>
        ) : (
          <>
            <p className="text-xs landscape-short:text-[10.5px] font-medium text-[#5E5A51] tracking-tight sm:hidden touch-device:block desktop-device:hidden">
              Arraste para mover · Pinça para zoom · Toque para construir ou inspecionar
            </p>
            <p className="text-xs landscape-short:text-[10.5px] font-medium text-[#5E5A51] tracking-tight hidden sm:block touch-device:hidden desktop-device:block">
              ↑↓ Escolher espaço · Enter Jogar · WASD Mover · R Girar obra · Espaço Pausar · Tab Navegar
            </p>
          </>
        )}
      </div>
    </div>
  );
};

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const TitleScreen = React.memo(TitleScreenComponent);
