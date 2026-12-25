import React from 'react';
import { CheckCircle2, Gift, Sparkles, Target, X } from 'lucide-react';
import { HudSnapshot } from '../game/types';

interface MissionsPanelProps {
  hud: HudSnapshot;
  onClaimMission: (missionId: string) => void;
  onClose: () => void;
}

const MissionsPanelComponent: React.FC<MissionsPanelProps> = ({
  hud,
  onClaimMission,
  onClose,
}) => {
  return (
    <aside
      aria-label="Missões do parque"
      data-gamepad-scope="panel"
      className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[66dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[356px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(340px,50vw)] landscape-short:p-3 landscape-short:z-30 overflow-y-auto touch-scroll-y park-panel rounded-2xl landscape-short:rounded-xl p-4 pointer-events-auto"
    >
      <div className="w-10 h-1 rounded-full bg-[#D7CEBC] mx-auto mb-2.5 sm:hidden landscape-short:hidden" aria-hidden="true" />
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E6DFCE]">
        <div>
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27] flex items-center gap-1.5">
            <Target className="w-4.5 h-4.5 text-[#E54D3C]" />
            Missões do Parque
          </h2>
          <p className="text-xs text-[#6E695E] mt-0.5">
            Conclua objetivos para ganhar caixa e XP extras
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar missões"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {hud.eventBonusDayActive && (
        <div className="mt-3 rounded-xl bg-[#ECFDF5] border border-[#86EFAC] px-3 py-2 text-xs font-bold text-[#15803D] flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 shrink-0" />
          Bônus do Inspetor Ativo: +35% visitantes hoje!
        </div>
      )}

      {hud.activeEvent && (
        <div
          className={`mt-3 rounded-xl p-3 border ${
            hud.activeEvent.completed
              ? 'bg-[#F0FDF4] border-[#86EFAC]'
              : 'bg-[#FFFBEB] border-[#FDE68A]'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="font-bold text-xs text-[#92400E] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
              <span>Evento do Dia: {hud.activeEvent.title}</span>
            </div>
            {hud.activeEvent.rewardMoney && (
              <span className="font-mono-num text-[11px] font-bold text-[#15803D] whitespace-nowrap shrink-0">
                +R$ {hud.activeEvent.rewardMoney}
              </span>
            )}
          </div>
          <p className="text-[11.5px] text-[#5C574D] mt-1 leading-snug">
            {hud.activeEvent.description}
          </p>
          {hud.activeEvent.goalLabel && typeof hud.activeEvent.target === 'number' && (
            <div className="mt-2 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#6E695E] font-medium">{hud.activeEvent.goalLabel}</span>
                <span className="font-mono-num font-bold text-[#2B2A27]">
                  {Math.min(hud.activeEvent.current ?? 0, hud.activeEvent.target)} /{' '}
                  {hud.activeEvent.target}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={`Progresso do evento: ${hud.activeEvent.goalLabel}`}
                aria-valuemin={0}
                aria-valuemax={hud.activeEvent.target}
                aria-valuenow={Math.min(hud.activeEvent.current ?? 0, hud.activeEvent.target)}
                className="h-2 w-full rounded-full bg-[#EFE9DA] overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${
                    hud.activeEvent.completed ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        ((hud.activeEvent.current ?? 0) / Math.max(1, hud.activeEvent.target)) * 100
                      )
                    )}%`,
                  }}
                />
              </div>
              {hud.activeEvent.completed && (
                <div className="text-[11px] font-bold text-[#15803D] pt-0.5">
                  Meta cumprida! Prêmio entregue no fim do dia.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {hud.missions.length === 0 ? (
        <div className="py-8 text-center">
          <CheckCircle2 className="w-8 h-8 text-[#22A06B] mx-auto mb-2" />
          <p className="text-sm font-bold text-[#2B2A27]">Todas as missões concluídas!</p>
          <p className="text-xs text-[#6E695E] mt-1">
            Parabéns — seu parque atingiu todos os objetivos desta campanha.
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          {hud.missions.map((m) => {
            const pct = Math.min(100, Math.round((m.current / Math.max(1, m.target)) * 100));
            return (
              <div
                key={m.id}
                className={`rounded-xl p-3 border ${
                  m.completed
                    ? 'bg-[#F0FDF4] border-[#86EFAC]'
                    : 'bg-[#FAF6EC] border-[#E6DFCE]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold text-sm text-[#2B2A27] leading-snug">
                    {m.title}
                  </div>
                  <span className="font-mono-num text-[11px] font-bold text-[#15803D] whitespace-nowrap shrink-0">
                    +R$ {m.rewardMoney} · +{m.rewardXp} XP
                  </span>
                </div>

                <p className="text-xs text-[#5C574D] mt-1 leading-snug">{m.description}</p>

                <div className="mt-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#6E695E] font-medium">
                      {m.completed
                        ? 'Concluída!'
                        : `Faltam ${(m.target - Math.min(m.current, m.target)).toLocaleString('pt-BR')} (${pct}%)`}
                    </span>
                    <span className="font-mono-num font-bold text-[#2B2A27]">
                      {Math.min(m.current, m.target).toLocaleString('pt-BR')} /{' '}
                      {m.target.toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`Progresso da missão ${m.title}`}
                    aria-valuemin={0}
                    aria-valuemax={m.target}
                    aria-valuenow={Math.min(m.current, m.target)}
                    aria-valuetext={`${pct}% concluído`}
                    className="h-2 w-full rounded-full bg-[#E6DFCE] overflow-hidden"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-200 ${
                        m.completed ? 'bg-[#16A34A]' : 'bg-[#F2A922]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {m.completed && (
                  <button
                    type="button"
                    aria-label={`Resgatar recompensa da missão ${m.title}: R$ ${m.rewardMoney} e ${m.rewardXp} XP`}
                    onClick={() => onClaimMission(m.id)}
                    className="park-btn mt-2.5 w-full h-10 sm:h-9 rounded-xl bg-[#22A06B] hover:bg-[#1B8759] text-[#FFFDF7] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_2px_0_#146945]"
                  >
                    <Gift className="w-4 h-4" />
                    Resgatar recompensa
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const MissionsPanel = React.memo(MissionsPanelComponent);
