import { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Card,
  Grid,
  Group,
  Progress,
  RingProgress,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  Timeline,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  BookOpen,
  CheckCircle2,
  Compass,
  Film,
  Flame,
  Headphones,
  Mic,
  PenTool,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import { motion } from 'framer-motion';
import type {
  AppSettings,
  CoachInsight,
  ErrorEntry,
  LanguageProfile,
  PracticeLog,
  StrandType,
  StudyPlan,
} from '../types';
import { Mascot } from './Mascot';
import { generateCoachInsightAI } from '../lib/gemini';

export type NavTab =
  | 'dashboard'
  | 'placement'
  | 'miner'
  | 'practice'
  | 'speaking'
  | 'writing'
  | 'errors'
  | 'settings';

interface DashboardViewProps {
  profile: LanguageProfile;
  plan: StudyPlan | null;
  settings: AppSettings;
  todayLogs: PracticeLog[];
  dueCardsCount: number;
  totalCardsCount: number;
  activeErrors: ErrorEntry[];
  onNavigate: (tab: NavTab) => void;
}

export function DashboardView({
  profile,
  plan,
  settings,
  todayLogs,
  dueCardsCount,
  totalCardsCount,
  activeErrors,
  onNavigate,
}: DashboardViewProps) {
  const [insight, setInsight] = useState<CoachInsight | null>(null);
  const [loadingInsight, setLoadingInsight] = useState(false);

  const strandMinutes: Record<StrandType, number> = {
    input: 0,
    language_focused: 0,
    fluency: 0,
    output: 0,
  };
  for (const l of todayLogs) {
    strandMinutes[l.strand] = (strandMinutes[l.strand] || 0) + l.minutes;
  }

  const targets = plan?.strandTargets ?? {
    input: Math.round(profile.dailyGoalMinutes / 4),
    language_focused: Math.round(profile.dailyGoalMinutes / 4),
    fluency: Math.round(profile.dailyGoalMinutes / 4),
    output: Math.round(profile.dailyGoalMinutes / 4),
  };

  const completedStrands = (['input', 'language_focused', 'fluency', 'output'] as StrandType[]).filter(
    (s) => strandMinutes[s] >= targets[s]
  ).length;

  const totalTodayMin = Object.values(strandMinutes).reduce((a, b) => a + b, 0);
  const xpInLevel = profile.xp % 250;
  const xpPct = Math.round((xpInLevel / 250) * 100);

  const quests: Array<{
    strand: StrandType;
    title: string;
    subtitle: string;
    color: string;
    icon: typeof Film;
    tab: NavTab;
    cta: string;
  }> = [
    {
      strand: 'input',
      title: '1. صيد الجمل (Input)',
      subtitle: 'استيراد .srt أو مقال + اختيار 5–8 جمل i+1',
      color: '#22C55E',
      icon: Film,
      tab: 'miner',
      cta: 'ابدأ الصيد',
    },
    {
      strand: 'language_focused',
      title: '2. الإملاء و FSRS',
      subtitle: `${dueCardsCount} بطاقة مستحقة + إملاء دقيق`,
      color: '#0EA5E9',
      icon: Headphones,
      tab: 'practice',
      cta: 'تدرّب الآن',
    },
    {
      strand: 'fluency',
      title: '3. الطلاقة (4/3/2)',
      subtitle: 'تظليل صوتي + تحدث متسارع بدون توقف',
      color: '#F59E0B',
      icon: Mic,
      tab: 'speaking',
      cta: 'افتح الاستوديو',
    },
    {
      strand: 'output',
      title: '4. الكتابة النشطة',
      subtitle: 'توظيف 3 تراكيب محفوظة + ترقية C1',
      color: '#6366F1',
      icon: PenTool,
      tab: 'writing',
      cta: 'اكتب فقرة',
    },
  ];

  async function handleRefreshCoach() {
    if (!settings.geminiApiKey) {
      notifications.show({
        color: 'orange',
        title: 'مطلوب مفتاح Gemini API',
        message: 'أضف مفتاح Gemini في الإعدادات لتفعيل تحليل المدرب الذكي المخصّص.',
      });
      onNavigate('settings');
      return;
    }
    setLoadingInsight(true);
    try {
      const res = await generateCoachInsightAI(settings.geminiApiKey, profile, {
        todayMinutes: strandMinutes,
        dueCards: dueCardsCount,
        totalCards: totalCardsCount,
        topErrors: activeErrors.slice(0, 5),
      });
      setInsight(res);
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'تعذّر تحديث نصيحة المدرب',
        message: e instanceof Error ? e.message : 'خطأ غير متوقع',
      });
    } finally {
      setLoadingInsight(false);
    }
  }

  const defaultBubble = !profile.placementCompleted
    ? `أهلاً بك في FluencyForge! قبل أن نبدأ، لنُجرِ اختبار تحديد المستوى السريع (10 دقائق) حتى نعرف نقاط قوتك ونبني لك خطة ${profile.targetLanguage} المخصصة!`
    : completedStrands === 4
      ? 'عمل أسطوري! أتممت مسارات بول نيشن الأربعة بالكامل اليوم وحققت التوازن المثالي!'
      : dueCardsCount > 0
        ? `لديك ${dueCardsCount} بطاقة FSRS جاهزة للمراجعة اليوم. أنجزت ${totalTodayMin} من ${profile.dailyGoalMinutes} دقيقة — لنواصل كسر مستوى ${profile.cefrOverall}!`
        : `أنجزت ${totalTodayMin} من ${profile.dailyGoalMinutes} دقيقة اليوم. ابدأ بصيد 5 جمل جديدة من فيلم أو مقال ثم طبّق عليها الإملاء والتحدث!`;

  const mascotPose = insight?.pose
    ? insight.pose
    : !profile.placementCompleted
      ? 'placement'
      : completedStrands === 4
        ? 'champion'
        : profile.streak >= 3
          ? 'streak'
          : 'welcome';

  return (
    <Stack gap="lg">
      {/* Placement CTA Banner if not taken yet */}
      {!profile.placementCompleted && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <Card
            p="lg"
            style={{
              background: 'linear-gradient(135deg, rgba(14,165,233,0.14), rgba(99,102,241,0.12))',
              borderWidth: 2,
              borderColor: '#0EA5E9',
            }}
          >
            <Group justify="space-between" align="center" wrap="wrap" gap="md">
              <Group gap="md" wrap="nowrap">
                <ThemeIcon size={50} radius="xl" color="skyForge" variant="filled">
                  <Compass size={26} />
                </ThemeIcon>
                <div>
                  <Badge color="skyForge" variant="light" mb={4}>
                    الخطوة الأولى الموصى بها
                  </Badge>
                  <Title order={4}>اختبار تحديد المستوى الشامل (4 مهارات) + توليد خطتك</Title>
                  <Text size="sm" c="dimmed">
                    يكشف مستواك الدقيق في القراءة، الاستماع، التحدث، والكتابة ويضبط خطة الـ 12 أسبوعاً تلقائياً.
                  </Text>
                </div>
              </Group>
              <Button
                size="md"
                className="duo-btn duo-primary"
                leftSection={<Sparkles size={18} />}
                onClick={() => onNavigate('placement')}
              >
                ابدأ اختبار تحديد المستوى
              </Button>
            </Group>
          </Card>
        </motion.div>
      )}

      {/* Hero Mascot + AI Coach Card */}
      <Card p="lg">
        <Stack gap="md">
          <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
            <Group gap="xs">
              <Badge color="skyForge" size="lg" variant="light">
                {profile.targetLanguage} • {profile.cefrOverall} ← {profile.targetCefr}
              </Badge>
              <Badge color="orange" size="lg" variant="light" leftSection={<Flame size={14} />}>
                سلسلة {profile.streak} يوم
              </Badge>
              <Badge color="indigo" size="lg" variant="light" leftSection={<Trophy size={14} />}>
                المستوى {profile.level} ({profile.xp} XP)
              </Badge>
            </Group>
            <Button
              size="xs"
              variant="light"
              color="skyForge"
              loading={loadingInsight}
              leftSection={<Sparkles size={14} />}
              onClick={handleRefreshCoach}
            >
              توصية المدرب الذكي (Gemini)
            </Button>
          </Group>

          <Mascot
            pose={mascotPose}
            size={108}
            subtle={settings.subtleMascot}
            animateBounce={completedStrands === 4}
            bubble={
              insight
                ? `${insight.headlineAr} — ${insight.bodyAr} 🎯 تركيز اليوم: ${insight.todayFocusAr}`
                : defaultBubble
            }
          />

          <Box>
            <Group justify="space-between" mb={4}>
              <Text size="xs" fw={700} c="dimmed">
                التقدم نحو المستوى {profile.level + 1}
              </Text>
              <Text size="xs" fw={800} c="skyForge">
                {xpInLevel} / 250 XP
              </Text>
            </Group>
            <Progress value={xpPct} color="skyForge" size="md" radius="xl" animated={xpPct > 0} />
          </Box>
        </Stack>
      </Card>

      {/* Paul Nation's Four Strands — Daily Interactive Quests */}
      <div>
        <Group justify="space-between" mb="sm" wrap="wrap">
          <div>
            <Title order={3}>مهام اليوم المتوازنة (قاعدة بول نيشن 4 × 25%)</Title>
            <Text size="sm" c="dimmed">
              أكمل المهام الأربع لتحصل على مكافأة التوازن الكامل (+50 XP إضافية)
            </Text>
          </div>
          <Badge
            size="lg"
            color={completedStrands === 4 ? 'forgeGreen' : 'skyForge'}
            variant="filled"
            leftSection={<CheckCircle2 size={15} />}
          >
            {completedStrands} / 4 مسارات مكتملة ({totalTodayMin}د اليوم)
          </Badge>
        </Group>

        <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }} spacing="md">
          {quests.map((q) => {
            const mins = strandMinutes[q.strand];
            const goal = targets[q.strand];
            const pct = Math.min(100, Math.round((mins / Math.max(1, goal)) * 100));
            const done = mins >= goal;
            const Icon = q.icon;

            return (
              <motion.div key={q.strand} whileHover={{ y: -3 }} transition={{ duration: 0.15 }}>
                <Card
                  p="md"
                  h="100%"
                  style={{
                    borderWidth: 2,
                    borderColor: done ? '#22C55E' : undefined,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <Stack gap="sm" align="center" ta="center">
                    <RingProgress
                      size={92}
                      thickness={9}
                      roundCaps
                      sections={[{ value: pct, color: done ? '#22C55E' : q.color }]}
                      label={
                        <Stack gap={0} align="center">
                          <Icon size={20} color={done ? '#22C55E' : q.color} />
                          <Text size="xs" fw={800}>
                            {mins}/{goal}د
                          </Text>
                        </Stack>
                      }
                    />
                    <div>
                      <Text fw={800} size="sm">
                        {q.title}
                      </Text>
                      <Text size="xs" c="dimmed" mt={2}>
                        {q.subtitle}
                      </Text>
                    </div>
                  </Stack>

                  <Button
                    mt="md"
                    fullWidth
                    size="sm"
                    className={`duo-btn ${done ? 'duo-success' : 'duo-primary'}`}
                    onClick={() => onNavigate(q.tab)}
                  >
                    {done ? 'مكتمل ✓ (مواصلة)' : q.cta}
                  </Button>
                </Card>
              </motion.div>
            );
          })}
        </SimpleGrid>
      </div>

      {/* Bottom Row: Skill Profile + 12-Week Roadmap */}
      <Grid gutter="md">
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Card p="lg" h="100%">
            <Stack gap="md">
              <Group justify="space-between">
                <Title order={4}>مستواك في المهارات الأربع</Title>
                <Button size="xs" variant="subtle" onClick={() => onNavigate('placement')}>
                  {profile.placementCompleted ? 'إعادة الاختبار' : 'ابدأ الاختبار'}
                </Button>
              </Group>

              <SimpleGrid cols={2} spacing="sm">
                {(
                  [
                    ['الاستماع', profile.skillLevels.listening, '#0EA5E9'],
                    ['التحدث', profile.skillLevels.speaking, '#F59E0B'],
                    ['القراءة', profile.skillLevels.reading, '#22C55E'],
                    ['الكتابة', profile.skillLevels.writing, '#6366F1'],
                  ] as const
                ).map(([label, lvl, color]) => (
                  <Card key={label} p="sm" radius="lg">
                    <Text size="xs" c="dimmed" fw={700}>
                      {label}
                    </Text>
                    <Text size="xl" fw={900} style={{ color }}>
                      {lvl}
                    </Text>
                  </Card>
                ))}
              </SimpleGrid>

              <SimpleGrid cols={3} spacing="xs">
                <Card p="xs" ta="center" radius="md">
                  <Text size="lg" fw={900} c="skyForge">
                    {totalCardsCount}
                  </Text>
                  <Text size="xs" c="dimmed">
                    بطاقة محفوظة
                  </Text>
                </Card>
                <Card p="xs" ta="center" radius="md">
                  <Text size="lg" fw={900} c="forgeGreen">
                    {profile.knownChunks.length}
                  </Text>
                  <Text size="xs" c="dimmed">
                    تركيب متقن
                  </Text>
                </Card>
                <Card
                  p="xs"
                  ta="center"
                  radius="md"
                  style={{ cursor: 'pointer' }}
                  onClick={() => onNavigate('errors')}
                >
                  <Text size="lg" fw={900} c="red">
                    {activeErrors.length}
                  </Text>
                  <Text size="xs" c="dimmed">
                    أخطاء نشطة
                  </Text>
                </Card>
              </SimpleGrid>
            </Stack>
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 7 }}>
          <Card p="lg" h="100%">
            <Group justify="space-between" mb="md">
              <div>
                <Title order={4}>{plan?.title || 'خارطة الـ 12 أسبوعاً'}</Title>
                <Text size="xs" c="dimmed">
                  الهدف: {plan?.goal || profile.goalFocus}
                </Text>
              </div>
              <ThemeIcon size="lg" radius="xl" variant="light" color="skyForge">
                <Target size={18} />
              </ThemeIcon>
            </Group>

            <Timeline active={0} bulletSize={26} lineWidth={3} color="skyForge">
              {(plan?.milestones ?? []).map((m, idx) => (
                <Timeline.Item
                  key={m.weekRange}
                  bullet={<BookOpen size={13} />}
                  title={
                    <Group gap="xs">
                      <Badge size="sm" color={idx === 0 ? 'skyForge' : 'gray'} variant="light">
                        {m.weekRange}
                      </Badge>
                      <Text fw={800} size="sm">
                        {m.title}
                      </Text>
                    </Group>
                  }
                >
                  <Text size="xs" c="dimmed" mt={4}>
                    {m.focus}
                  </Text>
                </Timeline.Item>
              ))}
            </Timeline>
          </Card>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
