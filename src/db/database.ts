import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  AudioCacheEntry,
  Deck,
  ErrorCategory,
  ErrorEntry,
  LanguageProfile,
  PracticeLog,
  SentenceCard,
  SkillType,
  SpeakingSession,
  StrandTargets,
  StrandType,
  StudyPlan,
  WritingSession,
} from '../types';

export class FluencyForgeDB extends Dexie {
  profiles!: Table<LanguageProfile, string>;
  studyPlans!: Table<StudyPlan, string>;
  decks!: Table<Deck, string>;
  cards!: Table<SentenceCard, string>;
  audioCache!: Table<AudioCacheEntry, string>;
  practiceLogs!: Table<PracticeLog, string>;
  speakingSessions!: Table<SpeakingSession, string>;
  writingSessions!: Table<WritingSession, string>;
  errorJournal!: Table<ErrorEntry, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('FluencyForgeDB');
    this.version(1).stores({
      profiles: 'id, targetLanguage, updatedAt',
      studyPlans: 'id, profileId, createdAt',
      decks: 'id, profileId, createdAt',
      cards: 'id, profileId, deckId, dueAt, updatedAt',
      audioCache: 'key, createdAt',
      practiceLogs: 'id, profileId, dateKey, strand, createdAt',
      speakingSessions: 'id, profileId, createdAt',
      writingSessions: 'id, profileId, createdAt',
      errorJournal: 'id, profileId, status, category, lastSeenAt',
      settings: 'id',
    });
  }
}

export const db = new FluencyForgeDB();

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function todayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function yesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return todayDateKey(d);
}

export function computeStrandTargets(
  dailyMinutes: 30 | 60 | 90,
  prioritySkills: SkillType[] = []
): StrandTargets {
  const base = Math.round(dailyMinutes / 4);
  const targets: StrandTargets = {
    input: base,
    language_focused: base,
    fluency: base,
    output: dailyMinutes - base * 3,
  };
  // Slight intelligent boost (+3m) to weakest skills while preserving Paul Nation's ~25% balance
  if (dailyMinutes >= 60 && prioritySkills.length > 0) {
    const weakest = prioritySkills[0];
    if (weakest === 'speaking') {
      targets.fluency += 3;
      targets.input -= 3;
    } else if (weakest === 'writing') {
      targets.output += 3;
      targets.input -= 3;
    } else if (weakest === 'listening') {
      targets.language_focused += 3;
      targets.output -= 3;
    }
  }
  return targets;
}

export function buildDefault12WeekPlan(
  profile: LanguageProfile,
  goal = 'الطلاقة الشاملة والانتقال إلى C1',
  prioritySkills: SkillType[] = ['speaking', 'listening']
): StudyPlan {
  const now = Date.now();
  return {
    id: uid('plan'),
    profileId: profile.id,
    title: `خطة 12 أسبوعاً — ${profile.targetLanguage} (${profile.cefrOverall} ← ${profile.targetCefr})`,
    goal,
    dailyMinutes: profile.dailyGoalMinutes,
    strandTargets: computeStrandTargets(profile.dailyGoalMinutes, prioritySkills),
    prioritySkills,
    milestones: [
      {
        weekRange: 'الأسابيع 1 – 4',
        title: 'كسر هضبة المستوى المتوسط وتصفية الأذن',
        focus: 'استخراج 150–200 تركيب أصيل (Chunks) + إملاء يومي + كسر رهبة التحدث بـ 2/1.5/1',
        tasks: [
          'استخراج 5–8 جمل i+1 يومياً من الأفلام أو المقالات',
          'إملاء صوتي دقيق ومقارنة الكلمات المفقودة يومياً',
          'مراجعة FSRS اليومية بدون انقطاع (5–10 دقائق)',
          'حصر أهم 10 أخطاء متحجرة في سجل الأخطاء',
        ],
      },
      {
        weekRange: 'الأسابيع 5 – 8',
        title: 'توسيع التعقيد اللغوي والطلاقة التلقائية',
        focus: 'ترقية التحدث إلى 4/3/2 دقيقة كاملة + توظيف التراكيب المحفوظة في الكتابة اليومية',
        tasks: [
          'تحدي الكتابة النشطة: توظيف 4 تراكيب جديدة في كل فقرة',
          'التدرب على التظليل الصوتي (Shadowing) لسرعة المتحدث الأصلي 1.0x',
          'مواضيع تحدث تحليلية (رأي، مقارنة، حل مشكلات)',
          'إعادة اختبار تحديد المستوى النصفي في الأسبوع 6 لقياس التقدم',
        ],
      },
      {
        weekRange: 'الأسابيع 9 – 12',
        title: 'الدقة المتقدمة وأسلوب C1 الطبيعي',
        focus: 'إغلاق 80% من الأخطاء المتحجرة + صياغة متماسكة ونبرة طبيعية',
        tasks: [
          'مراجعة وإتقان سجل الأخطاء المتحجرة بشكل أسبوعي',
          'تلخيص مشهد كامل أو مقال بصوتك ثم كتابةً بمستوى C1',
          'تظليل مقاطع سريعة بدون نص مع التركيز على النبرة والربط الصوتي',
          'اختبار التخرج النهائي في الأسبوع 12 لمقارنة المهارات الأربع',
        ],
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export async function ensureAppInitialized(): Promise<{
  settings: AppSettings;
  profile: LanguageProfile;
}> {
  let settings = await db.settings.get('singleton');
  const profiles = await db.profiles.toArray();
  let profile = profiles[0];

  if (!profile) {
    const now = Date.now();
    profile = {
      id: uid('prof'),
      targetLanguage: 'English',
      targetLangCode: 'en-US',
      nativeLanguage: 'العربية',
      cefrOverall: 'B1+',
      targetCefr: 'C1',
      skillLevels: {
        listening: 'B1+',
        speaking: 'B1',
        reading: 'B2',
        writing: 'B1+',
      },
      dailyGoalMinutes: 60,
      goalFocus: 'كسر هضبة B1–B2 والوصول إلى طلاقة C1',
      streak: 0,
      lastActiveDate: null,
      xp: 0,
      level: 1,
      knownChunks: [],
      placementCompleted: false,
      activePlanId: null,
      createdAt: now,
      updatedAt: now,
    };
    const defaultPlan = buildDefault12WeekPlan(profile);
    profile.activePlanId = defaultPlan.id;
    await db.profiles.put(profile);
    await db.studyPlans.put(defaultPlan);
  }

  if (!settings) {
    settings = {
      id: 'singleton',
      activeProfileId: profile.id,
      geminiApiKey: '',
      googleClientId: '',
      uiLanguage: 'ar',
      colorScheme: 'light',
      soundEffects: true,
      subtleMascot: false,
      lastDriveSyncAt: null,
    };
    await db.settings.put(settings);
  } else if (!settings.activeProfileId || !(await db.profiles.get(settings.activeProfileId))) {
    settings = { ...settings, activeProfileId: profile.id };
    await db.settings.put(settings);
  } else {
    const active = await db.profiles.get(settings.activeProfileId);
    if (active) profile = active;
  }

  return { settings, profile };
}

export async function logPracticeActivity(params: {
  profileId: string;
  strand: StrandType;
  skill: SkillType;
  minutes: number;
  xpEarned: number;
  activityType: string;
  score?: number;
}): Promise<{ newXp: number; newStreak: number; comboUnlocked: boolean }> {
  const dateKey = todayDateKey();
  const now = Date.now();

  await db.practiceLogs.put({
    id: uid('log'),
    profileId: params.profileId,
    dateKey,
    strand: params.strand,
    skill: params.skill,
    minutes: Math.max(1, Math.round(params.minutes)),
    xpEarned: params.xpEarned,
    activityType: params.activityType,
    score: params.score,
    createdAt: now,
  });

  const profile = await db.profiles.get(params.profileId);
  if (!profile) {
    return { newXp: params.xpEarned, newStreak: 1, comboUnlocked: false };
  }

  // Check if all 4 strands now have activity today for 4-Strand Combo Bonus
  const todayLogs = await db.practiceLogs
    .where('dateKey')
    .equals(dateKey)
    .filter((l) => l.profileId === params.profileId)
    .toArray();

  const strandsDone = new Set(todayLogs.map((l) => l.strand));
  const alreadyAwardedCombo = todayLogs.some((l) => l.activityType === 'four_strand_combo');
  let bonusXp = 0;
  let comboUnlocked = false;
  if (strandsDone.size === 4 && !alreadyAwardedCombo) {
    bonusXp = 50;
    comboUnlocked = true;
    await db.practiceLogs.put({
      id: uid('log'),
      profileId: params.profileId,
      dateKey,
      strand: 'fluency',
      skill: 'speaking',
      minutes: 0,
      xpEarned: bonusXp,
      activityType: 'four_strand_combo',
      createdAt: now + 1,
    });
  }

  let streak = profile.streak;
  if (profile.lastActiveDate !== dateKey) {
    if (profile.lastActiveDate === yesterdayDateKey()) {
      streak = profile.streak + 1;
    } else {
      streak = 1;
    }
  }

  const newXp = profile.xp + params.xpEarned + bonusXp;
  const newLevel = Math.floor(newXp / 250) + 1;

  await db.profiles.update(profile.id, {
    xp: newXp,
    level: newLevel,
    streak,
    lastActiveDate: dateKey,
    updatedAt: now,
  });

  return { newXp, newStreak: streak, comboUnlocked };
}

export async function addOrBumpError(params: {
  profileId: string;
  category: ErrorCategory;
  pattern: string;
  userExample: string;
  naturalCorrection: string;
}): Promise<void> {
  const normalized = params.pattern.trim().toLowerCase();
  if (!normalized) return;

  const existing = await db.errorJournal
    .where('profileId')
    .equals(params.profileId)
    .filter((e) => e.pattern.trim().toLowerCase() === normalized)
    .first();

  const now = Date.now();
  if (existing) {
    await db.errorJournal.update(existing.id, {
      occurrences: existing.occurrences + 1,
      userExample: params.userExample || existing.userExample,
      naturalCorrection: params.naturalCorrection || existing.naturalCorrection,
      status: 'active',
      lastSeenAt: now,
    });
  } else {
    await db.errorJournal.put({
      id: uid('err'),
      profileId: params.profileId,
      category: params.category,
      pattern: params.pattern.trim(),
      userExample: params.userExample.trim(),
      naturalCorrection: params.naturalCorrection.trim(),
      occurrences: 1,
      status: 'active',
      lastSeenAt: now,
      createdAt: now,
    });
  }
}

export async function recordKnownChunk(profileId: string, chunk: string): Promise<void> {
  const clean = chunk.trim();
  if (!clean) return;
  const profile = await db.profiles.get(profileId);
  if (!profile) return;
  const exists = profile.knownChunks.some((c) => c.toLowerCase() === clean.toLowerCase());
  if (!exists) {
    await db.profiles.update(profileId, {
      knownChunks: [...profile.knownChunks, clean],
      updatedAt: Date.now(),
    });
  }
}

export interface SyncBackupPayload {
  version: 1;
  exportedAt: number;
  profiles: LanguageProfile[];
  studyPlans: StudyPlan[];
  decks: Deck[];
  cards: SentenceCard[];
  practiceLogs: PracticeLog[];
  speakingSessions: SpeakingSession[];
  writingSessions: WritingSession[];
  errorJournal: ErrorEntry[];
}

export async function exportSyncPayload(): Promise<SyncBackupPayload> {
  const [
    profiles,
    studyPlans,
    decks,
    cards,
    practiceLogs,
    speakingSessions,
    writingSessions,
    errorJournal,
  ] = await Promise.all([
    db.profiles.toArray(),
    db.studyPlans.toArray(),
    db.decks.toArray(),
    db.cards.toArray(),
    db.practiceLogs.toArray(),
    db.speakingSessions.toArray(),
    db.writingSessions.toArray(),
    db.errorJournal.toArray(),
  ]);

  return {
    version: 1,
    exportedAt: Date.now(),
    profiles,
    studyPlans,
    decks,
    cards,
    practiceLogs,
    speakingSessions,
    writingSessions,
    errorJournal,
  };
}

export async function mergeSyncPayload(payload: SyncBackupPayload): Promise<{
  mergedCards: number;
  mergedProfiles: number;
}> {
  let mergedCards = 0;
  let mergedProfiles = 0;

  await db.transaction(
    'rw',
    [
      db.profiles,
      db.studyPlans,
      db.decks,
      db.cards,
      db.practiceLogs,
      db.speakingSessions,
      db.writingSessions,
      db.errorJournal,
    ],
    async () => {
      for (const p of payload.profiles ?? []) {
        const local = await db.profiles.get(p.id);
        if (!local || (p.updatedAt ?? 0) > (local.updatedAt ?? 0)) {
          await db.profiles.put(p);
          mergedProfiles++;
        }
      }
      for (const plan of payload.studyPlans ?? []) {
        const local = await db.studyPlans.get(plan.id);
        if (!local || (plan.updatedAt ?? 0) > (local.updatedAt ?? 0)) {
          await db.studyPlans.put(plan);
        }
      }
      for (const deck of payload.decks ?? []) {
        const local = await db.decks.get(deck.id);
        if (!local || (deck.updatedAt ?? 0) > (local.updatedAt ?? 0)) {
          await db.decks.put(deck);
        }
      }
      for (const card of payload.cards ?? []) {
        const local = await db.cards.get(card.id);
        if (!local || (card.updatedAt ?? 0) > (local.updatedAt ?? 0)) {
          await db.cards.put(card);
          mergedCards++;
        }
      }
      for (const log of payload.practiceLogs ?? []) {
        if (!(await db.practiceLogs.get(log.id))) {
          await db.practiceLogs.put(log);
        }
      }
      for (const s of payload.speakingSessions ?? []) {
        if (!(await db.speakingSessions.get(s.id))) {
          await db.speakingSessions.put(s);
        }
      }
      for (const w of payload.writingSessions ?? []) {
        if (!(await db.writingSessions.get(w.id))) {
          await db.writingSessions.put(w);
        }
      }
      for (const err of payload.errorJournal ?? []) {
        const local = await db.errorJournal.get(err.id);
        if (!local || (err.lastSeenAt ?? 0) > (local.lastSeenAt ?? 0)) {
          await db.errorJournal.put(err);
        }
      }
    }
  );

  return { mergedCards, mergedProfiles };
}
