import React, { useState } from 'react';
import {
  ArrowUpCircle,
  Check,
  HardHat,
  Lock,
  PackageCheck,
  Sparkles,
  UserMinus,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { SERVICE_UPGRADES_CATALOG, STAFF_CATALOG } from '../game/catalog';
import { HudSnapshot, ServiceUpgradeKey, StaffRole } from '../game/types';

interface StaffAndUpgradesPanelProps {
  hud: HudSnapshot;
  onClose: () => void;
  onHireStaff: (role: StaffRole) => void;
  onFireStaff: (id: string) => void;
  onUpgradeService: (key: ServiceUpgradeKey) => void;
}

const StaffAndUpgradesPanelComponent: React.FC<StaffAndUpgradesPanelProps> = ({
  hud,
  onClose,
  onHireStaff,
  onFireStaff,
  onUpgradeService,
}) => {
  const [tab, setTab] = useState<'staff' | 'upgrades'>('staff');
  const [confirmFireId, setConfirmFireId] = useState<string | null>(null);

  const roles: StaffRole[] = ['janitor', 'mechanic', 'stocker'];
  const upgradeKeys: ServiceUpgradeKey[] = ['logistics', 'maintenance', 'training'];

  const roleCount = (role: StaffRole) => hud.staff.filter((s) => s.role === role).length;

  return (
    <aside
      aria-label="Equipe e serviços"
      data-gamepad-scope="panel"
      className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[66dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[348px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(340px,50vw)] landscape-short:p-3 landscape-short:gap-2 landscape-short:z-30 park-panel rounded-2xl landscape-short:rounded-xl p-4 flex flex-col gap-3 pointer-events-auto"
    >
      <div className="w-10 h-1 rounded-full bg-[#D7CEBC] mx-auto -mb-1 sm:hidden landscape-short:hidden shrink-0" aria-hidden="true" />
      {/* Header */}
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div>
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27] flex items-center gap-1.5">
            <HardHat className="w-4.5 h-4.5 text-[#2563EB]" />
            Equipe e Serviços
          </h2>
          <p className="text-xs text-[#6E695E] mt-0.5">
            {hud.staff.length} {hud.staff.length === 1 ? 'funcionário' : 'funcionários'} · Salários:{' '}
            <span className="font-mono-num font-bold text-[#B45309]">
              R$ {hud.dailyStaffWages}/dia
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel de equipe"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Clean Segmented Tabs */}
      <div role="tablist" aria-label="Equipe e upgrades" className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EFE9DA] shrink-0">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'staff'}
          data-gamepad-tab
          data-gamepad-tab-active={tab === 'staff' ? 'true' : 'false'}
          onClick={() => setTab('staff')}
          className={`park-btn h-10 sm:h-9 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
            tab === 'staff'
              ? 'bg-[#FFFDF7] text-[#2B2A27] shadow-xs'
              : 'text-[#5C574D] hover:text-[#2B2A27]'
          }`}
        >
          Funcionários ({hud.staff.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'upgrades'}
          data-gamepad-tab
          data-gamepad-tab-active={tab === 'upgrades' ? 'true' : 'false'}
          onClick={() => setTab('upgrades')}
          className={`park-btn h-10 sm:h-9 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
            tab === 'upgrades'
              ? 'bg-[#FFFDF7] text-[#2B2A27] shadow-xs'
              : 'text-[#5C574D] hover:text-[#2B2A27]'
          }`}
        >
          Upgrades de Serviços
        </button>
      </div>

      {/* Tab Body */}
      <div className="overflow-y-auto touch-scroll-y pr-0.5 space-y-2.5 min-h-0 flex-1">
        {tab === 'staff' ? (
          <>
            {roles.map((role) => {
              const def = STAFF_CATALOG[role];
              const count = roleCount(role);
              const isLocked = hud.parkLevel < def.unlockLevel;
              const canAfford = !isLocked && hud.money >= def.hireCost;
              const RoleIcon =
                role === 'mechanic'
                  ? Wrench
                  : role === 'stocker'
                    ? PackageCheck
                    : Sparkles;

              return (
                <div
                  key={role}
                  className={`rounded-xl border p-3 flex flex-col gap-2 ${
                    isLocked
                      ? 'bg-[#F4F0E6]/80 border-[#E6DFCE]'
                      : 'bg-[#F8F3E8] border-[#E6DFCE]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <span
                        className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-white shrink-0 mt-0.5 ${
                          isLocked ? 'opacity-50' : ''
                        }`}
                        style={{ backgroundColor: def.uniformColor }}
                      >
                        <RoleIcon className="w-4 h-4" />
                      </span>
                      <div>
                        <div className="text-xs font-bold text-[#2B2A27]">
                          {def.title}{' '}
                          <span className="font-mono-num text-[#6E695E] font-semibold">
                            · {count} {count === 1 ? 'ativo' : 'ativos'}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-[#5C574D] mt-0.5">
                          {def.description}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-mono-num font-semibold text-[#6E695E]">
                      Salário: R$ {def.dailyWage}/dia
                    </span>
                    {isLocked ? (
                      <div className="h-8 px-2.5 rounded-lg bg-[#EFE9DA] text-[#8A6D3B] text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                        <Lock className="w-3 h-3" />
                        Desbloqueia no Nv. {def.unlockLevel}
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Contratar ${def.title} por R$ ${def.hireCost}, salário de R$ ${def.dailyWage} por dia`}
                        onClick={() => onHireStaff(role)}
                        disabled={!canAfford}
                        className="park-btn h-10 sm:h-8 px-3 rounded-lg bg-[#22A06B] hover:bg-[#1B8759] disabled:opacity-45 text-[#FFFDF7] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Contratar (R$ {def.hireCost})
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Active Staff Roster */}
            {hud.staff.length > 0 && (
              <div className="pt-2 border-t border-[#E6DFCE] space-y-1.5">
                <div className="text-xs font-bold text-[#4A4740]">Equipe contratada</div>
                {hud.staff.map((member) => {
                  const def = STAFF_CATALOG[member.role];
                  return (
                    <div
                      key={member.id}
                      className="rounded-lg bg-[#FFFDF7] border border-[#E6DFCE] px-2.5 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#2B2A27] truncate">
                          {member.name}{' '}
                          <span className="font-normal text-[#6E695E]">· {def.title}</span>
                        </div>
                        <div className="text-[11px] text-[#5C574D] truncate">
                          {member.taskLabel} ({member.tasksCompleted} feitos)
                        </div>
                      </div>
                      {confirmFireId === member.id ? (
                        <span className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onFireStaff(member.id);
                              setConfirmFireId(null);
                            }}
                            aria-label={`Confirmar demissão de ${member.name}`}
                            className="park-btn h-9 sm:h-8 px-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-bold cursor-pointer"
                          >
                            Demitir
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmFireId(null)}
                            aria-label={`Cancelar demissão de ${member.name}`}
                            className="park-btn h-9 sm:h-8 px-2 rounded-lg bg-[#EFE9DA] text-[#2B2A27] text-[11px] font-semibold cursor-pointer"
                          >
                            Não
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmFireId(member.id)}
                          title={`Demitir ${member.name}`}
                          aria-label={`Demitir ${member.name}, ${def.title}`}
                          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg bg-[#FEE2E2] hover:bg-[#FECACA] text-[#B91C1C] inline-flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            {upgradeKeys.map((key) => {
              const def = SERVICE_UPGRADES_CATALOG[key];
              const level = hud.serviceUpgrades[key];
              const isLocked = hud.parkLevel < def.unlockLevel;
              const isMax = level >= 3;
              const nextCost = isMax ? 0 : def.costs[level];
              const canAfford = !isLocked && !isMax && hud.money >= nextCost;

              return (
                <div
                  key={key}
                  className={`rounded-xl border p-3 flex flex-col gap-2 ${
                    isLocked
                      ? 'bg-[#F4F0E6]/80 border-[#E6DFCE]'
                      : 'bg-[#F8F3E8] border-[#E6DFCE]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#2B2A27]">{def.name}</div>
                      <p className="text-[11px] leading-snug text-[#5C574D] mt-0.5">
                        {def.description}
                      </p>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-[#2563EB] whitespace-nowrap shrink-0">
                      Nv. {level}/3
                    </span>
                  </div>

                  {/* 3-step level progress indicator */}
                  <div className="grid grid-cols-3 gap-1">
                    {[1, 2, 3].map((step) => (
                      <div
                        key={step}
                        className={`h-1.5 rounded-full ${
                          step <= level ? 'bg-[#2563EB]' : 'bg-[#E2DAC8]'
                        }`}
                      />
                    ))}
                  </div>

                  {level > 0 && (
                    <div className="text-[11px] font-semibold text-[#15803D]">
                      Ativo: {def.levelSummaries[level - 1]}
                    </div>
                  )}

                  {isLocked ? (
                    <div className="h-9 rounded-lg bg-[#EFE9DA] text-[#8A6D3B] text-xs font-bold inline-flex items-center justify-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      Desbloqueia no Nível {def.unlockLevel}
                    </div>
                  ) : isMax ? (
                    <div className="h-8 rounded-lg bg-[#DCFCE7] text-[#15803D] text-xs font-bold inline-flex items-center justify-center gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      Nível Máximo
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Comprar ${def.name} nível ${level + 1} por R$ ${nextCost}: ${def.levelSummaries[level]}`}
                      onClick={() => onUpgradeService(key)}
                      disabled={!canAfford}
                      className="park-btn w-full h-10 sm:h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-[#FFFDF7] text-xs font-bold inline-flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          Nv. {level + 1}: {def.levelSummaries[level]}
                        </span>
                      </span>
                      <span className="font-mono-num shrink-0">R$ {nextCost}</span>
                    </button>
                  )}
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
export const StaffAndUpgradesPanel = React.memo(StaffAndUpgradesPanelComponent);
