import React from 'react';
import {
  Award,
  Cloud,
  CloudOff,
  CloudRain,
  FastForward,
  HardHat,
  Menu,
  MessageSquareText,
  Moon,
  Pause,
  Play,
  Save,
  Smile,
  Snowflake,
  Sun,
  Sunset,
  Target,
  Ticket,
  TrendingUp,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameSpeed, HudSnapshot } from '../game/types';

interface TopHudProps {
  hud: HudSnapshot;
  muted: boolean;
  levelsOpen: boolean;
  financeOpen: boolean;
  missionsOpen: boolean;
  reviewsOpen: boolean;
  staffOpen: boolean;
  saveFeedback: string | null;
  cloudEnabled?: boolean;
  cloudUser?: { email?: string; name?: string } | null;
  onSetSpeed: (speed: GameSpeed) => void;
  onOpenEntrance: () => void;
  onToggleFinance: () => void;
  onToggleMissions: () => void;
  onToggleLevels: () => void;
  onToggleStaff: () => void;
  onToggleReviews: () => void;
  onSave: () => void;
  onToggleMute: () => void;
  onOpenMenu: () => void;
}

const TopHudComponent: React.FC<TopHudProps> = ({
  hud,
  muted,
  levelsOpen,
  financeOpen,
  missionsOpen,
  reviewsOpen,
  staffOpen,
  saveFeedback,
  cloudEnabled = false,
  cloudUser = null,
  onSetSpeed,
  onOpenEntrance,
  onToggleFinance,
  onToggleMissions,
  onToggleLevels,
  onToggleStaff,
  onToggleReviews,
  onSave,
  onToggleMute,
  onOpenMenu,
}) => {
  const timeStr = `${String(hud.hour).padStart(2, '0')}:${String(hud.minute).padStart(2, '0')}`;
  const moneyStr = `R$ ${hud.money.toLocaleString('pt-BR')}`;

  const ratingColor =
    hud.parkRating >= 75
      ? 'text-[#15803D]'
      : hud.parkRating >= 50
        ? 'text-[#B45309]'
        : 'text-[#DC2626]';

  const xpProgressPct =
    hud.nextLevelXp === null
      ? 100
      : Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((hud.parkXp - hud.currentLevelMinXp) /
                Math.max(1, hud.nextLevelXp - hud.currentLevelMinXp)) *
                100
            )
          )
        );

  const weatherTooltip =
    hud.weather === 'rainy'
      ? 'Chuva — visitantes procuram guarda-chuvas na Loja de Lembranças'
      : hud.weather === 'snowy'
        ? 'Neve — Festival de Inverno ativo no parque!'
        : hud.dayFraction >= 0.78
          ? 'Noite — postes iluminam os caminhos'
          : hud.dayFraction >= 0.62
            ? 'Entardecer — iluminação do parque acendendo'
            : 'Dia ensolarado';

  const weatherIcon =
    hud.weather === 'rainy' ? (
      <CloudRain className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
    ) : hud.weather === 'snowy' ? (
      <Snowflake className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
    ) : hud.dayFraction >= 0.78 ? (
      <Moon className="w-3.5 h-3.5 text-[#4F46E5] shrink-0" />
    ) : hud.dayFraction >= 0.62 ? (
      <Sunset className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
    ) : (
      <Sun className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
    );

  const cycleMobileSpeed = () => {
    const order: GameSpeed[] = [1, 2, 4, 0];
    const idx = order.indexOf(hud.speed);
    const next = order[(idx + 1) % order.length];
    onSetSpeed(next);
  };

  return (
    <>
      <div className="fixed top-[max(0.5rem,env(safe-area-inset-top))] sm:top-[max(0.625rem,env(safe-area-inset-top))] landscape-short:top-[max(0.375rem,env(safe-area-inset-top))] left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] sm:left-[max(0.625rem,env(safe-area-inset-left))] sm:right-[max(0.625rem,env(safe-area-inset-right))] z-20 flex items-center justify-between gap-1.5 sm:gap-2 landscape-short:gap-1.5 pointer-events-none">
        {/* Left Cluster: Core Park Metrics + Finance, Level, Missions, Entrance, Staff & Reviews */}
        <div className="park-panel rounded-xl landscape-short:rounded-lg px-1.5 sm:px-2 landscape-short:px-1.5 py-1 sm:py-1.5 landscape-short:py-0.5 flex items-center gap-1 sm:gap-2 landscape-short:gap-1 pointer-events-auto min-h-[44px] landscape-short:min-h-[34px] flex-1 min-w-0 sm:flex-initial sm:max-w-[70vw] landscape-short:flex-1 landscape-short:max-w-none overflow-x-auto no-scrollbar touch-scroll-x">
          <button
            type="button"
            aria-pressed={financeOpen}
            aria-label={`Finanças do parque. Saldo atual: ${moneyStr}. ${financeOpen ? 'Fechar' : 'Abrir'} relatório (F)`}
            onClick={onToggleFinance}
            className={`park-btn inline-flex items-center gap-1 sm:gap-1.5 landscape-short:gap-1 px-2 landscape-short:px-1.5 min-h-[34px] sm:min-h-[30px] landscape-short:min-h-[26px] rounded-lg landscape-short:rounded-md cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27] ${
              financeOpen
                ? 'bg-[#15803D] text-[#FFFDF7]'
                : 'hover:bg-[#EFE9DA] text-[#15803D]'
            }`}
            title="Abrir relatório de finanças diárias (F)"
          >
            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono-num text-xs sm:text-sm landscape-short:text-xs font-bold">{moneyStr}</span>
          </button>

          <div className="w-px h-5 landscape-short:h-4 bg-[#E3DBC9] shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-1 whitespace-nowrap shrink-0 px-0.5" title="Visitantes no parque" role="img" aria-label={`${hud.visitorCount} visitantes no parque`}>
            <Users className="w-3.5 h-3.5 text-[#2E86DE]" />
            <span className="font-mono-num text-xs sm:text-sm landscape-short:text-xs font-bold text-[#2B2A27]">
              {hud.visitorCount}
            </span>
          </div>

          <div className="w-px h-5 landscape-short:h-4 bg-[#E3DBC9] shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-1 whitespace-nowrap shrink-0 px-0.5" title="Satisfação do parque (0 a 100)" role="img" aria-label={`Satisfação do parque: ${hud.parkRating} de 100`}>
            <Smile className={`w-3.5 h-3.5 ${ratingColor}`} />
            <span className={`font-mono-num text-xs sm:text-sm landscape-short:text-xs font-bold ${ratingColor}`}>
              {hud.parkRating}
            </span>
          </div>

          {/* Mobile compact weather + day indicator */}
          <div className="w-px h-5 landscape-short:h-4 bg-[#E3DBC9] shrink-0 sm:hidden" aria-hidden="true" />
          <div
            className="flex sm:hidden items-center gap-1 px-0.5 text-xs font-semibold text-[#5C574D] whitespace-nowrap shrink-0"
            title={weatherTooltip}
          >
            {weatherIcon}
            <span className="font-mono-num text-[#2B2A27]">D{hud.day}</span>
          </div>

          <div className="w-px h-5 landscape-short:h-4 bg-[#E3DBC9] shrink-0" aria-hidden="true" />

          <button
            type="button"
            aria-pressed={levelsOpen}
            aria-label={`Nível ${hud.parkLevel}, ${hud.parkLevelTitle}. ${levelsOpen ? 'Fechar' : 'Ver'} desbloqueios e progresso (P)`}
            onClick={onToggleLevels}
            className={`park-btn inline-flex items-center gap-1 sm:gap-1.5 landscape-short:gap-1 px-2 landscape-short:px-1.5 min-h-[34px] sm:min-h-[30px] landscape-short:min-h-[26px] rounded-lg landscape-short:rounded-md text-xs landscape-short:text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27] ${
              levelsOpen
                ? 'bg-[#D97706] text-[#FFFDF7]'
                : 'bg-[#F6F1E4] hover:bg-[#ECE4D2] text-[#2B2A27]'
            }`}
            title={`Nível ${hud.parkLevel}: ${hud.parkLevelTitle} (${hud.parkXp} XP) — Ver desbloqueios (P)`}
          >
            <Award className={`w-3.5 h-3.5 ${levelsOpen ? 'text-[#FFFDF7]' : 'text-[#D97706]'}`} />
            <span className="font-mono-num font-bold">
              {hud.gameMode === 'sandbox' ? 'Livre' : `Nv.${hud.parkLevel}`}
            </span>
            {hud.gameMode !== 'sandbox' && (
              <span
                className={`hidden md:inline-block landscape-short:hidden w-7 h-1.5 rounded-full overflow-hidden ${
                  levelsOpen ? 'bg-[#92400E]/40' : 'bg-[#DFD6C2]'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`block h-full rounded-full ${
                    levelsOpen ? 'bg-[#FFFDF7]' : 'bg-[#F59E0B]'
                  }`}
                  style={{ width: `${xpProgressPct}%` }}
                />
              </span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={missionsOpen}
            aria-label={`Missões do parque${hud.claimableMissionCount > 0 ? `, ${hud.claimableMissionCount} recompensa(s) para resgatar` : ''}. ${missionsOpen ? 'Fechar' : 'Abrir'} (O)`}
            onClick={onToggleMissions}
            className={`park-btn relative inline-flex items-center gap-1 sm:gap-1.5 landscape-short:gap-1 px-2 landscape-short:px-1.5 min-h-[34px] sm:min-h-[30px] landscape-short:min-h-[26px] rounded-lg landscape-short:rounded-md text-xs landscape-short:text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27] ${
              missionsOpen
                ? 'bg-[#22A06B] text-[#FFFDF7]'
                : hud.claimableMissionCount > 0
                  ? 'bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#15803D]'
                  : 'bg-[#F6F1E4] hover:bg-[#ECE4D2] text-[#2B2A27]'
            }`}
            title="Ver missões e objetivos do parque (O)"
          >
            <Target className="w-3.5 h-3.5" />
            <span className="hidden lg:inline landscape-short:hidden">Missões</span>
            {hud.claimableMissionCount > 0 && (
              <span className="font-mono-num font-bold">+{hud.claimableMissionCount}</span>
            )}
          </button>

          <button
            type="button"
            aria-label={`Preço da entrada do parque: R$ ${hud.entrancePrice}. Ajustar preço da entrada`}
            onClick={onOpenEntrance}
            className="park-btn inline-flex sm:hidden xl:inline-flex landscape-short:inline-flex items-center gap-1 sm:gap-1.5 landscape-short:gap-1 px-2 landscape-short:px-1.5 min-h-[34px] sm:min-h-[30px] landscape-short:min-h-[26px] rounded-lg landscape-short:rounded-md bg-[#F6F1E4] hover:bg-[#ECE4D2] text-[#2B2A27] text-xs landscape-short:text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27]"
            title="Ajustar preço da entrada geral"
          >
            <Ticket className="w-3.5 h-3.5 text-[#E54D3C]" />
            <span className="font-mono-num font-bold text-[#2B2A27]">R$ {hud.entrancePrice}</span>
          </button>

          <button
            type="button"
            aria-pressed={staffOpen}
            aria-label={`Equipe, ${hud.staff.length} funcionário(s). ${staffOpen ? 'Fechar' : 'Contratar e ver upgrades'} (E)`}
            onClick={onToggleStaff}
            className={`park-btn inline-flex items-center gap-1 sm:gap-1.5 landscape-short:gap-1 px-2 landscape-short:px-1.5 min-h-[34px] sm:min-h-[30px] landscape-short:min-h-[26px] rounded-lg landscape-short:rounded-md text-xs landscape-short:text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27] ${
              staffOpen
                ? 'bg-[#2563EB] text-[#FFFDF7]'
                : 'bg-[#F6F1E4] hover:bg-[#ECE4D2] text-[#2B2A27]'
            }`}
            title="Contratar funcionários e comprar upgrades de serviços (E)"
          >
            <HardHat className="w-3.5 h-3.5" />
            <span className="hidden lg:inline landscape-short:hidden">Equipe</span>
            <span className="font-mono-num font-bold">{hud.staff.length}</span>
          </button>

          <button
            type="button"
            aria-pressed={reviewsOpen}
            aria-label={`Avaliações dos visitantes, ${hud.reviews.length} opinião(ões). ${reviewsOpen ? 'Fechar' : 'Abrir'} (V)`}
            onClick={onToggleReviews}
            className={`park-btn inline-flex items-center gap-1 sm:gap-1.5 landscape-short:gap-1 px-2 landscape-short:px-1.5 min-h-[34px] sm:min-h-[30px] landscape-short:min-h-[26px] rounded-lg landscape-short:rounded-md text-xs landscape-short:text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27] ${
              reviewsOpen
                ? 'bg-[#E54D3C] text-[#FFFDF7]'
                : 'bg-[#F6F1E4] hover:bg-[#ECE4D2] text-[#2B2A27]'
            }`}
            title="Ver avaliações dos visitantes (V)"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span className="hidden xl:inline landscape-short:hidden">Avaliações</span>
            <span className="font-mono-num font-bold">{hud.reviews.length}</span>
          </button>
        </div>

        {/* Right Cluster: Compact Speed Cycle + Menu on Mobile; Full Controls on sm+ */}
        <div className="flex items-center gap-1.5 sm:gap-2 landscape-short:gap-1.5 pointer-events-auto shrink-0">
          {saveFeedback && (
            <div role="status" aria-live="polite" className="hidden sm:block landscape-short:hidden park-panel rounded-lg px-3 py-1.5 text-xs font-semibold text-[#15803D] whitespace-nowrap shrink-0">
              {saveFeedback}
            </div>
          )}

          {/* Mobile Compact Speed + Menu */}
          <div className="park-panel rounded-xl landscape-short:rounded-lg p-1 landscape-short:p-0.5 flex sm:hidden items-center gap-1 min-h-[44px] landscape-short:min-h-[34px]">
            <button
              type="button"
              onClick={cycleMobileSpeed}
              aria-label={`Velocidade do tempo: ${hud.speed === 0 ? 'pausado' : `${hud.speed}x`}. Toque para alternar (1x, 2x, 4x, pausado)`}
              title="Toque para alternar velocidade (1x, 2x, 4x, Pausado)"
              className={`park-btn h-9 landscape-short:h-7 min-w-[40px] landscape-short:min-w-[34px] px-2 landscape-short:px-1.5 rounded-lg landscape-short:rounded-md inline-flex items-center justify-center gap-1 text-xs font-bold cursor-pointer shrink-0 ${
                hud.speed === 0
                  ? 'bg-[#E54D3C] text-[#FFFDF7]'
                  : hud.speed >= 2
                    ? 'bg-[#FFF3D1] text-[#B45309] border border-[#EAB308]'
                    : 'bg-[#EFE9DA] text-[#2B2A27]'
              }`}
            >
              {hud.speed === 0 ? (
                <Pause className="w-3.5 h-3.5" />
              ) : hud.speed === 1 ? (
                <Play className="w-3.5 h-3.5" />
              ) : (
                <span className="font-mono-num">{hud.speed}x</span>
              )}
            </button>
            <button
              type="button"
              onClick={onOpenMenu}
              className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer shrink-0"
              aria-label="Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            {cloudEnabled && (
              <button
                type="button"
                onClick={onOpenMenu}
                title={
                  cloudUser
                    ? `Conectado ao Google: ${cloudUser.email || cloudUser.name || 'Ativo'}`
                    : 'Não conectado ao Google (save apenas local)'
                }
                aria-label={cloudUser ? 'Conectado ao Google' : 'Não conectado ao Google'}
                className={`park-btn h-9 px-2 landscape-short:h-7 landscape-short:px-1.5 rounded-lg landscape-short:rounded-md inline-flex items-center gap-1 cursor-pointer shrink-0 text-[10px] font-bold ${
                  cloudUser
                    ? 'bg-[#DCFCE7] text-[#15803D] border border-[#86EFAC]'
                    : 'bg-[#EFE9DA] text-[#6E695E]'
                }`}
              >
                {cloudUser ? (
                  <>
                    <Cloud className="w-3.5 h-3.5 shrink-0" />
                    <span>Nuvem</span>
                  </>
                ) : (
                  <>
                    <CloudOff className="w-3.5 h-3.5 shrink-0" />
                    <span>Local</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Desktop / Tablet / Landscape Clock + Speed + Actions */}
          <div className="hidden sm:flex park-panel rounded-xl landscape-short:rounded-lg px-2 landscape-short:px-1.5 py-1 landscape-short:py-0.5 items-center gap-1.5 landscape-short:gap-1 min-h-[44px] landscape-short:min-h-[34px]">
            <div
              className="px-1.5 landscape-short:px-1 text-xs landscape-short:text-[11px] font-semibold text-[#5C574D] whitespace-nowrap shrink-0 flex items-center gap-1.5 landscape-short:gap-1"
              title={weatherTooltip}
            >
              {weatherIcon}
              <span>D{hud.day}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num text-[#2B2A27]">{timeStr}</span>
            </div>

            <div role="group" aria-label="Velocidade do tempo" className="flex items-center bg-[#EFE9DA] rounded-lg landscape-short:rounded-md p-0.5 gap-0.5">
              <SpeedButton
                active={hud.speed === 0}
                label="Pausar (Espaço)"
                speed={0}
                onSetSpeed={onSetSpeed}
              >
                <Pause className="w-3.5 h-3.5" />
              </SpeedButton>
              <SpeedButton
                active={hud.speed === 1}
                label="Velocidade normal (1x)"
                speed={1}
                onSetSpeed={onSetSpeed}
              >
                <Play className="w-3.5 h-3.5" />
              </SpeedButton>
              <SpeedButton
                active={hud.speed === 2}
                label="Rápido (2x)"
                speed={2}
                onSetSpeed={onSetSpeed}
              >
                <span className="font-mono-num text-xs landscape-short:text-[11px] font-bold">2x</span>
              </SpeedButton>
              <SpeedButton
                active={hud.speed === 4}
                label="Muito rápido (4x)"
                speed={4}
                onSetSpeed={onSetSpeed}
              >
                <FastForward className="w-3.5 h-3.5" />
              </SpeedButton>
            </div>
          </div>

          <div className="hidden sm:flex park-panel rounded-xl landscape-short:rounded-lg p-1 landscape-short:p-0.5 items-center gap-1 landscape-short:gap-0.5 min-h-[44px] landscape-short:min-h-[34px]">
            {cloudEnabled && (
              <button
                type="button"
                onClick={onOpenMenu}
                className={`park-btn h-9 landscape-short:h-7 px-2.5 landscape-short:px-1.5 rounded-lg landscape-short:rounded-md inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0 ${
                  cloudUser
                    ? 'bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#15803D] border border-[#86EFAC]'
                    : 'bg-[#F6F1E4] hover:bg-[#ECE4D2] text-[#7A7468]'
                }`}
                title={
                  cloudUser
                    ? `Conectado ao Google (${cloudUser.email || cloudUser.name || 'Ativo'})`
                    : 'Não conectado ao Google (save apenas local)'
                }
              >
                {cloudUser ? (
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="landscape-short:hidden">
                  {cloudUser ? 'Nuvem' : 'Local'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onSave}
              className="park-btn h-9 landscape-short:h-7 px-2 landscape-short:px-1.5 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27]"
              aria-label={cloudUser ? 'Salvar progresso na nuvem e no navegador' : 'Salvar progresso neste aparelho'}
              title={cloudUser ? 'Salvar progresso na nuvem e no navegador' : 'Salvar progresso localmente'}
            >
              <Save className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5 text-[#22A06B]" />
              <span className="hidden xl:inline landscape-short:hidden">Salvar</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27]"
              title={muted ? 'Ativar som' : 'Silenciar som'}
              aria-pressed={!muted}
              aria-label={muted ? 'Som desativado. Ativar som' : 'Som ativado. Silenciar som'}
            >
              {muted ? (
                <VolumeX className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5 text-[#8A8375]" />
              ) : (
                <Volume2 className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenMenu}
              className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27]"
              title="Menu e controles (Esc)"
              aria-label="Menu de pausa e controles (Esc)"
            >
              <Menu className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Mobile & Landscape-short Save / Feedback Toast (never squeezes top bar) */}
      {saveFeedback && (
        <div className="sm:hidden landscape-short:block fixed top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div role="status" aria-live="polite" className="park-panel rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[#15803D] whitespace-nowrap">
            {saveFeedback}
          </div>
        </div>
      )}
    </>
  );
};

interface SpeedButtonProps {
  active: boolean;
  label: string;
  speed: GameSpeed;
  onSetSpeed: (speed: GameSpeed) => void;
  children: React.ReactNode;
}

const SpeedButton: React.FC<SpeedButtonProps> = React.memo(
  ({ active, label, speed, onSetSpeed, children }) => (
  <button
    type="button"
    onClick={() => onSetSpeed(speed)}
    title={label}
    aria-label={label}
    aria-pressed={active}
    className={`park-btn h-8 landscape-short:h-6 min-w-[30px] landscape-short:min-w-[26px] px-1.5 landscape-short:px-1 rounded-md inline-flex items-center justify-center cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27] ${
      active
        ? 'bg-[#E54D3C] text-[#FFFDF7] shadow-xs'
        : 'text-[#4F4B42] hover:text-[#2B2A27] hover:bg-[#E4DCCB]'
    }`}
  >
    {children}
  </button>
  )
);

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const TopHud = React.memo(TopHudComponent);
