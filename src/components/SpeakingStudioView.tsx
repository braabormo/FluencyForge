import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Paper,
  RingProgress,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  Mic,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Timer,
} from 'lucide-react';
import type {
  AppSettings,
  LanguageProfile,
  SentenceCard,
  SpeakingFeedback,
} from '../types';
import { addOrBumpError, db, logPracticeActivity, uid } from '../db/database';
import { evaluateSpeaking432AI, generateDailyPromptAI } from '../lib/gemini';
import { playAudioBlob, VoiceRecorder } from '../lib/audio';
import { playChime, triggerCelebration } from '../lib/celebrate';
import { Mascot } from './Mascot';

const BUILTIN_TOPICS = [
  'Describe a tough decision you made in the last year. What were the pros and cons, and what would you do differently in hindsight?',
  'Do modern productivity apps genuinely help us focus, or do they create an illusion of progress? Argue your position with concrete examples.',
  'Explain a skill or hobby you enjoy to someone who knows nothing about it, focusing on common mistakes beginners make.',
  'If you could redesign how schools teach foreign languages, what three changes would move the needle the most?',
];

interface SpeakingStudioViewProps {
  profile: LanguageProfile;
  settings: AppSettings;
  recentCards: SentenceCard[];
}

export function SpeakingStudioView({
  profile,
  settings,
  recentCards,
}: SpeakingStudioViewProps) {
  const [mode, setMode] = useState<'432' | '2151'>('2151');
  const [topic, setTopic] = useState(BUILTIN_TOPICS[0]);
  const [loadingTopic, setLoadingTopic] = useState(false);

  const roundsConfig =
    mode === '432'
      ? [
          { label: 'الجولة 1 (4:00)', sec: 240 },
          { label: 'الجولة 2 (3:00)', sec: 180 },
          { label: 'الجولة 3 (2:00)', sec: 120 },
        ]
      : [
          { label: 'الجولة 1 (2:00)', sec: 120 },
          { label: 'الجولة 2 (1:30)', sec: 90 },
          { label: 'الجولة 3 (1:00)', sec: 60 },
        ];

  const [roundIdx, setRoundIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState(roundsConfig[0].sec);
  const [isRecording, setIsRecording] = useState(false);
  const [completedRounds, setCompletedRounds] = useState<boolean[]>([false, false, false]);
  const [lastBlob, setLastBlob] = useState<Blob | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState<SpeakingFeedback | null>(null);

  const recorderRef = useRef<VoiceRecorder | null>(null);

  useEffect(() => {
    setRoundIdx(0);
    setRemainingSec(mode === '432' ? 240 : 120);
    setCompletedRounds([false, false, false]);
  }, [mode]);

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          handleStopRound();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  async function handleGenerateTopic() {
    if (!settings.geminiApiKey) {
      const next = BUILTIN_TOPICS[(BUILTIN_TOPICS.indexOf(topic) + 1) % BUILTIN_TOPICS.length];
      setTopic(next);
      return;
    }
    setLoadingTopic(true);
    try {
      const chunks = recentCards.slice(0, 5).map((c) => c.targetChunk);
      const p = await generateDailyPromptAI(settings.geminiApiKey, 'speaking', chunks, profile);
      if (p) setTopic(p);
    } catch (e) {
      notifications.show({
        color: 'orange',
        title: 'تم اختيار موضوع جاهز',
        message: e instanceof Error ? e.message : '',
      });
    } finally {
      setLoadingTopic(false);
    }
  }

  async function handleStartRound() {
    try {
      const rec = new VoiceRecorder();
      recorderRef.current = rec;
      await rec.start();
      setRemainingSec(roundsConfig[roundIdx].sec);
      setIsRecording(true);
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'تعذّر بدء التسجيل',
        message: e instanceof Error ? e.message : 'تحقق من إذن الميكروفون.',
      });
    }
  }

  async function handleStopRound() {
    setIsRecording(false);
    try {
      const res = await recorderRef.current?.stop();
      if (res) {
        setLastBlob(res.blob);
      }
    } catch {
      // ignore
    }
    setCompletedRounds((prev) => {
      const copy = [...prev];
      copy[roundIdx] = true;
      return copy;
    });
    playChime('success', settings.soundEffects);

    await logPracticeActivity({
      profileId: profile.id,
      strand: 'fluency',
      skill: 'speaking',
      minutes: Math.max(2, Math.round(roundsConfig[roundIdx].sec / 60)),
      xpEarned: 25,
      activityType: 'speaking_432_round',
    });

    if (roundIdx < 2) {
      setRoundIdx((i) => i + 1);
      setRemainingSec(roundsConfig[roundIdx + 1].sec);
      notifications.show({
        color: 'skyForge',
        title: 'أحسنت! انتقل للجولة الأسرع',
        message: 'أعد شرح نفس الأفكار الآن بوقت أقل — هذا سر بناء الطلاقة التلقائية!',
      });
    } else {
      triggerCelebration('big');
      notifications.show({
        color: 'forgeGreen',
        title: 'أتممت الجولات الثلاث! 🎉',
        message: 'اضغط "تحليل الطلاقة بـ Gemini" للحصول على التفريغ النصي وترقيات C1.',
      });
    }
  }

  async function handleAnalyzeSpeaking() {
    if (!lastBlob) return;
    if (!settings.geminiApiKey) {
      notifications.show({
        color: 'orange',
        title: 'مفتاح Gemini مطلوب للتحليل الصوتي',
        message: 'أضف مفتاح Gemini API في الإعدادات لتحليل صوتك وترقية صياغتك إلى C1.',
      });
      return;
    }
    setAnalyzing(true);
    try {
      const fb = await evaluateSpeaking432AI(settings.geminiApiKey, lastBlob, topic, profile);
      setFeedback(fb);

      await db.speakingSessions.put({
        id: uid('spk'),
        profileId: profile.id,
        topic,
        mode,
        rounds: roundsConfig.map((r, i) => ({
          label: r.label,
          durationSec: r.sec,
          completed: completedRounds[i],
        })),
        feedback: fb,
        createdAt: Date.now(),
      });

      for (const err of fb.errors ?? []) {
        await addOrBumpError({
          profileId: profile.id,
          category: err.category,
          pattern: err.pattern,
          userExample: err.userExample,
          naturalCorrection: err.naturalCorrection,
        });
      }

      triggerCelebration('small');
      playChime('levelup', settings.soundEffects);
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'فشل تحليل التسجيل الصوتي',
        message: e instanceof Error ? e.message : 'خطأ غير متوقع',
      });
    } finally {
      setAnalyzing(false);
    }
  }

  const totalRoundSec = roundsConfig[roundIdx].sec;
  const pct = Math.round(((totalRoundSec - remainingSec) / Math.max(1, totalRoundSec)) * 100);
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');

  return (
    <Stack gap="lg">
      <Card p="lg">
        <Mascot
          pose={isRecording ? 'listening' : feedback ? 'celebrate' : 'speaking'}
          size={98}
          subtle={settings.subtleMascot}
          bubble={
            isRecording
              ? 'تحدث باستمرار دون أن تتوقف لتصحيح القواعد — الهدف في تقنية 4/3/2 هو الطلاقة والسرعة!'
              : 'تقنية بول نيشن (4/3/2): تتحدث عن نفس الموضوع 3 مرات بوقت متناقص، فتتحول لغتك من التردد إلى الطلاقة التلقائية.'
          }
        />
      </Card>

      <Card p="lg">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap">
            <SegmentedControl
              color="skyForge"
              value={mode}
              onChange={(v) => setMode(v as '432' | '2151')}
              data={[
                { value: '2151', label: 'الوضع السريع (2 ← 1.5 ← 1 د)' },
                { value: '432', label: 'الوضع الكامل (4 ← 3 ← 2 د)' },
              ]}
            />
            <Button
              size="xs"
              variant="light"
              color="skyForge"
              loading={loadingTopic}
              leftSection={<RefreshCw size={14} />}
              onClick={handleGenerateTopic}
            >
              اقتراح موضوع جديد
            </Button>
          </Group>

          <TextInput
            label="موضوع الجلسة (يمكنك تعديله لأي موضوع يناسبك)"
            dir="auto"
            value={topic}
            onChange={(e) => setTopic(e.currentTarget.value)}
          />

          {/* Round Pills */}
          <SimpleGrid cols={3} spacing="xs">
            {roundsConfig.map((r, i) => (
              <Paper
                key={r.label}
                p="sm"
                radius="lg"
                withBorder
                ta="center"
                style={{
                  cursor: isRecording ? 'not-allowed' : 'pointer',
                  borderWidth: 2,
                  borderColor:
                    i === roundIdx ? '#0EA5E9' : completedRounds[i] ? '#22C55E' : undefined,
                }}
                onClick={() => {
                  if (!isRecording) {
                    setRoundIdx(i);
                    setRemainingSec(r.sec);
                  }
                }}
              >
                <Text size="xs" fw={800}>
                  {r.label}
                </Text>
                <Badge size="xs" mt={4} color={completedRounds[i] ? 'forgeGreen' : 'gray'}>
                  {completedRounds[i] ? 'مكتملة ✓' : i === roundIdx ? 'الجولة الحالية' : 'قادمة'}
                </Badge>
              </Paper>
            ))}
          </SimpleGrid>

          {/* Timer Ring & Controls */}
          <Stack align="center" gap="md" py="sm">
            <RingProgress
              size={156}
              thickness={12}
              roundCaps
              sections={[{ value: isRecording ? pct : 0, color: isRecording ? '#F59E0B' : '#0EA5E9' }]}
              label={
                <Stack gap={0} align="center">
                  <Timer size={20} color="#0EA5E9" />
                  <Text size="xl" fw={900}>
                    {mm}:{ss}
                  </Text>
                </Stack>
              }
            />

            <Group wrap="wrap" justify="center">
              {!isRecording ? (
                <Button
                  size="lg"
                  className="duo-btn duo-primary"
                  leftSection={<Mic size={20} />}
                  onClick={handleStartRound}
                >
                  ابدأ {roundsConfig[roundIdx].label}
                </Button>
              ) : (
                <Button
                  size="lg"
                  className="duo-btn duo-amber"
                  leftSection={<Square size={18} />}
                  onClick={handleStopRound}
                >
                  إنهاء الجولة وحفظ التسجيل
                </Button>
              )}

              {lastBlob && !isRecording && (
                <>
                  <Button
                    size="lg"
                    variant="light"
                    color="skyForge"
                    leftSection={<Play size={18} />}
                    onClick={() => playAudioBlob(lastBlob, 1.0)}
                  >
                    اسمع تسجيلي
                  </Button>
                  <Button
                    size="lg"
                    className="duo-btn duo-indigo"
                    loading={analyzing}
                    leftSection={<Sparkles size={18} />}
                    onClick={handleAnalyzeSpeaking}
                  >
                    تحليل الطلاقة والترقية لـ C1
                  </Button>
                </>
              )}
            </Group>
          </Stack>
        </Stack>
      </Card>

      {feedback && (
        <Card p="lg">
          <Stack gap="md">
            <Group justify="space-between" wrap="wrap">
              <Title order={4}>تقرير تحليل التحدث (Gemini Audio)</Title>
              <Group gap="xs">
                <Badge size="lg" color="skyForge">
                  الطلاقة: {feedback.fluencyScore}%
                </Badge>
                <Badge size="lg" color="forgeGreen">
                  النطق: {feedback.pronunciationScore}%
                </Badge>
                <Badge size="lg" color="indigo">
                  المستوى: {feedback.estimatedCefr}
                </Badge>
              </Group>
            </Group>

            <Alert color="skyForge" radius="lg" title={feedback.paceAssessment}>
              {feedback.summaryAr}
            </Alert>

            <Paper p="md" radius="xl" withBorder>
              <Text size="xs" fw={800} c="dimmed" mb={4}>
                التفريغ النصي لكلامك:
              </Text>
              <Text size="sm" dir="auto" className="ff-sentence-box">
                {feedback.transcript}
              </Text>
            </Paper>

            {feedback.c1Upgrades.length > 0 && (
              <Stack gap="xs">
                <Title order={5}>✨ ترقيات مقترحة من B2 إلى C1</Title>
                {feedback.c1Upgrades.map((u, idx) => (
                  <Paper key={idx} p="md" radius="lg" withBorder>
                    <Text size="xs" c="dimmed" dir="auto" td="line-through">
                      {u.original}
                    </Text>
                    <Text size="sm" fw={800} c="indigo" dir="auto" mt={2}>
                      → {u.upgraded}
                    </Text>
                    <Text size="xs" c="dimmed" mt={4}>
                      {u.whyAr}
                    </Text>
                  </Paper>
                ))}
              </Stack>
            )}

            {feedback.errors.length > 0 && (
              <Alert color="orange" radius="lg" title="تمت إضافة الأخطاء المتكررة تلقائياً لسجل الأخطاء">
                {feedback.errors.map((e, i) => (
                  <Text key={i} size="xs">
                    • <strong>{e.pattern}:</strong> {e.naturalCorrection}
                  </Text>
                ))}
              </Alert>
            )}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
