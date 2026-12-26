import { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { CheckCircle2, RefreshCw, Sparkles } from 'lucide-react';
import type {
  AppSettings,
  LanguageProfile,
  SentenceCard,
  WritingFeedback,
} from '../types';
import {
  addOrBumpError,
  db,
  logPracticeActivity,
  recordKnownChunk,
  uid,
} from '../db/database';
import { evaluateWritingAI, generateDailyPromptAI } from '../lib/gemini';
import { playChime, triggerCelebration } from '../lib/celebrate';
import { Mascot } from './Mascot';

const FALLBACK_CHUNKS = [
  'weigh the pros and cons',
  'strike a balance',
  'in hindsight',
  'move the needle',
];

const BUILTIN_PROMPTS = [
  'Write a short opinion paragraph (80–120 words) about whether learning from real movies and podcasts is more effective than traditional textbooks. Try to weave in at least 3 target expressions below.',
  'Summarize a recent project, challenge, or movie scene you watched, explaining what went wrong and what lesson stood out.',
  'Explain how technology has changed the way people make daily decisions, highlighting one unexpected downside.',
];

interface WritingLabViewProps {
  profile: LanguageProfile;
  settings: AppSettings;
  recentCards: SentenceCard[];
}

export function WritingLabView({
  profile,
  settings,
  recentCards,
}: WritingLabViewProps) {
  const targetChunks = useMemo(() => {
    const mined = recentCards
      .map((c) => c.targetChunk)
      .filter(Boolean)
      .slice(0, 4);
    return mined.length > 0 ? mined : FALLBACK_CHUNKS;
  }, [recentCards]);

  const [prompt, setPrompt] = useState(BUILTIN_PROMPTS[0]);
  const [draft, setDraft] = useState('');
  const [loadingPrompt, setLoadingPrompt] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [feedback, setFeedback] = useState<WritingFeedback | null>(null);

  const lowerDraft = draft.toLowerCase();
  const usedChunksCount = targetChunks.filter((ch) =>
    lowerDraft.includes(ch.toLowerCase().trim())
  ).length;

  const wordCount = draft.trim() ? draft.trim().split(/\s+/).length : 0;

  async function handleNewPrompt() {
    if (!settings.geminiApiKey) {
      const next = BUILTIN_PROMPTS[(BUILTIN_PROMPTS.indexOf(prompt) + 1) % BUILTIN_PROMPTS.length];
      setPrompt(next);
      return;
    }
    setLoadingPrompt(true);
    try {
      const p = await generateDailyPromptAI(settings.geminiApiKey, 'writing', targetChunks, profile);
      if (p) setPrompt(p);
    } catch (e) {
      notifications.show({
        color: 'orange',
        title: 'تم استخدام مهمة جاهزة',
        message: e instanceof Error ? e.message : '',
      });
    } finally {
      setLoadingPrompt(false);
    }
  }

  async function handleEvaluateWriting() {
    if (wordCount < 15) {
      notifications.show({
        color: 'orange',
        title: 'الفقرة قصيرة جداً',
        message: 'اكتب 3 جمل على الأقل (أو 40–100 كلمة) للحصول على تقييم دقيق.',
      });
      return;
    }

    if (!settings.geminiApiKey) {
      await logPracticeActivity({
        profileId: profile.id,
        strand: 'output',
        skill: 'writing',
        minutes: 10,
        xpEarned: 20,
        activityType: 'writing_local',
      });
      notifications.show({
        color: 'blue',
        title: 'تم حفظ تدريبك (+20 XP)',
        message: 'أضف مفتاح Gemini في الإعدادات للحصول على التصحيح المفصل وإعادة الصياغة بمستوى C1.',
      });
      return;
    }

    setEvaluating(true);
    try {
      const fb = await evaluateWritingAI(
        settings.geminiApiKey,
        draft,
        prompt,
        targetChunks,
        profile
      );
      setFeedback(fb);

      await db.writingSessions.put({
        id: uid('wrt'),
        profileId: profile.id,
        prompt,
        targetChunks,
        draft,
        feedback: fb,
        createdAt: Date.now(),
      });

      for (const ch of fb.chunksEvaluated ?? []) {
        if (ch.usedNaturally) {
          await recordKnownChunk(profile.id, ch.chunk);
        }
      }

      for (const err of fb.errors ?? []) {
        await addOrBumpError({
          profileId: profile.id,
          category: err.category,
          pattern: err.pattern,
          userExample: err.userExample,
          naturalCorrection: err.naturalCorrection,
        });
      }

      const logRes = await logPracticeActivity({
        profileId: profile.id,
        strand: 'output',
        skill: 'writing',
        minutes: 15,
        xpEarned: 35,
        activityType: 'writing_ai',
        score: fb.overallScore,
      });

      triggerCelebration(logRes.comboUnlocked ? 'big' : 'small');
      playChime(logRes.comboUnlocked ? 'levelup' : 'success', settings.soundEffects);
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'تعذّر تقييم الكتابة',
        message: e instanceof Error ? e.message : 'خطأ غير متوقع',
      });
    } finally {
      setEvaluating(false);
    }
  }

  return (
    <Stack gap="lg">
      <Card p="lg">
        <Mascot
          pose={evaluating ? 'thinking' : feedback ? 'celebrate' : 'writing'}
          size={94}
          subtle={settings.subtleMascot}
          bubble={
            usedChunksCount >= 3
              ? 'ممتاز! وظّفت 3 تراكيب على الأقل في كتابتك — هكذا تنتقل الكلمات من الذاكرة الخاملة إلى الذاكرة النشطة!'
              : 'سر الانتقال إلى C1 هو الكتابة النشطة: وظّف التراكيب المحفوظة أدناه داخل فقرتك وستضيء كل شارة بالأخضر تلقائياً!'
          }
        />
      </Card>

      <Card p="lg">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap">
            <Title order={4}>مهمة الكتابة النشطة (Output)</Title>
            <Button
              size="xs"
              variant="light"
              color="skyForge"
              loading={loadingPrompt}
              leftSection={<RefreshCw size={14} />}
              onClick={handleNewPrompt}
            >
              توليد مهمة مرتبطة ببطاقاتي
            </Button>
          </Group>

          <TextInput
            value={prompt}
            onChange={(e) => setPrompt(e.currentTarget.value)}
            dir="auto"
          />

          {/* Interactive Target Chunks — Light up Emerald Green when used! */}
          <div>
            <Text size="xs" fw={800} c="dimmed" mb={6}>
              تحدي التراكيب (استخدمها داخل النص — {usedChunksCount} / {targetChunks.length}):
            </Text>
            <Group gap="xs">
              {targetChunks.map((chunk) => {
                const used = lowerDraft.includes(chunk.toLowerCase().trim());
                return (
                  <Badge
                    key={chunk}
                    size="lg"
                    variant={used ? 'filled' : 'light'}
                    color={used ? 'forgeGreen' : 'skyForge'}
                    leftSection={used ? <CheckCircle2 size={14} /> : undefined}
                    style={{ cursor: 'pointer' }}
                    onClick={() =>
                      setDraft((d) => (d ? `${d.trimEnd()} ${chunk} ` : `${chunk} `))
                    }
                  >
                    {chunk}
                  </Badge>
                );
              })}
            </Group>
          </div>

          <Textarea
            minRows={6}
            autosize
            dir="auto"
            placeholder="Write your paragraph here using the highlighted expressions above..."
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
          />

          <Group justify="space-between" wrap="wrap">
            <Group gap="md">
              <Text size="xs" fw={800} c={wordCount >= 60 ? 'forgeGreen' : 'dimmed'}>
                الكلمات: {wordCount} (المستهدف 60–120 كلمة)
              </Text>
              <Progress
                value={Math.min(100, Math.round((wordCount / 80) * 100))}
                w={140}
                color={wordCount >= 60 ? 'forgeGreen' : 'skyForge'}
                radius="xl"
              />
            </Group>

            <Button
              size="md"
              className="duo-btn duo-indigo"
              loading={evaluating}
              leftSection={<Sparkles size={18} />}
              onClick={handleEvaluateWriting}
            >
              تقييم وإعادة صياغة بمستوى C1 (+35 XP)
            </Button>
          </Group>
        </Stack>
      </Card>

      {feedback && (
        <Card p="lg">
          <Stack gap="md">
            <Group justify="space-between" wrap="wrap">
              <Title order={4}>تقرير الكتابة وترقية الأسلوب</Title>
              <Group gap="xs">
                <Badge size="lg" color="forgeGreen">
                  الدرجة: {feedback.overallScore}%
                </Badge>
                <Badge size="lg" color="indigo">
                  المستوى المقدّر: {feedback.estimatedCefr}
                </Badge>
              </Group>
            </Group>

            <Alert color="skyForge" radius="lg">
              {feedback.summaryAr}
            </Alert>

            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
              <Paper p="md" radius="xl" withBorder>
                <Badge color="gray" variant="light" mb="xs">
                  نسختك الأصلية
                </Badge>
                <Text size="sm" dir="auto" className="ff-sentence-box">
                  {draft}
                </Text>
              </Paper>
              <Paper
                p="md"
                radius="xl"
                withBorder
                style={{ borderColor: '#6366F1', borderWidth: 2 }}
              >
                <Badge color="indigo" variant="filled" mb="xs">
                  ✨ إعادة صياغة طبيعية (C1 Rewrite)
                </Badge>
                <Text size="sm" fw={700} dir="auto" className="ff-sentence-box">
                  {feedback.c1Rewrite}
                </Text>
              </Paper>
            </SimpleGrid>

            {feedback.corrections.length > 0 && (
              <Stack gap="xs">
                <Title order={5}>تصحيحات وتحسينات دقيقة</Title>
                {feedback.corrections.map((c, idx) => (
                  <Paper key={idx} p="sm" radius="lg" withBorder>
                    <Text size="xs" c="red" dir="auto" td="line-through">
                      {c.original}
                    </Text>
                    <Text size="sm" fw={800} c="forgeGreen" dir="auto">
                      → {c.fixed}
                    </Text>
                    <Text size="xs" c="dimmed" mt={2}>
                      {c.reasonAr}
                    </Text>
                  </Paper>
                ))}
              </Stack>
            )}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
