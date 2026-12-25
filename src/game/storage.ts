import { supabase } from '../lib/supabase';
import {
  BUILDING_CATALOG,
  getPlotById,
  GRID_SIZE,
  SAVE_SLOT_COUNT,
  SAVE_STORAGE_KEY,
  STARTING_MONEY,
} from './catalog';
import { MISSION_CATALOG } from './missions';
import {
  DailyFinanceRecord,
  ParkEventKind,
  ParkReview,
  PathStyle,
  SaveDataV3,
  SaveSlotSummary,
  StaffRole,
  TreeProp,
} from './types';

/**
 * Persistência local + cloud dos saves.
 *
 * Garantias (Fase 1 — "não perder dados"):
 * - Save cloud só sai da fila depois de upsert confirmado; falha re-enfileira
 *   com retry/backoff limitado e o pendente continua em memória para o
 *   próximo flush (nunca é descartado em silêncio).
 * - Delete invalida (geração por slot) qualquer upsert pendente/em voo e
 *   aguarda o voo terminar antes de gravar o tombstone, para o slot apagado
 *   não ressuscitar. No servidor, a RPC `upsert_park_save` (ver
 *   supabase/migrations) só aceita escrita com savedAt maior que o atual,
 *   com o timestamp limitado ao relógio do servidor + 5 min.
 * - Todo save lido (local ou cloud) passa pelo validador estrutural único
 *   `sanitizeSaveData`, que descarta/saneia entradas inválidas em vez de
 *   crashar o load.
 * - Erros de quota/corrupção/cloud são expostos via `onSaveStatus` para a UI.
 */

const CLOUD_TABLE = 'parque_solar_saves';
const CLOUD_RPC = 'upsert_park_save';
const CLOUD_DEBOUNCE_MS = 1200;
const CLOUD_MAX_AUTO_RETRIES = 5;
const CLOUD_RETRY_BASE_MS = 2000;
const CLOUD_RETRY_MAX_MS = 30000;

// ---------------------------------------------------------------------------
// Canal de status para a UI (toast/erro de cloud já existentes no App)
// ---------------------------------------------------------------------------

export type SaveStatusEventType =
  | 'cloud-error'
  | 'cloud-synced'
  | 'local-quota'
  | 'local-error'
  | 'local-corrupt';

export interface SaveStatusEvent {
  type: SaveStatusEventType;
  slot?: number;
  message: string;
}

type SaveStatusListener = (event: SaveStatusEvent) => void;
const saveStatusListeners = new Set<SaveStatusListener>();

export function onSaveStatus(listener: SaveStatusListener): () => void {
  saveStatusListeners.add(listener);
  return () => {
    saveStatusListeners.delete(listener);
  };
}

function emitSaveStatus(event: SaveStatusEvent): void {
  for (const listener of saveStatusListeners) {
    try {
      listener(event);
    } catch {
      // Listener da UI não pode quebrar a persistência.
    }
  }
}

// ---------------------------------------------------------------------------
// Fila cloud com retry, geração por slot e confirmação antes de descartar
// ---------------------------------------------------------------------------

interface CloudTombstone {
  deleted: true;
  savedAt: number;
}

type CloudPayload = SaveDataV3 | CloudTombstone;

interface PendingCloudSave {
  userId: string;
  slot: number;
  data: SaveDataV3;
  generation: number;
  attempts: number;
  timerId: number | null;
  inFlight: Promise<boolean> | null;
}

let activeCloudUserId: string | null = null;
const pendingCloudSaves = new Map<number, PendingCloudSave>();
/** Incrementada a cada delete: invalida upserts pendentes/em voo do slot. */
const slotGenerations = new Map<number, number>();
/** null = ainda não sabemos; false = RPC ausente no banco (fallback direto). */
let cloudRpcAvailable: boolean | null = null;
/** Se a RPC não existia, retesta depois (migration pode ser aplicada com o jogo aberto). */
let cloudRpcRetryAt = 0;

function slotGeneration(slot: number): number {
  return slotGenerations.get(slot) ?? 0;
}

function bumpSlotGeneration(slot: number): number {
  const next = slotGeneration(slot) + 1;
  slotGenerations.set(slot, next);
  return next;
}

export function setCloudUserId(userId: string | null): void {
  // Não descarta pendentes ao trocar/sair de usuário: quem chama sign-out
  // faz flush antes (signOutCloud); se a sessão cair sem flush, o pendente
  // continua na fila e o erro é reportado em vez de sumir em silêncio.
  activeCloudUserId = userId;
}

export async function signInWithGoogle(): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Supabase não configurado.' };
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/`,
    },
  });
  return error ? { error: error.message } : {};
}

export async function signOutCloud(): Promise<{ ok: boolean; error?: string }> {
  // Flush ANTES de encerrar a sessão: pendente confirmado ou erro reportado,
  // nunca descartado. Se o flush falhar, o pendente fica na fila (e o erro
  // vai para a UI) mesmo após o logout.
  const flush = await flushCloudSaves();
  setCloudUserId(null);
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
  return flush.ok ? { ok: true } : { ok: false, error: flush.error };
}

function payloadSavedAt(data: CloudPayload): number {
  return typeof data.savedAt === 'number' && Number.isFinite(data.savedAt) ? data.savedAt : 0;
}

function isMissingRpcError(error: { code?: string; message?: string }): boolean {
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    /upsert_park_save/.test(error.message ?? '')
  );
}

/**
 * Grava um slot na nuvem. Prefere a RPC com LWW no servidor; se ela ainda
 * não foi aplicada no Supabase, cai para o upsert direto (sem a garantia
 * de LWW no banco — ver supabase/README.md).
 * Retorna `stale: true` quando o servidor já tinha um save mais novo
 * (escrita recusada de propósito, não é erro).
 */
async function upsertCloudSlot(
  userId: string,
  slot: number,
  data: CloudPayload
): Promise<{ ok: boolean; stale?: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase não configurado' };
  const savedAt = payloadSavedAt(data);

  if (cloudRpcAvailable !== false || Date.now() >= cloudRpcRetryAt) {
    try {
      const { data: applied, error } = await supabase.rpc(CLOUD_RPC, {
        p_slot: slot,
        p_save_data: data,
        p_saved_at: savedAt,
      });
      if (!error) {
        cloudRpcAvailable = true;
        return { ok: true, stale: applied === false };
      }
      if (!isMissingRpcError(error)) {
        return { ok: false, error: error.message };
      }
      cloudRpcAvailable = false;
      cloudRpcRetryAt = Date.now() + 5 * 60 * 1000;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erro de rede na nuvem' };
    }
  }

  try {
    const { error } = await supabase.from(CLOUD_TABLE).upsert(
      {
        user_id: userId,
        slot,
        save_data: data,
        saved_at: savedAt,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,slot' }
    );
    if (error) {
      // Banco antigo sem a coluna saved_at: tenta sem ela para não travar
      // quem ainda não aplicou a migration.
      if (/saved_at/.test(error.message)) {
        const retry = await supabase.from(CLOUD_TABLE).upsert(
          {
            user_id: userId,
            slot,
            save_data: data,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,slot' }
        );
        if (!retry.error) return { ok: true };
        return { ok: false, error: retry.error.message };
      }
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro de rede na nuvem' };
  }
}

function clearPendingTimer(entry: PendingCloudSave): void {
  if (entry.timerId !== null) {
    window.clearTimeout(entry.timerId);
    entry.timerId = null;
  }
}

function schedulePendingAttempt(entry: PendingCloudSave, delayMs: number): void {
  clearPendingTimer(entry);
  entry.timerId = window.setTimeout(() => {
    entry.timerId = null;
    void attemptPendingCloudSave(entry);
  }, delayMs);
}

/**
 * Tenta gravar o pendente uma vez. Só remove da fila após sucesso (ou
 * recusa por stale). Em erro, agenda retry com backoff até o limite de
 * tentativas automáticas; depois disso o pendente PERMANECE na fila para
 * o próximo flush/save e o erro é emitido para a UI.
 */
function attemptPendingCloudSave(entry: PendingCloudSave): Promise<boolean> {
  if (entry.inFlight) return entry.inFlight;
  if (pendingCloudSaves.get(entry.slot) !== entry) return Promise.resolve(false);

  const payload = entry.data;
  const generation = entry.generation;
  const run = (async (): Promise<boolean> => {
    const res = await upsertCloudSlot(entry.userId, entry.slot, payload);
    entry.inFlight = null;

    const stillCurrent =
      pendingCloudSaves.get(entry.slot) === entry && slotGeneration(entry.slot) === generation;
    if (!stillCurrent) {
      // Delete (ou troca de geração) invalidou este voo; quem invalidou é
      // responsável pelo estado final do slot.
      return res.ok;
    }

    if (res.ok) {
      if (entry.data === payload) {
        clearPendingTimer(entry);
        pendingCloudSaves.delete(entry.slot);
        emitSaveStatus({
          type: 'cloud-synced',
          slot: entry.slot,
          message: `Espaço ${entry.slot} salvo na nuvem.`,
        });
      } else {
        // Chegou um save mais novo durante o voo: grava ele em seguida.
        entry.attempts = 0;
        schedulePendingAttempt(entry, 0);
      }
      return true;
    }

    entry.attempts += 1;
    if (entry.attempts <= CLOUD_MAX_AUTO_RETRIES) {
      const backoff = Math.min(
        CLOUD_RETRY_MAX_MS,
        CLOUD_RETRY_BASE_MS * 2 ** (entry.attempts - 1)
      );
      schedulePendingAttempt(entry, backoff);
      emitSaveStatus({
        type: 'cloud-error',
        slot: entry.slot,
        message: `Erro ao salvar na nuvem (tentando de novo): ${res.error ?? 'erro desconhecido'}`,
      });
    } else {
      emitSaveStatus({
        type: 'cloud-error',
        slot: entry.slot,
        message: `Não foi possível salvar o Espaço ${entry.slot} na nuvem: ${res.error ?? 'erro desconhecido'}. O progresso continua salvo neste aparelho.`,
      });
    }
    return false;
  })();
  entry.inFlight = run;
  return run;
}

function scheduleCloudSave(slot: number, data: SaveDataV3): void {
  const userId = activeCloudUserId;
  if (!supabase || !userId) return;

  const existing = pendingCloudSaves.get(slot);
  if (existing && existing.userId === userId) {
    existing.data = data;
    existing.generation = slotGeneration(slot);
    existing.attempts = 0;
    if (!existing.inFlight) {
      schedulePendingAttempt(existing, CLOUD_DEBOUNCE_MS);
    }
    return;
  }

  const entry: PendingCloudSave = {
    userId,
    slot,
    data,
    generation: slotGeneration(slot),
    attempts: 0,
    timerId: null,
    inFlight: null,
  };
  pendingCloudSaves.set(slot, entry);
  schedulePendingAttempt(entry, CLOUD_DEBOUNCE_MS);
}

/**
 * Força a gravação de todos os pendentes agora e aguarda a confirmação.
 * Não limpa a fila antes de confirmar: quem falhar continua pendente
 * (com retry agendado) e o erro é retornado/emitido.
 */
export async function flushCloudSaves(): Promise<{
  ok: boolean;
  syncedCount: number;
  error?: string;
}> {
  const entries = Array.from(pendingCloudSaves.values());
  if (entries.length === 0) {
    return { ok: true, syncedCount: 0 };
  }
  for (const entry of entries) {
    clearPendingTimer(entry);
    // Flush manual ganha uma nova rodada de tentativas automáticas.
    entry.attempts = Math.min(entry.attempts, CLOUD_MAX_AUTO_RETRIES - 1);
  }
  const results = await Promise.all(entries.map((entry) => attemptPendingCloudSave(entry)));
  const syncedCount = results.filter(Boolean).length;
  const remaining = entries.filter((entry) => pendingCloudSaves.get(entry.slot) === entry);
  if (remaining.length > 0) {
    return {
      ok: false,
      syncedCount,
      error: `Falha ao sincronizar ${remaining.length} espaço(s) com a nuvem.`,
    };
  }
  return { ok: true, syncedCount };
}

/** Quantidade de saves cloud ainda não confirmados (diagnóstico/testes). */
export function pendingCloudSaveCount(): number {
  return pendingCloudSaves.size;
}

// ---------------------------------------------------------------------------
// Validador estrutural único de save (local e cloud)
// ---------------------------------------------------------------------------

const MIN_X = -12;
const MAX_X = GRID_SIZE + 12; // exclusivo, igual a isInBounds
const MIN_Y = -12;
const MAX_Y = GRID_SIZE; // exclusivo

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function inBounds(x: number, y: number): boolean {
  return x >= MIN_X && x < MAX_X && y >= MIN_Y && y < MAX_Y;
}

function sanitizeFinanceRecord(value: unknown): DailyFinanceRecord | undefined {
  if (!isRecord(value)) return undefined;
  const num = (key: string): number => Math.max(0, finiteNumber(value[key], 0));
  return {
    day: Math.max(1, Math.floor(finiteNumber(value.day, 1))),
    entranceIncome: num('entranceIncome'),
    rideIncome: num('rideIncome'),
    shopIncome: num('shopIncome'),
    bonusIncome: num('bonusIncome'),
    upkeepExpense: num('upkeepExpense'),
    staffWages: num('staffWages'),
    repairAndRestockExpense: num('repairAndRestockExpense'),
    constructionExpense: num('constructionExpense'),
  };
}

const EVENT_KINDS: ParkEventKind[] = [
  'busy_weekend',
  'quality_inspection',
  'food_festival',
  'family_day',
  'winter_festival',
  'halloween_night',
];

const PATH_STYLES: PathStyle[] = ['stone', 'brick', 'wood', 'bridge'];
const STAFF_ROLES: StaffRole[] = ['janitor', 'mechanic', 'stocker'];

/**
 * Valida e saneia um save de qualquer origem. Retorna null apenas quando o
 * save é irrecuperável (não é objeto, versão desconhecida ou `buildings`
 * não é array). Todo o resto é corrigido/descartado pontualmente:
 * entradas null/inválidas, NaN/Infinity, coordenadas fora do mapa, IDs
 * duplicados, kind desconhecido e missões inexistentes.
 * Um save válido atual atravessa idêntico (campos extras são preservados).
 */
export function sanitizeSaveData(parsed: unknown): SaveDataV3 | null {
  if (!isRecord(parsed)) return null;
  const version = parsed.version;
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5) {
    return null;
  }
  if (!Array.isArray(parsed.buildings)) return null;

  const missionIds = new Set(MISSION_CATALOG.map((m) => m.id));
  const filterMissionIds = (value: unknown): string[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of value) {
      if (typeof id === 'string' && missionIds.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  };

  const seenBuildingIds = new Set<string>();
  const buildings: SaveDataV3['buildings'] = [];
  for (const raw of parsed.buildings.slice(0, 2000)) {
    if (!isRecord(raw)) continue;
    const kind = raw.kind;
    if (typeof kind !== 'string') continue;
    if (kind !== 'entrance' && !(kind in BUILDING_CATALOG)) continue;
    const x = finiteNumber(raw.x, NaN);
    const y = finiteNumber(raw.y, NaN);
    if (!Number.isInteger(x) || !Number.isInteger(y) || !inBounds(x, y)) continue;
    const id =
      typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `${kind}_${x}_${y}`;
    if (seenBuildingIds.has(id)) continue;
    seenBuildingIds.add(id);
    const rotation =
      raw.rotation === 1 || raw.rotation === 2 || raw.rotation === 3 ? raw.rotation : 0;
    const level = raw.level === 2 || raw.level === 3 ? raw.level : 1;
    buildings.push({
      ...(raw as SaveDataV3['buildings'][number]),
      id,
      kind: kind as SaveDataV3['buildings'][number]['kind'],
      x,
      y,
      rotation,
      level,
      price: Math.max(0, finiteNumber(raw.price, 0)),
      totalRevenue: finiteNumber(raw.totalRevenue, 0),
      dailyRevenue: finiteNumber(raw.dailyRevenue, 0),
      totalUses: Math.max(0, finiteNumber(raw.totalUses, 0)),
      quality: clampNumber(finiteNumber(raw.quality, 100), 0, 100),
      condition: clampNumber(finiteNumber(raw.condition, 100), 0, 100),
      broken: raw.broken === true,
      stock: Math.max(0, finiteNumber(raw.stock, 0)),
    });
  }

  const seenPathKeys = new Set<string>();
  const paths: SaveDataV3['paths'] = [];
  if (Array.isArray(parsed.paths)) {
    for (const raw of parsed.paths.slice(0, 5000)) {
      if (!isRecord(raw)) continue;
      const x = finiteNumber(raw.x, NaN);
      const y = finiteNumber(raw.y, NaN);
      if (!Number.isInteger(x) || !Number.isInteger(y) || !inBounds(x, y)) continue;
      const key = `${x},${y}`;
      if (seenPathKeys.has(key)) continue;
      seenPathKeys.add(key);
      const style = PATH_STYLES.includes(raw.style as PathStyle)
        ? (raw.style as PathStyle)
        : 'stone';
      paths.push({ x, y, style });
    }
  }

  const trees: TreeProp[] = [];
  if (Array.isArray(parsed.trees)) {
    for (const raw of parsed.trees.slice(0, 2000)) {
      if (!isRecord(raw)) continue;
      const x = finiteNumber(raw.x, NaN);
      const y = finiteNumber(raw.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !inBounds(x, y)) continue;
      trees.push({
        x,
        y,
        variant: raw.variant === 1 || raw.variant === 2 ? raw.variant : 0,
        scale: clampNumber(finiteNumber(raw.scale, 1), 0.2, 3),
      });
    }
  }

  const litter: Array<{ x: number; y: number; count: number }> = [];
  if (Array.isArray(parsed.litter)) {
    for (const raw of parsed.litter.slice(0, 2000)) {
      if (!isRecord(raw)) continue;
      const x = finiteNumber(raw.x, NaN);
      const y = finiteNumber(raw.y, NaN);
      const count = finiteNumber(raw.count, NaN);
      if (!Number.isInteger(x) || !Number.isInteger(y) || !inBounds(x, y)) continue;
      if (!Number.isFinite(count) || count <= 0) continue;
      litter.push({ x, y, count: clampNumber(Math.floor(count), 1, 3) });
    }
  }

  const seenStaffIds = new Set<string>();
  const staff: NonNullable<SaveDataV3['staff']> = [];
  if (Array.isArray(parsed.staff)) {
    for (const raw of parsed.staff.slice(0, 200)) {
      if (!isRecord(raw)) continue;
      if (!STAFF_ROLES.includes(raw.role as StaffRole)) continue;
      const id =
        typeof raw.id === 'string' && raw.id.length > 0
          ? raw.id
          : `staff_${raw.role}_${staff.length + 1}`;
      if (seenStaffIds.has(id)) continue;
      seenStaffIds.add(id);
      staff.push({
        id,
        role: raw.role as StaffRole,
        name: typeof raw.name === 'string' && raw.name.length > 0 ? raw.name : 'Funcionário',
        tasksCompleted: Math.max(0, Math.floor(finiteNumber(raw.tasksCompleted, 0))),
      });
    }
  }

  const reviews: ParkReview[] = [];
  if (Array.isArray(parsed.reviews)) {
    for (const raw of parsed.reviews.slice(0, 35)) {
      if (!isRecord(raw)) continue;
      if (typeof raw.id !== 'string' || typeof raw.comment !== 'string') continue;
      const rating = clampNumber(Math.round(finiteNumber(raw.rating, 3)), 1, 5);
      reviews.push({
        id: raw.id,
        visitorName: typeof raw.visitorName === 'string' ? raw.visitorName : 'Visitante',
        rating,
        comment: raw.comment,
        day: Math.max(1, Math.floor(finiteNumber(raw.day, 1))),
        timeLabel: typeof raw.timeLabel === 'string' ? raw.timeLabel : '',
        category:
          raw.category === 'positive' || raw.category === 'negative' ? raw.category : 'mixed',
      });
    }
  }

  const completedMissionIds = filterMissionIds(parsed.completedMissionIds);
  const completedSet = new Set(completedMissionIds ?? []);
  const activeMissionIds = filterMissionIds(parsed.activeMissionIds)?.filter(
    (id) => !completedSet.has(id)
  );

  const unlockedPlots = Array.isArray(parsed.unlockedPlots)
    ? Array.from(
        new Set(
          parsed.unlockedPlots.filter(
            (id): id is string => typeof id === 'string' && getPlotById(id) !== null
          )
        )
      )
    : undefined;

  let activeEvent: SaveDataV3['activeEvent'] = null;
  if (isRecord(parsed.activeEvent) && EVENT_KINDS.includes(parsed.activeEvent.kind as ParkEventKind)) {
    const ev = parsed.activeEvent;
    activeEvent = {
      kind: ev.kind as ParkEventKind,
      title: typeof ev.title === 'string' ? ev.title : '',
      description: typeof ev.description === 'string' ? ev.description : '',
      day: Math.max(1, Math.floor(finiteNumber(ev.day, 1))),
      goalLabel: typeof ev.goalLabel === 'string' ? ev.goalLabel : undefined,
      current: finiteNumber(ev.current, 0),
      target: Math.max(1, finiteNumber(ev.target, 1)),
      rewardMoney: Math.max(0, finiteNumber(ev.rewardMoney, 0)),
      rewardXp: Math.max(0, finiteNumber(ev.rewardXp, 0)),
      completed: ev.completed === true,
    };
  }

  const upgrades = isRecord(parsed.serviceUpgrades) ? parsed.serviceUpgrades : null;
  const research = isRecord(parsed.research) ? parsed.research : null;

  return {
    ...(parsed as unknown as SaveDataV3),
    version,
    savedAt: Math.max(0, finiteNumber(parsed.savedAt, 0)),
    nextId:
      parsed.nextId === undefined
        ? undefined
        : Math.max(1, Math.floor(finiteNumber(parsed.nextId, 1))),
    gameMode: parsed.gameMode === 'sandbox' ? 'sandbox' : 'career',
    money: finiteNumber(parsed.money, STARTING_MONEY),
    day: Math.max(1, Math.floor(finiteNumber(parsed.day, 1))),
    dayTime: Math.max(0, finiteNumber(parsed.dayTime, 0)),
    weather:
      parsed.weather === 'rainy' || parsed.weather === 'snowy' ? parsed.weather : 'sunny',
    activeEvent,
    totalEntered: Math.max(0, Math.floor(finiteNumber(parsed.totalEntered, 0))),
    parkXp: Math.max(0, finiteNumber(parsed.parkXp, 0)),
    parkLevel: Math.max(1, Math.floor(finiteNumber(parsed.parkLevel, 1))),
    parkRating:
      parsed.parkRating === undefined
        ? undefined
        : clampNumber(finiteNumber(parsed.parkRating, 0), 0, 100),
    unlockedPlots,
    currentDayFinance: sanitizeFinanceRecord(parsed.currentDayFinance),
    financeHistory: Array.isArray(parsed.financeHistory)
      ? parsed.financeHistory
          .slice(-10)
          .map(sanitizeFinanceRecord)
          .filter((r): r is DailyFinanceRecord => r !== undefined)
      : undefined,
    completedMissionIds,
    activeMissionIds,
    paths,
    trees,
    litter,
    reviews,
    serviceUpgrades: upgrades
      ? {
          maintenance: clampNumber(Math.floor(finiteNumber(upgrades.maintenance, 0)), 0, 3),
          logistics: clampNumber(Math.floor(finiteNumber(upgrades.logistics, 0)), 0, 3),
          training: clampNumber(Math.floor(finiteNumber(upgrades.training, 0)), 0, 3),
        }
      : undefined,
    research: research
      ? {
          solar_grid: clampNumber(Math.floor(finiteNumber(research.solar_grid, 0)), 0, 10),
          national_marketing: clampNumber(
            Math.floor(finiteNumber(research.national_marketing, 0)),
            0,
            10
          ),
          express_lanes: clampNumber(Math.floor(finiteNumber(research.express_lanes, 0)), 0, 10),
          vip_academy: clampNumber(Math.floor(finiteNumber(research.vip_academy, 0)), 0, 10),
        }
      : undefined,
    parkStars: clampNumber(finiteNumber(parsed.parkStars, 0), 0, 5),
    prestigeCount: Math.max(0, Math.floor(finiteNumber(parsed.prestigeCount, 0))),
    eventBonusDayUntil: Math.max(0, finiteNumber(parsed.eventBonusDayUntil, 0)),
    staff,
    buildings,
  };
}

function isDeletedTombstone(parsed: unknown): parsed is CloudTombstone {
  if (!isRecord(parsed)) return false;
  return parsed.deleted === true && typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt);
}

// ---------------------------------------------------------------------------
// localStorage: quota, corrupção e chave legada
// ---------------------------------------------------------------------------

export function getSlotStorageKey(slot: number): string {
  return `parque_solar_slot_${slot}`;
}

function getSlotDeletedKey(slot: number): string {
  return `parque_solar_slot_deleted_${slot}`;
}

function getSlotCorruptKey(slot: number): string {
  return `parque_solar_slot_${slot}.corrupt`;
}

function readSlotDeletedAt(slot: number): number {
  try {
    const raw = window.localStorage.getItem(getSlotDeletedKey(slot));
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeSlotDeletedAt(slot: number, deletedAt: number): void {
  try {
    window.localStorage.setItem(getSlotDeletedKey(slot), String(deletedAt));
  } catch {
    // Marcador de delete é best-effort; o tombstone cloud é a fonte forte.
  }
}

function clearSlotDeletedAt(slot: number): void {
  try {
    window.localStorage.removeItem(getSlotDeletedKey(slot));
  } catch {
    // Ignore storage errors
  }
}

function isQuotaError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (err as { code?: number }).code === 22 ||
    (err as { code?: number }).code === 1014
  );
}

/** Preserva o conteúdo ilegível antes que qualquer escrita o sobrescreva. */
function preserveCorruptSlot(slot: number, raw: string): void {
  try {
    if (window.localStorage.getItem(getSlotCorruptKey(slot)) !== raw) {
      window.localStorage.setItem(getSlotCorruptKey(slot), raw);
    }
  } catch {
    // Sem espaço nem para o backup: o aviso abaixo continua valendo.
  }
  emitSaveStatus({
    type: 'local-corrupt',
    slot,
    message: `O save local do Espaço ${slot} estava corrompido e foi preservado em cópia de segurança.`,
  });
}

function deleteSlotLocalOnly(slot: number, deletedAt: number): void {
  try {
    window.localStorage.removeItem(getSlotStorageKey(slot));
    if (slot === 1) {
      window.localStorage.removeItem(SAVE_STORAGE_KEY);
    }
    writeSlotDeletedAt(slot, deletedAt);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Grava só no localStorage (uma única escrita por slot; a chave legada do
 * slot 1 é apenas lida na migração, não mais espelhada).
 */
function writeSlotLocalOnly(slot: number, data: SaveDataV3): boolean {
  try {
    window.localStorage.setItem(getSlotStorageKey(slot), JSON.stringify(data));
    clearSlotDeletedAt(slot);
    return true;
  } catch (err) {
    if (isQuotaError(err)) {
      emitSaveStatus({
        type: 'local-quota',
        slot,
        message: `Sem espaço no aparelho para salvar o Espaço ${slot} localmente. Libere espaço ou apague um espaço antigo.`,
      });
    } else {
      emitSaveStatus({
        type: 'local-error',
        slot,
        message: `Erro ao salvar o Espaço ${slot} neste aparelho.`,
      });
    }
    return false;
  }
}

/**
 * Migra o save legado de slot único (`parque_solar_save_v1`) para o Slot 1
 * se ele estiver vazio. A chave legada continua sendo lida aqui para
 * compatibilidade, mas não é mais escrita.
 */
export function ensureLegacySaveMigrated(): void {
  try {
    const slot1Key = getSlotStorageKey(1);
    if (window.localStorage.getItem(slot1Key)) return;
    const legacy = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (!legacy) return;
    const sanitized = sanitizeSaveData(JSON.parse(legacy));
    if (sanitized) {
      window.localStorage.setItem(slot1Key, JSON.stringify(sanitized));
    } else {
      preserveCorruptSlot(1, legacy);
    }
  } catch {
    // JSON ilegível na chave legada: preserva e segue sem migrar.
    try {
      const legacy = window.localStorage.getItem(SAVE_STORAGE_KEY);
      if (legacy) preserveCorruptSlot(1, legacy);
    } catch {
      // Ignore storage errors
    }
  }
}

export function readSlotData(slot: number): SaveDataV3 | null {
  ensureLegacySaveMigrated();
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(getSlotStorageKey(slot));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const sanitized = sanitizeSaveData(JSON.parse(raw));
    if (!sanitized) {
      preserveCorruptSlot(slot, raw);
      return null;
    }
    return sanitized;
  } catch {
    preserveCorruptSlot(slot, raw);
    return null;
  }
}

/**
 * Salva local e agenda o cloud. O cloud é agendado MESMO se a escrita
 * local falhar (quota), para o autosave não perder o progresso dos dois
 * lados. Retorna o sucesso da escrita local.
 */
export function writeSlotData(slot: number, data: SaveDataV3): boolean {
  const ok = writeSlotLocalOnly(slot, data);
  scheduleCloudSave(slot, data);
  return ok;
}

/**
 * Apaga o slot local e na nuvem. Invalida pendentes/em voo do slot e
 * aguarda o voo terminar antes do tombstone, para um upsert antigo não
 * ressuscitar o slot depois do delete.
 */
export async function deleteSlotData(
  slot: number
): Promise<{ ok: boolean; error?: string }> {
  const deletedAt = Date.now();
  bumpSlotGeneration(slot);
  const pending = pendingCloudSaves.get(slot);
  if (pending) {
    clearPendingTimer(pending);
    pendingCloudSaves.delete(slot);
  }
  deleteSlotLocalOnly(slot, deletedAt);

  const userId = activeCloudUserId;
  if (!supabase || !userId) {
    return { ok: true };
  }
  if (pending?.inFlight) {
    // Espera o upsert antigo pousar (ou falhar) antes do tombstone; com a
    // RPC, o LWW por savedAt também recusa o save antigo se ele chegar depois.
    await pending.inFlight.catch(() => false);
  }
  const res = await upsertCloudSlot(userId, slot, { deleted: true, savedAt: deletedAt });
  if (!res.ok) {
    emitSaveStatus({
      type: 'cloud-error',
      slot,
      message: `Erro ao apagar o Espaço ${slot} na nuvem: ${res.error ?? 'erro desconhecido'}`,
    });
    return { ok: false, error: res.error };
  }
  return { ok: true };
}

export function listSaveSlots(): SaveSlotSummary[] {
  ensureLegacySaveMigrated();
  const summaries: SaveSlotSummary[] = [];
  for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
    const data = readSlotData(slot);
    if (!data) {
      summaries.push({
        slot,
        exists: false,
        mode: 'career',
        day: 1,
        money: 0,
        parkLevel: 1,
        parkRating: 0,
        parkStars: 0,
        prestigeCount: 0,
        buildingCount: 0,
        savedAt: null,
      });
    } else {
      summaries.push({
        slot,
        exists: true,
        mode: data.gameMode === 'sandbox' ? 'sandbox' : 'career',
        day: data.day ?? 1,
        money: Math.round(data.money ?? 0),
        parkLevel: data.parkLevel ?? 1,
        parkRating: Math.round(data.parkRating ?? 0),
        parkStars: data.parkStars ?? 0,
        prestigeCount: data.prestigeCount ?? 0,
        buildingCount: Math.max(0, (data.buildings?.length ?? 1) - 1),
        savedAt: data.savedAt ?? null,
      });
    }
  }
  return summaries;
}

// ---------------------------------------------------------------------------
// Sincronização completa ao logar (LWW por savedAt, com saneamento)
// ---------------------------------------------------------------------------

/**
 * Synchronizes all local save slots with Supabase for the signed-in user.
 * Never overwrites newer local or cloud progress: always picks the higher `savedAt`.
 */
export async function syncAllSlotsWithCloud(userId: string): Promise<{ error?: string }> {
  if (!supabase) return {};
  setCloudUserId(userId);

  try {
    const { data: rows, error } = await supabase
      .from(CLOUD_TABLE)
      .select('slot, save_data')
      .eq('user_id', userId);

    if (error) {
      return { error: error.message };
    }
    if (!rows) return {};

    type CloudEntry =
      | { kind: 'save'; data: SaveDataV3; savedAt: number }
      | { kind: 'deleted'; savedAt: number };

    const cloudMap = new Map<number, CloudEntry>();
    for (const row of rows as Array<{ slot: number; save_data: unknown }>) {
      if (typeof row.slot !== 'number' || row.slot < 1 || row.slot > SAVE_SLOT_COUNT) continue;
      if (isDeletedTombstone(row.save_data)) {
        cloudMap.set(row.slot, { kind: 'deleted', savedAt: row.save_data.savedAt });
      } else {
        const sanitized = sanitizeSaveData(row.save_data);
        if (sanitized) {
          cloudMap.set(row.slot, {
            kind: 'save',
            data: sanitized,
            savedAt: sanitized.savedAt ?? 0,
          });
        }
      }
    }

    for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
      const localData = readSlotData(slot);
      const localSavedAt = localData?.savedAt ?? 0;
      const localDeletedAt = readSlotDeletedAt(slot);
      const cloudEntry = cloudMap.get(slot) ?? null;

      if (cloudEntry?.kind === 'deleted') {
        if (localData && localSavedAt > cloudEntry.savedAt) {
          const upRes = await upsertCloudSlot(userId, slot, localData);
          if (!upRes.ok && upRes.error) {
            return { error: upRes.error };
          }
        } else {
          deleteSlotLocalOnly(slot, Math.max(cloudEntry.savedAt, localDeletedAt));
        }
      } else if (cloudEntry?.kind === 'save') {
        if (localDeletedAt > cloudEntry.savedAt) {
          const delRes = await upsertCloudSlot(userId, slot, {
            deleted: true,
            savedAt: localDeletedAt,
          });
          if (!delRes.ok && delRes.error) {
            return { error: delRes.error };
          }
        } else if (!localData || cloudEntry.savedAt > localSavedAt) {
          writeSlotLocalOnly(slot, cloudEntry.data);
        } else if (localSavedAt > cloudEntry.savedAt) {
          const upRes = await upsertCloudSlot(userId, slot, localData);
          if (!upRes.ok && upRes.error) {
            return { error: upRes.error };
          }
        }
      } else {
        if (localData) {
          const upRes = await upsertCloudSlot(userId, slot, localData);
          if (!upRes.ok && upRes.error) {
            return { error: upRes.error };
          }
        } else if (localDeletedAt > 0) {
          await upsertCloudSlot(userId, slot, {
            deleted: true,
            savedAt: localDeletedAt,
          });
        }
      }
    }
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Falha ao sincronizar com a nuvem.' };
  }
}
