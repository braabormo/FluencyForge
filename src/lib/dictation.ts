import { diffWords } from 'diff';

export interface DiffToken {
  text: string;
  status: 'correct' | 'missing' | 'extra';
}

export interface DictationResult {
  accuracy: number; // 0-100
  tokens: DiffToken[];
  missedWords: string[];
  extraWords: string[];
}

function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9'\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\u00C0-\u024F\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function evaluateDictation(reference: string, userInput: string): DictationResult {
  const normRef = normalizeForComparison(reference);
  const normUser = normalizeForComparison(userInput);

  if (!normRef) {
    return { accuracy: 100, tokens: [], missedWords: [], extraWords: [] };
  }

  if (!normUser) {
    const refWords = normRef.split(' ');
    return {
      accuracy: 0,
      tokens: [{ text: reference, status: 'missing' }],
      missedWords: refWords,
      extraWords: [],
    };
  }

  const changes = diffWords(normRef, normUser);
  const tokens: DiffToken[] = [];
  const missedWords: string[] = [];
  const extraWords: string[] = [];

  let matchedCount = 0;
  const totalRefWords = normRef.split(' ').filter(Boolean).length;

  for (const part of changes) {
    const clean = part.value.trim();
    if (!clean) continue;
    const words = clean.split(/\s+/).filter(Boolean);

    if (part.removed) {
      tokens.push({ text: clean, status: 'missing' });
      missedWords.push(...words);
    } else if (part.added) {
      tokens.push({ text: clean, status: 'extra' });
      extraWords.push(...words);
    } else {
      tokens.push({ text: clean, status: 'correct' });
      matchedCount += words.length;
    }
  }

  const penalty = Math.min(extraWords.length * 0.25, matchedCount * 0.5);
  const rawScore = ((matchedCount - penalty) / Math.max(1, totalRefWords)) * 100;
  const accuracy = Math.max(0, Math.min(100, Math.round(rawScore)));

  return { accuracy, tokens, missedWords, extraWords };
}
