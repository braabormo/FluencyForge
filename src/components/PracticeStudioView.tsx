import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Group,
  Paper,
  Progress,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  CheckCircle2,
  Eye,
  Headphones,
  Mic,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import type {
  AppSettings,
  LanguageProfile,
  MascotPose,
  PronunciationFeedback,
  SentenceCard,
} from '../types';
import { db, logPracticeActivity, recordKnownChunk, uid } from '../db/database';
import { applyCardReview, previewCardRatings, Rating } from '../lib/fsrs';
import { evaluateDictation, type DictationResult } from '../lib/dictation';
import {
  playAudioBlob,
  speakBrowserTTS,
  stopActivePlayback,
  VoiceRecorder,
} from '../lib/audio';
import { evaluatePronunciationAI, generateGeminiTTS } from '../lib/gemini';
import { playChime, triggerCelebration } from '../lib/celebrate';
import { Mascot } from './Mascot';

interface PracticeStudioViewProps {
  profile: LanguageProfile;
  settings: AppSettings;
  allCards: SentenceCard[];
  onGoMiner: () => void;
}

export function PracticeStudioView({
  profile,
  settings,
  allCards,
  onGoMiner,
}: PracticeStudioViewProps) {
  const [queueMode, setQueueMode] = useState<'due' | 'all'>('due');
  const [practiceTab, setPracticeTab] = useState<string>('dictation');
  const [cardIndex, setCardIndex] = useState(0);
  const [speed, setSpeed] = useState<string>('0.85');
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);

  // Dictation state
  const [dictationInput, setDictationInput] = useState('');
  const [dictationResult, setDictationResult] = useState<DictationResult | null>(null);
  const [revealed, setRevealed] = useState(false);

  // Shadowing & Pronunciation state
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [userRecording, setUserRecording] = useState<Blob | null>(null);
  const [evaluatingPron, setEvaluatingPron] = useState(false);
  const [pronFeedback, setPronFeedback] = useState<PronunciationFeedback | null>(null);

  const [mascotPose, setMascotPose] = useState<MascotPose>('listening');

  const nowMs = Date.now();
  const queue = useMemo(() => {
    const due = allCards.filter((c) => c.dueAt <= nowMs).sort((a, b) => a.dueAt - b.dueAt);
    if (queueMode === 'due') return due;
    return [...allCards].sort((a, b) => b.createdAt - a.createdAt);
  }, [allCards, queueMode, nowMs]);

  const currentCard = queue[cardIndex] || queue[0] || null;

  useEffect(() => {
    setDictationInput('');
    setDictationResult(null);
    setRevealed(false);
    setUserRecording(null);
    setPronFeedback(null);
    setMascotPose('listening');
    stopActivePlayback();
    setIsPlaying(false);
  }, [currentCard?.id]);

  async function handlePlaySentence() {
    if (!currentCard) return;
    const rate = Number(speed) || 1.0;

    // 1. Try cached clip or cached Gemini TTS first (Zero API cost!)
    if (currentCard.audioCacheKey) {
      const cached = await db.audioCache.get(currentCard.audioCacheKey);
      if (cached) {
        setIsPlaying(true);
        setMascotPose('listening');
        playAudioBlob(cached.blob, rate, () => setIsPlaying(false));
        return;
      }
    }

    // 2. Generate via Gemini TTS and cache permanently in IndexedDB
    if (settings.geminiApiKey) {
      setLoadingAudio(true);
      try {
        const wavBlob = await generateGeminiTTS(
          settings.geminiApiKey,
          currentCard.sentence,
          profile.targetLanguage
        );
        const key = uid('tts');
        await db.audioCache.put({
          key,
          blob: wavBlob,
          mimeType: wavBlob.type || 'audio/wav',
          source: 'tts',
          createdAt: Date.now(),
        });
        await db.cards.update(currentCard.id, { audioCacheKey: key });
        setIsPlaying(true);
        setMascotPose('listening');
        playAudioBlob(wavBlob, rate, () => setIsPlaying(false));
        return;
      } catch (e) {
        notifications.show({
          color: 'orange',
          title: 'تم استخدام نطق المتصفح البديل',
          message: e instanceof Error ? e.message : 'تعذّر توليد صوت Gemini TTS.',
        });
      } finally {
        setLoadingAudio(false);
      }
    }

    // 3. Offline browser SpeechSynthesis fallback
    setIsPlaying(true);
    setMascotPose('listening');
    speakBrowserTTS(currentCard.sentence, profile.targetLangCode, rate, () => setIsPlaying(false));
  }

  async function handleCheckDictation() {
    if (!currentCard) return;
    const res = evaluateDictation(currentCard.sentence, dictationInput);
    setDictationResult(res);
    setRevealed(true);

    if (res.accuracy >= 85) {
      setMascotPose('celebrate');
      triggerCelebration('small');
      playChime('success', settings.soundEffects);
    } else {
      setMascotPose('encourage');
      playChime('soft', settings.soundEffects);
    }

    await logPracticeActivity({
      profileId: profile.id,
      strand: 'language_focused',
      skill: 'listening',
      minutes: 2,
      xpEarned: res.accuracy >= 85 ? 20 : 10,
      activityType: 'dictation',
      score: res.accuracy,
    });
  }

  async function toggleShadowRecord() {
    if (isRecording) {
      try {
        const res = await recorderRef.current?.stop();
        if (res) setUserRecording(res.blob);
      } finally {
        setIsRecording(false);
      }
    } else {
      try {
        const rec = new VoiceRecorder();
        recorderRef.current = rec;
        await rec.start();
        setUserRecording(null);
        setPronFeedback(null);
        setIsRecording(true);
        setMascotPose('listening');
      } catch (e) {
        notifications.show({
          color: 'red',
          title: 'تعذّر فتح الميكروفون',
          message: e instanceof Error ? e.message : 'تأكد من السماح للمتصفح باستخدام الميكروفون.',
        });
      }
    }
  }

  async function handleEvaluatePronunciation() {
    if (!currentCard || !userRecording) return;
    if (!settings.geminiApiKey) {
      notifications.show({
        color: 'orange',
        title: 'مفتاح Gemini مطلوب لتقييم النطق',
        message: 'أضف مفتاح Gemini API في الإعدادات ليسمع تسجيلك ويقيّم نطقك وإيقاعك.',
      });
      return;
    }
    setEvaluatingPron(true);
    setMascotPose('thinking');
    try {
      const fb = await evaluatePronunciationAI(
        settings.geminiApiKey,
        userRecording,
        currentCard.sentence,
        profile
      );
      setPronFeedback(fb);
      setMascotPose(fb.score >= 80 ? 'celebrate' : 'encourage');
      if (fb.score >= 80) {
        triggerCelebration('small');
        playChime('success', settings.soundEffects);
      }
      await logPracticeActivity({
        profileId: profile.id,
        strand: 'fluency',
        skill: 'speaking',
        minutes: 2,
        xpEarned: 20,
        activityType: 'shadowing_ai',
        score: fb.score,
      });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'تعذّر تقييم النطق',
        message: e instanceof Error ? e.message : 'خطأ غير متوقع',
      });
      setMascotPose('encourage');
    } finally {
      setEvaluatingPron(false);
    }
  }

  async function handleRateCard(rating: Rating) {
    if (!currentCard) return;
    const updated = applyCardReview(currentCard.fsrs, rating);
    await db.cards.update(currentCard.id, {
      fsrs: updated.fsrs,
      dueAt: updated.dueAt,
      updatedAt: Date.now(),
    });

    if (updated.isGraduated) {
      await recordKnownChunk(profile.id, currentCard.targetChunk);
    }

    const logRes = await logPracticeActivity({
      profileId: profile.id,
      strand: 'language_focused',
      skill: 'listening',
      minutes: 2,
      xpEarned: rating >= Rating.Good ? 15 : 8,
      activityType: 'fsrs_review',
    });

    if (logRes.comboUnlocked) {
      triggerCelebration('big');
      playChime('levelup', settings.soundEffects);
      notifications.show({
        color: 'forgeGreen',
        title: 'مكافأة التوازن الكامل (+50 XP)! 🏆',
        message: 'أنجزت المسارات الأربعة لبول نيشن اليوم!',
      });
    } else {
      playChime('soft', settings.soundEffects);
    }

    setCardIndex((prev) => (prev + 1 < queue.length ? prev + 1 : 0));
  }

  if (allCards.length === 0) {
    return (
      <Card p="xl" ta="center">
        <Stack align="center" gap="md">
          <Mascot
            pose="movie"
            size={128}
            subtle={settings.subtleMascot}
            bubble="لا توجد بطاقات بعد! اذهب إلى صائد الجمل لرفع ملف ترجمة فيلم (.srt) أو تجربة الملف التجريبي الجاهز."
          />
          <Button size="md" className="duo-btn duo-primary" onClick={onGoMiner}>
            الذهاب إلى صائد الجمل 🎬
          </Button>
        </Stack>
      </Card>
    );
  }

  if (!currentCard) {
    return (
      <Card p="xl" ta="center">
        <Stack align="center" gap="md">
          <Mascot
            pose="resting"
            size={130}
            subtle={settings.subtleMascot}
            bubble="رائع! أنهيت كل البطاقات المستحقة لليوم. يمكنك أخذ راحة أو استعراض كل بطاقاتك للتدرب الإضافي."
          />
          <Group>
            <Button className="duo-btn duo-primary" onClick={() => setQueueMode('all')}>
              تصفّح كل البطاقات ({allCards.length})
            </Button>
            <Button variant="light" color="skyForge" onClick={onGoMiner}>
              + صيد جمل جديدة
            </Button>
          </Group>
        </Stack>
      </Card>
    );
  }

  const ratingPreviews = previewCardRatings(currentCard.fsrs);

  return (
    <Stack gap="lg">
      {/* Top Bar: Queue Switcher + Progress */}
      <Card p="md">
        <Group justify="space-between" wrap="wrap" gap="sm">
          <SegmentedControl
            color="skyForge"
            value={queueMode}
            onChange={(v) => {
              setQueueMode(v as 'due' | 'all');
              setCardIndex(0);
            }}
            data={[
              {
                value: 'due',
                label: `المستحقة اليوم (${allCards.filter((c) => c.dueAt <= nowMs).length})`,
              },
              { value: 'all', label: `كل البطاقات (${allCards.length})` },
            ]}
          />
          <Group gap="xs">
            <Badge color="indigo" size="lg" variant="light">
              {currentCard.cefr}
            </Badge>
            <Badge color="skyForge" size="lg" variant="light">
              بطاقة {Math.min(cardIndex + 1, queue.length)} / {queue.length}
            </Badge>
          </Group>
        </Group>
        <Progress
          mt="sm"
          value={Math.round(((Math.min(cardIndex + 1, queue.length)) / Math.max(1, queue.length)) * 100)}
          color="skyForge"
          radius="xl"
          size="sm"
        />
      </Card>

      {/* Main Audio Player + Mascot */}
      <Card p="lg">
        <Stack gap="md">
          <Mascot
            pose={mascotPose}
            size={84}
            subtle={settings.subtleMascot}
            bubble={
              dictationResult
                ? dictationResult.accuracy >= 85
                  ? `دقة رائعة (${dictationResult.accuracy}%)! لاحظ الكلمات الملونة إن وجدت ثم جرّب التظليل الصوتي.`
                  : `وصلت إلى ${dictationResult.accuracy}% — الكلمات الحمراء هي الأصوات التي فاتت أذنك؛ أعد سماعها الآن لتثبت في ذاكرتك!`
                : 'استمع للجملة بسرعة 0.85x أو 1.0x، واكتب ما سمعته قبل كشف النص لتدريب أذنك على الكلام السريع.'
            }
          />

          <Paper p="md" radius="xl" withBorder>
            <Group justify="space-between" wrap="wrap" gap="md">
              <Group gap="md" style={{ flex: 1, minWidth: 220 }}>
                <Button
                  size="lg"
                  radius="xl"
                  className="duo-btn duo-primary"
                  loading={loadingAudio}
                  leftSection={<Volume2 size={20} />}
                  onClick={handlePlaySentence}
                >
                  {isPlaying ? 'جارٍ التشغيل...' : 'استمع للجملة'}
                </Button>

                {/* Equalizer visual bars */}
                <Box
                  className={isPlaying ? 'ff-playing' : ''}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    height: 36,
                    flex: 1,
                  }}
                >
                  {[16, 28, 20, 34, 24, 36, 18, 30, 26, 22, 32, 16, 26, 20].map((h, i) => (
                    <span
                      key={i}
                      className="ff-wave-bar"
                      style={{ height: h, animationDelay: `${(i % 5) * 0.1}s` }}
                    />
                  ))}
                </Box>
              </Group>

              <SegmentedControl
                size="xs"
                color="skyForge"
                value={speed}
                onChange={setSpeed}
                data={[
                  { value: '0.75', label: '0.75x' },
                  { value: '0.85', label: '0.85x' },
                  { value: '1', label: '1.0x' },
                ]}
              />
            </Group>
          </Paper>

          {/* Practice Modes: Dictation vs Shadowing */}
          <Tabs value={practiceTab} onChange={(v) => v && setPracticeTab(v)} color="skyForge">
            <Tabs.List mb="md">
              <Tabs.Tab value="dictation" leftSection={<Headphones size={16} />}>
                1. الإملاء التحليلي (Dictation)
              </Tabs.Tab>
              <Tabs.Tab value="shadowing" leftSection={<Mic size={16} />}>
                2. التظليل وتقييم النطق (Shadowing)
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="dictation">
              <Stack gap="md">
                <Textarea
                  minRows={2}
                  autosize
                  dir="auto"
                  placeholder="اكتب الجملة التي سمعتها هنا..."
                  value={dictationInput}
                  onChange={(e) => setDictationInput(e.currentTarget.value)}
                />

                <Group justify="space-between" wrap="wrap">
                  <Group gap="xs">
                    <Button
                      className="duo-btn duo-success"
                      leftSection={<CheckCircle2 size={16} />}
                      onClick={handleCheckDictation}
                    >
                      تحقّق من الإملاء (+20 XP)
                    </Button>
                    <Button
                      variant="light"
                      color="gray"
                      leftSection={<Eye size={16} />}
                      onClick={() => setRevealed((r) => !r)}
                    >
                      {revealed ? 'إخفاء النص' : 'كشف النص والمعنى'}
                    </Button>
                  </Group>
                  {dictationResult && (
                    <Badge
                      size="xl"
                      color={dictationResult.accuracy >= 85 ? 'forgeGreen' : 'orange'}
                    >
                      الدقة: {dictationResult.accuracy}%
                    </Badge>
                  )}
                </Group>

                {dictationResult && (
                  <Paper p="md" radius="xl" withBorder>
                    <Text size="xs" fw={800} c="dimmed" mb="xs">
                      المقارنة كلمة بكلمة (أخضر = صحيح | أحمر = كلمة فاتتك | برتقالي = زيادة):
                    </Text>
                    <Box dir="auto" className="ff-sentence-box" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {dictationResult.tokens.map((tok, i) => (
                        <span
                          key={i}
                          style={{
                            padding: '2px 8px',
                            borderRadius: 8,
                            fontWeight: 700,
                            backgroundColor:
                              tok.status === 'correct'
                                ? 'rgba(34,197,94,0.16)'
                                : tok.status === 'missing'
                                  ? 'rgba(239,68,68,0.16)'
                                  : 'rgba(245,158,11,0.18)',
                            color:
                              tok.status === 'correct'
                                ? '#16A34A'
                                : tok.status === 'missing'
                                  ? '#DC2626'
                                  : '#D97706',
                            textDecoration: tok.status === 'extra' ? 'line-through' : 'none',
                          }}
                        >
                          {tok.text}
                        </span>
                      ))}
                    </Box>
                  </Paper>
                )}

                {revealed && (
                  <Paper p="md" radius="xl" withBorder>
                    <Stack gap={6}>
                      <Group gap="xs">
                        <Badge color="skyForge">التركيب المستهدف: {currentCard.targetChunk}</Badge>
                      </Group>
                      <Text fw={800} size="lg" dir="auto" className="ff-sentence-box">
                        “{currentCard.sentence}”
                      </Text>
                      <Text fw={700} c="skyForge">
                        {currentCard.nativeGloss}
                      </Text>
                      <Text size="xs" c="dimmed" dir="auto">
                        {currentCard.contextMeaning}
                      </Text>
                    </Stack>
                  </Paper>
                )}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="shadowing">
              <Stack gap="md">
                <Paper p="md" radius="xl" withBorder>
                  <Stack gap={6}>
                    <Badge color="skyForge" variant="light">
                      التركيب: {currentCard.targetChunk}
                    </Badge>
                    <Text fw={800} size="lg" dir="auto" className="ff-sentence-box">
                      “{currentCard.sentence}”
                    </Text>
                    <Text size="sm" c="dimmed">
                      {currentCard.nativeGloss}
                    </Text>
                  </Stack>
                </Paper>

                <Group wrap="wrap" gap="sm">
                  <Button
                    size="md"
                    className={`duo-btn ${isRecording ? 'duo-amber' : 'duo-primary'}`}
                    leftSection={isRecording ? <Square size={18} /> : <Mic size={18} />}
                    onClick={toggleShadowRecord}
                  >
                    {isRecording ? 'إيقاف التسجيل' : 'سجّل نطقك للجملة'}
                  </Button>

                  {userRecording && !isRecording && (
                    <>
                      <Button
                        size="md"
                        variant="light"
                        color="skyForge"
                        leftSection={<Play size={16} />}
                        onClick={() => playAudioBlob(userRecording, 1.0)}
                      >
                        اسمع تسجيلي
                      </Button>
                      <Button
                        size="md"
                        className="duo-btn duo-indigo"
                        loading={evaluatingPron}
                        leftSection={<Sparkles size={16} />}
                        onClick={handleEvaluatePronunciation}
                      >
                        قيّم نطقي بـ Gemini
                      </Button>
                    </>
                  )}
                </Group>

                {pronFeedback && (
                  <Alert
                    color={pronFeedback.score >= 80 ? 'forgeGreen' : 'skyForge'}
                    radius="xl"
                    title={`تقييم النطق والإيقاع: ${pronFeedback.score}%`}
                  >
                    <Stack gap={6}>
                      <Text size="sm" fw={700}>
                        {pronFeedback.clarityNoteAr}
                      </Text>
                      <Text size="sm">🎵 الإيقاع والربط الصوتي: {pronFeedback.stressAndRhythmAr}</Text>
                      {pronFeedback.troubleWords.length > 0 && (
                        <Box>
                          <Text size="xs" fw={800} mb={4}>
                            كلمات تحتاج عناية خاصة:
                          </Text>
                          {pronFeedback.troubleWords.map((tw, i) => (
                            <Text key={i} size="xs">
                              • <strong dir="ltr">{tw.word}</strong>: {tw.tipAr}
                            </Text>
                          ))}
                        </Box>
                      )}
                      <Text size="xs" c="dimmed">
                        💡 {pronFeedback.encouragementAr}
                      </Text>
                    </Stack>
                  </Alert>
                )}
              </Stack>
            </Tabs.Panel>
          </Tabs>
        </Stack>
      </Card>

      {/* FSRS Spaced Repetition Rating Bar */}
      <Card p="lg">
        <Stack gap="sm">
          <Group justify="space-between">
            <Title order={5}>تقييم التذكّر والجدولة الذكية (FSRS)</Title>
            <Button
              size="xs"
              variant="subtle"
              leftSection={<RotateCcw size={13} />}
              onClick={() => setCardIndex((i) => (i + 1) % queue.length)}
            >
              تخطي مؤقت
            </Button>
          </Group>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
            {ratingPreviews.map((rp) => {
              const cls =
                rp.rating === Rating.Again
                  ? 'duo-amber'
                  : rp.rating === Rating.Hard
                    ? 'duo-indigo'
                    : rp.rating === Rating.Good
                      ? 'duo-success'
                      : 'duo-primary';
              return (
                <Button
                  key={rp.rating}
                  size="md"
                  className={`duo-btn ${cls}`}
                  onClick={() => handleRateCard(rp.rating)}
                >
                  <Stack gap={0} align="center">
                    <Text size="sm" fw={800}>
                      {rp.labelAr}
                    </Text>
                    <Text size="xs" opacity={0.9}>
                      بعد {rp.intervalText}
                    </Text>
                  </Stack>
                </Button>
              );
            })}
          </SimpleGrid>
        </Stack>
      </Card>
    </Stack>
  );
}
