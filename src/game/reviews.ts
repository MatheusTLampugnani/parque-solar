import { ParkReview, Visitor } from './types';

export interface VisitorMoodInfo {
  label: string;
  tone: 'great' | 'good' | 'neutral' | 'bad';
}

/**
 * Classifies a visitor's current mood from their happiness score (0..100).
 */
export function getVisitorMood(happiness: number): VisitorMoodInfo {
  if (happiness >= 82) return { label: 'Radiante', tone: 'great' };
  if (happiness >= 62) return { label: 'Feliz', tone: 'good' };
  if (happiness >= 40) return { label: 'Neutro', tone: 'neutral' };
  if (happiness >= 22) return { label: 'Incomodado', tone: 'bad' };
  return { label: 'Irritado', tone: 'bad' };
}

export interface VisitorUnhappinessReason {
  /** Stable machine-readable key for UI grouping/icons. */
  key:
    | 'overpriced'
    | 'queue'
    | 'litter'
    | 'broken'
    | 'out_of_stock'
    | 'unmet_need'
    | 'no_rides'
    | 'low_need';
  /** Higher = more dominant in the visitor's experience. */
  priority: number;
  /** Human-readable explanation (pt-BR), faithful to what actually happened. */
  text: string;
}

/**
 * Every concrete reason this visitor may be unhappy, most dominant first.
 * Derived only from counters/needs the simulation actually recorded, so the
 * UI (inspector/review) can explain the mood without inventing causes.
 * Incidents below the old review thresholds (1 lixo, 1 necessidade não
 * atendida, fila moderada) are reported too, with lower priority.
 */
export function getVisitorUnhappinessReasons(
  v: Visitor
): VisitorUnhappinessReason[] {
  const reasons: VisitorUnhappinessReason[] = [];

  if (v.overpricedCount >= 1) {
    reasons.push({
      key: 'overpriced',
      priority: 90 + v.overpricedCount * 5,
      text: 'Achei caro! Os preços poderiam ser mais justos.',
    });
  }

  if (v.maxQueueWait >= 5) {
    reasons.push({
      key: 'queue',
      priority: 70 + v.maxQueueWait,
      text:
        v.maxQueueWait >= 9
          ? 'A fila estava enorme, perdi muito tempo esperando.'
          : 'Esperei um bom tempo na fila.',
    });
  }

  if (v.sawLitterCount >= 1) {
    reasons.push({
      key: 'litter',
      priority: 64 + v.sawLitterCount * 4,
      text:
        v.sawLitterCount >= 2
          ? 'Vi muito lixo no chão. Precisa de mais lixeiras pelo parque.'
          : 'Vi lixo no chão durante o passeio.',
    });
  }

  if (v.sawBrokenCount >= 1) {
    reasons.push({
      key: 'broken',
      priority: 82 + v.sawBrokenCount * 5,
      text: 'Uma atração estava quebrada quando tentei ir.',
    });
  }

  if (v.sawOutOfStockCount >= 1) {
    reasons.push({
      key: 'out_of_stock',
      priority: 78 + v.sawOutOfStockCount * 4,
      text: 'Tentei comprar algo na loja, mas estava sem estoque.',
    });
  }

  if (v.unmetNeedCount >= 1) {
    reasons.push({
      key: 'unmet_need',
      priority: 66 + v.unmetNeedCount * 5,
      text: 'Faltou comida, bebida ou banheiro quando precisei.',
    });
  }

  // Necessidades baixas agora (mesmo sem incidente registrado): explica o
  // humor atual no inspetor enquanto o visitante ainda está no parque.
  const lowNeeds: Array<{ label: string; val: number }> = [
    { label: 'fome', val: v.hunger },
    { label: 'sede', val: v.thirst },
    { label: 'vontade de ir ao banheiro', val: v.bladder },
    { label: 'tédio (pouca diversão)', val: v.fun },
  ].filter((n) => n.val < 30);
  if (lowNeeds.length > 0) {
    lowNeeds.sort((a, b) => a.val - b.val);
    reasons.push({
      key: 'low_need',
      priority: 60 + (30 - lowNeeds[0].val),
      text: `Estou sofrendo com ${lowNeeds[0].label}.`,
    });
  }

  if (v.ridesTaken === 0 && v.timeInPark > 30) {
    reasons.push({
      key: 'no_rides',
      priority: 58,
      text: 'Não consegui aproveitar nenhuma atração.',
    });
  }

  reasons.sort((a, b) => b.priority - a.priority);
  return reasons;
}

/** The single dominant reason, or null if nothing concrete went wrong. */
export function getDominantUnhappinessReason(
  v: Visitor
): VisitorUnhappinessReason | null {
  const reasons = getVisitorUnhappinessReasons(v);
  return reasons.length > 0 ? reasons[0] : null;
}

/**
 * Generates an authentic Brazilian Portuguese park review when a visitor leaves,
 * driven directly by their actual experiences (prices, queues, litter, breakdowns, stock, rides).
 */
export function generateExitReview(
  v: Visitor,
  day: number,
  timeLabel: string,
  reviewId: string
): ParkReview {
  let score = Math.round(1 + (Math.max(0, Math.min(100, v.happiness)) / 100) * 4);

  // Tetos por incidente grave (comportamento anterior preservado): um
  // incidente isolado leve não derruba a nota, mas aparece como motivo.
  if (v.overpricedCount >= 1) score = Math.min(score, 3);
  if (v.maxQueueWait >= 9) score = Math.min(score, 3);
  if (v.sawLitterCount >= 2) score = Math.min(score, 3);
  if (v.sawBrokenCount >= 1) score = Math.min(score, 3);
  if (v.sawOutOfStockCount >= 1) score = Math.min(score, 3);
  if (v.unmetNeedCount >= 2) score = Math.min(score, 2);

  score = Math.max(1, Math.min(5, score));

  // Motivos já ordenados por dominância (antes, no ramo de 4 estrelas, o
  // comentário usava issues[0] sem ordenar e podia citar o motivo errado).
  const reasons = getVisitorUnhappinessReasons(v);
  const dominant = reasons.length > 0 ? reasons[0] : null;

  let comment = '';
  if (dominant && score <= 3) {
    comment = dominant.text;
  } else if (score >= 5) {
    if (v.favoriteRideName) {
      comment = `Parque incrível! Adorei o ${v.favoriteRideName}, quero voltar logo.`;
    } else {
      comment = 'Passeio excelente, tudo limpo, divertido e bem cuidado!';
    }
  } else if (score === 4) {
    if (v.favoriteRideName && !dominant) {
      comment = `Me diverti muito no ${v.favoriteRideName}. Valeu a visita!`;
    } else if (dominant) {
      comment = `Gostei do parque, mas ${dominant.text.toLowerCase()}`;
    } else {
      comment = 'Parque bem agradável e com boas atrações.';
    }
  } else if (v.ridesTaken === 0) {
    comment = 'Faltam mais atrações funcionando para o passeio valer a pena.';
  } else {
    comment = 'A experiência foi mediana, ainda há o que melhorar.';
  }

  const category: ParkReview['category'] =
    score >= 4 ? 'positive' : score === 3 ? 'mixed' : 'negative';

  return {
    id: reviewId,
    visitorName: v.name,
    rating: score,
    comment,
    day,
    timeLabel,
    category,
  };
}
