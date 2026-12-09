import { supabase } from '../lib/supabase';
import { SAVE_SLOT_COUNT, SAVE_STORAGE_KEY } from './catalog';
import { SaveDataV3, SaveSlotSummary } from './types';

const CLOUD_TABLE = 'parque_solar_saves';
let activeCloudUserId: string | null = null;
const pendingCloudSaves = new Map<number, SaveDataV3>();
const cloudTimers = new Map<number, number>();

export function setCloudUserId(userId: string | null): void {
  activeCloudUserId = userId;
  if (!userId) {
    for (const t of cloudTimers.values()) {
      window.clearTimeout(t);
    }
    cloudTimers.clear();
    pendingCloudSaves.clear();
  }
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

export async function signOutCloud(): Promise<void> {
  setCloudUserId(null);
  if (!supabase) return;
  await supabase.auth.signOut().catch(() => {});
}

interface CloudTombstone {
  deleted: true;
  savedAt: number;
}

async function upsertCloudSlot(
  userId: string,
  slot: number,
  data: SaveDataV3 | CloudTombstone
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase não configurado' };
  try {
    const { error } = await supabase.from(CLOUD_TABLE).upsert(
      {
        user_id: userId,
        slot,
        save_data: data,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,slot' }
    );
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro de rede na nuvem' };
  }
}

function scheduleCloudSave(slot: number, data: SaveDataV3): void {
  const userId = activeCloudUserId;
  if (!supabase || !userId) return;

  pendingCloudSaves.set(slot, data);
  const existing = cloudTimers.get(slot);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  const timerId = window.setTimeout(() => {
    cloudTimers.delete(slot);
    const payload = pendingCloudSaves.get(slot);
    if (payload && activeCloudUserId === userId) {
      pendingCloudSaves.delete(slot);
      void upsertCloudSlot(userId, slot, payload);
    }
  }, 1200);
  cloudTimers.set(slot, timerId);
}

export async function flushCloudSaves(): Promise<{
  ok: boolean;
  syncedCount: number;
  error?: string;
}> {
  const userId = activeCloudUserId;
  if (!supabase || !userId) {
    return { ok: false, syncedCount: 0 };
  }
  for (const t of cloudTimers.values()) {
    window.clearTimeout(t);
  }
  cloudTimers.clear();
  const entries = Array.from(pendingCloudSaves.entries());
  pendingCloudSaves.clear();
  if (entries.length === 0) {
    return { ok: true, syncedCount: 0 };
  }
  const results = await Promise.all(
    entries.map(([slot, data]) => upsertCloudSlot(userId, slot, data))
  );
  const firstErr = results.find((r) => !r.ok)?.error;
  if (firstErr) {
    return { ok: false, syncedCount: 0, error: firstErr };
  }
  return { ok: true, syncedCount: entries.length };
}

function getSlotDeletedKey(slot: number): string {
  return `parque_solar_slot_deleted_${slot}`;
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
    // Ignore storage errors
  }
}

function clearSlotDeletedAt(slot: number): void {
  try {
    window.localStorage.removeItem(getSlotDeletedKey(slot));
  } catch {
    // Ignore storage errors
  }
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

function writeSlotLocalOnly(slot: number, data: SaveDataV3): boolean {
  try {
    const serialized = JSON.stringify(data);
    window.localStorage.setItem(getSlotStorageKey(slot), serialized);
    if (slot === 1) {
      window.localStorage.setItem(SAVE_STORAGE_KEY, serialized);
    }
    clearSlotDeletedAt(slot);
    return true;
  } catch {
    return false;
  }
}

function isDeletedTombstone(parsed: unknown): parsed is CloudTombstone {
  if (!parsed || typeof parsed !== 'object') return false;
  const candidate = parsed as Partial<CloudTombstone>;
  return candidate.deleted === true && typeof candidate.savedAt === 'number';
}

function isValidSaveData(parsed: unknown): parsed is SaveDataV3 {
  if (!parsed || typeof parsed !== 'object') return false;
  const candidate = parsed as Partial<SaveDataV3>;
  return (
    (candidate.version === 1 ||
      candidate.version === 2 ||
      candidate.version === 3 ||
      candidate.version === 4 ||
      candidate.version === 5) &&
    Array.isArray(candidate.buildings)
  );
}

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
      if (isDeletedTombstone(row.save_data)) {
        cloudMap.set(row.slot, { kind: 'deleted', savedAt: row.save_data.savedAt });
      } else if (isValidSaveData(row.save_data)) {
        cloudMap.set(row.slot, {
          kind: 'save',
          data: row.save_data,
          savedAt: row.save_data.savedAt ?? 0,
        });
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

export function getSlotStorageKey(slot: number): string {
  return `parque_solar_slot_${slot}`;
}

/**
 * Migrates the legacy single-slot save (`parque_solar_save_v1`) into Slot 1
 * if Slot 1 is currently empty, so returning players never lose progress.
 */
export function ensureLegacySaveMigrated(): void {
  try {
    const slot1Key = getSlotStorageKey(1);
    if (window.localStorage.getItem(slot1Key)) return;
    const legacy = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (!legacy) return;
    const parsed = JSON.parse(legacy) as Partial<SaveDataV3>;
    if (parsed && Array.isArray(parsed.buildings)) {
      window.localStorage.setItem(slot1Key, legacy);
    }
  } catch {
    // Ignore storage errors
  }
}

export function readSlotData(slot: number): SaveDataV3 | null {
  ensureLegacySaveMigrated();
  try {
    const raw = window.localStorage.getItem(getSlotStorageKey(slot));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveDataV3;
    if (
      !parsed ||
      (parsed.version !== 1 &&
        parsed.version !== 2 &&
        parsed.version !== 3 &&
        parsed.version !== 4 &&
        parsed.version !== 5) ||
      !Array.isArray(parsed.buildings)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeSlotData(slot: number, data: SaveDataV3): boolean {
  const ok = writeSlotLocalOnly(slot, data);
  if (ok) {
    scheduleCloudSave(slot, data);
  }
  return ok;
}

export function deleteSlotData(slot: number): Promise<{ ok: boolean; error?: string }> {
  const deletedAt = Date.now();
  deleteSlotLocalOnly(slot, deletedAt);

  const userId = activeCloudUserId;
  const existing = cloudTimers.get(slot);
  if (existing !== undefined) {
    window.clearTimeout(existing);
    cloudTimers.delete(slot);
  }
  pendingCloudSaves.delete(slot);

  if (supabase && userId) {
    return upsertCloudSlot(userId, slot, { deleted: true, savedAt: deletedAt });
  }
  return Promise.resolve({ ok: true });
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
        parkRating: 0,
        parkStars: data.parkStars ?? 0,
        prestigeCount: data.prestigeCount ?? 0,
        buildingCount: Math.max(0, (data.buildings?.length ?? 1) - 1),
        savedAt: data.savedAt ?? null,
      });
    }
  }
  return summaries;
}
