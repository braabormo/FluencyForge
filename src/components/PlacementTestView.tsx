import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Paper,
  Progress,
  Radio,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Stepper,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { RadarChart } from '@mantine/charts';
import { notifications } from '@mantine/notifications';
import {
  CheckCircle2,
  Compass,
  Mic,
  Play,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import type {
  AppSettings,
  LanguageProfile,
  PlacementReport,
  SkillType,
} from '../types';
import {
  addOrBumpError,
  buildDefault12WeekPlan,
  db,
  logPracticeActivity,
} from '../db/database';
import {
  buildLocalPlacementReport,
  evaluatePlacementAI,
  generateGeminiTTS,
  generatePlacementPackAI,
  getBuiltInEnglishPlacementPack,
  type PlacementTestPack,
} from '../lib/gemini';
import { evaluateDictation } from '../lib/dictation';
import { playAudioBlob, speakBrowserTTS, VoiceRecorder } from '../lib/audio';
import { playChime, triggerCelebration } from '../lib/celebrate';
import { Mascot } from './Mascot';

const LANGUAGE_PRESETS = [
  { value: 'English|en-US', label: 'الإنجليزية — English' },
  { value: 'German|de-DE', label: 'الألمانية — Deutsch' },
  { value: 'Spanish|es-ES', label: 'الإسبانية — Español' },
  { value: 'French|fr-FR', label: 'الفرنسية — Français' },
  { value: 'Japanese|ja-JP', label: 'اليابانية — 日本語' },
  { value: 'Turkish|tr-TR', label: 'التركية — Türkçe' },
];

interface PlacementTestViewProps {
  profile: LanguageProfile;
  settings: AppSettings;
  onFinished: () => void;
}

export function PlacementTestView({
  profile,
  settings,
  onFinished,
}: PlacementTestViewProps) {
  const [step, setStep] = useState(0);
  const [selectedLang, setSelectedLang] = useState<string>(
    `${profile.targetLanguage}|${profile.targetLangCode}`
  );
  const [customLang, setCustomLang] = useState('');
  const [dailyMinutes, setDailyMinutes] = useState<'30' | '60' | '90'>(
    String(profile.dailyGoalMinutes) as '30' | '60' | '90'
  );
  const [goal, setGoal] = useState(profile.goalFocus || 'الوصول إلى طلاقة C1 في العمل والحياة اليومية');

  const [pack, setPack] = useState<PlacementTestPack | null>(null);
  const [loadingPack, setLoadingPack] = useState(false);

  // Step 1: Reading answers
  const [readingAnswers, setReadingAnswers] = useState<Record<string, number>>({});

  // Step 2: Listening answers & dictation
  const [listeningDictation, setListeningDictation] = useState<Record<string, string>>({});
  const [listeningAnswers, setListeningAnswers] = useState<Record<string, number>>({});
  const [playingListeningId, setPlayingListeningId] = useState<string | null>(null);

  // Step 3: Speaking recording
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [speakingBlob, setSpeakingBlob] = useState<Blob | null>(null);

  // Step 4: Writing
  const [writingDraft, setWritingDraft] = useState('');

  // Evaluation
  const [evaluating, setEvaluating] = useState(false);
  const [report, setReport] = useState<PlacementReport | null>(null);

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const resolvedLangName = customLang.trim() || selectedLang.split('|')[0] || 'English';
  const resolvedLangCode = customLang.trim() ? 'en-US' : selectedLang.split('|')[1] || 'en-US';

  async function handleStartTest() {
    setLoadingPack(true);
    try {
      if (settings.geminiApiKey) {
        const aiPack = await generatePlacementPackAI(
          settings.geminiApiKey,
          resolvedLangName,
          profile.nativeLanguage
        );
        setPack(aiPack);
      } else {
        setPack(getBuiltInEnglishPlacementPack());
        if (resolvedLangName.toLowerCase() !== 'english') {
          notifications.show({
            color: 'blue',
            title: 'اختبار تجريبي جاهز',
            message: 'أضف مفتاح Gemini API في الإعدادات لتوليد اختبار مخصص لأي لغة تلقائياً.',
          });
        }
      }
      setStep(1);
    } catch (e) {
      setPack(getBuiltInEnglishPlacementPack());
      notifications.show({
        color: 'orange',
        title: 'تم استخدام النسخة الجاهزة من الاختبار',
        message: e instanceof Error ? e.message : 'تعذّر الاتصال بـ Gemini',
      });
      setStep(1);
    } finally {
      setLoadingPack(false);
    }
  }

  async function handlePlayListening(itemId: string, sentence: string) {
    setPlayingListeningId(itemId);
    try {
      if (settings.geminiApiKey) {
        const blob = await generateGeminiTTS(settings.geminiApiKey, sentence, resolvedLangName);
        playAudioBlob(blob, 0.95, () => setPlayingListeningId(null));
      } else {
        speakBrowserTTS(sentence, resolvedLangCode, 0.92, () => setPlayingListeningId(null));
      }
    } catch {
      speakBrowserTTS(sentence, resolvedLangCode, 0.92, () => setPlayingListeningId(null));
    }
  }

  async function toggleSpeakRecord() {
    if (isRecording) {
      try {
        const res = await recorderRef.current?.stop();
        if (res) setSpeakingBlob(res.blob);
      } finally {
        setIsRecording(false);
      }
    } else {
      try {
        const rec = new VoiceRecorder();
        recorderRef.current = rec;
        await rec.start();
        setRecordSec(0);
        setSpeakingBlob(null);
        setIsRecording(true);
      } catch (e) {
        notifications.show({
          color: 'red',
          title: 'تعذّر فتح الميكروفون',
          message: e instanceof Error ? e.message : 'تأكد من منح إذن الميكروفون.',
        });
      }
    }
  }

  async function handleEvaluate() {
    if (!pack) return;
    setEvaluating(true);
    try {
      const readingCorrect = pack.readingQuestions.filter(
        (q) => readingAnswers[q.id] === q.correctIndex
      ).length;
      const readingScore = Math.round((readingCorrect / Math.max(1, pack.readingQuestions.length)) * 100);

      const dictationScores = pack.listeningItems.map(
        (item) => evaluateDictation(item.sentence, listeningDictation[item.id] || '').accuracy
      );
      const listeningMcqCorrect = pack.listeningItems.filter(
        (item) => listeningAnswers[item.id] === item.correctIndex
      ).length;
      const listeningMcqScore = Math.round(
        (listeningMcqCorrect / Math.max(1, pack.listeningItems.length)) * 100
      );
      const avgDictation = Math.round(
        dictationScores.reduce((a, b) => a + b, 0) / Math.max(1, dictationScores.length)
      );
      const listeningScore = Math.round(listeningMcqScore * 0.5 + avgDictation * 0.5);

      let result: PlacementReport;
      if (settings.geminiApiKey) {
        result = await evaluatePlacementAI(settings.geminiApiKey, {
          targetLanguage: resolvedLangName,
          nativeLanguage: profile.nativeLanguage,
          readingScore,
          listeningScore,
          dictationScores,
          speakingBlob,
          speakingPrompt: pack.speakingPrompt,
          writingDraft,
          writingPrompt: pack.writingPrompt,
        });
      } else {
        const words = writingDraft.trim().split(/\s+/).filter(Boolean).length;
        result = buildLocalPlacementReport({
          readingScore,
          listeningScore,
          writingWords: words,
          hasSpeaking: Boolean(speakingBlob),
        });
      }

      setReport(result);
      setStep(5);
      triggerCelebration('big');
      playChime('levelup', settings.soundEffects);
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'تعذّر إكمال التقييم الذكي',
        message: e instanceof Error ? e.message : 'سيتم عرض التقدير المحلي.',
      });
    } finally {
      setEvaluating(false);
    }
  }

  async function handleAcceptPlan() {
    if (!report) return;
    const mins = Number(dailyMinutes) as 30 | 60 | 90;

    // Sort skills weakest first to prioritize in Paul Nation's Four Strands
    const sortedSkills = (
      [
        ['listening', report.skillScores.listening],
        ['speaking', report.skillScores.speaking],
        ['reading', report.skillScores.reading],
        ['writing', report.skillScores.writing],
      ] as Array<[SkillType, number]>
    )
      .sort((a, b) => a[1] - b[1])
      .map((x) => x[0]);

    const updatedProfile: LanguageProfile = {
      ...profile,
      targetLanguage: resolvedLangName,
      targetLangCode: resolvedLangCode,
      cefrOverall: report.overallCefr,
      skillLevels: report.skillLevels,
      dailyGoalMinutes: mins,
      goalFocus: goal,
      placementCompleted: true,
      updatedAt: Date.now(),
    };

    const newPlan = buildDefault12WeekPlan(updatedProfile, goal, sortedSkills.slice(0, 2));
    newPlan.placementReport = report;
    updatedProfile.activePlanId = newPlan.id;

    await db.profiles.put(updatedProfile);
    await db.studyPlans.put(newPlan);

    // Seed Error Journal with initial detected errors
    for (const err of report.detectedErrors ?? []) {
      await addOrBumpError({
        profileId: updatedProfile.id,
        category: err.category,
        pattern: err.pattern,
        userExample: err.userExample,
        naturalCorrection: err.naturalCorrection,
      });
    }

    await logPracticeActivity({
      profileId: updatedProfile.id,
      strand: 'language_focused',
      skill: 'reading',
      minutes: 10,
      xpEarned: 60,
      activityType: 'placement_test',
    });

    notifications.show({
      color: 'forgeGreen',
      title: 'تم اعتماد خطتك الشخصية! 🎉',
      message: `تم تحديث مستواك (${report.overallCefr}) وبناء خطة الـ 12 أسبوعاً (+60 XP).`,
    });
    onFinished();
  }

  const writingWords = writingDraft.trim() ? writingDraft.trim().split(/\s+/).length : 0;

  return (
    <Stack gap="lg">
      <Card p="lg">
        <Group justify="space-between" mb="md" wrap="wrap">
          <div>
            <Badge color="skyForge" variant="light" mb={4} leftSection={<Compass size={13} />}>
              اختبار تشخيصي شامل
            </Badge>
            <Title order={3}>تحديد مستواك الدقيق وبناء خطتك المخصّصة</Title>
          </div>
          <Badge size="lg" variant="light" color="indigo">
            المرحلة {Math.min(step + 1, 5)} من 5
          </Badge>
        </Group>

        <Stepper active={step} size="sm" color="skyForge" allowNextStepsSelect={false}>
          <Stepper.Step label="الإعداد" description="اللغة والوقت" />
          <Stepper.Step label="القراءة" description="6 أسئلة تكيّفية" />
          <Stepper.Step label="الاستماع" description="3 مقاطع إملاء" />
          <Stepper.Step label="التحدث" description="تسجيل صوتي" />
          <Stepper.Step label="الكتابة" description="فقرة قصيرة" />
          <Stepper.Completed>
            <Text size="sm" c="forgeGreen" fw={800} mt="sm">
              اكتمل التشخيص! راجع تقرير المهارات الأربع واعتمد خطتك أدناه.
            </Text>
          </Stepper.Completed>
        </Stepper>
      </Card>

      {/* STEP 0: Setup */}
      {step === 0 && (
        <Card p="lg">
          <Stack gap="md">
            <Mascot
              pose="placement"
              size={104}
              subtle={settings.subtleMascot}
              bubble="مرحباً! سأقيس مستواك في المهارات الأربع خلال ~10 دقائق حتى نصمّم خطة يومية دقيقة تعالج أضعف نقاطك وتكسر هضبة المستوى المتوسط."
            />

            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
              <Select
                label="اللغة التي تريد تعلّمها"
                data={LANGUAGE_PRESETS}
                value={selectedLang}
                onChange={(v) => v && setSelectedLang(v)}
              />
              <TextInput
                label="أو اكتب أي لغة أخرى (اختياري)"
                placeholder="مثلاً: Korean, Italian, Chinese..."
                value={customLang}
                onChange={(e) => setCustomLang(e.currentTarget.value)}
              />
            </SimpleGrid>

            <div>
              <Text size="sm" fw={700} mb={6}>
                وقتك اليومي المتاح للتدريب
              </Text>
              <SegmentedControl
                fullWidth
                color="skyForge"
                value={dailyMinutes}
                onChange={(v) => setDailyMinutes(v as '30' | '60' | '90')}
                data={[
                  { value: '30', label: '30 دقيقة (مضغوطة)' },
                  { value: '60', label: '45–60 دقيقة (موصى بها)' },
                  { value: '90', label: '90 دقيقة (مكثفة)' },
                ]}
              />
            </div>

            <TextInput
              label="هدفك الأساسي من اللغة"
              value={goal}
              onChange={(e) => setGoal(e.currentTarget.value)}
            />

            <Group justify="flex-end">
              <Button
                size="md"
                className="duo-btn duo-primary"
                loading={loadingPack}
                leftSection={<Sparkles size={18} />}
                onClick={handleStartTest}
              >
                ابدأ الاختبار الآن
              </Button>
            </Group>
          </Stack>
        </Card>
      )}

      {/* STEP 1: Reading */}
      {step === 1 && pack && (
        <Stack gap="md">
          {pack.readingQuestions.map((q, idx) => (
            <Card key={q.id} p="lg">
              <Stack gap="sm">
                <Group justify="space-between">
                  <Badge color="skyForge" variant="light">
                    سؤال {idx + 1} من {pack.readingQuestions.length}
                  </Badge>
                  <Badge color="gray" variant="outline">
                    مستوى {q.cefr}
                  </Badge>
                </Group>
                <Paper p="md" radius="lg" withBorder dir="auto" className="ff-sentence-box">
                  <Text fw={700} size="md">
                    {q.context}
                  </Text>
                  <Text size="sm" c="dimmed" mt={4}>
                    {q.question}
                  </Text>
                </Paper>
                <Radio.Group
                  value={readingAnswers[q.id] != null ? String(readingAnswers[q.id]) : ''}
                  onChange={(val) =>
                    setReadingAnswers((prev) => ({ ...prev, [q.id]: Number(val) }))
                  }
                >
                  <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs" mt="xs">
                    {q.options.map((opt, oi) => (
                      <Paper key={oi} p="sm" radius="md" withBorder dir="auto">
                        <Radio value={String(oi)} label={opt} fw={700} />
                      </Paper>
                    ))}
                  </SimpleGrid>
                </Radio.Group>
              </Stack>
            </Card>
          ))}
          <Group justify="space-between">
            <Button variant="default" onClick={() => setStep(0)}>
              رجوع
            </Button>
            <Button className="duo-btn duo-primary" onClick={() => setStep(2)}>
              التالي: الاستماع والإملاء ←
            </Button>
          </Group>
        </Stack>
      )}

      {/* STEP 2: Listening */}
      {step === 2 && pack && (
        <Stack gap="md">
          <Mascot
            pose="listening"
            size={84}
            subtle={settings.subtleMascot}
            bubble="استمع لكل مقطع، اكتب ما سمعته بدقة (الإملاء)، ثم اختر المعنى الضمني الصحيح."
          />

          {pack.listeningItems.map((item, idx) => (
            <Card key={item.id} p="lg">
              <Stack gap="md">
                <Group justify="space-between">
                  <Badge color="skyForge">
                    مقطع استماع {idx + 1} • {item.cefr}
                  </Badge>
                  <Button
                    size="sm"
                    className="duo-btn duo-primary"
                    loading={playingListeningId === item.id}
                    leftSection={<Volume2 size={16} />}
                    onClick={() => handlePlayListening(item.id, item.sentence)}
                  >
                    استمع للجملة
                  </Button>
                </Group>

                <TextInput
                  label="اكتب ما سمعته (Dictation)"
                  placeholder="Type what you heard..."
                  dir="auto"
                  value={listeningDictation[item.id] || ''}
                  onChange={(e) =>
                    setListeningDictation((p) => ({ ...p, [item.id]: e.currentTarget.value }))
                  }
                />

                <Radio.Group
                  label={item.nuanceQuestion}
                  value={listeningAnswers[item.id] != null ? String(listeningAnswers[item.id]) : ''}
                  onChange={(v) =>
                    setListeningAnswers((p) => ({ ...p, [item.id]: Number(v) }))
                  }
                >
                  <Stack gap="xs" mt="xs">
                    {item.options.map((opt, oi) => (
                      <Paper key={oi} p="sm" radius="md" withBorder dir="auto">
                        <Radio value={String(oi)} label={opt} />
                      </Paper>
                    ))}
                  </Stack>
                </Radio.Group>
              </Stack>
            </Card>
          ))}

          <Group justify="space-between">
            <Button variant="default" onClick={() => setStep(1)}>
              رجوع
            </Button>
            <Button className="duo-btn duo-primary" onClick={() => setStep(3)}>
              التالي: التحدث المباشر ←
            </Button>
          </Group>
        </Stack>
      )}

      {/* STEP 3: Speaking */}
      {step === 3 && pack && (
        <Card p="lg">
          <Stack gap="md" align="center" ta="center">
            <Mascot
              pose={isRecording ? 'listening' : 'speaking'}
              size={104}
              subtle={settings.subtleMascot}
              bubble={
                isRecording
                  ? 'أنا أستمع لك الآن... تحدث بطبيعية دون توقف!'
                  : 'سجّل إجابتك بصوتك لمدة 45 إلى 60 ثانية ليقيّم Gemini نطقك وطلاقتك مباشرة.'
              }
            />

            <Paper p="md" radius="xl" withBorder w="100%" dir="auto" className="ff-sentence-box">
              <Text fw={800} size="md">
                {pack.speakingPrompt}
              </Text>
            </Paper>

            <Text size="xl" fw={900} c={isRecording ? 'red' : 'skyForge'}>
              {String(Math.floor(recordSec / 60)).padStart(2, '0')}:
              {String(recordSec % 60).padStart(2, '0')}
            </Text>

            <Group>
              <Button
                size="lg"
                className={`duo-btn ${isRecording ? 'duo-amber' : 'duo-primary'}`}
                leftSection={isRecording ? <Square size={18} /> : <Mic size={18} />}
                onClick={toggleSpeakRecord}
              >
                {isRecording ? 'إيقاف التسجيل' : speakingBlob ? 'إعادة التسجيل' : 'ابدأ التسجيل الصوتي'}
              </Button>

              {speakingBlob && !isRecording && (
                <Button
                  size="lg"
                  variant="light"
                  color="skyForge"
                  leftSection={<Play size={18} />}
                  onClick={() => playAudioBlob(speakingBlob, 1.0)}
                >
                  اسمع تسجيلي
                </Button>
              )}
            </Group>

            <Group justify="space-between" w="100%" mt="md">
              <Button variant="default" onClick={() => setStep(2)}>
                رجوع
              </Button>
              <Button className="duo-btn duo-primary" onClick={() => setStep(4)}>
                التالي: الكتابة القصيرة ←
              </Button>
            </Group>
          </Stack>
        </Card>
      )}

      {/* STEP 4: Writing */}
      {step === 4 && pack && (
        <Card p="lg">
          <Stack gap="md">
            <Mascot
              pose="writing"
              size={92}
              subtle={settings.subtleMascot}
              bubble="الخطوة الأخيرة! اكتب فقرة قصيرة (60–100 كلمة) بطريقتك الطبيعية لنكتشف نقاط قوتك وأي أخطاء متكررة."
            />

            <Paper p="md" radius="xl" withBorder dir="auto" className="ff-sentence-box">
              <Text fw={800}>{pack.writingPrompt}</Text>
            </Paper>

            <Textarea
              minRows={5}
              autosize
              dir="auto"
              placeholder="Write your paragraph here..."
              value={writingDraft}
              onChange={(e) => setWritingDraft(e.currentTarget.value)}
            />

            <Group justify="space-between">
              <Text size="xs" fw={700} c={writingWords >= 50 ? 'forgeGreen' : 'dimmed'}>
                عدد الكلمات: {writingWords} (المستهدف 60–100 كلمة)
              </Text>
              <Progress
                value={Math.min(100, Math.round((writingWords / 70) * 100))}
                w={160}
                color={writingWords >= 50 ? 'forgeGreen' : 'skyForge'}
                radius="xl"
              />
            </Group>

            <Group justify="space-between" mt="sm">
              <Button variant="default" onClick={() => setStep(3)}>
                رجوع
              </Button>
              <Button
                size="md"
                className="duo-btn duo-success"
                loading={evaluating}
                leftSection={<Sparkles size={18} />}
                onClick={handleEvaluate}
              >
                تحليل النتيجة وبناء الخطة
              </Button>
            </Group>
          </Stack>
        </Card>
      )}

      {/* STEP 5: Diagnostic Radar Report + Auto Plan */}
      {step === 5 && report && (
        <Stack gap="md">
          <Card p="lg">
            <Stack gap="md">
              <Mascot
                pose="celebrate"
                size={112}
                subtle={settings.subtleMascot}
                animateBounce
                bubble={`أحسنت! مستواك العام المبدئي هو ${report.overallCefr}. ${report.summaryAr}`}
              />

              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                <Paper p="md" radius="xl" withBorder>
                  <Text fw={800} size="sm" mb="xs" ta="center">
                    رادار المهارات الأربع (0 – 100)
                  </Text>
                  <RadarChart
                    h={260}
                    data={[
                      { skill: 'الاستماع', score: report.skillScores.listening },
                      { skill: 'التحدث', score: report.skillScores.speaking },
                      { skill: 'القراءة', score: report.skillScores.reading },
                      { skill: 'الكتابة', score: report.skillScores.writing },
                    ]}
                    dataKey="skill"
                    withPolarGrid
                    withPolarAngleAxis
                    series={[{ name: 'score', color: 'skyForge.5', opacity: 0.35 }]}
                  />
                </Paper>

                <Stack gap="sm" justify="center">
                  <SimpleGrid cols={2} spacing="xs">
                    {(
                      [
                        ['الاستماع', report.skillLevels.listening, report.skillScores.listening],
                        ['التحدث', report.skillLevels.speaking, report.skillScores.speaking],
                        ['القراءة', report.skillLevels.reading, report.skillScores.reading],
                        ['الكتابة', report.skillLevels.writing, report.skillScores.writing],
                      ] as const
                    ).map(([label, lvl, sc]) => (
                      <Paper key={label} p="sm" radius="lg" withBorder>
                        <Text size="xs" c="dimmed" fw={700}>
                          {label}
                        </Text>
                        <Group justify="space-between" align="baseline">
                          <Text size="xl" fw={900} c="skyForge">
                            {lvl}
                          </Text>
                          <Badge variant="light">{sc}%</Badge>
                        </Group>
                      </Paper>
                    ))}
                  </SimpleGrid>

                  <Alert color="skyForge" radius="lg" title="توصية الخطة اليومية المقترحة">
                    {report.recommendedDailyPlanAr}
                  </Alert>

                  {report.detectedErrors.length > 0 && (
                    <Alert color="orange" radius="lg" title="أخطاء متحجرة مكتشفة (ستُضاف لسجل الأخطاء)">
                      <Stack gap={4}>
                        {report.detectedErrors.map((e, i) => (
                          <Text key={i} size="xs">
                            • <strong>{e.pattern}:</strong> {e.naturalCorrection}
                          </Text>
                        ))}
                      </Stack>
                    </Alert>
                  )}
                </Stack>
              </SimpleGrid>

              <Group justify="center" mt="md">
                <Button
                  size="lg"
                  className="duo-btn duo-success"
                  leftSection={<CheckCircle2 size={20} />}
                  onClick={handleAcceptPlan}
                >
                  اعتماد خطة الـ 12 أسبوعاً والانطلاق!
                </Button>
              </Group>
            </Stack>
          </Card>
        </Stack>
      )}
    </Stack>
  );
}
