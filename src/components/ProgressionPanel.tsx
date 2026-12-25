import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Crown,
  FlaskConical,
  Lock,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  ALL_RESEARCH_KEYS,
  MAX_PARK_LEVEL,
  PARK_LEVELS,
  RESEARCH_CATALOG,
} from '../game/catalog';
import { HudSnapshot, ResearchKey } from '../game/types';

interface ProgressionPanelProps {
  hud: HudSnapshot;
  onBuyResearch: (key: ResearchKey) => void;
  onActivatePrestige: () => void;
  onClose: () => void;
}

const ProgressionPanelComponent: React.FC<ProgressionPanelProps> = ({
  hud,
  onBuyResearch,
  onActivatePrestige,
  onClose,
}) => {
  const [tab, setTab] = useState<'stars' | 'zones' | 'research'>('stars');
  const [showLevels, setShowLevels] = useState(false);
  const [confirmPrestige, setConfirmPrestige] = useState(false);

  const isMaxLevel = hud.parkLevel >= MAX_PARK_LEVEL || hud.nextLevelXp === null;
  const xpInCurrentLevel = Math.max(0, hud.parkXp - hud.currentLevelMinXp);
  const xpNeededForNext =
    hud.nextLevelXp !== null ? Math.max(1, hud.nextLevelXp - hud.currentLevelMinXp) : 1;
  const progressPct = isMaxLevel
    ? 100
    : Math.min(100, Math.round((xpInCurrentLevel / xpNeededForNext) * 100));

  const activeZonesCount = hud.thematicZones.filter((z) => z.completed).length;

  return (
    <aside
      aria-label="Progressão do parque"
      data-gamepad-scope="panel"
      className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[68dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[368px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(350px,50vw)] landscape-short:p-3 landscape-short:gap-2 landscape-short:z-30 park-panel rounded-2xl landscape-short:rounded-xl p-4 flex flex-col gap-3 pointer-events-auto"
    >
      <div className="w-10 h-1 rounded-full bg-[#D7CEBC] mx-auto -mb-1 sm:hidden landscape-short:hidden shrink-0" aria-hidden="true" />
      {/* Header */}
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27] flex items-center gap-1.5 flex-wrap">
            <Award className="w-4.5 h-4.5 text-[#D97706] shrink-0" />
            <span>Nível {hud.parkLevel} · ★ {hud.parkStars}/5</span>
            {hud.prestigeCount > 0 && (
              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#B45309] border border-[#FCD34D]">
                Prestígio {hud.prestigeCount}
              </span>
            )}
          </h2>
          <p className="text-xs text-[#6E695E] mt-0.5 truncate">{hud.parkLevelTitle}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel de progressão"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 3 Clean Tabs */}
      <div role="tablist" aria-label="Estrelas, zonas e pesquisas" className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#EFE9DA] shrink-0">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'stars'}
          data-gamepad-tab
          data-gamepad-tab-active={tab === 'stars' ? 'true' : 'false'}
          onClick={() => setTab('stars')}
          className={`park-btn h-9 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center justify-center gap-1 transition-colors ${
            tab === 'stars'
              ? 'bg-[#FFFDF7] text-[#2B2A27] shadow-xs'
              : 'text-[#5C574D] hover:text-[#2B2A27]'
          }`}
        >
          <Star className="w-3.5 h-3.5 text-[#D97706]" />
          <span>5 Estrelas</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'zones'}
          data-gamepad-tab
          data-gamepad-tab-active={tab === 'zones' ? 'true' : 'false'}
          onClick={() => setTab('zones')}
          className={`park-btn h-9 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center justify-center gap-1 transition-colors ${
            tab === 'zones'
              ? 'bg-[#FFFDF7] text-[#2B2A27] shadow-xs'
              : 'text-[#5C574D] hover:text-[#2B2A27]'
          }`}
        >
          <Compass className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>Zonas ({activeZonesCount}/4)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'research'}
          data-gamepad-tab
          data-gamepad-tab-active={tab === 'research' ? 'true' : 'false'}
          onClick={() => setTab('research')}
          className={`park-btn h-9 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center justify-center gap-1 transition-colors ${
            tab === 'research'
              ? 'bg-[#FFFDF7] text-[#2B2A27] shadow-xs'
              : 'text-[#5C574D] hover:text-[#2B2A27]'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5 text-[#2563EB]" />
          <span>Pesquisas</span>
        </button>
      </div>

      <div className="overflow-y-auto touch-scroll-y pr-0.5 space-y-2.5 min-h-0 flex-1">
        {tab === 'stars' && (
          <>
            {/* Prestige Banner */}
            {hud.prestigeCount > 0 && (
              <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#92400E] inline-flex items-center gap-1.5">
                  <Crown className="w-4 h-4 text-[#D97706]" />
                  Bônus de Prestígio Ativo
                </span>
                <span className="font-mono-num font-extrabold text-[#B45309]">
                  +{hud.prestigeCount * 15}% Receita & XP
                </span>
              </div>
            )}

            {hud.parkStars >= 5 && hud.gameMode === 'career' && (
              <div className="rounded-xl bg-[#FEF3C7] border-2 border-[#F59E0B] p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-[#B45309] shrink-0" />
                  <div>
                    <div className="text-xs font-extrabold text-[#78350F]">
                      Parque Lendário 5 Estrelas!
                    </div>
                    <div className="text-[11px] text-[#92400E]">
                      Inicie uma Nova Temporada com +15% permanente de receita e XP (e +R$ 500 iniciais).
                    </div>
                  </div>
                </div>
                {!confirmPrestige ? (
                  <button
                    type="button"
                    onClick={() => setConfirmPrestige(true)}
                    className="park-btn w-full h-9 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs cursor-pointer"
                  >
                    Ativar Prestígio (Nova Temporada)
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onActivatePrestige();
                        setConfirmPrestige(false);
                      }}
                      className="park-btn flex-1 h-9 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-xs cursor-pointer"
                    >
                      Confirmar Reinício +15%
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmPrestige(false)}
                      className="park-btn h-9 px-3 rounded-xl bg-white text-[#2B2A27] font-semibold text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 5-Star Roadmap */}
            {hud.starTiers.map((tier) => {
              const isNextTarget = !tier.unlocked && tier.stars === hud.parkStars + 1;
              return (
                <div
                  key={tier.stars}
                  className={`rounded-xl border p-3 ${
                    tier.unlocked
                      ? 'bg-[#F0FDF4] border-[#86EFAC]'
                      : isNextTarget
                        ? 'bg-[#FFF7E2] border-[#EAB308]'
                        : 'bg-[#F8F3E8] border-[#E6DFCE]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-[#2B2A27]">
                      <span className="text-[#D97706] tracking-tight">
                        {'★'.repeat(tier.stars)}
                        <span className="text-[#D6CFC0]">{'★'.repeat(5 - tier.stars)}</span>
                      </span>
                      <span>{tier.title}</span>
                    </div>
                    {tier.unlocked ? (
                      <span className="text-[10.5px] font-bold text-[#15803D] inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Conquistada
                      </span>
                    ) : (
                      <span className="text-[10.5px] font-semibold text-[#6E695E]">
                        {isNextTarget ? 'Objetivo Atual' : 'Bloqueada'}
                      </span>
                    )}
                  </div>

                  <div className="mt-2 space-y-1">
                    {tier.criteria.map((c) => (
                      <div
                        key={c.label}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span
                          className={`inline-flex items-center gap-1.5 ${
                            c.met ? 'text-[#15803D] font-semibold' : 'text-[#5C574D]'
                          }`}
                        >
                          {c.met ? (
                            <CheckCircle2 className="w-3 h-3 text-[#16A34A] shrink-0" />
                          ) : (
                            <span className="w-3 h-3 rounded-full border border-[#B8AF9C] inline-block shrink-0" />
                          )}
                          {c.label}
                        </span>
                        <span className="font-mono-num font-bold text-[#2B2A27] shrink-0">
                          {c.currentText}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Compact XP & Levels Section */}
            <div className="rounded-xl bg-[#F8F3E8] border border-[#E6DFCE] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#2B2A27] inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#D97706]" />
                  XP do Parque (Nv. {hud.parkLevel})
                </span>
                <span className="font-mono-num font-bold text-[#B45309]">
                  {isMaxLevel
                    ? `${hud.parkXp} XP · Máx`
                    : `${hud.parkXp} / ${hud.nextLevelXp} XP`}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Progresso de XP para o próximo nível"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPct}
                aria-valuetext={`${progressPct}% do caminho para o nível ${hud.parkLevel + 1}`}
                className="h-2 w-full rounded-full bg-[#E5DEC9] overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-[#F59E0B] transition-[width] duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <button
                type="button"
                aria-expanded={showLevels}
                onClick={() => setShowLevels((v) => !v)}
                className="w-full pt-1 flex items-center justify-between text-[11px] font-bold text-[#5C574D] hover:text-[#2B2A27] cursor-pointer"
              >
                <span>Ver desbloqueios por nível ({PARK_LEVELS.length} níveis)</span>
                {showLevels ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showLevels && (
                <div className="space-y-2 pt-1">
                  {PARK_LEVELS.map((lvl) => {
                    const unlocked = hud.parkLevel >= lvl.level;
                    const isCurrent = hud.parkLevel === lvl.level;
                    return (
                      <div
                        key={lvl.level}
                        className={`rounded-lg border p-2.5 ${
                          isCurrent
                            ? 'bg-[#FFF7E2] border-[#EAB308]'
                            : unlocked
                              ? 'bg-[#FFFDF7] border-[#E6DFCE]'
                              : 'bg-[#F5F2EA]/75 border-[#E6DFCE]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#2B2A27] inline-flex items-center gap-1.5">
                            {unlocked ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                            ) : (
                              <Lock className="w-3.5 h-3.5 text-[#8A8375]" />
                            )}
                            Nv. {lvl.level} — {lvl.title}
                          </span>
                          <span className="font-mono-num text-[10px] text-[#6E695E]">
                            {lvl.minXp} XP
                          </span>
                        </div>
                        <ul className="mt-1 space-y-0.5 pl-5 list-disc text-[11px] text-[#4A4740]">
                          {lvl.unlocks.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'zones' && (
          <>
            <p className="text-[11px] text-[#5C574D] px-0.5">
              Agrupe construções compatíveis próximas umas das outras para ativar bônus permanentes de conjunto!
            </p>
            {hud.thematicZones.map((zone) => (
              <div
                key={zone.id}
                className={`rounded-xl border p-3 space-y-1.5 ${
                  zone.completed
                    ? 'bg-[#F0FDF4] border-[#86EFAC]'
                    : 'bg-[#FAF6EC] border-[#E6DFCE]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-[#2B2A27]">{zone.name}</span>
                  <span
                    className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
                      zone.completed
                        ? 'bg-[#16A34A] text-white'
                        : 'bg-[#EFE9DA] text-[#5C574D]'
                    }`}
                  >
                    {zone.completed ? 'Ativa!' : 'Pendente'}
                  </span>
                </div>
                <p className="text-[11.5px] text-[#5C574D] leading-snug">{zone.description}</p>
                <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                  <span className="font-semibold text-[#15803D]">{zone.bonusLabel}</span>
                </div>
                {!zone.completed && (
                  <div className="text-[11px] font-mono-num font-semibold text-[#8A6D2B] pt-0.5">
                    Falta: {zone.progressText}
                  </div>
                )}
              </div>
            ))}
          </>
        )}

        {tab === 'research' && (
          <>
            <p className="text-[11px] text-[#5C574D] px-0.5">
              Invista o lucro do parque em melhorias avançadas permanentes.
            </p>
            {ALL_RESEARCH_KEYS.map((key) => {
              const def = RESEARCH_CATALOG[key];
              const lvl = hud.research[key] ?? 0;
              const isMax = lvl >= def.maxLevel;
              const nextCost = isMax ? 0 : def.costs[lvl];
              const canAfford = !isMax && hud.money >= nextCost;

              return (
                <div
                  key={key}
                  className="rounded-xl bg-[#FAF6EC] border border-[#E6DFCE] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-[#2B2A27]">{def.name}</div>
                      <p className="text-[11.5px] text-[#5C574D] leading-snug mt-0.5">
                        {def.description}
                      </p>
                    </div>
                    <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#EFE9DA] text-[#2B2A27] shrink-0">
                      Nv. {lvl}/{def.maxLevel}
                    </span>
                  </div>

                  <div className="text-[11px] font-semibold text-[#2563EB]">
                    {def.effectPerLevel}
                  </div>

                  <button
                    type="button"
                    disabled={isMax || !canAfford}
                    onClick={() => onBuyResearch(key)}
                    className={`park-btn w-full h-9 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      isMax
                        ? 'bg-[#DCFCE7] text-[#15803D] cursor-default'
                        : canAfford
                          ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-[0_2px_0_#1E40AF]'
                          : 'bg-[#E5DEC9] text-[#8A8375] cursor-not-allowed'
                    }`}
                  >
                    {isMax
                      ? 'Pesquisa no Nível Máximo'
                      : `Pesquisar Nv. ${lvl + 1} · R$ ${nextCost.toLocaleString('pt-BR')}`}
                  </button>
                </div>
              );
            })}
          </>
        )}
      </div>
    </aside>
  );
};

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const ProgressionPanel = React.memo(ProgressionPanelComponent);
