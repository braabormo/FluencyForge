import { useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  FileButton,
  Group,
  NumberInput,
  Paper,
  Stack,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { Dropzone } from '@mantine/dropzone';
import { notifications } from '@mantine/notifications';
import {
  CheckCircle2,
  FileAudio,
  FileText,
  Film,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { AppSettings, ContentSourceType, ContentUnit, LanguageProfile } from '../types';
import {
  createManualUnit,
  formatMs,
  parseArticleToUnits,
  parseSrtToUnits,
} from '../lib/contentAdapters';
import {
  mineSentencesAI,
  mineSentencesLocalFallback,
  transcribeAudioClipAI,
  type MinedCandidate,
} from '../lib/gemini';
import { createInitialFsrsState } from '../lib/fsrs';
import { db, logPracticeActivity, uid } from '../db/database';
import { sliceLocalMediaToWav } from '../lib/audio';
import { playChime, triggerCelebration } from '../lib/celebrate';
import { Mascot } from './Mascot';

interface MinerViewProps {
  profile: LanguageProfile;
  settings: AppSettings;
  onGoPractice: () => void;
}

export function MinerView({ profile, settings, onGoPractice }: MinerViewProps) {
  const [sourceTab, setSourceTab] = useState<string>('srt');
  const [deckTitle, setDeckTitle] = useState('');
  const [units, setUnits] = useState<ContentUnit[]>([]);
  const [localMediaFile, setLocalMediaFile] = useState<File | null>(null);
  const [articleText, setArticleText] = useState('');
  const [manualSentence, setManualSentence] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [desiredCount, setDesiredCount] = useState<number>(8);

  const [mining, setMining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [candidates, setCandidates] = useState<MinedCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  async function handleSrtFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseSrtToUnits(text);
    setUnits(parsed);
    setDeckTitle(file.name.replace(/\.srt$/i, ''));
    setCandidates([]);
    notifications.show({
      color: 'skyForge',
      title: 'تمت قراءة ملف الترجمة',
      message: `تم العثور على ${parsed.length} جملة مرشّحة بعد استبعاد الجمل القصيرة جداً.`,
    });
  }

  async function handleLoadSampleSrt() {
    try {
      const res = await fetch('./samples/sample_movie_dialogue.srt');
      const text = await res.text();
      const parsed = parseSrtToUnits(text);
      setUnits(parsed);
      setDeckTitle('مشهد فيلم تجريبي (B2 → C1)');
      setCandidates([]);
      notifications.show({
        color: 'skyForge',
        title: 'تم تحميل ملف الترجمة التجريبي!',
        message: `${parsed.length} جملة حقيقية جاهزة للاستخراج الذكي.`,
      });
    } catch {
      notifications.show({
        color: 'red',
        title: 'تعذّر تحميل الملف التجريبي',
        message: 'حاول رفع ملف .srt من جهازك.',
      });
    }
  }

  function handleParseArticle() {
    const parsed = parseArticleToUnits(articleText);
    if (parsed.length === 0) {
      notifications.show({
        color: 'orange',
        title: 'النص قصير جداً',
        message: 'ألصق فقرة أطول تحتوي على جمل كاملة.',
      });
      return;
    }
    setUnits(parsed);
    if (!deckTitle.trim()) setDeckTitle('مقال / نص مستورد');
    setCandidates([]);
    notifications.show({
      color: 'skyForge',
      title: 'تم تحليل النص',
      message: `تم استخراج ${parsed.length} جملة مرشحة.`,
    });
  }

  async function handleAudioUpload(files: File[]) {
    const file = files[0];
    if (!file) return;
    if (!settings.geminiApiKey) {
      notifications.show({
        color: 'orange',
        title: 'مفتاح Gemini مطلوب لتفريغ الصوت',
        message: 'أضف مفتاح Gemini API في الإعدادات لتفريغ المقاطع الصوتية تلقائياً.',
      });
      return;
    }
    setMining(true);
    try {
      const transcript = await transcribeAudioClipAI(
        settings.geminiApiKey,
        file,
        profile.targetLanguage
      );
      const parsed = parseArticleToUnits(transcript);
      setUnits(parsed);
      setDeckTitle(file.name.replace(/\.[^.]+$/, ''));
      setCandidates([]);
      notifications.show({
        color: 'forgeGreen',
        title: 'تم تفريغ الصوت بنجاح!',
        message: `تم استخراج ${parsed.length} جملة من المقطع الصوتي.`,
      });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'فشل تفريغ المقطع الصوتي',
        message: e instanceof Error ? e.message : 'خطأ غير متوقع',
      });
    } finally {
      setMining(false);
    }
  }

  function handleAddManualUnit() {
    if (!manualSentence.trim()) return;
    const u = createManualUnit(manualSentence, manualNote);
    setUnits((prev) => [u, ...prev]);
    if (!deckTitle.trim()) setDeckTitle('جمل يومية مضافة يدوياً');
    setManualSentence('');
    setManualNote('');
  }

  async function handleSmartMine() {
    if (units.length === 0) {
      notifications.show({
        color: 'orange',
        title: 'لا توجد جمل بعد',
        message: 'ارفع ملف .srt أو ألصق مقالاً أو جرّب الملف التجريبي أولاً.',
      });
      return;
    }
    setMining(true);
    try {
      let mined: MinedCandidate[];
      if (settings.geminiApiKey) {
        mined = await mineSentencesAI(settings.geminiApiKey, units, profile, desiredCount);
      } else {
        mined = mineSentencesLocalFallback(units, desiredCount);
        notifications.show({
          color: 'blue',
          title: 'تم الاستخراج بالوضع المحلي',
          message: 'أضف مفتاح Gemini في الإعدادات لتصفية i+1 ذكية حسب مستواك وشرح التراكيب تلقائياً.',
        });
      }
      setCandidates(mined);
      setSelectedIds(new Set(mined.map((m) => m.unitId)));
    } catch (e) {
      const fallback = mineSentencesLocalFallback(units, desiredCount);
      setCandidates(fallback);
      setSelectedIds(new Set(fallback.map((m) => m.unitId)));
      notifications.show({
        color: 'orange',
        title: 'تم استخدام الاستخراج المحلي البديل',
        message: e instanceof Error ? e.message : 'تعذّر الاتصال بـ Gemini',
      });
    } finally {
      setMining(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSaveDeck() {
    const chosen = candidates.filter((c) => selectedIds.has(c.unitId));
    if (chosen.length === 0) return;

    setSaving(true);
    try {
      const now = Date.now();
      const deckId = uid('deck');
      const sourceType = (sourceTab as ContentSourceType) || 'srt';

      await db.decks.put({
        id: deckId,
        profileId: profile.id,
        title: deckTitle.trim() || `مجموعة ${new Date().toLocaleDateString('ar')}`,
        sourceType,
        cardCount: chosen.length,
        createdAt: now,
        updatedAt: now,
      });

      for (const item of chosen) {
        const initFsrs = createInitialFsrsState();
        let audioCacheKey: string | undefined;

        if (localMediaFile && item.startMs != null && item.endMs != null) {
          const clipBlob = await sliceLocalMediaToWav(localMediaFile, item.startMs, item.endMs);
          if (clipBlob) {
            audioCacheKey = uid('clip');
            await db.audioCache.put({
              key: audioCacheKey,
              blob: clipBlob,
              mimeType: 'audio/wav',
              source: 'clip',
              createdAt: now,
            });
          }
        }

        await db.cards.put({
          id: uid('card'),
          profileId: profile.id,
          deckId,
          sentence: item.sentence,
          targetChunk: item.targetChunk,
          contextMeaning: item.contextMeaning,
          nativeGloss: item.nativeGloss,
          cefr: item.cefr,
          whyUseful: item.whyUseful,
          audioCacheKey,
          startMs: item.startMs,
          endMs: item.endMs,
          fsrs: initFsrs.fsrs,
          dueAt: initFsrs.dueAt,
          createdAt: now,
          updatedAt: now,
        });
      }

      const res = await logPracticeActivity({
        profileId: profile.id,
        strand: 'input',
        skill: 'reading',
        minutes: Math.max(5, chosen.length * 2),
        xpEarned: chosen.length * 10,
        activityType: 'sentence_mining',
      });

      triggerCelebration(res.comboUnlocked ? 'big' : 'small');
      playChime(res.comboUnlocked ? 'levelup' : 'success', settings.soundEffects);

      notifications.show({
        color: 'forgeGreen',
        title: `تم حفظ ${chosen.length} بطاقة في نظام FSRS! 🎉`,
        message: res.comboUnlocked
          ? 'مبروك! فتحت مكافأة التوازن الكامل للمسارات الأربعة (+50 XP إضافية)!'
          : `أُضيفت +${chosen.length * 10} XP لمسار المدخلات (Input).`,
      });

      setCandidates([]);
      setUnits([]);
      setLocalMediaFile(null);
      onGoPractice();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack gap="lg">
      <Card p="lg">
        <Mascot
          pose={mining ? 'thinking' : 'movie'}
          size={96}
          subtle={settings.subtleMascot}
          bubble={
            mining
              ? 'جارٍ فحص الجمل واختيار التراكيب الجديدة فعلاً بالنسبة لمستواك (i+1) مع استبعاد ما أتقنته سابقاً...'
              : 'أهلاً في صائد الجمل! ارفع ملف ترجمة فيلم (.srt) أو ألصق مقالاً، وسأنتقي لك أثرى الجمل والتراكيب بمستوى B2–C1.'
          }
        />
      </Card>

      <Card p="lg">
        <Tabs value={sourceTab} onChange={(v) => v && setSourceTab(v)} color="skyForge">
          <Tabs.List mb="md">
            <Tabs.Tab value="srt" leftSection={<Film size={16} />}>
              ترجمة فيلم (.srt)
            </Tabs.Tab>
            <Tabs.Tab value="text" leftSection={<FileText size={16} />}>
              مقال / نص
            </Tabs.Tab>
            <Tabs.Tab value="audio" leftSection={<FileAudio size={16} />}>
              مقطع صوتي
            </Tabs.Tab>
            <Tabs.Tab value="manual" leftSection={<Plus size={16} />}>
              إضافة سريعة
            </Tabs.Tab>
          </Tabs.List>

          <Tabs.Panel value="srt">
            <Stack gap="md">
              <Dropzone
                onDrop={handleSrtFiles}
                accept={{ 'text/plain': ['.srt'], 'application/x-subrip': ['.srt'] }}
                maxFiles={1}
                radius="xl"
                p="xl"
              >
                <Stack align="center" gap="xs" ta="center">
                  <Upload size={32} color="#0EA5E9" />
                  <Text fw={800}>اسحب ملف الترجمة (.srt) هنا أو اضغط للاختيار</Text>
                  <Text size="xs" c="dimmed">
                    يُقرأ محلياً في متصفحك بسرعة فائقة دون رفع ملفاتك لأي سيرفر
                  </Text>
                </Stack>
              </Dropzone>

              <Group justify="space-between" wrap="wrap" gap="sm">
                <Group gap="sm">
                  <FileButton onChange={setLocalMediaFile} accept="audio/*,video/mp4">
                    {(props) => (
                      <Button {...props} variant="light" color="skyForge" size="sm">
                        {localMediaFile
                          ? `ملف الصوت المربوط: ${localMediaFile.name}`
                          : '+ ربط ملف صوت/فيديو محلي لقص الجمل (اختياري)'}
                      </Button>
                    )}
                  </FileButton>
                </Group>
                <Button variant="subtle" color="indigo" size="sm" onClick={handleLoadSampleSrt}>
                  🎬 جرّب ملف فيلم تجريبي جاهز
                </Button>
              </Group>
            </Stack>
          </Tabs.Panel>

          <Tabs.Panel value="text">
            <Stack gap="sm">
              <Textarea
                minRows={6}
                autosize
                dir="auto"
                label="ألصق أي مقال، فقرة كتاب، أو نص بودكاست بأي لغة"
                placeholder="Paste any English, German, Japanese, or Spanish article here..."
                value={articleText}
                onChange={(e) => setArticleText(e.currentTarget.value)}
              />
              <Group justify="flex-end">
                <Button className="duo-btn duo-primary" onClick={handleParseArticle}>
                  تحليل النص وتجهيز الجمل
                </Button>
              </Group>
            </Stack>
          </Tabs.Panel>

          <Tabs.Panel value="audio">
            <Stack gap="sm">
              <Alert color="skyForge" radius="lg">
                ارفع مقطعاً صوتياً قصيراً (بودكاست أو حوار أقل من 15MB) وسيفرّغه Gemini تلقائياً ويستخرج منه الجمل!
              </Alert>
              <Dropzone
                onDrop={handleAudioUpload}
                accept={['audio/*']}
                maxFiles={1}
                radius="xl"
                p="xl"
                loading={mining}
              >
                <Stack align="center" gap="xs" ta="center">
                  <FileAudio size={32} color="#0EA5E9" />
                  <Text fw={800}>ارفع ملف صوتي (MP3 / WAV / M4A)</Text>
                </Stack>
              </Dropzone>
            </Stack>
          </Tabs.Panel>

          <Tabs.Panel value="manual">
            <Stack gap="sm">
              <TextInput
                label="الجملة التي سمعتها أو قرأتها اليوم"
                dir="auto"
                placeholder="e.g. We need to strike a balance between speed and quality."
                value={manualSentence}
                onChange={(e) => setManualSentence(e.currentTarget.value)}
              />
              <TextInput
                label="سياق أو ملاحظة (اختياري)"
                value={manualNote}
                onChange={(e) => setManualNote(e.currentTarget.value)}
              />
              <Group justify="flex-end">
                <Button
                  className="duo-btn duo-primary"
                  leftSection={<Plus size={16} />}
                  onClick={handleAddManualUnit}
                >
                  أضف للقائمة
                </Button>
              </Group>
            </Stack>
          </Tabs.Panel>
        </Tabs>

        {units.length > 0 && (
          <Paper p="md" radius="xl" withBorder mt="lg">
            <Group justify="space-between" align="flex-end" wrap="wrap" gap="md">
              <TextInput
                label="اسم المجموعة (Deck)"
                value={deckTitle}
                onChange={(e) => setDeckTitle(e.currentTarget.value)}
                style={{ flex: 1, minWidth: 200 }}
              />
              <NumberInput
                label="عدد جمل i+1 المطلوبة"
                min={1}
                max={20}
                value={desiredCount}
                onChange={(v) => setDesiredCount(Number(v) || 8)}
                w={150}
              />
              <Button
                size="md"
                className="duo-btn duo-primary"
                loading={mining}
                leftSection={<Sparkles size={18} />}
                onClick={handleSmartMine}
              >
                استخراج ذكي ({units.length} جملة جاهزة)
              </Button>
            </Group>
          </Paper>
        )}
      </Card>

      {candidates.length > 0 && (
        <Card p="lg">
          <Stack gap="md">
            <Group justify="space-between" wrap="wrap">
              <div>
                <Title order={4}>الجمل المختارة لمستواك ({selectedIds.size} محددة)</Title>
                <Text size="xs" c="dimmed">
                  توصية علمية: احفظ 5–8 جمل يومياً فقط لتضمن مراجعة ممتعة بدون تراكم.
                </Text>
              </div>
              <Button
                size="md"
                className="duo-btn duo-success"
                loading={saving}
                disabled={selectedIds.size === 0}
                leftSection={<CheckCircle2 size={18} />}
                onClick={handleSaveDeck}
              >
                حفظ في FSRS والانتقال للتدريب ({selectedIds.size})
              </Button>
            </Group>

            <Stack gap="sm">
              {candidates.map((c) => {
                const checked = selectedIds.has(c.unitId);
                return (
                  <Paper
                    key={c.unitId}
                    p="md"
                    radius="xl"
                    withBorder
                    style={{
                      borderWidth: 2,
                      borderColor: checked ? '#0EA5E9' : undefined,
                      cursor: 'pointer',
                    }}
                    onClick={() => toggleSelect(c.unitId)}
                  >
                    <Group align="flex-start" wrap="nowrap" gap="md">
                      <Checkbox
                        checked={checked}
                        onChange={() => {}}
                        color="skyForge"
                        mt={4}
                      />
                      <Stack gap={6} style={{ flex: 1 }}>
                        <Group justify="space-between" wrap="wrap" gap="xs">
                          <Group gap="xs">
                            <Badge color="indigo" variant="light">
                              {c.cefr}
                            </Badge>
                            <Badge color="skyForge" variant="filled">
                              {c.targetChunk}
                            </Badge>
                            {c.startMs != null && (
                              <Badge color="gray" variant="outline">
                                {formatMs(c.startMs)}
                              </Badge>
                            )}
                          </Group>
                        </Group>
                        <Text fw={800} size="md" dir="auto" className="ff-sentence-box">
                          “{c.sentence}”
                        </Text>
                        <Text size="sm" fw={700} c="skyForge">
                          {c.nativeGloss}
                        </Text>
                        <Text size="xs" c="dimmed" dir="auto">
                          {c.contextMeaning}
                        </Text>
                        <Text size="xs" c="dimmed">
                          💡 {c.whyUseful}
                        </Text>
                      </Stack>
                    </Group>
                  </Paper>
                );
              })}
            </Stack>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
