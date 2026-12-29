// Configuration dialogs for Site & product > Events:
// 1. EventConfigDialog: customize human-readable names, notes, tiers, and funnel steps per project.
// 2. EventReadinessDialog: inspect GA4 custom dimensions, missing recommended parameters, and key-event health.
import { useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Plus,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { $t } from '#i18n';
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
import { Tag } from '#components/reach/tag';
import { Segmented } from '#components/reach/segmented';
import {
  eventDisplay,
  tierLabel,
  type ConfigurableEventTier,
  type EventFunnelStepConfig,
  type EventReadiness,
  type EventRow,
  type ProjectEventConfig,
} from './model';

const TIER_OPTIONS: Array<{
  value: 'auto' | ConfigurableEventTier;
  label: () => string;
}> = [
  { value: 'auto', label: () => $t('dataEvents.configTierAuto') },
  { value: 'attention', label: () => $t('dataEvents.tierAttention') },
  { value: 'evaluation', label: () => $t('dataEvents.tierEvaluation') },
  { value: 'adoption', label: () => $t('dataEvents.tierAdoption') },
  { value: 'conversion', label: () => $t('dataEvents.tierConversion') },
  { value: 'friction', label: () => $t('dataEvents.tierFriction') },
  { value: 'ignore', label: () => $t('dataEvents.configTierIgnore') },
];

export function EventConfigDialog({
  open,
  onOpenChange,
  events,
  config,
  saving,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  events: EventRow[];
  config: ProjectEventConfig;
  saving: boolean;
  onSave: (next: ProjectEventConfig) => Promise<void> | void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <EventConfigDialogBody
          onOpenChange={onOpenChange}
          events={events}
          config={config}
          saving={saving}
          onSave={onSave}
        />
      ) : null}
    </Dialog>
  );
}

function EventConfigDialogBody({
  onOpenChange,
  events,
  config,
  saving,
  onSave,
}: {
  onOpenChange: (open: boolean) => void;
  events: EventRow[];
  config: ProjectEventConfig;
  saving: boolean;
  onSave: (next: ProjectEventConfig) => Promise<void> | void;
}) {
  const [tab, setTab] = useState<'events' | 'funnel'>('events');
  const [search, setSearch] = useState('');
  const [tiers, setTiers] = useState<Record<string, ConfigurableEventTier>>(
    () => ({ ...(config.tiers || {}) }),
  );
  const [labels, setLabels] = useState<Record<string, string>>(() => ({
    ...(config.labels || {}),
  }));
  const [descriptions, setDescriptions] = useState<Record<string, string>>(
    () => ({ ...(config.descriptions || {}) }),
  );
  const [funnel, setFunnel] = useState<EventFunnelStepConfig[]>(() =>
    (config.funnel || []).map((s) => ({
      ...s,
      events: s.events ? [...s.events] : undefined,
    })),
  );
  const [nextStepSeq, setNextStepSeq] = useState(1);

  const query = search.trim().toLowerCase();
  const sortedEvents = [...events].sort((a, b) => {
    if (a.isAutomatic !== b.isAutomatic) return a.isAutomatic ? 1 : -1;
    return b.events - a.events;
  });
  const visibleEvents = sortedEvents.filter((e) => {
    if (!query) return true;
    const disp = eventDisplay(e.eventName, { labels, descriptions });
    return (
      e.eventName.toLowerCase().includes(query) ||
      disp.label.toLowerCase().includes(query)
    );
  });

  const nonAutoNames = events
    .filter((e) => !e.isAutomatic)
    .map((e) => e.eventName);

  const handleSave = async () => {
    const cleanLabels: Record<string, string> = {};
    for (const [k, v] of Object.entries(labels)) {
      if (v.trim()) cleanLabels[k] = v.trim();
    }
    const cleanDescs: Record<string, string> = {};
    for (const [k, v] of Object.entries(descriptions)) {
      if (v.trim()) cleanDescs[k] = v.trim();
    }
    await onSave({
      tiers,
      labels: cleanLabels,
      descriptions: cleanDescs,
      funnel: funnel.filter(
        (s) =>
          s.label.trim() &&
          (s.kind !== 'events' || (s.events && s.events.length > 0)),
      ),
      pinnedEvents: config.pinnedEvents || [],
    });
    onOpenChange(false);
  };

  const addFunnelStep = () => {
    const fallbackEvent = nonAutoNames[0] || events[0]?.eventName || '';
    const id = `step-new-${nextStepSeq}`;
    setNextStepSeq((n) => n + 1);
    setFunnel((prev) => [
      ...prev,
      {
        id,
        label: '',
        kind: fallbackEvent ? 'events' : 'sessions',
        ...(fallbackEvent ? { events: [fallbackEvent] } : {}),
      },
    ]);
  };

  return (
    <DialogContent className='max-h-[85vh] sm:max-w-3xl flex flex-col overflow-hidden'>
      <DialogHeader>
        <DialogTitle>{$t('dataEvents.configTitle')}</DialogTitle>
        <DialogDescription>
          {$t('dataEvents.configDescription')}
        </DialogDescription>
      </DialogHeader>

      <div className='flex items-center justify-between gap-2'>
        <Segmented
          label={$t('dataEvents.configTitle')}
          value={tab}
          onChange={(v) => setTab(v as 'events' | 'funnel')}
          options={[
            { id: 'events', label: $t('dataEvents.configTabEvents') },
            { id: 'funnel', label: $t('dataEvents.configTabFunnel') },
          ]}
        />
        {tab === 'events' ? (
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={$t('dataEvents.searchEvents')}
            className='h-8 max-w-56 text-xs'
          />
        ) : (
          <div className='flex items-center gap-2'>
            {funnel.length > 0 ? (
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => setFunnel([])}
              >
                <RotateCcw className='mr-1.5 size-3.5' />
                {$t('dataEvents.configUseDefaultFunnel')}
              </Button>
            ) : null}
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={addFunnelStep}
              disabled={funnel.length >= 6}
            >
              <Plus className='mr-1.5 size-3.5' />
              {$t('dataEvents.configAddStep')}
            </Button>
          </div>
        )}
      </div>

      <div className='min-h-0 flex-1 overflow-y-auto pr-1'>
        {tab === 'events' ? (
          <div className='flex flex-col gap-2.5 py-1'>
            {visibleEvents.map((row) => {
              const defaultDisp = eventDisplay(row.eventName, null);
              const selectedTier = tiers[row.eventName] ?? 'auto';
              return (
                <div
                  key={row.eventName}
                  className='grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-12 sm:items-start'
                >
                  <div className='sm:col-span-4 min-w-0'>
                    <p className='truncate font-mono text-xs font-medium text-foreground'>
                      {row.eventName}
                    </p>
                    <p className='mt-0.5 text-xs text-muted-foreground'>
                      {$t('dataEvents.configDefaultTier', {
                        0: tierLabel(row.tier),
                      })}
                    </p>
                  </div>
                  <div className='sm:col-span-5 flex flex-col gap-1.5'>
                    <Input
                      value={labels[row.eventName] ?? ''}
                      onChange={(e) =>
                        setLabels((cur) => ({
                          ...cur,
                          [row.eventName]: e.target.value,
                        }))
                      }
                      placeholder={defaultDisp.label}
                      aria-label={$t('dataEvents.configDisplayName')}
                      className='h-8 text-xs'
                    />
                    <Input
                      value={descriptions[row.eventName] ?? ''}
                      onChange={(e) =>
                        setDescriptions((cur) => ({
                          ...cur,
                          [row.eventName]: e.target.value,
                        }))
                      }
                      placeholder={
                        defaultDisp.description ||
                        $t('dataEvents.configNotePlaceholder')
                      }
                      aria-label={$t('dataEvents.configNote')}
                      className='h-8 text-xs text-muted-foreground'
                    />
                  </div>
                  <div className='sm:col-span-3'>
                    <Select<'auto' | ConfigurableEventTier>
                      value={selectedTier}
                      onValueChange={(val) => {
                        setTiers((cur) => {
                          const next = { ...cur };
                          if (!val || val === 'auto') {
                            delete next[row.eventName];
                          } else {
                            next[row.eventName] = val;
                          }
                          return next;
                        });
                      }}
                    >
                      <SelectTrigger className='h-8 text-xs'>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIER_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label()}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className='flex flex-col gap-3 py-1'>
            {funnel.length === 0 ? (
              <div className='rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground'>
                {$t('dataEvents.configDefaultFunnelNote')}
              </div>
            ) : null}
            {funnel.map((step, idx) => (
              <div
                key={step.id}
                className='flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3'
              >
                <div className='flex flex-wrap items-center gap-2'>
                  <span className='text-xs font-medium text-muted-foreground'>
                    #{idx + 1}
                  </span>
                  <Input
                    value={step.label}
                    onChange={(e) =>
                      setFunnel((prev) =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, label: e.target.value } : s,
                        ),
                      )
                    }
                    placeholder={$t('dataEvents.configStepLabelPlaceholder')}
                    className='h-8 flex-1 min-w-40 text-xs'
                  />
                  <Select
                    value={step.kind}
                    onValueChange={(val) =>
                      setFunnel((prev) =>
                        prev.map((s, i) =>
                          i === idx
                            ? {
                                ...s,
                                kind: val as EventFunnelStepConfig['kind'],
                                events:
                                  val === 'events'
                                    ? s.events?.length
                                      ? s.events
                                      : nonAutoNames.slice(0, 1)
                                    : undefined,
                              }
                            : s,
                        ),
                      )
                    }
                  >
                    <SelectTrigger className='h-8 w-40 text-xs'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='sessions'>
                        {$t('dataEvents.funnelSessions')}
                      </SelectItem>
                      <SelectItem value='engaged'>
                        {$t('dataEvents.funnelEngaged')}
                      </SelectItem>
                      <SelectItem value='events'>
                        {$t('dataEvents.configStepKindEvents')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon'
                    className='size-8 text-muted-foreground hover:text-destructive'
                    onClick={() =>
                      setFunnel((prev) => prev.filter((_, i) => i !== idx))
                    }
                    aria-label={$t('common.delete')}
                  >
                    <Trash2 className='size-3.5' />
                  </Button>
                </div>
                {step.kind === 'events' ? (
                  <div className='flex flex-wrap gap-1.5'>
                    {events.slice(0, 30).map((e) => {
                      const checked = Boolean(
                        step.events?.includes(e.eventName),
                      );
                      const disp = eventDisplay(e.eventName, {
                        labels,
                        descriptions,
                      });
                      return (
                        <button
                          key={e.eventName}
                          type='button'
                          aria-pressed={checked}
                          onClick={() =>
                            setFunnel((prev) =>
                              prev.map((s, i) => {
                                if (i !== idx) return s;
                                const cur = s.events || [];
                                const next = checked
                                  ? cur.filter((x) => x !== e.eventName)
                                  : [...cur, e.eventName];
                                return { ...s, events: next };
                              }),
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                            checked
                              ? 'border-primary bg-primary/10 font-medium text-foreground'
                              : 'border-border text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {disp.label}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      <DialogFooter>
        <Button
          type='button'
          variant='outline'
          onClick={() => onOpenChange(false)}
          disabled={saving}
        >
          {$t('common.cancel')}
        </Button>
        <Button
          type='button'
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {saving ? $t('common.saving') : $t('common.save')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function EventReadinessDialog({
  open,
  onOpenChange,
  readiness,
  propertyId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readiness: EventReadiness;
  propertyId?: string | null;
}) {
  const eventDims = readiness.registeredDimensions.filter(
    (d) => d.scope === 'event',
  );
  const userDims = readiness.registeredDimensions.filter(
    (d) => d.scope === 'user',
  );
  const cleanPropId = String(propertyId || '').replace(/^properties\//, '');
  const debugViewUrl = cleanPropId
    ? `https://analytics.google.com/analytics/web/#/p${encodeURIComponent(cleanPropId)}/admin/debugview/overview`
    : 'https://analytics.google.com/';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='max-h-[85vh] sm:max-w-2xl flex flex-col overflow-hidden'>
        <DialogHeader>
          <DialogTitle>{$t('dataEvents.readinessTitle')}</DialogTitle>
          <DialogDescription>
            {$t('dataEvents.readinessDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className='min-h-0 flex-1 overflow-y-auto flex flex-col gap-4 py-1'>
          {readiness.autoKeyEvents.length > 0 ? (
            <div className='rounded-lg border border-amber-500/40 bg-amber-500/10 p-3'>
              <div className='flex items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-300'>
                <TriangleAlert className='size-4 shrink-0' />
                <span>{$t('dataEvents.readinessAutoKeyTitle')}</span>
              </div>
              <p className='mt-1 text-xs text-muted-foreground'>
                {$t('dataEvents.readinessAutoKeyDesc')}
              </p>
              <div className='mt-2 flex flex-wrap gap-1.5'>
                {readiness.autoKeyEvents.map((name) => (
                  <Tag key={name} tone='amber'>
                    {name}
                  </Tag>
                ))}
              </div>
            </div>
          ) : (
            <div className='flex items-center gap-2 rounded-lg border border-border bg-muted/20 p-3 text-xs text-muted-foreground'>
              <CheckCircle2 className='size-4 shrink-0 text-emerald-600' />
              <span>{$t('dataEvents.readinessKeyEventsClean')}</span>
            </div>
          )}

          <div className='flex flex-col gap-2'>
            <h3 className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
              {$t('dataEvents.readinessRegisteredDims', {
                0: eventDims.length + userDims.length,
              })}
            </h3>
            {eventDims.length + userDims.length > 0 ? (
              <div className='flex flex-wrap gap-1.5'>
                {eventDims.map((d) => (
                  <Tag key={d.apiName} tone='blue'>
                    {d.uiName} ({d.parameterName})
                  </Tag>
                ))}
                {userDims.map((d) => (
                  <Tag key={d.apiName} tone='violet'>
                    {d.uiName} ({d.parameterName})
                  </Tag>
                ))}
              </div>
            ) : (
              <p className='text-xs text-muted-foreground'>
                {readiness.metadataAvailable
                  ? $t('dataEvents.readinessNoCustomDims')
                  : $t('dataEvents.readinessMetadataUnavailable')}
              </p>
            )}
          </div>

          {readiness.missingRecommendedDimensions.length > 0 ? (
            <div className='flex flex-col gap-2'>
              <h3 className='text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
                {$t('dataEvents.readinessRecommendedTitle')}
              </h3>
              <p className='text-xs text-muted-foreground'>
                {$t('dataEvents.readinessRecommendedDesc')}
              </p>
              <div className='flex flex-wrap gap-1.5'>
                {readiness.missingRecommendedDimensions.map((param) => (
                  <code
                    key={param}
                    className='rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs text-foreground'
                  >
                    {param}
                  </code>
                ))}
              </div>
            </div>
          ) : null}
          <div className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 p-3 text-xs'>
            <div className='min-w-0 flex-1'>
              <p className='font-medium text-foreground'>
                {$t('dataEvents.debugViewTitle')}
              </p>
              <p className='mt-0.5 text-muted-foreground'>
                {$t('dataEvents.debugViewHint')}
              </p>
            </div>
            <a
              href={debugViewUrl}
              target='_blank'
              rel='noopener noreferrer'
              className='inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted'
            >
              <span>{$t('dataEvents.openDebugView')}</span>
              <ArrowUpRight className='size-3.5' />
            </a>
          </div>
        </div>

        <DialogFooter>
          <Button type='button' onClick={() => onOpenChange(false)}>
            {$t('keywordHandOff.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
