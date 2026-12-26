import { createEmptyCard, fsrs, generatorParameters, Rating, type Card } from 'ts-fsrs';
import type { FsrsCardState } from '../types';

const f = fsrs(
  generatorParameters({
    enable_fuzz: true,
    enable_short_term: true,
    maximum_interval: 365,
  })
);

export { Rating };

export function toTsFsrsCard(state: FsrsCardState): Card {
  return {
    due: new Date(state.due),
    stability: state.stability,
    difficulty: state.difficulty,
    elapsed_days: state.elapsed_days,
    scheduled_days: state.scheduled_days,
    learning_steps: state.learning_steps ?? 0,
    reps: state.reps,
    lapses: state.lapses,
    state: state.state,
    last_review: state.last_review ? new Date(state.last_review) : undefined,
  };
}

export function fromTsFsrsCard(card: Card): FsrsCardState {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  };
}

export function createInitialFsrsState(now = new Date()): {
  fsrs: FsrsCardState;
  dueAt: number;
} {
  const empty = createEmptyCard(now);
  return {
    fsrs: fromTsFsrsCard(empty),
    dueAt: empty.due.getTime(),
  };
}

export interface RatingPreview {
  rating: Rating;
  labelAr: string;
  labelEn: string;
  intervalText: string;
  nextDue: Date;
}

export function formatIntervalAr(now: Date, next: Date): string {
  const diffMs = Math.max(0, next.getTime() - now.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)} د`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} س`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} ي`;
  const months = Math.round(days / 30);
  return `${months} ش`;
}

export function previewCardRatings(state: FsrsCardState, now = new Date()): RatingPreview[] {
  const card = toTsFsrsCard(state);
  const record = f.repeat(card, now);

  const items: Array<{ rating: Rating; labelAr: string; labelEn: string }> = [
    { rating: Rating.Again, labelAr: 'إعادة', labelEn: 'Again' },
    { rating: Rating.Hard, labelAr: 'صعبة', labelEn: 'Hard' },
    { rating: Rating.Good, labelAr: 'جيدة', labelEn: 'Good' },
    { rating: Rating.Easy, labelAr: 'سهلة', labelEn: 'Easy' },
  ];

  return items.map(({ rating, labelAr, labelEn }) => {
    const nextCard = record[rating as Exclude<Rating, Rating.Manual>].card;
    return {
      rating,
      labelAr,
      labelEn,
      intervalText: formatIntervalAr(now, nextCard.due),
      nextDue: nextCard.due,
    };
  });
}

export function applyCardReview(
  state: FsrsCardState,
  rating: Rating,
  now = new Date()
): { fsrs: FsrsCardState; dueAt: number; isGraduated: boolean } {
  const card = toTsFsrsCard(state);
  const record = f.repeat(card, now);
  const nextCard = record[rating as Exclude<Rating, Rating.Manual>].card;
  return {
    fsrs: fromTsFsrsCard(nextCard),
    dueAt: nextCard.due.getTime(),
    isGraduated: nextCard.reps >= 2 && rating >= Rating.Good,
  };
}
