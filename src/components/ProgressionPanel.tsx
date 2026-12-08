import React from 'react';
import { Award, CheckCircle2, Lock, Sparkles, X } from 'lucide-react';
import { MAX_PARK_LEVEL, PARK_LEVELS } from '../game/catalog';
import { HudSnapshot } from '../game/types';

interface ProgressionPanelProps {
  hud: HudSnapshot;
  onClose: () => void;
}

export const ProgressionPanel: React.FC<ProgressionPanelProps> = ({ hud, onClose }) => {
  const isMaxLevel = hud.parkLevel >= MAX_PARK_LEVEL || hud.nextLevelXp === null;
  const xpInCurrentLevel = Math.max(0, hud.parkXp - hud.currentLevelMinXp);
  const xpNeededForNext =
    hud.nextLevelXp !== null ? Math.max(1, hud.nextLevelXp - hud.currentLevelMinXp) : 1;
  const progressPct = isMaxLevel
    ? 100
    : Math.min(100, Math.round((xpInCurrentLevel / xpNeededForNext) * 100));

  return (
    <aside className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[66dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[356px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(340px,50vw)] landscape-short:p-3 landscape-short:gap-2 landscape-short:z-30 park-panel rounded-2xl landscape-short:rounded-xl p-4 flex flex-col gap-3 pointer-events-auto">
      <div className="w-10 h-1 rounded-full bg-[#D7CEBC] mx-auto -mb-1 sm:hidden landscape-short:hidden shrink-0" aria-hidden="true" />
      {/* Header */}
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div>
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27] flex items-center gap-1.5">
            <Award className="w-4.5 h-4.5 text-[#D97706]" />
            Nível {hud.parkLevel} · {hud.parkLevelTitle}
          </h2>
          <p className="text-xs text-[#6E695E] mt-0.5">
            Evolua o parque para desbloquear novas atrações, serviços e equipe.
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel de progressão"
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* XP Progress Card */}
      <div className="rounded-xl bg-[#F8F3E8] border border-[#E6DFCE] p-3 space-y-2 shrink-0">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-[#2B2A27]">Experiência do Parque</span>
          <span className="font-mono-num font-bold text-[#B45309]">
            {isMaxLevel
              ? `${hud.parkXp} XP · Máximo`
              : `${hud.parkXp} / ${hud.nextLevelXp} XP`}
          </span>
        </div>

        <div className="h-2.5 w-full rounded-full bg-[#E5DEC9] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#F59E0B] transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C574D]">
          <span className="inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#D97706] shrink-0" />
            Entradas, passeios, vendas e boas notas geram XP.
          </span>
          {!isMaxLevel && hud.nextLevelXp !== null && (
            <span className="font-mono-num font-semibold text-[#6E695E] shrink-0">
              Faltam {Math.max(0, hud.nextLevelXp - hud.parkXp)}
            </span>
          )}
        </div>
      </div>

      {/* Levels Roadmap */}
      <div className="overflow-y-auto touch-scroll-y pr-0.5 space-y-2 min-h-0 flex-1">
        {PARK_LEVELS.map((lvl) => {
          const unlocked = hud.parkLevel >= lvl.level;
          const isCurrent = hud.parkLevel === lvl.level;

          return (
            <div
              key={lvl.level}
              className={`rounded-xl border p-3 transition-colors ${
                isCurrent
                  ? 'bg-[#FFF7E2] border-[#EAB308]'
                  : unlocked
                    ? 'bg-[#F8F3E8] border-[#E6DFCE]'
                    : 'bg-[#F5F2EA]/75 border-[#E6DFCE]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {unlocked ? (
                    <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 text-[#8A8375] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-bold truncate ${
                        unlocked ? 'text-[#2B2A27]' : 'text-[#6E695E]'
                      }`}
                    >
                      Nv. {lvl.level} — {lvl.title}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {lvl.rewardMoney > 0 && (
                    <span
                      className={`font-mono-num text-[11px] font-bold ${
                        unlocked ? 'text-[#15803D]' : 'text-[#8A8375]'
                      }`}
                    >
                      +R$ {lvl.rewardMoney.toLocaleString('pt-BR')}
                    </span>
                  )}
                  <span className="font-mono-num text-[10.5px] font-semibold text-[#6E695E]">
                    {lvl.minXp} XP
                  </span>
                </div>
              </div>

              <ul className="mt-2 space-y-1 pl-6 list-disc text-[11.5px] leading-snug">
                {lvl.unlocks.map((item) => (
                  <li
                    key={item}
                    className={unlocked ? 'text-[#3D3A34]' : 'text-[#7A7468]'}
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
