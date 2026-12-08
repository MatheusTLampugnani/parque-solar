import React from 'react';
import { TrendingDown, TrendingUp, X } from 'lucide-react';
import { DailyFinanceRecord, HudSnapshot } from '../game/types';

interface FinancePanelProps {
  hud: HudSnapshot;
  onClose: () => void;
}

function getRecordTotals(r: DailyFinanceRecord): {
  income: number;
  expense: number;
  net: number;
} {
  const income =
    Math.round(r.entranceIncome) +
    Math.round(r.rideIncome) +
    Math.round(r.shopIncome) +
    Math.round(r.bonusIncome);
  const expense =
    Math.round(r.upkeepExpense) +
    Math.round(r.staffWages) +
    Math.round(r.repairAndRestockExpense) +
    Math.round(r.constructionExpense);
  return { income, expense, net: income - expense };
}

export const FinancePanel: React.FC<FinancePanelProps> = ({ hud, onClose }) => {
  const today = hud.currentDayFinance;
  const totals = getRecordTotals(today);
  const fixedDailyCost = hud.dailyUpkeep + hud.dailyStaffWages;

  const chartDays = [...hud.financeHistory.slice(-7), today];
  const maxAbsNet = Math.max(
    150,
    ...chartDays.map((d) => Math.abs(getRecordTotals(d).net))
  );

  return (
    <aside className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[66dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[360px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(340px,50vw)] landscape-short:p-3 landscape-short:z-30 overflow-y-auto touch-scroll-y park-panel rounded-2xl landscape-short:rounded-xl p-4 pointer-events-auto">
      <div className="w-10 h-1 rounded-full bg-[#D7CEBC] mx-auto mb-2.5 sm:hidden landscape-short:hidden" aria-hidden="true" />
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E6DFCE]">
        <div>
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27]">
            Finanças do Parque
          </h2>
          <p className="text-xs text-[#6E695E] mt-0.5">
            Dia {hud.day} · Custo fixo diário:{' '}
            <span className="font-mono-num font-bold text-[#B45309]">
              R$ {fixedDailyCost.toLocaleString('pt-BR')}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar finanças"
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Today's Headline Balance */}
      <div className="mt-3 rounded-xl bg-[#F5EFE2] p-3 flex items-center justify-between">
        <div>
          <div className="text-[11px] font-semibold text-[#6E695E]">Saldo do dia</div>
          <div
            className={`font-mono-num text-xl font-bold flex items-center gap-1.5 ${
              totals.net >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
            }`}
          >
            {totals.net >= 0 ? (
              <TrendingUp className="w-4 h-4" />
            ) : (
              <TrendingDown className="w-4 h-4" />
            )}
            <span>
              {totals.net >= 0 ? '+' : '-'}R$ {Math.abs(totals.net).toLocaleString('pt-BR')}
            </span>
          </div>
        </div>
        <div className="text-right text-xs">
          <div className="text-[#15803D] font-mono-num font-semibold">
            +R$ {totals.income.toLocaleString('pt-BR')}
          </div>
          <div className="text-[#DC2626] font-mono-num font-semibold">
            -R$ {totals.expense.toLocaleString('pt-BR')}
          </div>
        </div>
      </div>

      {/* Income Breakdown */}
      <div className="mt-3 pt-2.5 border-t border-[#E6DFCE] space-y-1.5 text-xs">
        <div className="font-bold text-[#2B2A27] mb-1">Receitas de hoje</div>
        <Row label="Ingressos na entrada" value={today.entranceIncome} tone="positive" />
        <Row label="Atrações" value={today.rideIncome} tone="positive" />
        <Row label="Lojas e serviços" value={today.shopIncome} tone="positive" />
        <Row label="Missões, eventos e prêmios" value={today.bonusIncome} tone="positive" />
      </div>

      {/* Expense Breakdown */}
      <div className="mt-3 pt-2.5 border-t border-[#E6DFCE] space-y-1.5 text-xs">
        <div className="font-bold text-[#2B2A27] mb-1">Despesas de hoje</div>
        <Row label="Manutenção das estruturas" value={today.upkeepExpense} tone="negative" />
        <Row label="Salários da equipe" value={today.staffWages} tone="negative" />
        <Row label="Reparos e reposição" value={today.repairAndRestockExpense} tone="negative" />
        <Row label="Obras, upgrades e lotes" value={today.constructionExpense} tone="negative" />
      </div>

      {/* Recent Days Profit Bar Chart */}
      <div className="mt-3 pt-2.5 border-t border-[#E6DFCE]">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="font-bold text-[#2B2A27]">Lucro diário recente</span>
          <span className="text-[11px] text-[#6E695E]">Últimos {chartDays.length} dias</span>
        </div>

        <div className="rounded-xl bg-[#FAF6EC] border border-[#E6DFCE] p-2.5">
          <svg
            viewBox="0 0 280 94"
            className="w-full h-[94px] overflow-visible"
            role="img"
            aria-label="Gráfico de saldo diário"
          >
            {/* Zero baseline */}
            <line
              x1="6"
              y1="44"
              x2="274"
              y2="44"
              stroke="#D5CBB7"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
            {chartDays.map((rec, idx) => {
              const { net } = getRecordTotals(rec);
              const count = chartDays.length;
              const slotW = 264 / Math.max(1, count);
              const barW = Math.min(26, slotW * 0.56);
              const cx = 8 + idx * slotW + slotW / 2;
              const barH = Math.max(3, (Math.abs(net) / maxAbsNet) * 34);
              const isPositive = net >= 0;
              const y = isPositive ? 44 - barH : 44;
              const isToday = idx === count - 1;

              return (
                <g key={rec.day}>
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={barH}
                    rx="3"
                    fill={isPositive ? (isToday ? '#16A34A' : '#22A06B') : '#E54D3C'}
                    opacity={isToday ? 1 : 0.82}
                  />
                  <text
                    x={cx}
                    y="89"
                    textAnchor="middle"
                    fill={isToday ? '#2B2A27' : '#7A7468'}
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="9"
                    fontWeight={isToday ? '700' : '500'}
                  >
                    D{rec.day}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </aside>
  );
};

const Row: React.FC<{
  label: string;
  value: number;
  tone: 'positive' | 'negative';
}> = ({ label, value, tone }) => {
  const rounded = Math.round(value);
  return (
    <div className="flex items-center justify-between text-[#5C574D]">
      <span>{label}</span>
      <span
        className={`font-mono-num font-bold ${
          rounded === 0
            ? 'text-[#8A8375]'
            : tone === 'positive'
              ? 'text-[#15803D]'
              : 'text-[#B91C1C]'
        }`}
      >
        {rounded === 0
          ? 'R$ 0'
          : `${tone === 'positive' ? '+' : '-'}R$ ${rounded.toLocaleString('pt-BR')}`}
      </span>
    </div>
  );
};
