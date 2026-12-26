import { GoogleGenAI } from '@google/genai';
import type {
  CEFRLevel,
  CoachInsight,
  ContentUnit,
  ErrorEntry,
  LanguageProfile,
  PlacementReport,
  PronunciationFeedback,
  SpeakingFeedback,
  WritingFeedback,
} from '../types';
import { base64ToBlob, blobToBase64 } from './audio';

const TEXT_MODEL = 'gemini-4-hydrogen';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

function createClient(apiKey: string, useBeta = false): GoogleGenAI {
  if (!apiKey.trim()) {
    throw new Error('الرجاء إضافة مفتاح Gemini API في الإعدادات أولاً.');
  }
  return useBeta
    ? new GoogleGenAI({ apiKey: apiKey.trim(), httpOptions: { apiVersion: 'v1beta' } })
    : new GoogleGenAI({ apiKey: apiKey.trim() });
}

function parseJsonSafe<T>(raw: string | null | undefined): T {
  if (!raw) throw new Error('لم يصل رد نصي من Gemini API.');
  const trimmed = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  return JSON.parse(trimmed) as T;
}

export async function testGeminiConnection(apiKey: string): Promise<string> {
  const ai = createClient(apiKey);
  const res = await ai.interactions.create({
    model: TEXT_MODEL,
    input: 'Reply with exactly one short cheerful sentence in Arabic confirming FluencyForge AI Coach is connected.',
    store: false,
  });
  return res.output_text || 'تم الاتصال بنجاح!';
}

export interface MinedCandidate {
  unitId: string;
  sentence: string;
  targetChunk: string;
  contextMeaning: string;
  nativeGloss: string;
  cefr: string;
  whyUseful: string;
  startMs?: number;
  endMs?: number;
}

export async function mineSentencesAI(
  apiKey: string,
  units: ContentUnit[],
  profile: LanguageProfile,
  desiredCount = 8
): Promise<MinedCandidate[]> {
  const ai = createClient(apiKey);
  const samplePool = units.slice(0, 80);
  const knownSummary = profile.knownChunks.slice(-120).join(', ') || 'None yet';

  const schema = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer', description: 'Zero-based index from the candidate list.' },
            targetChunk: {
              type: 'string',
              description: 'The key multi-word collocation, phrasal verb, or idiom inside the sentence.',
            },
            contextMeaning: {
              type: 'string',
              description: 'Natural explanation in the target language.',
            },
            nativeGloss: {
              type: 'string',
              description: `Concise, natural meaning in ${profile.nativeLanguage}.`,
            },
            cefr: {
              type: 'string',
              description: 'Estimated CEFR tag like B1+, B2, B2+, or C1.',
            },
            whyUseful: {
              type: 'string',
              description: `One short sentence in ${profile.nativeLanguage} explaining why this upgrades the learner beyond ${profile.cefrOverall}.`,
            },
          },
          required: ['index', 'targetChunk', 'contextMeaning', 'nativeGloss', 'cefr', 'whyUseful'],
        },
      },
    },
    required: ['items'],
  };

  const numberedList = samplePool.map((u, idx) => `[${idx}] ${u.text}`).join('\n');

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    system_instruction: `You are an expert Second Language Acquisition (SLA) curator applying Krashen's i+1 hypothesis and lexical-chunk phraseology.
Target language: ${profile.targetLanguage}
Learner native language: ${profile.nativeLanguage}
Current level: ${profile.cefrOverall} -> Target: ${profile.targetCefr}
Already known/mastered chunks to AVOID repeating: ${knownSummary}
Select up to ${desiredCount} of the highest-value natural sentences from the provided list that contain rich idioms, collocations, phrasal verbs, or nuanced syntax appropriate for moving from ${profile.cefrOverall} toward ${profile.targetCefr}. Skip trivial filler lines.`,
    input: `Candidate sentences:\n${numberedList}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  const parsed = parseJsonSafe<{
    items: Array<{
      index: number;
      targetChunk: string;
      contextMeaning: string;
      nativeGloss: string;
      cefr: string;
      whyUseful: string;
    }>;
  }>(interaction.output_text);

  const results: MinedCandidate[] = [];
  for (const item of parsed.items ?? []) {
    const u = samplePool[item.index];
    if (!u) continue;
    results.push({
      unitId: u.id,
      sentence: u.text,
      targetChunk: item.targetChunk,
      contextMeaning: item.contextMeaning,
      nativeGloss: item.nativeGloss,
      cefr: item.cefr,
      whyUseful: item.whyUseful,
      startMs: u.startMs,
      endMs: u.endMs,
    });
  }
  return results;
}

/** Local heuristic fallback when user hasn't entered an API key yet */
export function mineSentencesLocalFallback(
  units: ContentUnit[],
  desiredCount = 8
): MinedCandidate[] {
  const sorted = [...units].sort((a, b) => {
    const score = (s: string) => {
      const len = s.length;
      return len >= 40 && len <= 125 ? 100 - Math.abs(80 - len) : 20;
    };
    return score(b.text) - score(a.text);
  });

  return sorted.slice(0, desiredCount).map((u) => {
    const words = u.text.split(/\s+/);
    const mid = Math.max(0, Math.floor(words.length / 2) - 1);
    const chunk = words.slice(mid, mid + 3).join(' ').replace(/[.,!?]+$/, '');
    return {
      unitId: u.id,
      sentence: u.text,
      targetChunk: chunk || u.text.slice(0, 24),
      contextMeaning: 'Extracted locally — connect Gemini API for full semantic & i+1 analysis.',
      nativeGloss: 'جملة مستخرجة محلياً (أضف مفتاح Gemini للشرح التلقائي الدقيق)',
      cefr: 'B2',
      whyUseful: 'جملة طبيعية مناسبة للتدرب على الإملاء والتظليل الصوتي.',
      startMs: u.startMs,
      endMs: u.endMs,
    };
  });
}

export async function generateGeminiTTS(
  apiKey: string,
  text: string,
  targetLanguage = 'English',
  voice = 'Kore'
): Promise<Blob> {
  const ai = createClient(apiKey, true);
  const interaction = await ai.interactions.create({
    model: TTS_MODEL,
    store: false,
    input: [
      {
        type: 'user_input',
        content: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: `natural, expressive native ${targetLanguage} conversational pacing`,
              },
            ],
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [{ voice }],
    },
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('لم يُرجع نموذج الصوت بيانات صوتية.');
  }
  return base64ToBlob(audio.data, audio.mime_type || 'audio/wav');
}

export async function evaluatePronunciationAI(
  apiKey: string,
  audioBlob: Blob,
  referenceText: string,
  profile: LanguageProfile
): Promise<PronunciationFeedback> {
  const ai = createClient(apiKey);
  const base64Audio = await blobToBase64(audioBlob);
  const mimeType = audioBlob.type.split(';')[0] || 'audio/webm';

  const schema = {
    type: 'object',
    properties: {
      score: { type: 'integer', description: 'Pronunciation & prosody score from 0 to 100.' },
      clarityNoteAr: { type: 'string', description: `Concise assessment of clarity in ${profile.nativeLanguage}.` },
      stressAndRhythmAr: {
        type: 'string',
        description: `Specific note on intonation, word stress, and connected speech in ${profile.nativeLanguage}.`,
      },
      troubleWords: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            word: { type: 'string' },
            tipAr: { type: 'string' },
          },
          required: ['word', 'tipAr'],
        },
      },
      encouragementAr: { type: 'string', description: `Warm short encouraging tip in ${profile.nativeLanguage}.` },
    },
    required: ['score', 'clarityNoteAr', 'stressAndRhythmAr', 'troubleWords', 'encouragementAr'],
  };

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    system_instruction: `You are a supportive, sharp pronunciation & prosody coach for ${profile.targetLanguage} learners (${profile.cefrOverall} -> ${profile.targetCefr}). Listen carefully to the actual audio recording, compare it to the target sentence, and give concrete actionable feedback in ${profile.nativeLanguage}.`,
    input: [
      {
        type: 'text',
        text: `Reference sentence to shadow: "${referenceText}"\nListen to the learner's recording and evaluate accuracy, rhythm, stress, and connected speech.`,
      },
      {
        type: 'audio',
        data: base64Audio,
        mime_type: mimeType as 'audio/wav',
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  return parseJsonSafe<PronunciationFeedback>(interaction.output_text);
}

export async function evaluateSpeaking432AI(
  apiKey: string,
  audioBlob: Blob,
  topic: string,
  profile: LanguageProfile
): Promise<SpeakingFeedback> {
  const ai = createClient(apiKey);
  const base64Audio = await blobToBase64(audioBlob);
  const mimeType = audioBlob.type.split(';')[0] || 'audio/webm';

  const schema = {
    type: 'object',
    properties: {
      transcript: { type: 'string', description: 'Accurate verbatim transcript of what the learner said.' },
      fluencyScore: { type: 'integer', description: 'Fluency score 0-100.' },
      pronunciationScore: { type: 'integer', description: 'Pronunciation clarity score 0-100.' },
      estimatedCefr: { type: 'string', description: 'Estimated CEFR of this speaking sample (e.g. B1+, B2, C1).' },
      paceAssessment: { type: 'string', description: `Short pace & hesitation note in ${profile.nativeLanguage}.` },
      summaryAr: { type: 'string', description: `Overall encouraging coaching summary in ${profile.nativeLanguage}.` },
      c1Upgrades: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            original: { type: 'string' },
            upgraded: { type: 'string' },
            whyAr: { type: 'string' },
          },
          required: ['original', 'upgraded', 'whyAr'],
        },
      },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: ['grammar', 'prepositions', 'collocations', 'pronunciation', 'word_choice'],
            },
            pattern: { type: 'string' },
            userExample: { type: 'string' },
            naturalCorrection: { type: 'string' },
          },
          required: ['category', 'pattern', 'userExample', 'naturalCorrection'],
        },
      },
    },
    required: [
      'transcript',
      'fluencyScore',
      'pronunciationScore',
      'estimatedCefr',
      'paceAssessment',
      'summaryAr',
      'c1Upgrades',
      'errors',
    ],
  };

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    system_instruction: `You are an expert ${profile.targetLanguage} speaking coach evaluating a 4/3/2 fluency monologue from a ${profile.cefrOverall} learner aiming for ${profile.targetCefr}. Transcribe accurately, diagnose fossilized errors (max 4), and give 3 high-impact B2->C1 phrasing upgrades. Feedback prose must be in ${profile.nativeLanguage}.`,
    input: [
      {
        type: 'text',
        text: `Speaking topic: "${topic}". Listen to the attached audio monologue and evaluate it thoroughly.`,
      },
      {
        type: 'audio',
        data: base64Audio,
        mime_type: mimeType as 'audio/wav',
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  return parseJsonSafe<SpeakingFeedback>(interaction.output_text);
}

export async function evaluateWritingAI(
  apiKey: string,
  draft: string,
  prompt: string,
  targetChunks: string[],
  profile: LanguageProfile
): Promise<WritingFeedback> {
  const ai = createClient(apiKey);

  const schema = {
    type: 'object',
    properties: {
      overallScore: { type: 'integer' },
      estimatedCefr: { type: 'string' },
      chunksEvaluated: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            chunk: { type: 'string' },
            usedNaturally: { type: 'boolean' },
            commentAr: { type: 'string' },
          },
          required: ['chunk', 'usedNaturally', 'commentAr'],
        },
      },
      c1Rewrite: { type: 'string', description: 'A natural, cohesive C1-level rewrite preserving the learner ideas.' },
      summaryAr: { type: 'string' },
      corrections: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            original: { type: 'string' },
            fixed: { type: 'string' },
            reasonAr: { type: 'string' },
          },
          required: ['original', 'fixed', 'reasonAr'],
        },
      },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: ['grammar', 'prepositions', 'collocations', 'pronunciation', 'word_choice'],
            },
            pattern: { type: 'string' },
            userExample: { type: 'string' },
            naturalCorrection: { type: 'string' },
          },
          required: ['category', 'pattern', 'userExample', 'naturalCorrection'],
        },
      },
    },
    required: [
      'overallScore',
      'estimatedCefr',
      'chunksEvaluated',
      'c1Rewrite',
      'summaryAr',
      'corrections',
      'errors',
    ],
  };

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    system_instruction: `You are an expert ${profile.targetLanguage} writing coach helping a ${profile.cefrOverall} learner reach ${profile.targetCefr}. Focus on textual cohesion, natural collocations, and noticing fossilized errors. Provide explanations in ${profile.nativeLanguage}.`,
    input: `Writing Prompt: ${prompt}\nTarget Chunks to Activate: ${targetChunks.join(', ') || 'None specified'}\n\nLearner Draft:\n${draft}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  return parseJsonSafe<WritingFeedback>(interaction.output_text);
}

export interface PlacementTestPack {
  readingQuestions: Array<{
    id: string;
    cefr: string;
    context: string;
    question: string;
    options: string[];
    correctIndex: number;
  }>;
  listeningItems: Array<{
    id: string;
    cefr: string;
    sentence: string;
    nuanceQuestion: string;
    options: string[];
    correctIndex: number;
  }>;
  speakingPrompt: string;
  writingPrompt: string;
}

export async function generatePlacementPackAI(
  apiKey: string,
  targetLanguage: string,
  nativeLanguage: string
): Promise<PlacementTestPack> {
  const ai = createClient(apiKey);
  const schema = {
    type: 'object',
    properties: {
      readingQuestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            cefr: { type: 'string' },
            context: { type: 'string' },
            question: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            correctIndex: { type: 'integer' },
          },
          required: ['id', 'cefr', 'context', 'question', 'options', 'correctIndex'],
        },
      },
      listeningItems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            cefr: { type: 'string' },
            sentence: { type: 'string' },
            nuanceQuestion: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            correctIndex: { type: 'integer' },
          },
          required: ['id', 'cefr', 'sentence', 'nuanceQuestion', 'options', 'correctIndex'],
        },
      },
      speakingPrompt: { type: 'string' },
      writingPrompt: { type: 'string' },
    },
    required: ['readingQuestions', 'listeningItems', 'speakingPrompt', 'writingPrompt'],
  };

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    system_instruction: `Create a crisp 4-skill diagnostic CEFR placement test (spanning A2 to C1) for a ${nativeLanguage} speaker learning ${targetLanguage}.
- readingQuestions: exactly 6 questions progressing A2 -> B1 -> B1+ -> B2 -> B2+ -> C1, testing real lexical chunks, nuance, and context (4 options each).
- listeningItems: exactly 3 natural spoken sentences progressing B1 -> B2 -> C1, each with a nuance comprehension question (3 options).
- speakingPrompt: 1 engaging B2-level real-world opinion prompt (45-60 seconds).
- writingPrompt: 1 realistic B2-C1 analytical paragraph prompt (60-100 words).
All test prompts/options must be in ${targetLanguage}.`,
    input: `Generate a fresh diagnostic placement pack for ${targetLanguage}.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  return parseJsonSafe<PlacementTestPack>(interaction.output_text);
}

export function getBuiltInEnglishPlacementPack(): PlacementTestPack {
  return {
    readingQuestions: [
      {
        id: 'r1',
        cefr: 'A2',
        context: 'I usually take the train to work, ____ today it is raining heavily so I called a taxi.',
        question: 'Choose the best connector:',
        options: ['because', 'but', 'unless', 'despite'],
        correctIndex: 1,
      },
      {
        id: 'r2',
        cefr: 'B1',
        context: 'We had to ____ the outdoor meeting until Friday because of the storm.',
        question: 'Which phrasal verb fits naturally?',
        options: ['put off', 'give up', 'turn down', 'look after'],
        correctIndex: 0,
      },
      {
        id: 'r3',
        cefr: 'B1+',
        context: 'Even though the job sounded exhausting, she decided to ____ the challenge.',
        question: 'Choose the natural collocation:',
        options: ['make on', 'take on', 'do up', 'bring out'],
        correctIndex: 1,
      },
      {
        id: 'r4',
        cefr: 'B2',
        context: 'Looking at the numbers, it is hard to ____ why sales dropped so suddenly in April.',
        question: 'Which phrase sounds most natural?',
        options: ['wrap my head around', 'put my eyes into', 'carry my mind over', 'hold my view about'],
        correctIndex: 0,
      },
      {
        id: 'r5',
        cefr: 'B2+',
        context: 'Had we invested in automated testing earlier, we ____ half of these production bugs.',
        question: 'Choose the accurate conditional structure:',
        options: ['would avoid', 'will have avoided', 'would have avoided', 'had avoided'],
        correctIndex: 2,
      },
      {
        id: 'r6',
        cefr: 'C1',
        context: 'While the proposal looks compelling on paper, its long-term feasibility remains ____.',
        question: 'Choose the precise C1 word:',
        options: ['questionable', 'fragile', 'tenuous', 'doubtful'],
        correctIndex: 2,
      },
    ],
    listeningItems: [
      {
        id: 'l1',
        cefr: 'B1',
        sentence: 'I was planning to leave early, but a last-minute issue came up at the office.',
        nuanceQuestion: 'Why did the speaker stay late?',
        options: [
          'An unexpected problem appeared right before leaving.',
          'They wanted to finish next week’s project early.',
          'Their colleague asked them to cover a shift.',
        ],
        correctIndex: 0,
      },
      {
        id: 'l2',
        cefr: 'B2',
        sentence: 'If we cut corners on quality now, it will inevitably come back to bite us later.',
        nuanceQuestion: 'What is the speaker warning about?',
        options: [
          'Saving effort now will cause bigger problems in the future.',
          'The team should work faster even with minor bugs.',
          'The budget needs to be trimmed immediately.',
        ],
        correctIndex: 0,
      },
      {
        id: 'l3',
        cefr: 'C1',
        sentence: 'To be completely fair, he stepped up to the plate when everyone else was reluctant to take ownership.',
        nuanceQuestion: 'What is the speaker’s attitude toward him?',
        options: [
          'Admiration for taking responsibility when others hesitated.',
          'Criticism for acting without asking the rest of the team.',
          'Doubt about whether he was qualified for the role.',
        ],
        correctIndex: 0,
      },
    ],
    speakingPrompt:
      'Speak for 45–60 seconds: Do you think remote work makes people more productive, or does it weaken teamwork? Give one specific example from your experience.',
    writingPrompt:
      'Write 60–100 words: Many people rely heavily on AI tools when learning a new skill. What is one major benefit and one hidden risk of this trend?',
  };
}

export async function evaluatePlacementAI(
  apiKey: string,
  params: {
    targetLanguage: string;
    nativeLanguage: string;
    readingScore: number;
    listeningScore: number;
    dictationScores: number[];
    speakingBlob: Blob | null;
    speakingPrompt: string;
    writingDraft: string;
    writingPrompt: string;
  }
): Promise<PlacementReport> {
  const ai = createClient(apiKey);
  const inputParts: Array<
    { type: 'text'; text: string } | { type: 'audio'; data: string; mime_type: 'audio/wav' }
  > = [
    {
      type: 'text',
      text: `Evaluate this 4-skill diagnostic placement test for ${params.targetLanguage}:
- Reading MCQ score: ${params.readingScore}%
- Listening comprehension score: ${params.listeningScore}%
- Dictation accuracy scores: ${params.dictationScores.join('%, ')}%
- Writing prompt: ${params.writingPrompt}
- Learner writing sample: ${params.writingDraft || '(skipped)'}
- Speaking prompt: ${params.speakingPrompt}
- Speaking audio attached: ${params.speakingBlob ? 'YES (listen carefully!)' : 'NO (skipped)'}

Provide an honest CEFR placement (A1, A2, B1, B1+, B2, B2+, C1, C2) for each skill and overall, 0-100 scores, concrete strengths/weaknesses, initial fossilized errors to track, and a tailored recommendation in ${params.nativeLanguage}.`,
    },
  ];

  if (params.speakingBlob) {
    const b64 = await blobToBase64(params.speakingBlob);
    const mime = params.speakingBlob.type.split(';')[0] || 'audio/webm';
    inputParts.push({
      type: 'audio',
      data: b64,
      mime_type: mime as 'audio/wav',
    });
  }

  const cefrEnum = ['A1', 'A2', 'B1', 'B1+', 'B2', 'B2+', 'C1', 'C2'];
  const schema = {
    type: 'object',
    properties: {
      overallCefr: { type: 'string', enum: cefrEnum },
      skillScores: {
        type: 'object',
        properties: {
          listening: { type: 'integer' },
          speaking: { type: 'integer' },
          reading: { type: 'integer' },
          writing: { type: 'integer' },
        },
        required: ['listening', 'speaking', 'reading', 'writing'],
      },
      skillLevels: {
        type: 'object',
        properties: {
          listening: { type: 'string', enum: cefrEnum },
          speaking: { type: 'string', enum: cefrEnum },
          reading: { type: 'string', enum: cefrEnum },
          writing: { type: 'string', enum: cefrEnum },
        },
        required: ['listening', 'speaking', 'reading', 'writing'],
      },
      strengths: { type: 'array', items: { type: 'string' } },
      weaknesses: { type: 'array', items: { type: 'string' } },
      summaryAr: { type: 'string' },
      recommendedDailyPlanAr: { type: 'string' },
      detectedErrors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: ['grammar', 'prepositions', 'collocations', 'pronunciation', 'word_choice'],
            },
            pattern: { type: 'string' },
            userExample: { type: 'string' },
            naturalCorrection: { type: 'string' },
          },
          required: ['category', 'pattern', 'userExample', 'naturalCorrection'],
        },
      },
    },
    required: [
      'overallCefr',
      'skillScores',
      'skillLevels',
      'strengths',
      'weaknesses',
      'summaryAr',
      'recommendedDailyPlanAr',
      'detectedErrors',
    ],
  };

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    system_instruction: `You are a certified CEFR examiner and SLA strategist. Give realistic, motivating diagnostic placement results in ${params.nativeLanguage}.`,
    input: inputParts,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  const data = parseJsonSafe<Omit<PlacementReport, 'takenAt'>>(interaction.output_text);
  return { ...data, takenAt: Date.now() };
}

export function scoreToCefr(score: number): CEFRLevel {
  if (score >= 92) return 'C1';
  if (score >= 82) return 'B2+';
  if (score >= 70) return 'B2';
  if (score >= 58) return 'B1+';
  if (score >= 44) return 'B1';
  if (score >= 28) return 'A2';
  return 'A1';
}

export function buildLocalPlacementReport(params: {
  readingScore: number;
  listeningScore: number;
  writingWords: number;
  hasSpeaking: boolean;
}): PlacementReport {
  const reading = Math.round(params.readingScore);
  const listening = Math.round(params.listeningScore);
  const writing = Math.min(85, Math.max(40, Math.round(45 + params.writingWords * 0.45)));
  const speaking = params.hasSpeaking ? Math.round((reading + listening) / 2 - 4) : Math.max(40, listening - 8);
  const overall = Math.round((reading + listening + writing + speaking) / 4);

  return {
    overallCefr: scoreToCefr(overall),
    skillScores: { listening, speaking, reading, writing },
    skillLevels: {
      listening: scoreToCefr(listening),
      speaking: scoreToCefr(speaking),
      reading: scoreToCefr(reading),
      writing: scoreToCefr(writing),
    },
    strengths: [
      reading >= listening ? 'فهم جيد للتراكيب والسياق في القراءة' : 'استيعاب جيد للأفكار العامة في الاستماع',
      'استعداد ممتاز للانتقال إلى محتوى أصلي بمستوى i+1',
    ],
    weaknesses: [
      'يُنصح بتفعيل مفتاح Gemini API لتحليل النطق الصوتي والكتابة بدقة أعلى',
      'تعزيز الطلاقة التلقائية عبر تمرين التحدث 4/3/2 والإملاء اليومي',
    ],
    summaryAr: `تقديرك المبدئي هو ${scoreToCefr(overall)}. تم تحليل أدائك محلياً وتجهيز خطة 12 أسبوعاً متوازنة لرفع المهارات الأربع معاً.`,
    recommendedDailyPlanAr:
      'التزم بتوزيع 25% لكل مسار من مسارات بول نيشن الأربعة مع التركيز على صيد 5–8 جمل يومياً ومراجعتها بـ FSRS.',
    detectedErrors: [],
    takenAt: Date.now(),
  };
}

export async function generateDailyPromptAI(
  apiKey: string,
  kind: 'speaking' | 'writing',
  recentChunks: string[],
  profile: LanguageProfile
): Promise<string> {
  const ai = createClient(apiKey);
  const res = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    input: `Generate ONE engaging, thought-provoking ${kind} prompt in ${profile.targetLanguage} for a ${profile.cefrOverall} learner aiming for ${profile.targetCefr}. ${
      recentChunks.length
        ? `It should naturally invite using expressions like: ${recentChunks.slice(0, 4).join(', ')}.`
        : ''
    } Return ONLY the prompt text (1-2 crisp sentences).`,
  });
  return (res.output_text || '').trim();
}

export async function generateCoachInsightAI(
  apiKey: string,
  profile: LanguageProfile,
  summary: {
    todayMinutes: Record<string, number>;
    dueCards: number;
    totalCards: number;
    topErrors: ErrorEntry[];
  }
): Promise<CoachInsight> {
  const ai = createClient(apiKey);
  const schema = {
    type: 'object',
    properties: {
      headlineAr: { type: 'string' },
      bodyAr: { type: 'string' },
      todayFocusAr: { type: 'string' },
      pose: {
        type: 'string',
        enum: ['welcome', 'listening', 'speaking', 'writing', 'celebrate', 'streak', 'thinking', 'encourage'],
      },
    },
    required: ['headlineAr', 'bodyAr', 'todayFocusAr', 'pose'],
  };

  const errText =
    summary.topErrors.map((e) => `${e.category}: ${e.pattern} (x${e.occurrences})`).join('; ') ||
    'No errors logged yet';

  const res = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    system_instruction: `You are "فصيح", the warm, insightful AI language coach of FluencyForge. Write crisp, motivating coaching in Arabic based on Paul Nation's Four Strands.`,
    input: `Profile: ${profile.targetLanguage} (${profile.cefrOverall} -> ${profile.targetCefr}), Streak: ${profile.streak} days, XP: ${profile.xp}.
Today's minutes per strand: ${JSON.stringify(summary.todayMinutes)}.
Due FSRS cards: ${summary.dueCards} / ${summary.totalCards}.
Top active fossilized errors: ${errText}.
Give a punchy 2-sentence coaching insight and 1 concrete focus for today.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  const data = parseJsonSafe<Omit<CoachInsight, 'generatedAt'>>(res.output_text);
  return { ...data, generatedAt: Date.now() };
}

export async function transcribeAudioClipAI(
  apiKey: string,
  audioBlob: Blob,
  targetLanguage: string
): Promise<string> {
  const ai = createClient(apiKey);
  const b64 = await blobToBase64(audioBlob);
  const mime = audioBlob.type.split(';')[0] || 'audio/mp3';
  const res = await ai.interactions.create({
    model: TEXT_MODEL,
    store: false,
    input: [
      {
        type: 'text',
        text: `Transcribe this ${targetLanguage} audio cleanly with proper sentence punctuation so it can be split into individual learning sentences. Return ONLY the transcript text.`,
      },
      {
        type: 'audio',
        data: b64,
        mime_type: mime as 'audio/mp3',
      },
    ],
  });
  return (res.output_text || '').trim();
}
