import { useEffect, useState } from 'react';
import {
  ActionIcon,
  AppShell,
  Badge,
  Box,
  Burger,
  Center,
  Group,
  Loader,
  NavLink,
  Stack,
  Text,
  Tooltip,
  useMantineColorScheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Cloud,
  Compass,
  Film,
  Flame,
  Headphones,
  LayoutDashboard,
  Mic,
  Moon,
  PenTool,
  Settings,
  Sun,
  Zap,
} from 'lucide-react';
import { db, ensureAppInitialized, todayDateKey } from './db/database';
import type { ErrorEntry, PracticeLog, SentenceCard } from './types';
import { resolveGoogleClientId, syncWithGoogleDrive } from './lib/googleDrive';
import { FONT_STACKS } from './theme';
import { DashboardView, type NavTab } from './components/DashboardView';
import { PlacementTestView } from './components/PlacementTestView';
import { MinerView } from './components/MinerView';
import { PracticeStudioView } from './components/PracticeStudioView';
import { SpeakingStudioView } from './components/SpeakingStudioView';
import { WritingLabView } from './components/WritingLabView';
import { ErrorJournalView } from './components/ErrorJournalView';
import { SettingsView } from './components/SettingsView';

export function App() {
  const [opened, { toggle, close }] = useDisclosure(false);
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [quickSyncing, setQuickSyncing] = useState(false);
  const { colorScheme, setColorScheme } = useMantineColorScheme();

  useEffect(() => {
    ensureAppInitialized().then(({ settings }) => {
      setColorScheme(settings.colorScheme);
      setReady(true);
    });
  }, [setColorScheme]);

  const settings = useLiveQuery(() => db.settings.get('singleton'), []);

  useEffect(() => {
    const choice = settings?.fontChoice || 'ibm';
    const stack = FONT_STACKS[choice] || FONT_STACKS.ibm;
    document.documentElement.style.setProperty('--ff-font', stack);
  }, [settings?.fontChoice]);
  const profiles = useLiveQuery(() => db.profiles.toArray(), []) ?? [];
  const activeProfile =
    profiles.find((p) => p.id === settings?.activeProfileId) || profiles[0] || null;

  const activePlan = useLiveQuery(
    () => (activeProfile?.activePlanId ? db.studyPlans.get(activeProfile.activePlanId) : undefined),
    [activeProfile?.activePlanId]
  );

  const allCards =
    useLiveQuery<SentenceCard[]>(
      async () =>
        activeProfile
          ? db.cards.where('profileId').equals(activeProfile.id).toArray()
          : [],
      [activeProfile?.id]
    ) ?? [];

  const todayKey = todayDateKey();
  const todayLogs =
    useLiveQuery<PracticeLog[]>(
      async () =>
        activeProfile
          ? db.practiceLogs
              .where('dateKey')
              .equals(todayKey)
              .filter((l) => l.profileId === activeProfile.id)
              .toArray()
          : [],
      [activeProfile?.id, todayKey]
    ) ?? [];

  const allErrors =
    useLiveQuery<ErrorEntry[]>(
      async () =>
        activeProfile
          ? db.errorJournal.where('profileId').equals(activeProfile.id).toArray()
          : [],
      [activeProfile?.id]
    ) ?? [];

  if (!ready || !settings || !activeProfile) {
    return (
      <Center h="100vh">
        <Stack align="center" gap="sm">
          <Loader color="skyForge" size="lg" />
          <Text fw={700} c="dimmed">
            جارٍ تجهيز FluencyForge...
          </Text>
        </Stack>
      </Center>
    );
  }

  const nowMs = Date.now();
  const dueCardsCount = allCards.filter((c) => c.dueAt <= nowMs).length;
  const activeErrors = allErrors.filter((e) => e.status === 'active');

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: string | number;
    badgeColor?: string;
  }> = [
    { id: 'dashboard', label: 'مسار اليوم (Quests)', icon: LayoutDashboard },
    {
      id: 'placement',
      label: 'تحديد المستوى والخطة',
      icon: Compass,
      badge: activeProfile.placementCompleted ? undefined : 'ابدأ',
      badgeColor: 'skyForge',
    },
    { id: 'miner', label: 'صيد الجمل (.srt / نص)', icon: Film },
    {
      id: 'practice',
      label: 'الاستماع والإملاء و FSRS',
      icon: Headphones,
      badge: dueCardsCount > 0 ? dueCardsCount : undefined,
      badgeColor: 'skyForge',
    },
    { id: 'speaking', label: 'استوديو التحدث 4/3/2', icon: Mic },
    { id: 'writing', label: 'مختبر الكتابة النشطة', icon: PenTool },
    {
      id: 'errors',
      label: 'سجل الأخطاء المتحجرة',
      icon: AlertTriangle,
      badge: activeErrors.length > 0 ? activeErrors.length : undefined,
      badgeColor: 'orange',
    },
    { id: 'settings', label: 'الإعدادات و Google Drive', icon: Settings },
  ];

  function handleNavigate(tab: NavTab) {
    setActiveTab(tab);
    close();
  }

  async function handleQuickSync() {
    if (!settings) return;
    const clientId = resolveGoogleClientId(settings.googleClientId);
    if (!clientId) {
      handleNavigate('settings');
      notifications.show({
        color: 'skyForge',
        title: 'ربط Google Drive',
        message: 'أضف VITE_GOOGLE_CLIENT_ID في .env أو من الإعدادات لتفعيل الدخول بضغطة زر.',
      });
      return;
    }
    setQuickSyncing(true);
    try {
      const res = await syncWithGoogleDrive(clientId);
      await db.settings.update('singleton', { lastDriveSyncAt: res.syncedAt });
      notifications.show({
        color: 'forgeGreen',
        title: 'تمت المزامنة مع Drive ☁️',
        message: `تم تحديث تقدمك بنجاح.`,
      });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'فشلت المزامنة',
        message: e instanceof Error ? e.message : 'خطأ غير متوقع',
      });
    } finally {
      setQuickSyncing(false);
    }
  }

  return (
    <AppShell
      header={{ height: 64 }}
      navbar={{ width: 268, breakpoint: 'sm', collapsed: { mobile: !opened } }}
      padding="md"
    >
      <AppShell.Header px="md">
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <Group
              gap="xs"
              style={{ cursor: 'pointer' }}
              onClick={() => handleNavigate('dashboard')}
            >
              <img
                src="./icon-192.png"
                alt="FluencyForge"
                style={{ width: 38, height: 38, borderRadius: 10 }}
              />
              <Box>
                <Text fw={900} size="md" lh={1.1} c="skyForge">
                  FluencyForge
                </Text>
                <Text size="xs" c="dimmed" fw={700} visibleFrom="xs">
                  {activeProfile.targetLanguage} • {activeProfile.cefrOverall} →{' '}
                  {activeProfile.targetCefr}
                </Text>
              </Box>
            </Group>
          </Group>

          <Group gap="xs" wrap="nowrap">
            <Badge
              size="lg"
              color="orange"
              variant="light"
              leftSection={<Flame size={14} />}
              visibleFrom="xs"
            >
              {activeProfile.streak}
            </Badge>
            <Badge size="lg" color="skyForge" variant="light" leftSection={<Zap size={14} />}>
              {activeProfile.xp} XP
            </Badge>

            <Tooltip label="مزامنة Google Drive">
              <ActionIcon
                size="lg"
                radius="lg"
                variant="light"
                color={settings.lastDriveSyncAt ? 'forgeGreen' : 'skyForge'}
                loading={quickSyncing}
                onClick={handleQuickSync}
              >
                <Cloud size={18} />
              </ActionIcon>
            </Tooltip>

            <Tooltip label="تبديل الوضع الفاتح / الداكن">
              <ActionIcon
                size="lg"
                radius="lg"
                variant="light"
                color="gray"
                onClick={() => {
                  const next = colorScheme === 'dark' ? 'light' : 'dark';
                  setColorScheme(next);
                  db.settings.update('singleton', { colorScheme: next });
                }}
              >
                {colorScheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="md">
        <Stack gap={6} justify="space-between" h="100%">
          <Stack gap={6}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <NavLink
                  key={item.id}
                  active={isActive}
                  label={item.label}
                  leftSection={<Icon size={18} />}
                  rightSection={
                    item.badge !== undefined ? (
                      <Badge size="xs" color={item.badgeColor || 'skyForge'} variant="filled">
                        {item.badge}
                      </Badge>
                    ) : undefined
                  }
                  color="skyForge"
                  style={{
                    borderRadius: 14,
                    fontWeight: isActive ? 800 : 700,
                    paddingBlock: 10,
                  }}
                  onClick={() => handleNavigate(item.id)}
                />
              );
            })}
          </Stack>

          <Box
            p="sm"
            style={{
              borderRadius: 16,
              border: '1px solid var(--mantine-color-default-border)',
              textAlign: 'center',
            }}
          >
            <Text size="xs" fw={800} c="skyForge">
              Sky Forge • Zero-Cost PWA
            </Text>
            <Text size="xs" c="dimmed">
              حفظ محلي فوري + مزامنة Drive
            </Text>
            <Group justify="center" gap="xs" mt={4}>
              <a
                href="./privacy.html"
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: 11, color: '#0284C7', textDecoration: 'none' }}
              >
                الخصوصية
              </a>
              <Text size="xs" c="dimmed">
                •
              </Text>
              <a
                href="./terms.html"
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: 11, color: '#0284C7', textDecoration: 'none' }}
              >
                الشروط
              </a>
            </Group>
          </Box>
        </Stack>
      </AppShell.Navbar>

      <AppShell.Main>
        <Box maw={1080} mx="auto" pb="xl">
          {activeTab === 'dashboard' && (
            <DashboardView
              profile={activeProfile}
              plan={activePlan ?? null}
              settings={settings}
              todayLogs={todayLogs}
              dueCardsCount={dueCardsCount}
              totalCardsCount={allCards.length}
              activeErrors={activeErrors}
              onNavigate={handleNavigate}
            />
          )}
          {activeTab === 'placement' && (
            <PlacementTestView
              profile={activeProfile}
              settings={settings}
              onFinished={() => handleNavigate('dashboard')}
            />
          )}
          {activeTab === 'miner' && (
            <MinerView
              profile={activeProfile}
              settings={settings}
              onGoPractice={() => handleNavigate('practice')}
            />
          )}
          {activeTab === 'practice' && (
            <PracticeStudioView
              profile={activeProfile}
              settings={settings}
              allCards={allCards}
              onGoMiner={() => handleNavigate('miner')}
            />
          )}
          {activeTab === 'speaking' && (
            <SpeakingStudioView
              profile={activeProfile}
              settings={settings}
              recentCards={allCards}
            />
          )}
          {activeTab === 'writing' && (
            <WritingLabView
              profile={activeProfile}
              settings={settings}
              recentCards={allCards}
            />
          )}
          {activeTab === 'errors' && (
            <ErrorJournalView
              profile={activeProfile}
              settings={settings}
              errors={allErrors}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              profiles={profiles}
              activeProfile={activeProfile}
              onProfileSwitched={() => {}}
              onStartPlacementForNew={() => handleNavigate('placement')}
            />
          )}
        </Box>
      </AppShell.Main>
    </AppShell>
  );
}
export default App;
