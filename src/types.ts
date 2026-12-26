export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B1+' | 'B2' | 'B2+' | 'C1' | 'C2';

export type StrandType = 'input' | 'language_focused' | 'fluency' | 'output';
export type SkillType = 'listening' | 'speaking' | 'reading' | 'writing';

export type MascotPose =
  | 'welcome'
  | 'listening'
  | 'speaking'
  | 'writing'
  | 'celebrate'
  | 'streak'
  | 'thinking'
  | 'encourage'
  | 'movie'
  | 'placement'
  | 'resting'
  | 'champion';

export interface SkillLevels {
  listening: CEFRLevel;
  speaking: CEFRLevel;
  reading: CEFRLevel;
  writing: CEFRLevel;
}

export interface StrandTargets {
  input: number;
  language_focused: number;
  fluency: number;
  output: number;
}

export interface LanguageProfile {
  id: string;
  targetLanguage: string;
  targetLangCode: string; // e.g., 'en-US', 'ja-JP', 'de-DE', 'es-ES', 'fr-FR'
  nativeLanguage: string;
  cefrOverall: CEFRLevel;
  targetCefr: CEFRLevel;
  skillLevels: SkillLevels;
  dailyGoalMinutes: 30 | 60 | 90;
  goalFocus: string;
  streak: number;
  lastActiveDate: string | null; // YYYY-MM-DD
  xp: number;
  level: number;
  knownChunks: string[];
  placementCompleted: boolean;
  activePlanId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface WeeklyMilestone {
  weekRange: string;
  title: string;
  focus: string;
  tasks: string[];
}

export interface PlacementReport {
  overallCefr: CEFRLevel;
  skillScores: {
    listening: number; // 0-100
    speaking: number;
    reading: number;
    writing: number;
  };
  skillLevels: SkillLevels;
  strengths: string[];
  weaknesses: string[];
  summaryAr: string;
  recommendedDailyPlanAr: string;
  detectedErrors: Array<{
    category: ErrorCategory;
    pattern: string;
    userExample: string;
    naturalCorrection: string;
  }>;
  takenAt: number;
}

export interface StudyPlan {
  id: string;
  profileId: string;
  title: string;
  goal: string;
  dailyMinutes: 30 | 60 | 90;
  strandTargets: StrandTargets;
  prioritySkills: SkillType[];
  milestones: WeeklyMilestone[];
  placementReport?: PlacementReport;
  createdAt: number;
  updatedAt: number;
}

export type ContentSourceType = 'srt' | 'text' | 'audio' | 'manual';

export interface ContentUnit {
  id: string;
  text: string;
  startMs?: number;
  endMs?: number;
  context?: string;
}

export interface Deck {
  id: string;
  profileId: string;
  title: string;
  sourceType: ContentSourceType;
  cardCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface FsrsCardState {
  due: string; // ISO string
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps?: number;
  reps: number;
  lapses: number;
  state: number; // 0 New, 1 Learning, 2 Review, 3 Relearning
  last_review?: string;
}

export interface SentenceCard {
  id: string;
  profileId: string;
  deckId: string;
  sentence: string;
  targetChunk: string;
  contextMeaning: string;
  nativeGloss: string;
  cefr: string;
  whyUseful: string;
  audioCacheKey?: string;
  startMs?: number;
  endMs?: number;
  fsrs: FsrsCardState;
  dueAt: number; // epoch ms for Dexie index
  createdAt: number;
  updatedAt: number;
}

export interface AudioCacheEntry {
  key: string;
  blob: Blob;
  mimeType: string;
  source: 'tts' | 'clip';
  createdAt: number;
}

export interface PracticeLog {
  id: string;
  profileId: string;
  dateKey: string; // YYYY-MM-DD
  strand: StrandType;
  skill: SkillType;
  minutes: number;
  xpEarned: number;
  activityType: string;
  score?: number;
  createdAt: number;
}

export interface SpeakingRoundRecord {
  label: string; // '4:00' | '3:00' | '2:00' etc.
  durationSec: number;
  completed: boolean;
}

export interface SpeakingFeedback {
  transcript: string;
  fluencyScore: number;
  pronunciationScore: number;
  estimatedCefr: string;
  paceAssessment: string;
  summaryAr: string;
  c1Upgrades: Array<{
    original: string;
    upgraded: string;
    whyAr: string;
  }>;
  errors: Array<{
    category: ErrorCategory;
    pattern: string;
    userExample: string;
    naturalCorrection: string;
  }>;
}

export interface SpeakingSession {
  id: string;
  profileId: string;
  topic: string;
  mode: '432' | '2151';
  rounds: SpeakingRoundRecord[];
  feedback?: SpeakingFeedback;
  createdAt: number;
}

export interface WritingFeedback {
  overallScore: number;
  estimatedCefr: string;
  chunksEvaluated: Array<{
    chunk: string;
    usedNaturally: boolean;
    commentAr: string;
  }>;
  c1Rewrite: string;
  summaryAr: string;
  corrections: Array<{
    original: string;
    fixed: string;
    reasonAr: string;
  }>;
  errors: Array<{
    category: ErrorCategory;
    pattern: string;
    userExample: string;
    naturalCorrection: string;
  }>;
}

export interface WritingSession {
  id: string;
  profileId: string;
  prompt: string;
  targetChunks: string[];
  draft: string;
  feedback?: WritingFeedback;
  createdAt: number;
}

export type ErrorCategory =
  | 'grammar'
  | 'prepositions'
  | 'collocations'
  | 'pronunciation'
  | 'word_choice';

export interface ErrorEntry {
  id: string;
  profileId: string;
  category: ErrorCategory;
  pattern: string;
  userExample: string;
  naturalCorrection: string;
  occurrences: number;
  status: 'active' | 'mastered';
  lastSeenAt: number;
  createdAt: number;
}

export interface PronunciationFeedback {
  score: number;
  clarityNoteAr: string;
  stressAndRhythmAr: string;
  troubleWords: Array<{
    word: string;
    tipAr: string;
  }>;
  encouragementAr: string;
}

export type AppFontChoice = 'ibm' | 'rubik' | 'tajawal' | 'readex' | 'system';

export interface AppSettings {
  id: 'singleton';
  activeProfileId: string | null;
  geminiApiKey: string;
  googleClientId: string;
  uiLanguage: 'ar' | 'en';
  colorScheme: 'light' | 'dark';
  fontChoice?: AppFontChoice;
  soundEffects: boolean;
  subtleMascot: boolean;
  lastDriveSyncAt: number | null;
}

export interface CoachInsight {
  headlineAr: string;
  bodyAr: string;
  todayFocusAr: string;
  pose: MascotPose;
  generatedAt: number;
}
