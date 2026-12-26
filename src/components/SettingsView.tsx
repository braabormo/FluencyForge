import { useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Collapse,
  Divider,
  FileButton,
  Group,
  PasswordInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
  useMantineColorScheme,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  Cloud,
  Download,
  Globe,
  Key,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { AppFontChoice, AppSettings, LanguageProfile } from '../types';
import {
  buildDefault12WeekPlan,
  db,
  exportSyncPayload,
  mergeSyncPayload,
  type SyncBackupPayload,
  uid,
} from '../db/database';
import { testGeminiConnection } from '../lib/gemini';
import {
  APP_BUILT_IN_GOOGLE_CLIENT_ID,
  resolveGoogleClientId,
  syncWithGoogleDrive,
} from '../lib/googleDrive';
import { FONT_STACKS } from '../theme';

interface SettingsViewProps {
  settings: AppSettings;
  profiles: LanguageProfile[];
  activeProfile: LanguageProfile;
  onProfileSwitched: (profileId: string) => void;
  onStartPlacementForNew: () => void;
}

export function SettingsView({
  settings,
  profiles,
  activeProfile,
  onProfileSwitched,
  onStartPlacementForNew,
}: SettingsViewProps) {
  const { setColorScheme } = useMantineColorScheme();
  const [apiKey, setApiKey] = useState(settings.geminiApiKey);
  const [googleClientId, setGoogleClientId] = useState(settings.googleClientId);
  const [testingKey, setTestingKey] = useState(false);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [showDevDrive, setShowDevDrive] = useState(!APP_BUILT_IN_GOOGLE_CLIENT_ID);

  // Add new language profile
  const [newLangName, setNewLangName] = useState('');
  const [newLangCode, setNewLangCode] = useState('de-DE');

  async function handleSaveKeys() {
    await db.settings.update('singleton', {
      geminiApiKey: apiKey.trim(),
      googleClientId: googleClientId.trim(),
    });
    notifications.show({
      color: 'forgeGreen',
      title: 'تم حفظ الإعدادات محلياً',
      message: 'مفتاحك محفوظ في متصفحك فقط ولا يُرسل لأي سيرفر وسيط.',
    });
  }

  async function handleTestGemini() {
    setTestingKey(true);
    try {
      await db.settings.update('singleton', { geminiApiKey: apiKey.trim() });
      const reply = await testGeminiConnection(apiKey);
      notifications.show({
        color: 'forgeGreen',
        title: 'تم الاتصال بـ Gemini بنجاح! 🎉',
        message: reply,
      });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'فشل الاتصال بـ Gemini',
        message: e instanceof Error ? e.message : 'تحقق من صحة المفتاح.',
      });
    } finally {
      setTestingKey(false);
    }
  }

  async function handleSyncDrive() {
    setSyncingDrive(true);
    try {
      if (!APP_BUILT_IN_GOOGLE_CLIENT_ID) {
        await db.settings.update('singleton', { googleClientId: googleClientId.trim() });
      }
      const resolvedId = resolveGoogleClientId(googleClientId);
      const res = await syncWithGoogleDrive(resolvedId);
      await db.settings.update('singleton', { lastDriveSyncAt: res.syncedAt });
      notifications.show({
        color: 'forgeGreen',
        title: 'تمت المزامنة مع Google Drive بنجاح! ☁️',
        message: `تم دمج ${res.mergedCards} بطاقة و ${res.mergedProfiles} ملف لغة داخل حسابك.`,
      });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'تعذّرت مزامنة Google Drive',
        message: e instanceof Error ? e.message : 'تأكد من إعداد OAuth Client ID للتطبيق.',
      });
    } finally {
      setSyncingDrive(false);
    }
  }

  async function handleExportJson() {
    const payload = await exportSyncPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fluencyforge-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportJson(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SyncBackupPayload;
      const res = await mergeSyncPayload(parsed);
      notifications.show({
        color: 'forgeGreen',
        title: 'تم استيراد النسخة الاحتياطية بنجاح',
        message: `تم دمج ${res.mergedCards} بطاقة و ${res.mergedProfiles} ملف لغة.`,
      });
    } catch {
      notifications.show({
        color: 'red',
        title: 'ملف غير صالح',
        message: 'تأكد من اختيار ملف JSON مُصدّر من FluencyForge.',
      });
    }
  }

  async function handleCreateProfile() {
    if (!newLangName.trim()) return;
    const now = Date.now();
    const prof: LanguageProfile = {
      id: uid('prof'),
      targetLanguage: newLangName.trim(),
      targetLangCode: newLangCode,
      nativeLanguage: 'العربية',
      cefrOverall: 'A2',
      targetCefr: 'B2',
      skillLevels: { listening: 'A2', speaking: 'A2', reading: 'A2', writing: 'A2' },
      dailyGoalMinutes: 60,
      goalFocus: `تعلّم ${newLangName.trim()} عبر المهارات الأربع`,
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
    const plan = buildDefault12WeekPlan(prof);
    prof.activePlanId = plan.id;
    await db.profiles.put(prof);
    await db.studyPlans.put(plan);
    await db.settings.update('singleton', { activeProfileId: prof.id });
    setNewLangName('');
    onProfileSwitched(prof.id);
    notifications.show({
      color: 'forgeGreen',
      title: `تم إنشاء ملف ${prof.targetLanguage}!`,
      message: 'يمكنك الآن إجراء اختبار تحديد المستوى لها مباشرة.',
    });
    onStartPlacementForNew();
  }

  return (
    <Stack gap="lg">
      {/* Gemini AI Config */}
      <Card p="lg">
        <Stack gap="md">
          <Group justify="space-between">
            <Group gap="xs">
              <Key size={20} color="#0EA5E9" />
              <Title order={4}>إعداد الذكاء الاصطناعي (Gemini API)</Title>
            </Group>
            <Badge color={settings.geminiApiKey ? 'forgeGreen' : 'orange'}>
              {settings.geminiApiKey ? 'مفعّل ✓' : 'غير مربوط بعد'}
            </Badge>
          </Group>

          <Text size="xs" c="dimmed">
            احصل على مفتاح مجاني من Google AI Studio (`aistudio.google.com/apikey`). يُحفظ المفتاح
            محلياً في متصفحك فقط لتشغيل الاستخراج الذكي `i+1`، توليد الصوت TTS، وتقييم النطق والكتابة.
          </Text>

          <PasswordInput
            label="Gemini API Key"
            placeholder="AIza..."
            dir="ltr"
            value={apiKey}
            onChange={(e) => setApiKey(e.currentTarget.value)}
          />

          <Group>
            <Button className="duo-btn duo-primary" onClick={handleSaveKeys}>
              حفظ المفتاح
            </Button>
            <Button
              variant="light"
              color="skyForge"
              loading={testingKey}
              leftSection={<Sparkles size={16} />}
              onClick={handleTestGemini}
            >
              اختبار الاتصال بـ Gemini
            </Button>
          </Group>
        </Stack>
      </Card>

      {/* Google Drive Zero-Cost Sync */}
      <Card p="lg">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap">
            <Group gap="xs">
              <Cloud size={20} color="#0EA5E9" />
              <Title order={4}>المزامنة المجانية عبر Google Drive (الكمبيوتر ↔ الجوال)</Title>
            </Group>
            {settings.lastDriveSyncAt && (
              <Badge color="forgeGreen" variant="light">
                آخر مزامنة: {new Date(settings.lastDriveSyncAt).toLocaleString('ar')}
              </Badge>
            )}
          </Group>

          {APP_BUILT_IN_GOOGLE_CLIENT_ID ? (
            <Text size="xs" c="dimmed">
              سجّل الدخول بحسابك في Google بضغطة زر واحدة لحفظ تقدمك ومزامنته تلقائياً بين الكمبيوتر
              والجوال داخل مساحتك الخاصة في Drive (بشكل خاص وآمن دون الوصول لملفاتك الأخرى).
            </Text>
          ) : (
            <>
              <Button
                variant="subtle"
                size="xs"
                px={0}
                onClick={() => setShowDevDrive((v) => !v)}
              >
                {showDevDrive ? 'إخفاء إعداد المطور (Client ID)' : 'إظهار إعداد المطور (Client ID)'}
              </Button>
              <Collapse in={showDevDrive}>
                <Stack gap="sm">
                  <Alert color="skyForge" radius="lg" title="إعداد مرة واحدة لصاحب التطبيق فقط (وليس للمستخدمين)">
                    <Text size="xs" style={{ lineHeight: 1.7 }}>
                      عند نشر التطبيق للآخرين، ضع <code>VITE_GOOGLE_CLIENT_ID</code> في ملف <code>.env</code> مرة واحدة فقط؛
                      وسيرى كل مستخدم زر <strong>&quot;تسجيل الدخول بحساب Google&quot;</strong> فقط ويُحفظ تقدمه في Drive الخاص به تلقائياً!
                    </Text>
                  </Alert>
                  <TextInput
                    label="Google OAuth Client ID (للتجربة المحلية)"
                    placeholder="1234567890-xxxx.apps.googleusercontent.com"
                    dir="ltr"
                    value={googleClientId}
                    onChange={(e) => setGoogleClientId(e.currentTarget.value)}
                  />
                </Stack>
              </Collapse>
            </>
          )}

          <Group wrap="wrap">
            <Button
              className="duo-btn duo-primary"
              loading={syncingDrive}
              leftSection={<Cloud size={16} />}
              onClick={handleSyncDrive}
            >
              {settings.lastDriveSyncAt ? 'مزامنة مع Google Drive الآن' : 'تسجيل الدخول بـ Google وحفظ التقدم'}
            </Button>
            <Button
              variant="light"
              color="skyForge"
              leftSection={<Download size={16} />}
              onClick={handleExportJson}
            >
              تصدير نسخة JSON
            </Button>
            <FileButton onChange={handleImportJson} accept="application/json">
              {(props) => (
                <Button {...props} variant="light" color="indigo" leftSection={<Upload size={16} />}>
                  استيراد نسخة JSON
                </Button>
              )}
            </FileButton>
          </Group>
        </Stack>
      </Card>

      {/* Multi-Language Profile Switcher */}
      <Card p="lg">
        <Stack gap="md">
          <Group gap="xs">
            <Globe size={20} color="#0EA5E9" />
            <Title order={4}>ملفات اللغات المتعددة (أي لغة)</Title>
          </Group>

          <Select
            label="اللغة النشطة حالياً"
            value={activeProfile.id}
            onChange={(v) => {
              if (!v) return;
              db.settings.update('singleton', { activeProfileId: v });
              onProfileSwitched(v);
            }}
            data={profiles.map((p) => ({
              value: p.id,
              label: `${p.targetLanguage} (${p.cefrOverall} → ${p.targetCefr}) • ${p.xp} XP`,
            }))}
          />

          <Divider label="أو أضف لغة جديدة بالكامل" labelPosition="center" />

          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
            <TextInput
              label="اسم اللغة الجديدة"
              placeholder="مثلاً: German, Japanese, Spanish..."
              value={newLangName}
              onChange={(e) => setNewLangName(e.currentTarget.value)}
            />
            <Select
              label="رمز النطق (للصوت المحلي)"
              value={newLangCode}
              onChange={(v) => v && setNewLangCode(v)}
              data={[
                { value: 'en-US', label: 'English (en-US)' },
                { value: 'de-DE', label: 'German (de-DE)' },
                { value: 'es-ES', label: 'Spanish (es-ES)' },
                { value: 'fr-FR', label: 'French (fr-FR)' },
                { value: 'ja-JP', label: 'Japanese (ja-JP)' },
                { value: 'tr-TR', label: 'Turkish (tr-TR)' },
                { value: 'ko-KR', label: 'Korean (ko-KR)' },
              ]}
            />
          </SimpleGrid>

          <Group justify="flex-end">
            <Button
              className="duo-btn duo-success"
              leftSection={<Plus size={16} />}
              onClick={handleCreateProfile}
            >
              إضافة اللغة وبدء اختبار مستواها
            </Button>
          </Group>
        </Stack>
      </Card>

      {/* Visual & UX Preferences */}
      <Card p="lg">
        <Stack gap="md">
          <Title order={4}>تفضيلات الخط والواجهة</Title>

          <div>
            <Text size="sm" fw={700} mb={6}>
              نوع الخط (يتغيّر فوراً للمعاينة)
            </Text>
            <SegmentedControl
              fullWidth
              color="skyForge"
              value={settings.fontChoice || 'ibm'}
              onChange={(v) => {
                const choice = v as AppFontChoice;
                document.documentElement.style.setProperty('--ff-font', FONT_STACKS[choice]);
                db.settings.update('singleton', { fontChoice: choice });
              }}
              data={[
                { value: 'ibm', label: 'IBM Plex (افتراضي)' },
                { value: 'rubik', label: 'Rubik (مرح)' },
                { value: 'tajawal', label: 'Tajawal (ناعم)' },
                { value: 'readex', label: 'Readex Pro' },
                { value: 'system', label: 'خط النظام' },
              ]}
            />
          </div>

          <Switch
            label="الوضع الداكن (Dark Mode — Sky Forge Night)"
            checked={settings.colorScheme === 'dark'}
            onChange={(e) => {
              const next = e.currentTarget.checked ? 'dark' : 'light';
              setColorScheme(next);
              db.settings.update('singleton', { colorScheme: next });
            }}
          />

          <Switch
            label="تفعيل المؤثرات الصوتية الخفيفة عند النجاح"
            checked={settings.soundEffects}
            onChange={(e) =>
              db.settings.update('singleton', { soundEffects: e.currentTarget.checked })
            }
          />

          <Switch
            label="وضع التركيز (إخفاء رسوم الشخصية مع إبقاء نصائح المدرب)"
            checked={settings.subtleMascot}
            onChange={(e) =>
              db.settings.update('singleton', { subtleMascot: e.currentTarget.checked })
            }
          />
        </Stack>
      </Card>
    </Stack>
  );
}
