import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Eye,
  MapPin,
  Minus,
  Move,
  PackagePlus,
  Plus,
  RotateCw,
  Star,
  Trash2,
  UserMinus,
  Wrench,
  X,
} from 'lucide-react';
import {
  BUILDING_CATALOG,
  ENTRANCE_PRICE_MAX,
  ENTRANCE_PRICE_MIN,
  getBuildingName,
  getBuildingUpgradeCost,
  getEffectiveCapacity,
  getEffectiveFairPrice,
  getPriceFairnessLabel,
  getRepairCostForCondition,
  getRestockCostForStock,
  isRideKind,
  isSceneryKind,
  isShopKind,
  STAFF_CATALOG,
} from '../game/catalog';
import { getVisitorMood } from '../game/reviews';
import {
  BuildingInstance,
  HudSnapshot,
  LandPlotDef,
  StaffMember,
  Visitor,
} from '../game/types';

interface InspectorPanelProps {
  hud: HudSnapshot;
  fairEntrancePrice: number;
  isSelectedPlotAdjacent: boolean;
  onClose: () => void;
  onChangePrice: (buildingId: string, newPrice: number) => void;
  onRepairBuilding: (buildingId: string) => void;
  onRestockBuilding: (buildingId: string) => void;
  onUpgradeBuilding: (buildingId: string) => void;
  onRotateBuilding: (buildingId: string) => void;
  onStartMoveBuilding: (buildingId: string) => void;
  onDemolishBuilding: (buildingId: string) => void;
  onFireStaff: (staffId: string) => void;
  onBuyPlot: (plotId: string) => void;
  followingVisitorId?: string | null;
  onToggleFollowVisitor?: (visitorId: string) => void;
  ridingBuildingId?: string | null;
  onToggleRideCamera?: (buildingId: string) => void;
}

const InspectorPanelComponent: React.FC<InspectorPanelProps> = ({
  hud,
  fairEntrancePrice,
  isSelectedPlotAdjacent,
  onClose,
  onChangePrice,
  onRepairBuilding,
  onRestockBuilding,
  onUpgradeBuilding,
  onRotateBuilding,
  onStartMoveBuilding,
  onDemolishBuilding,
  onFireStaff,
  onBuyPlot,
  followingVisitorId,
  onToggleFollowVisitor,
  ridingBuildingId,
  onToggleRideCamera,
}) => {
  const building = hud.selectedBuilding;
  const visitor = hud.selectedVisitor;
  const staff = hud.selectedStaff;
  const plot = hud.selectedPlot;

  if (!building && !visitor && !staff && !plot) return null;

  return (
    <aside
      aria-label="Detalhes da seleção"
      data-gamepad-scope="panel"
      className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[66dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[312px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(312px,48vw)] landscape-short:p-3 landscape-short:z-30 overflow-y-auto touch-scroll-y park-panel rounded-2xl landscape-short:rounded-xl p-4 pointer-events-auto"
    >
      <div className="w-10 h-1 rounded-full bg-[#D7CEBC] mx-auto mb-2.5 sm:hidden landscape-short:hidden" aria-hidden="true" />
      {building && (
        <BuildingInspector
          building={building}
          hud={hud}
          fairEntrancePrice={fairEntrancePrice}
          onClose={onClose}
          onChangePrice={onChangePrice}
          onRepairBuilding={onRepairBuilding}
          onRestockBuilding={onRestockBuilding}
          onUpgradeBuilding={onUpgradeBuilding}
          onRotateBuilding={onRotateBuilding}
          onStartMoveBuilding={onStartMoveBuilding}
          onDemolishBuilding={onDemolishBuilding}
          isRidingCamera={ridingBuildingId === building.id}
          onToggleRideCamera={onToggleRideCamera}
        />
      )}
      {visitor && (
        <VisitorInspector
          visitor={visitor}
          isFollowing={followingVisitorId === visitor.id}
          onToggleFollow={onToggleFollowVisitor ? () => onToggleFollowVisitor(visitor.id) : undefined}
          onClose={onClose}
        />
      )}
      {staff && <StaffInspector staff={staff} onClose={onClose} onFireStaff={onFireStaff} />}
      {plot && (
        <PlotInspector
          plot={plot}
          money={hud.money}
          parkLevel={hud.parkLevel}
          isAdjacent={isSelectedPlotAdjacent}
          onClose={onClose}
          onBuyPlot={onBuyPlot}
        />
      )}
    </aside>
  );
};

interface BuildingInspectorProps {
  building: BuildingInstance;
  hud: HudSnapshot;
  fairEntrancePrice: number;
  onClose: () => void;
  onChangePrice: (buildingId: string, newPrice: number) => void;
  onRepairBuilding: (buildingId: string) => void;
  onRestockBuilding: (buildingId: string) => void;
  onUpgradeBuilding: (buildingId: string) => void;
  onRotateBuilding: (buildingId: string) => void;
  onStartMoveBuilding: (buildingId: string) => void;
  onDemolishBuilding: (buildingId: string) => void;
  isRidingCamera?: boolean;
  onToggleRideCamera?: (buildingId: string) => void;
}

const BuildingInspector: React.FC<BuildingInspectorProps> = ({
  building,
  hud,
  fairEntrancePrice,
  onClose,
  onChangePrice,
  onRepairBuilding,
  onRestockBuilding,
  onUpgradeBuilding,
  onRotateBuilding,
  onStartMoveBuilding,
  onDemolishBuilding,
  isRidingCamera,
  onToggleRideCamera,
}) => {
  const isEntrance = building.kind === 'entrance';
  const def = building.kind === 'entrance' ? null : BUILDING_CATALOG[building.kind];
  const isRide = isRideKind(building.kind);
  const isShop = isShopKind(building.kind);
  const isScenery = building.kind !== 'entrance' && isSceneryKind(building.kind);
  const isTrashBin = building.kind === 'trash_bin';
  const isPassive = isTrashBin || isScenery;

  const statusInfo = (() => {
    if (isEntrance) return { label: 'Aberta', color: 'text-[#15803D]' };
    if (building.broken) return { label: 'Quebrada', color: 'text-[#DC2626]' };
    if (isShop && building.stock <= 0) return { label: 'Sem estoque', color: 'text-[#D97706]' };
    if (isScenery) {
      return building.connected
        ? { label: 'Valorizando caminhos', color: 'text-[#15803D]' }
        : { label: 'Longe dos caminhos', color: 'text-[#D97706]' };
    }
    if (!building.connected) {
      return {
        label: isTrashBin ? 'Longe dos caminhos' : 'Sem caminho',
        color: 'text-[#D97706]',
      };
    }
    if (isTrashBin) return { label: 'Protegendo área', color: 'text-[#15803D]' };
    return { label: 'Funcionando', color: 'text-[#15803D]' };
  })();

  const minPrice = isEntrance ? ENTRANCE_PRICE_MIN : def!.minPrice;
  const maxPrice = isEntrance ? ENTRANCE_PRICE_MAX : def!.maxPrice;
  const fairPrice =
    building.kind === 'entrance'
      ? fairEntrancePrice
      : getEffectiveFairPrice(building.kind, building.level);
  const fairness = getPriceFairnessLabel(building.price, fairPrice);

  const fairnessTextColor =
    fairness.tone === 'good'
      ? 'text-[#15803D]'
      : fairness.tone === 'fair'
        ? 'text-[#4B473F]'
        : 'text-[#DC2626]';

  const stepAmount = isEntrance || building.kind === 'roller_coaster' ? 2 : 1;
  const [confirmDemolish, setConfirmDemolish] = useState(false);
  useEffect(() => {
    setConfirmDemolish(false);
  }, [building.id]);

  const repairCost =
    building.kind !== 'entrance' && isRide
      ? getRepairCostForCondition(building.kind, building.condition, hud.serviceUpgrades, false)
      : 0;
  const canRepair =
    building.kind !== 'entrance' && isRide && (building.broken || building.condition < 90);

  const restockCost =
    building.kind !== 'entrance' && isShop
      ? getRestockCostForStock(building.kind, building.stock, building.maxStock, hud.serviceUpgrades)
      : 0;
  const canRestock =
    building.kind !== 'entrance' && isShop && building.stock < building.maxStock;

  const upgradeCost =
    building.kind !== 'entrance' ? getBuildingUpgradeCost(building.kind, building.level) : null;
  const effectiveCap =
    building.kind !== 'entrance' ? getEffectiveCapacity(building.kind, building.level) : 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Header + Level + Status */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5">
            <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27]">
              {getBuildingName(building.kind)}
            </h2>
            {(isRide || isShop) && (
              <span className="font-mono-num text-xs font-bold text-[#B45309] inline-flex items-center gap-0.5">
                Nv.{building.level}
                {building.level >= 2 && <Star className="w-3 h-3 fill-[#F2A922] text-[#D97706]" />}
              </span>
            )}
          </div>
          <div className="text-xs mt-0.5 flex items-center gap-1.5">
            <span className="text-[#6E695E]">Status:</span>
            <span className={`font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Alerts */}
      {building.broken && (
        <div className="flex items-start gap-2 rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-2.5 text-xs font-medium text-[#991B1B]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
          <span>Quebrada! Repare manualmente ou contrate um Mecânico na Equipe.</span>
        </div>
      )}

      {!building.broken && isShop && building.stock <= 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-[#FEF3C7] border border-[#F59E0B] p-2.5 text-xs font-medium text-[#92400E]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>Sem estoque! Reabasteça agora ou contrate um Repositor.</span>
        </div>
      )}

      {!isEntrance && !isPassive && !building.connected && (
        <div className="flex items-start gap-2 rounded-xl bg-[#FEF3C7] border border-[#F59E0B] p-2.5 text-xs font-medium text-[#92400E]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>Conecte um caminho ao lado para os visitantes chegarem.</span>
        </div>
      )}

      {/* Price Stepper */}
      {!isPassive && (
        <div className="pt-2 border-t border-[#E6DFCE]">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-semibold text-[#4A4740]">
              {isEntrance ? 'Ingresso do Parque' : 'Preço cobrado'}
            </span>
            <span className={`font-semibold ${fairnessTextColor}`}>
              {fairness.label} (ideal ~R$ {fairPrice})
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 bg-[#F5EFE2] rounded-xl p-1.5">
            <button
              type="button"
              onClick={() => onChangePrice(building.id, building.price - stepAmount)}
              disabled={building.price <= minPrice}
              aria-label={`Diminuir preço de ${getBuildingName(building.kind)}, atual R$ ${building.price}`}
              className="park-btn h-10 w-10 rounded-lg bg-[#FFFDF7] hover:bg-[#EAE1CE] disabled:opacity-40 border border-[#D7CEBC] inline-flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>

            <span className="font-mono-num text-lg font-bold text-[#2B2A27]">
              R$ {building.price}
            </span>

            <button
              type="button"
              onClick={() => onChangePrice(building.id, building.price + stepAmount)}
              disabled={building.price >= maxPrice}
              aria-label={`Aumentar preço de ${getBuildingName(building.kind)}, atual R$ ${building.price}`}
              className="park-btn h-10 w-10 rounded-lg bg-[#FFFDF7] hover:bg-[#EAE1CE] disabled:opacity-40 border border-[#D7CEBC] inline-flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Building Level Upgrade (1 -> 2 -> 3) */}
      {(isRide || isShop) && upgradeCost !== null && (
        <div className="pt-2 border-t border-[#E6DFCE] space-y-1.5">
          <div className="text-[11px] text-[#5C574D]">
            {isRide
              ? `Nível ${building.level + 1}: menos desgaste, +2 vagas, +6 qualidade e ingresso mais valorizado.`
              : `Nível ${building.level + 1}: +${building.level === 1 ? 20 : 30} estoque, atendimento mais rápido e maior valor.`}
          </div>
          <button
            type="button"
            onClick={() => onUpgradeBuilding(building.id)}
            disabled={hud.money < upgradeCost}
            className="park-btn w-full h-10 rounded-xl bg-[#D97706] hover:bg-[#B45309] disabled:opacity-45 text-[#FFFDF7] font-semibold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowUpCircle className="w-4 h-4" />
            Evoluir para Nível {building.level + 1} (R$ {upgradeCost})
          </button>
        </div>
      )}

      {/* Ride Quality, Condition & Repair */}
      {isRide && def && (
        <div className="pt-2 border-t border-[#E6DFCE] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#5C574D]">Qualidade da atração</span>
            <span className="font-mono-num font-bold text-[#2B2A27]">{building.quality}/100</span>
          </div>
          <ProgressBar
            label="Condição (desgaste)"
            value={Math.round(building.condition)}
            max={100}
            suffix="%"
          />
          {canRepair && (
            <button
              type="button"
              onClick={() => onRepairBuilding(building.id)}
              disabled={hud.money < repairCost}
              className="park-btn w-full h-10 sm:h-9 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-[#FFFDF7] font-semibold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              Reparar agora (R$ {repairCost})
            </button>
          )}
        </div>
      )}

      {/* Shop Stock & Restock */}
      {isShop && def && (
        <div className="pt-2 border-t border-[#E6DFCE] space-y-2">
          <ProgressBar
            label="Estoque disponível"
            value={building.stock}
            max={building.maxStock}
            suffix={`/${building.maxStock}`}
          />
          {canRestock && (
            <button
              type="button"
              onClick={() => onRestockBuilding(building.id)}
              disabled={hud.money < restockCost}
              className="park-btn w-full h-10 sm:h-9 rounded-xl bg-[#22A06B] hover:bg-[#1B8759] disabled:opacity-50 text-[#FFFDF7] font-semibold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              Reabastecer agora (R$ {restockCost})
            </button>
          )}
        </div>
      )}

      {isPassive && def && (
        <div className="pt-2 border-t border-[#E6DFCE] space-y-2.5">
          <p className="text-xs text-[#5C574D] leading-relaxed">{def.description}</p>
          {isScenery && (
            <div className="grid grid-cols-2 gap-y-2 gap-x-3 pt-2 border-t border-[#E6DFCE] text-xs">
              <div>
                <div className="text-[#6E695E]">Beleza</div>
                <div className="font-mono-num font-bold text-sm text-[#15803D]">
                  +{def.beautyValue ?? 0}
                </div>
              </div>
              <div>
                <div className="text-[#6E695E]">Raio de efeito</div>
                <div className="font-mono-num font-bold text-sm text-[#2B2A27]">
                  {def.coverageRadius ?? 0} blocos
                </div>
              </div>
              <div>
                <div className="text-[#6E695E]">Manutenção / dia</div>
                <div className="font-mono-num font-bold text-sm text-[#B45309]">
                  R$ {def.upkeepPerDay}
                </div>
              </div>
              <div>
                <div className="text-[#6E695E]">Paisagismo</div>
                <div className="font-mono-num font-bold text-sm text-[#15803D]">
                  {hud.sceneryScore}/100
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Key Metrics */}
      {!isPassive && (
        <div className="grid grid-cols-2 gap-y-2 gap-x-3 pt-2 border-t border-[#E6DFCE] text-xs">
          <div>
            <div className="text-[#6E695E]">Faturamento do dia</div>
            <div className="font-mono-num font-bold text-sm text-[#15803D]">
              R$ {building.dailyRevenue.toLocaleString('pt-BR')}
            </div>
          </div>
          <div>
            <div className="text-[#6E695E]">Receita total</div>
            <div className="font-mono-num font-bold text-sm text-[#2B2A27]">
              R$ {building.totalRevenue.toLocaleString('pt-BR')}
            </div>
          </div>

          {isRide && def && (
            <>
              <div>
                <div className="text-[#6E695E]">Fila atual</div>
                <div className="font-mono-num font-bold text-sm text-[#2B2A27]">
                  {building.queue.length} / {def.maxQueue}
                </div>
              </div>
              <div>
                <div className="text-[#6E695E]">Na atração</div>
                <div className="font-mono-num font-bold text-sm text-[#2B2A27]">
                  {building.currentRiders.length} / {effectiveCap}
                </div>
              </div>
            </>
          )}

          {!isRide && !isEntrance && def && (
            <>
              <div>
                <div className="text-[#6E695E]">Atendimentos</div>
                <div className="font-mono-num font-bold text-sm text-[#2B2A27]">
                  {building.totalUses}
                </div>
              </div>
              <div>
                <div className="text-[#6E695E]">Manutenção / dia</div>
                <div className="font-mono-num font-bold text-sm text-[#B45309]">
                  R$ {def.upkeepPerDay}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Ride 3D First-Person Camera */}
      {isRide && building.connected && !building.broken && onToggleRideCamera && (
        <button
          type="button"
          aria-pressed={Boolean(isRidingCamera)}
          onClick={() => onToggleRideCamera(building.id)}
          className={`park-btn w-full h-10 sm:h-9 rounded-xl font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer border ${
            isRidingCamera
              ? 'bg-[#DC2626] text-white border-[#B91C1C]'
              : 'bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          {isRidingCamera ? 'Sair da Câmera no Brinquedo' : 'Andar no Brinquedo (3D)'}
        </button>
      )}

      {/* Park Rating Breakdown when viewing Entrance */}
      {isEntrance && (
        <div className="pt-2 border-t border-[#E6DFCE] space-y-1.5 text-xs">
          <div className="font-semibold text-[#4A4740]">
            Nota de Satisfação ({hud.parkRating}/100)
          </div>
          <div className="flex justify-between text-[#5C574D]">
            <span>Atrações e qualidade</span>
            <span className="font-mono-num font-bold text-[#2B2A27]">
              {hud.ratingBreakdown.rides}/35
            </span>
          </div>
          <div className="flex justify-between text-[#5C574D]">
            <span>Necessidades e humor</span>
            <span className="font-mono-num font-bold text-[#2B2A27]">
              {hud.ratingBreakdown.needs}/35
            </span>
          </div>
          <div className="flex justify-between text-[#5C574D]">
            <span>Preços justos</span>
            <span className="font-mono-num font-bold text-[#2B2A27]">
              {hud.ratingBreakdown.prices}/15
            </span>
          </div>
          <div className="flex justify-between text-[#5C574D]">
            <span>Limpeza e paisagem ({hud.sceneryScore}%)</span>
            <span className="font-mono-num font-bold text-[#2B2A27]">
              {hud.ratingBreakdown.cleanliness}/15
            </span>
          </div>
        </div>
      )}

      {!isEntrance && def && (
        <div className="mt-1 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onRotateBuilding(building.id)}
              title="Girar direção da construção (R)"
              className="park-btn h-10 sm:h-9 rounded-xl bg-[#F5EFE2] hover:bg-[#EAE1CE] text-[#2B2A27] border border-[#D7CEBC] font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#D97706]" />
              <span>Girar</span>
              <span className="hidden sm:inline">(R)</span>
            </button>
            <button
              type="button"
              onClick={() => onStartMoveBuilding(building.id)}
              title="Mover para outro lugar sem custo (M)"
              className="park-btn h-10 sm:h-9 rounded-xl bg-[#E0EEFF] hover:bg-[#C7DFFE] text-[#1D4ED8] font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Move className="w-3.5 h-3.5" />
              <span>Mover</span>
              <span className="hidden sm:inline">(M)</span>
            </button>
          </div>
          {!confirmDemolish ? (
            <button
              type="button"
              onClick={() => setConfirmDemolish(true)}
              aria-label={`Demolir ${getBuildingName(building.kind)} e receber R$ ${Math.round(def.cost * 0.5)} de volta`}
              className="park-btn w-full h-10 sm:h-9 rounded-xl bg-[#FEE2E2] hover:bg-[#FECACA] text-[#B91C1C] font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Demolir (+R$ {Math.round(def.cost * 0.5)})
            </button>
          ) : (
            <div className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-2.5 space-y-2">
              <p className="text-xs font-semibold text-[#991B1B]">
                Demolir {getBuildingName(building.kind)} de vez? Você recebe R${' '}
                {Math.round(def.cost * 0.5)} de volta.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onDemolishBuilding(building.id)}
                  className="park-btn h-9 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold cursor-pointer"
                >
                  Sim, demolir
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDemolish(false)}
                  className="park-btn h-9 rounded-lg bg-[#FFFDF7] text-[#2B2A27] border border-[#D7CEBC] text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface VisitorInspectorProps {
  visitor: Visitor;
  isFollowing?: boolean;
  onToggleFollow?: () => void;
  onClose: () => void;
}

const VisitorInspector: React.FC<VisitorInspectorProps> = ({
  visitor,
  isFollowing,
  onToggleFollow,
  onClose,
}) => {
  const mood = getVisitorMood(visitor.happiness);
  const moodColor =
    mood.tone === 'great' || mood.tone === 'good'
      ? 'text-[#15803D]'
      : mood.tone === 'neutral'
        ? 'text-[#B45309]'
        : 'text-[#DC2626]';

  const activityLabel =
    visitor.state === 'QUEUING'
      ? `Na fila (${Math.round(visitor.queueWaitTime)}s)`
      : visitor.state === 'USING_BUILDING'
        ? 'Em uma atração/loja'
        : visitor.state === 'LEAVING'
          ? 'Saindo do parque'
          : 'Passeando';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27]">
            {visitor.name}
          </h2>
          <p className="text-xs text-[#6E695E] mt-0.5">
            Humor:{' '}
            <span className={`font-bold ${moodColor}`}>
              {mood.label} ({Math.round(visitor.happiness)}%)
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center justify-between text-xs text-[#5C574D] pt-1 border-t border-[#E6DFCE]">
        <span>{activityLabel}</span>
        <span className="font-mono-num font-bold text-[#15803D]">
          R$ {Math.round(visitor.money)}
        </span>
      </div>

      <p className="text-xs italic text-[#4A4740] bg-[#F5EFE2] rounded-xl px-3 py-2">
        “{visitor.thought}”
      </p>

      <div className="space-y-2.5 pt-0.5">
        <ProgressBar label="Fome" value={Math.round(visitor.hunger)} max={100} suffix="%" />
        <ProgressBar label="Sede" value={Math.round(visitor.thirst)} max={100} suffix="%" />
        <ProgressBar label="Diversão" value={Math.round(visitor.fun)} max={100} suffix="%" />
        <ProgressBar label="Banheiro" value={Math.round(visitor.bladder)} max={100} suffix="%" />
      </div>

      {onToggleFollow && (
        <button
          type="button"
          aria-pressed={Boolean(isFollowing)}
          onClick={onToggleFollow}
          className={`park-btn w-full h-10 sm:h-9 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            isFollowing
              ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
              : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-[0_2px_0_#1E40AF]'
          }`}
        >
          <Eye className="w-4 h-4" />
          <span>{isFollowing ? 'Sair do Passeio 3D' : 'Passear junto (3D)'}</span>
        </button>
      )}
    </div>
  );
};

interface StaffInspectorProps {
  staff: StaffMember;
  onClose: () => void;
  onFireStaff: (id: string) => void;
}

const StaffInspector: React.FC<StaffInspectorProps> = ({ staff, onClose, onFireStaff }) => {
  const def = STAFF_CATALOG[staff.role];
  const [confirmFire, setConfirmFire] = useState(false);
  useEffect(() => {
    setConfirmFire(false);
  }, [staff.id]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27]">
            {staff.name}
          </h2>
          <p className="text-xs font-semibold mt-0.5" style={{ color: def.uniformColor }}>
            {def.title} · R$ {def.dailyWage}/dia
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs text-[#4A4740] bg-[#F5EFE2] rounded-xl px-3 py-2">
        Tarefa atual: <span className="font-semibold text-[#2B2A27]">{staff.taskLabel}</span>
      </p>

      <div className="flex items-center justify-between text-xs pt-1 border-t border-[#E6DFCE]">
        <span className="text-[#6E695E]">Serviços concluídos</span>
        <span className="font-mono-num font-bold text-sm text-[#2B2A27]">
          {staff.tasksCompleted}
        </span>
      </div>

      {!confirmFire ? (
        <button
          type="button"
          onClick={() => setConfirmFire(true)}
          aria-label={`Demitir ${staff.name}, ${def.title}`}
          className="park-btn w-full h-10 sm:h-9 rounded-xl bg-[#FEE2E2] hover:bg-[#FECACA] text-[#B91C1C] font-semibold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <UserMinus className="w-3.5 h-3.5" />
          Demitir funcionário
        </button>
      ) : (
        <div className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-2.5 space-y-2">
          <p className="text-xs font-semibold text-[#991B1B]">
            Demitir {staff.name}? O parque fica sem esse {def.title.toLowerCase()} até contratar
            outro.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onFireStaff(staff.id)}
              className="park-btn h-9 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold cursor-pointer"
            >
              Sim, demitir
            </button>
            <button
              type="button"
              onClick={() => setConfirmFire(false)}
              className="park-btn h-9 rounded-lg bg-[#FFFDF7] text-[#2B2A27] border border-[#D7CEBC] text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

interface PlotInspectorProps {
  plot: LandPlotDef;
  money: number;
  parkLevel: number;
  isAdjacent: boolean;
  onClose: () => void;
  onBuyPlot: (plotId: string) => void;
}

const PlotInspector: React.FC<PlotInspectorProps> = ({
  plot,
  money,
  parkLevel,
  isAdjacent,
  onClose,
  onBuyPlot,
}) => {
  const minLevel = plot.minLevel ?? 1;
  const meetsLevel = parkLevel >= minLevel;
  const canAfford = money >= plot.cost;
  const canBuy = isAdjacent && meetsLevel && canAfford;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#D97706] shrink-0" />
            <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27]">
              {plot.name}
            </h2>
          </div>
          <p className="text-xs text-[#6E695E] mt-0.5">
            Terreno para expansão · {plot.width}×{plot.height} blocos
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs text-[#5C574D] leading-relaxed bg-[#F5EFE2] rounded-xl px-3 py-2.5">
        Expanda o parque para construir novas atrações, lojas e áreas temáticas neste terreno.
      </p>

      {!meetsLevel && (
        <div className="flex items-start gap-2 rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-2.5 text-xs font-medium text-[#991B1B]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
          <span>Requer Nível {minLevel} do parque para desbloquear este terreno.</span>
        </div>
      )}

      {!isAdjacent && (
        <div className="flex items-start gap-2 rounded-xl bg-[#FEF3C7] border border-[#F59E0B] p-2.5 text-xs font-medium text-[#92400E]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>Compre primeiro um lote vizinho conectado ao seu parque atual.</span>
        </div>
      )}

      <div className="flex items-center justify-between text-xs pt-2 border-t border-[#E6DFCE]">
        <span className="text-[#6E695E]">Valor do terreno</span>
        <span
          className={`font-mono-num font-bold text-sm ${
            canAfford ? 'text-[#15803D]' : 'text-[#DC2626]'
          }`}
        >
          R$ {plot.cost.toLocaleString('pt-BR')}
        </span>
      </div>

      <button
        type="button"
        onClick={() => onBuyPlot(plot.id)}
        disabled={!canBuy}
        className="park-btn w-full h-10 rounded-xl bg-[#22A06B] hover:bg-[#1B8759] disabled:opacity-45 text-[#FFFDF7] font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_2px_0_#146945]"
      >
        Comprar Terreno (R$ {plot.cost.toLocaleString('pt-BR')})
      </button>
    </div>
  );
};

const ProgressBar: React.FC<{
  label: string;
  value: number;
  max: number;
  suffix: string;
}> = React.memo(({ label, value, max, suffix }) => {
  const pct = max > 0 ? Math.round((Math.max(0, Math.min(max, value)) / max) * 100) : 0;
  const barColor =
    pct >= 60 ? 'bg-[#22A06B]' : pct >= 40 ? 'bg-[#F2A922]' : 'bg-[#E54D3C]';
  const statusText = pct >= 60 ? 'Bom' : pct >= 40 ? 'Atenção' : 'Baixo';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#4A4740]">{label}</span>
        <span className="font-mono-num font-semibold text-[#2B2A27]">
          {value}
          {suffix} · <span className="text-[#6E695E] font-normal">{statusText}</span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.max(0, Math.min(max, value))}
        aria-valuetext={`${value}${suffix}, ${statusText}`}
        className="h-2 w-full rounded-full bg-[#EAE2D0] overflow-hidden"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-150 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
});

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const InspectorPanel = React.memo(InspectorPanelComponent);
