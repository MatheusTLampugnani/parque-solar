import { SAVE_SLOT_COUNT, SAVE_STORAGE_KEY } from './catalog';
import { SaveDataV3, SaveSlotSummary } from './types';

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
  try {
    const serialized = JSON.stringify(data);
    window.localStorage.setItem(getSlotStorageKey(slot), serialized);
    if (slot === 1) {
      window.localStorage.setItem(SAVE_STORAGE_KEY, serialized);
    }
    return true;
  } catch {
    return false;
  }
}

export function deleteSlotData(slot: number): void {
  try {
    window.localStorage.removeItem(getSlotStorageKey(slot));
    if (slot === 1) {
      window.localStorage.removeItem(SAVE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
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
        buildingCount: Math.max(0, (data.buildings?.length ?? 1) - 1),
        savedAt: data.savedAt ?? null,
      });
    }
  }
  return summaries;
}
