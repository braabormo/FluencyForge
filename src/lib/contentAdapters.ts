import SrtParser2 from 'srt-parser-2';
import type { ContentUnit } from '../types';
import { uid } from '../db/database';

function cleanSubtitleText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ') // strip HTML <i>, <b>, <font>
    .replace(/\{[^}]+\}/g, ' ') // strip ASS tags
    .replace(/\[[^\]]*\]/g, ' ') // strip SDH [music], [applause]
    .replace(/\([^)]*\)/g, ' ') // strip (sighs)
    .replace(/^[A-Z][A-Z\s]{1,18}:\s*/gm, '') // strip SPEAKER:
    .replace(/^[-–—]\s*/gm, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUsefulCandidate(text: string): boolean {
  if (!text) return false;
  if (text.length < 18 || text.length > 260) return false;
  // Support non-space languages (e.g. Japanese/Chinese) as well as space-delimited languages
  const hasCjk = /[\u3040-\u30FF\u4E00-\u9FFF]/.test(text);
  if (!hasCjk) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 5) return false;
  }
  // Ignore URLs or credits
  if (/https?:\/\/|www\.|subtitles by|synced by/i.test(text)) return false;
  return true;
}

export function parseSrtToUnits(srtRaw: string): ContentUnit[] {
  const parser = new SrtParser2();
  const normalized = srtRaw.replace(/^\uFEFF/, '');
  const cues = parser.fromSrt(normalized);

  const units: ContentUnit[] = [];
  const seen = new Set<string>();

  for (const cue of cues) {
    const text = cleanSubtitleText(cue.text || '');
    if (!isUsefulCandidate(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    units.push({
      id: uid('unit'),
      text,
      startMs: Math.round((cue.startSeconds || 0) * 1000),
      endMs: Math.round((cue.endSeconds || 0) * 1000),
      context: cue.startTime ? `توقيت المشهد ${cue.startTime.split(',')[0]}` : undefined,
    });
  }

  return units;
}

export function parseArticleToUnits(rawText: string): ContentUnit[] {
  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();

  // Split by sentence punctuation (Latin, Arabic, CJK)
  const rawSentences = cleaned.split(/(?<=[.!?؟。！？])\s+|\n+/);
  const units: ContentUnit[] = [];
  const seen = new Set<string>();

  for (const s of rawSentences) {
    const text = s.replace(/\s+/g, ' ').trim();
    if (!isUsefulCandidate(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    units.push({
      id: uid('unit'),
      text,
      context: 'مقتطف مقالي / نصي',
    });
  }

  return units;
}

export function createManualUnit(sentence: string, context?: string): ContentUnit {
  return {
    id: uid('unit'),
    text: sentence.trim(),
    context: context?.trim() || 'إضافة يدوية سريعة',
  };
}

export function formatMs(ms?: number): string {
  if (ms == null || Number.isNaN(ms)) return '';
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
