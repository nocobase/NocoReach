// Dialog for grouping tracked packages into product/version lines (e.g. V2 vs V3 vs Studio),
// each with a primary representative package to prevent double-counting co-installed dependencies.
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { $legacyText, $t, useMessageState } from '#i18n';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { Button } from '#components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import { Input } from '#components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { kindLabel, type Item, type PackageGroup, type PackageGroupConfig } from './model';

export function GroupsDialog({
  projectId,
  items,
  groups,
  onSaved,
  onClose,
}: {
  projectId: number;
  items: Item[];
  groups: PackageGroup[];
  onSaved: () => void;
  onClose: () => void;
}) {
  // Only npm / PyPI / Docker Hub packages belong in package groups (GitHub release assets are separate).
  const packItems = items.filter((it) => it.registry !== 'github');
  const [drafts, setDrafts] = useState<PackageGroupConfig[]>(() =>
    groups.length
      ? groups.map((g) => ({
          id: g.id,
          name: g.name,
          primaryId: g.primaryId,
          packageIds: g.members.map((m) => m.id),
          mode: g.mode,
        }))
      : [
          {
            id: 'group-1',
            name: '',
            primaryId: packItems[0]?.id ?? '',
            packageIds: packItems[0] ? [packItems[0].id] : [],
            mode: 'primary',
          },
        ],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useMessageState('');

  const addGroup = () =>
    setDrafts((cur) => [
      ...cur,
      {
        id: `group-${Date.now()}`,
        name: '',
        primaryId: '',
        packageIds: [],
        mode: 'primary',
      },
    ]);

  const removeGroup = (idx: number) =>
    setDrafts((cur) => cur.filter((_, i) => i !== idx));

  const updateGroup = (idx: number, patch: Partial<PackageGroupConfig>) =>
    setDrafts((cur) => cur.map((g, i) => (i === idx ? { ...g, ...patch } : g)));

  const togglePkg = (idx: number, pkgId: string) => {
    setDrafts((cur) =>
      cur.map((g, i) => {
        if (i !== idx) return g;
        const nextIds = g.packageIds.includes(pkgId)
          ? g.packageIds.filter((x) => x !== pkgId)
          : [...g.packageIds, pkgId];
        const nextPrimary = nextIds.includes(g.primaryId)
          ? g.primaryId
          : (nextIds[0] ?? '');
        return { ...g, packageIds: nextIds, primaryId: nextPrimary };
      }),
    );
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = drafts
        .map((g) => ({
          ...g,
          name: g.name.trim(),
        }))
        .filter((g) => g.name && g.packageIds.length > 0);
      await api.action('nrPackages', 'saveGroups', {
        method: 'POST',
        body: { projectId, groups: payload },
        unwrap: 'data',
      });
      onSaved();
      onClose();
    } catch (e) {
      setError(() =>
        e instanceof Error ? $legacyText(e.message) : $t('common.tryAgainLater'),
      );
    } finally {
      setSaving(false);
    }
  };

  const itemTitle = (id: string) =>
    packItems.find((x) => x.id === id)?.title ?? id;

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>{$t('dataDownloads.manageGroupsTitle')}</DialogTitle>
          <DialogDescription>
            {$t('dataDownloads.manageGroupsDesc')}
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-3 py-1'>
          {drafts.map((g, idx) => (
            <div
              key={g.id}
              className='flex flex-col gap-2.5 rounded-lg border border-border bg-muted/20 p-3'
            >
              <div className='flex items-center gap-2'>
                <Input
                  value={g.name}
                  maxLength={60}
                  placeholder={$t('dataDownloads.groupNamePlaceholder')}
                  aria-label={$t('dataDownloads.groupName')}
                  onChange={(e) => updateGroup(idx, { name: e.target.value })}
                  className='h-8 flex-1'
                />
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='h-8 px-2 text-muted-foreground hover:text-destructive'
                  aria-label={$t('common.delete')}
                  onClick={() => removeGroup(idx)}
                >
                  <Trash2 className='size-4' />
                </Button>
              </div>
              <div className='flex flex-col gap-1.5'>
                <span className='text-xs text-muted-foreground'>
                  {$t('dataDownloads.groupPackagesLabel')}
                </span>
                <div className='flex flex-wrap gap-1.5'>
                  {packItems.map((p) => {
                    const checked = g.packageIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type='button'
                        aria-pressed={checked}
                        onClick={() => togglePkg(idx, p.id)}
                        className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                          checked
                            ? 'border-primary bg-primary/10 font-medium text-foreground'
                            : 'border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {p.title}
                        <span className='ml-1 text-[10px] opacity-70'>
                          ({kindLabel(p)})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {g.packageIds.length > 0 ? (
                <div className='grid gap-2 sm:grid-cols-2'>
                  <label className='flex flex-col gap-1 text-xs text-muted-foreground'>
                    <span>{$t('dataDownloads.groupPrimaryLabel')}</span>
                    <Select
                      value={g.primaryId || g.packageIds[0]}
                      onValueChange={(v) =>
                        updateGroup(idx, { primaryId: String(v) })
                      }
                    >
                      <SelectTrigger size='sm' className='w-full'>
                        <SelectValue>{(v: string) => itemTitle(v)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {g.packageIds.map((id) => (
                          <SelectItem key={id} value={id}>
                            {itemTitle(id)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                  <label className='flex flex-col gap-1 text-xs text-muted-foreground'>
                    <span>{$t('dataDownloads.groupModeLabel')}</span>
                    <Select
                      value={g.mode}
                      onValueChange={(v) =>
                        updateGroup(idx, {
                          mode: v === 'sum' ? 'sum' : 'primary',
                        })
                      }
                    >
                      <SelectTrigger size='sm' className='w-full'>
                        <SelectValue>
                          {(v: string) =>
                            v === 'sum'
                              ? $t('dataDownloads.groupModeSum')
                              : $t('dataDownloads.groupModePrimary')
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value='primary'>
                          {$t('dataDownloads.groupModePrimary')}
                        </SelectItem>
                        <SelectItem value='sum'>
                          {$t('dataDownloads.groupModeSum')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                </div>
              ) : null}
            </div>
          ))}
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={addGroup}
            className='w-fit gap-1.5'
          >
            <Plus className='size-3.5' />
            {$t('dataDownloads.addGroup')}
          </Button>
          {error ? (
            <p role='alert' className='text-xs text-nr-ink-red'>
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            type='button'
            variant='outline'
            disabled={saving}
            onClick={onClose}
          >
            {$t('common.cancel')}
          </Button>
          <Button type='button' disabled={saving} onClick={() => void save()}>
            {$t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
