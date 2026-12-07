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
  const issues: Array<{ priority: number; text: string }> = [];

  if (v.overpricedCount >= 1) {
    issues.push({
      priority: 90 + v.overpricedCount * 5,
      text: 'Achei caro! Os preços poderiam ser mais justos.',
    });
    score = Math.min(score, 3);
  }

  if (v.maxQueueWait >= 9) {
    issues.push({
      priority: 88 + v.maxQueueWait,
      text: 'A fila estava enorme, perdi muito tempo esperando.',
    });
    score = Math.min(score, 3);
  }

  if (v.sawLitterCount >= 2) {
    issues.push({
      priority: 84 + v.sawLitterCount * 4,
      text: 'Vi muito lixo no chão. Precisa de mais lixeiras pelo parque.',
    });
    score = Math.min(score, 3);
  }

  if (v.sawBrokenCount >= 1) {
    issues.push({
      priority: 82 + v.sawBrokenCount * 5,
      text: 'Uma atração estava quebrada quando tentei ir.',
    });
    score = Math.min(score, 3);
  }

  if (v.sawOutOfStockCount >= 1) {
    issues.push({
      priority: 78 + v.sawOutOfStockCount * 4,
      text: 'Tentei comprar algo na loja, mas estava sem estoque.',
    });
    score = Math.min(score, 3);
  }

  if (v.unmetNeedCount >= 2) {
    issues.push({
      priority: 76,
      text: 'Faltou comida, bebida ou banheiro quando precisei.',
    });
    score = Math.min(score, 2);
  }

  score = Math.max(1, Math.min(5, score));

  let comment = '';
  if (issues.length > 0 && score <= 3) {
    issues.sort((a, b) => b.priority - a.priority);
    comment = issues[0].text;
  } else if (score >= 5) {
    if (v.favoriteRideName) {
      comment = `Parque incrível! Adorei o ${v.favoriteRideName}, quero voltar logo.`;
    } else {
      comment = 'Passeio excelente, tudo limpo, divertido e bem cuidado!';
    }
  } else if (score === 4) {
    if (v.favoriteRideName && issues.length === 0) {
      comment = `Me diverti muito no ${v.favoriteRideName}. Valeu a visita!`;
    } else if (issues.length > 0) {
      comment = `Gostei do parque, mas ${issues[0].text.toLowerCase()}`;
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
