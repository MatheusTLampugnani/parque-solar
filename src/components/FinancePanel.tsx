import React, { useState } from 'react';
import { Minus, Plus, Sparkles, TrendingDown, TrendingUp, X } from 'lucide-react';
import { ENTRANCE_PRICE_MAX, ENTRANCE_PRICE_MIN, getPriceFairnessLabel } from '../game/catalog';
import { BuildableKind, DailyFinanceRecord, HudSnapshot } from '../game/types';

interface FinancePanelProps {
  hud: HudSnapshot;
  fairEntrancePrice: number;
  onChangeEntrancePrice: (newPrice: number) => void;
  onChangeGroupPrice: (kind: BuildableKind, newPrice: number) => void;
  onApplyFairPricesAll: () => void;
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

const FinancePanelComponent: React.FC<FinancePanelProps> = ({
  hud,
  fairEntrancePrice,
  onChangeEntrancePrice,
  onChangeGroupPrice,
  onApplyFairPricesAll,
  onClose,
}) => {
  const [tab, setTab] = useState<'summary' | 'prices'>('summary');
  const today = hud.currentDayFinance;
  const totals = getRecordTotals(today);
  const fixedDailyCost = hud.dailyUpkeep + hud.dailyStaffWages;

  const rideGroups = hud.priceGroups.filter((g) => g.category === 'ride');
  const shopGroups = hud.priceGroups.filter((g) => g.category === 'shop');
  const entranceTone = getPriceFairnessLabel(hud.entrancePrice, fairEntrancePrice);

  const chartDays = [...hud.financeHistory.slice(-7), today];
  const maxAbsNet = Math.max(
    150,
    ...chartDays.map((d) => Math.abs(getRecordTotals(d).net))
  );

  return (
    <aside
      aria-label="Finanças do parque"
      data-gamepad-scope="panel"
      className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[66dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[360px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(340px,50vw)] landscape-short:p-3 landscape-short:z-30 overflow-y-auto touch-scroll-y park-panel rounded-2xl landscape-short:rounded-xl p-4 pointer-events-auto"
    >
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
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Switcher: Resumo | Preços */}
      <div role="tablist" aria-label="Resumo e preços" className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-[#EFE9DA] p-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'summary'}
          data-gamepad-tab
          data-gamepad-tab-active={tab === 'summary' ? 'true' : 'false'}
          onClick={() => setTab('summary')}
          className={`park-btn h-8 rounded-lg text-xs font-bold cursor-pointer ${
            tab === 'summary'
              ? 'bg-[#FFFDF7] text-[#2B2A27] shadow-xs'
              : 'text-[#6E695E] hover:text-[#2B2A27]'
          }`}
        >
          Resumo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'prices'}
          data-gamepad-tab
          data-gamepad-tab-active={tab === 'prices' ? 'true' : 'false'}
          onClick={() => setTab('prices')}
          className={`park-btn h-8 rounded-lg text-xs font-bold cursor-pointer ${
            tab === 'prices'
              ? 'bg-[#FFFDF7] text-[#2B2A27] shadow-xs'
              : 'text-[#6E695E] hover:text-[#2B2A27]'
          }`}
        >
          Preços ({hud.priceGroups.length + 1})
        </button>
      </div>

      {tab === 'prices' ? (
        <div className="mt-3 space-y-3">
          <button
            type="button"
            onClick={onApplyFairPricesAll}
            className="park-btn w-full h-9 rounded-xl bg-[#DCFCE7] hover:bg-[#BBF7D0] border border-[#86EFAC] text-[#15803D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ajustar tudo ao Preço Justo</span>
          </button>

          {/* Entrance Ticket */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#6E695E]">
              Portão Principal
            </div>
            <PriceControlRow
              name="Entrada do Parque"
              count={1}
              price={hud.entrancePrice}
              fairPrice={fairEntrancePrice}
              minPrice={ENTRANCE_PRICE_MIN}
              maxPrice={ENTRANCE_PRICE_MAX}
              tone={entranceTone}
              onChange={onChangeEntrancePrice}
            />
          </div>

          {rideGroups.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-[#E6DFCE]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#6E695E]">
                Atrações ({rideGroups.length})
              </div>
              {rideGroups.map((g) => (
                <PriceControlRow
                  key={g.kind}
                  name={g.name}
                  count={g.count}
                  price={g.price}
                  fairPrice={g.fairPrice}
                  minPrice={g.minPrice}
                  maxPrice={g.maxPrice}
                  dailyRevenue={g.dailyRevenue}
                  tone={getPriceFairnessLabel(g.price, g.fairPrice)}
                  onChange={(p) => onChangeGroupPrice(g.kind, p)}
                />
              ))}
            </div>
          )}

          {shopGroups.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-[#E6DFCE]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#6E695E]">
                Lojas e Serviços ({shopGroups.length})
              </div>
              {shopGroups.map((g) => (
                <PriceControlRow
                  key={g.kind}
                  name={g.name}
                  count={g.count}
                  price={g.price}
                  fairPrice={g.fairPrice}
                  minPrice={g.minPrice}
                  maxPrice={g.maxPrice}
                  dailyRevenue={g.dailyRevenue}
                  tone={getPriceFairnessLabel(g.price, g.fairPrice)}
                  onChange={(p) => onChangeGroupPrice(g.kind, p)}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <>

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
        </>
      )}
    </aside>
  );
};

interface PriceControlRowProps {
  name: string;
  count: number;
  price: number;
  fairPrice: number;
  minPrice: number;
  maxPrice: number;
  dailyRevenue?: number;
  tone: { label: string; tone: 'good' | 'fair' | 'high' };
  onChange: (newPrice: number) => void;
}

const PriceControlRow: React.FC<PriceControlRowProps> = ({
  name,
  count,
  price,
  fairPrice,
  minPrice,
  maxPrice,
  dailyRevenue,
  tone,
  onChange,
}) => {
  const toneColor =
    tone.tone === 'good'
      ? 'text-[#15803D]'
      : tone.tone === 'fair'
        ? 'text-[#B45309]'
        : 'text-[#DC2626]';

  return (
    <div className="rounded-xl bg-[#FAF6EC] border border-[#E6DFCE] px-2.5 py-2 flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-xs font-bold text-[#2B2A27] truncate">
          {name}{' '}
          {count > 1 && (
            <span className="font-mono-num text-[10.5px] font-semibold text-[#6E695E]">
              (×{count})
            </span>
          )}
        </div>
        <div className="text-[10.5px] text-[#6E695E] flex items-center gap-1.5">
          <span>Justo: R$ {fairPrice}</span>
          <span className={`font-semibold ${toneColor}`}>· {tone.label}</span>
          {dailyRevenue !== undefined && dailyRevenue > 0 && (
            <span className="font-mono-num text-[#15803D]">· +R$ {dailyRevenue}</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => onChange(Math.max(minPrice, price - 1))}
          disabled={price <= minPrice}
          aria-label={`Diminuir preço de ${name}, atual R$ ${price}, justo R$ ${fairPrice}`}
          className="park-btn h-8 w-8 sm:h-7 sm:w-7 rounded-lg bg-[#EFE9DA] hover:bg-[#E2DAC7] disabled:opacity-40 text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono-num text-xs font-bold text-[#2B2A27] min-w-[44px] text-center">
          R$ {price}
        </span>
        <button
          type="button"
          onClick={() => onChange(Math.min(maxPrice, price + 1))}
          disabled={price >= maxPrice}
          aria-label={`Aumentar preço de ${name}, atual R$ ${price}, justo R$ ${fairPrice}`}
          className="park-btn h-8 w-8 sm:h-7 sm:w-7 rounded-lg bg-[#EFE9DA] hover:bg-[#E2DAC7] disabled:opacity-40 text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

const Row: React.FC<{
  label: string;
  value: number;
  tone: 'positive' | 'negative';
}> = ({ label, value, tone }) => {
  // Valor com sinal efetivo: despesa negativa (ex.: reembolso de demolição
  // maior que as obras do dia) aparece como crédito, nunca "-R$ -X".
  const signed = Math.round(tone === 'positive' ? value : -value);
  return (
    <div className="flex items-center justify-between text-[#5C574D]">
      <span>{label}</span>
      <span
        className={`font-mono-num font-bold ${
          signed === 0
            ? 'text-[#8A8375]'
            : signed > 0
              ? 'text-[#15803D]'
              : 'text-[#B91C1C]'
        }`}
      >
        {signed === 0
          ? 'R$ 0'
          : `${signed > 0 ? '+' : '-'}R$ ${Math.abs(signed).toLocaleString('pt-BR')}`}
      </span>
    </div>
  );
};

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const FinancePanel = React.memo(FinancePanelComponent);
