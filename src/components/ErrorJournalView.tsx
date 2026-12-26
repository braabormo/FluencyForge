import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Group,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { CheckCircle2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { AppSettings, ErrorCategory, ErrorEntry, LanguageProfile } from '../types';
import { addOrBumpError, db, logPracticeActivity } from '../db/database';
import { playChime, triggerCelebration } from '../lib/celebrate';
import { Mascot } from './Mascot';

const CATEGORY_LABELS: Record<ErrorCategory, string> = {
  grammar: 'قواعد (Grammar)',
  prepositions: 'حروف الجر (Prepositions)',
  collocations: 'التراكيب (Collocations)',
  pronunciation: 'النطق (Pronunciation)',
  word_choice: 'اختيار الكلمات (Word Choice)',
};

interface ErrorJournalViewProps {
  profile: LanguageProfile;
  settings: AppSettings;
  errors: ErrorEntry[];
}

export function ErrorJournalView({ profile, settings, errors }: ErrorJournalViewProps) {
  const [statusFilter, setStatusFilter] = useState<'active' | 'mastered'>('active');
  const [catFilter, setCatFilter] = useState<string>('all');

  // Manual quick add
  const [newCat, setNewCat] = useState<ErrorCategory>('prepositions');
  const [newPattern, setNewPattern] = useState('');
  const [newWrong, setNewWrong] = useState('');
  const [newRight, setNewRight] = useState('');

  const filtered = errors
    .filter((e) => e.status === statusFilter)
    .filter((e) => (catFilter === 'all' ? true : e.category === catFilter))
    .sort((a, b) => b.occurrences - a.occurrences || b.lastSeenAt - a.lastSeenAt);

  async function handleAddManual() {
    if (!newPattern.trim() || !newRight.trim()) return;
    await addOrBumpError({
      profileId: profile.id,
      category: newCat,
      pattern: newPattern,
      userExample: newWrong,
      naturalCorrection: newRight,
    });
    setNewPattern('');
    setNewWrong('');
    setNewRight('');
    notifications.show({
      color: 'skyForge',
      title: 'تمت إضافة الخطأ للسجل',
      message: 'سيتابعه المدرب الذكي معك حتى تغلقه تماماً.',
    });
  }

  async function handleToggleMastered(entry: ErrorEntry) {
    const nextStatus = entry.status === 'active' ? 'mastered' : 'active';
    await db.errorJournal.update(entry.id, { status: nextStatus, lastSeenAt: Date.now() });
    if (nextStatus === 'mastered') {
      await logPracticeActivity({
        profileId: profile.id,
        strand: 'language_focused',
        skill: 'writing',
        minutes: 2,
        xpEarned: 15,
        activityType: 'error_mastered',
      });
      triggerCelebration('small');
      playChime('success', settings.soundEffects);
    }
  }

  async function handleDelete(id: string) {
    await db.errorJournal.delete(id);
  }

  return (
    <Stack gap="lg">
      <Card p="lg">
        <Mascot
          pose={filtered.length === 0 && statusFilter === 'active' ? 'champion' : 'thinking'}
          size={94}
          subtle={settings.subtleMascot}
          bubble="أخطاء المستوى المتوسط تتكرر لأنها تتحجّر في العقل الباطن (Fossilization). كل خطأ تُغلقه هنا يرفع دقتك خطوة حقيقية نحو C1!"
        />
      </Card>

      {/* Quick Add Form */}
      <Card p="lg">
        <Title order={5} mb="sm">
          + تسجيل خطأ متكرر يدوياً
        </Title>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <Select
            label="التصنيف"
            value={newCat}
            onChange={(v) => v && setNewCat(v as ErrorCategory)}
            data={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))}
          />
          <TextInput
            label="النمط أو القاعدة"
            placeholder="مثلاً: depend of → depend on"
            value={newPattern}
            onChange={(e) => setNewPattern(e.currentTarget.value)}
          />
          <TextInput
            label="مثال الخطأ (اختياري)"
            dir="auto"
            placeholder="It depends of the budget"
            value={newWrong}
            onChange={(e) => setNewWrong(e.currentTarget.value)}
          />
          <TextInput
            label="الصياغة الطبيعية الصحيحة"
            dir="auto"
            placeholder="It depends on the budget"
            value={newRight}
            onChange={(e) => setNewRight(e.currentTarget.value)}
          />
        </SimpleGrid>
        <Group justify="flex-end" mt="md">
          <Button
            className="duo-btn duo-primary"
            leftSection={<Plus size={16} />}
            onClick={handleAddManual}
          >
            إضافة للسجل
          </Button>
        </Group>
      </Card>

      {/* Filter & List */}
      <Card p="lg">
        <Group justify="space-between" mb="md" wrap="wrap" gap="sm">
          <SegmentedControl
            color="skyForge"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as 'active' | 'mastered')}
            data={[
              {
                value: 'active',
                label: `نشطة (${errors.filter((e) => e.status === 'active').length})`,
              },
              {
                value: 'mastered',
                label: `متقنة ✓ (${errors.filter((e) => e.status === 'mastered').length})`,
              },
            ]}
          />
          <Select
            w={220}
            value={catFilter}
            onChange={(v) => v && setCatFilter(v)}
            data={[
              { value: 'all', label: 'كل التصنيفات' },
              ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label })),
            ]}
          />
        </Group>

        {filtered.length === 0 ? (
          <Paper p="xl" radius="xl" withBorder ta="center">
            <Text c="dimmed" fw={700}>
              {statusFilter === 'active'
                ? 'لا توجد أخطاء نشطة في هذا التصنيف حالياً — ممتاز!'
                : 'لم تُغلق أخطاء بعد. اضغط "تم الإتقان" على أي خطأ عندما تتجاوزه.'}
            </Text>
          </Paper>
        ) : (
          <Stack gap="sm">
            {filtered.map((entry) => (
              <Paper key={entry.id} p="md" radius="xl" withBorder>
                <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
                  <Stack gap={4} style={{ flex: 1 }}>
                    <Group gap="xs">
                      <Badge color="skyForge" variant="light">
                        {CATEGORY_LABELS[entry.category]}
                      </Badge>
                      <Badge color={entry.occurrences >= 3 ? 'red' : 'orange'} variant="filled">
                        تكرر {entry.occurrences}×
                      </Badge>
                    </Group>
                    <Text fw={800} size="sm">
                      {entry.pattern}
                    </Text>
                    {entry.userExample && (
                      <Text size="xs" c="red" dir="auto" td="line-through">
                        ✗ {entry.userExample}
                      </Text>
                    )}
                    <Text size="sm" fw={700} c="forgeGreen" dir="auto">
                      ✓ {entry.naturalCorrection}
                    </Text>
                  </Stack>

                  <Group gap="xs">
                    <Button
                      size="xs"
                      className={entry.status === 'active' ? 'duo-btn duo-success' : undefined}
                      variant={entry.status === 'active' ? 'filled' : 'light'}
                      leftSection={
                        entry.status === 'active' ? (
                          <CheckCircle2 size={14} />
                        ) : (
                          <RotateCcw size={14} />
                        )
                      }
                      onClick={() => handleToggleMastered(entry)}
                    >
                      {entry.status === 'active' ? 'تم الإتقان (+15 XP)' : 'إعادة للتدريب'}
                    </Button>
                    <Button
                      size="xs"
                      variant="subtle"
                      color="red"
                      onClick={() => handleDelete(entry.id)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </Group>
                </Group>
              </Paper>
            ))}
          </Stack>
        )}
      </Card>
    </Stack>
  );
}
