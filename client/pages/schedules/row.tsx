import { useTranslation } from '@nocobase/i18n/client';
import { Link, useLocation } from 'react-router';
import { InfoTip } from '#components/reach/info-tip';
import { Button } from '#components/ui/button';
import { TableCell, TableRow } from '#components/ui/table';
import { ScheduleMenu } from './actions.js';
import {
  ANALYSIS_SCHEDULE,
  dailyTime,
  runTotals,
  useProjectNames,
  useScheduleResource,
  type History,
  type Schedule,
} from './data.js';
import { useScheduleFormatting } from './format.js';
import { RunDetail } from './run.js';
import { StateBadge } from './shared.js';

/**
 * One automatic run as a row of Settings › Automatic runs, laid out like the other Settings tables: what it is (its
 * explanation behind ⓘ), when it runs in its own timezone, how the last run went, the next run (on wide screens) and whether it is on.
 * Run history opens from the row; changing the time, running now, pausing and the technical details are in "…".
 * On phones the same schedule is a card with every field, so nothing is reached by scrolling sideways.
 */
export function ScheduleRow({
  schedule,
  stamp,
  changed,
  invalidated,
  card,
  otherZone,
}: {
  schedule: Schedule;
  /** Changes whenever the list is read again, so the last run is read again with it. */
  stamp: number;
  changed: (next?: Schedule) => void;
  invalidated: () => void;
  /** Lay the schedule out as a card for phones instead of a table row. */
  card?: boolean;
  /** Whether a schedule on the page keeps another timezone than the browser's; the card's Last run then explains. */
  otherZone?: boolean;
}) {
  const { t } = useTranslation();
  const format = useScheduleFormatting();
  const location = useLocation();
  const path = encodeURIComponent(schedule.id);
  const latest = useScheduleResource<History>(
    `scheduler/schedules/${path}/occurrences?pageSize=1`,
    stamp,
  );
  const names = useProjectNames();
  const name = format.name(schedule);
  const help =
    schedule.key === ANALYSIS_SCHEDULE
      ? t('schedules.analysisDescription')
      : schedule.description;
  const time = dailyTime(schedule.cron);
  const run = latest.data?.data[0];
  const items = run ? runTotals(run).items : undefined;
  const title = (
    <span className='inline-flex items-center gap-1'>
      {name}
      {help ? (
        <InfoTip label={t('schedules.about', { name })}>
          <p>{help}</p>
        </InfoTip>
      ) : null}
    </span>
  );
  const timing = (
    <>
      <div>
        {time ? t('schedules.dailyAt', { time }) : format.cron(schedule.cron)}
      </div>
      <div className='text-xs text-muted-foreground'>
        {format.zone(schedule.timezone)}
      </div>
    </>
  );
  const last = run ? (
    <>
      <span className='flex flex-wrap items-center gap-2'>
        <span>{format.when(run.startedAt)}</span>
        {run.status === 'succeeded' ? null : <StateBadge value={run.status} />}
      </span>
      <div className='max-w-64 text-xs whitespace-normal'>
        {items !== undefined ? (
          <span className='text-muted-foreground'>
            {t('schedules.items', { count: items })}
          </span>
        ) : null}
        <RunDetail run={run} names={names} brief />
      </div>
    </>
  ) : schedule.lastRunAt ? (
    format.when(schedule.lastRunAt)
  ) : latest.data ? (
    <span className='text-muted-foreground'>{t('schedules.notRunYet')}</span>
  ) : (
    '—'
  );
  const next = schedule.enabled ? (
    format.when(schedule.nextRunAt)
  ) : (
    <span className='text-muted-foreground'>{t('schedules.pausedNext')}</span>
  );
  const status = (
    <StateBadge value={schedule.enabled ? 'enabled' : 'disabled'} />
  );
  const history = (
    <Button
      variant='link'
      nativeButton={false}
      render={<Link to={{ pathname: path, search: location.search }} />}
    >
      {t('schedules.history')}
    </Button>
  );
  const menu = (
    <ScheduleMenu
      schedule={schedule}
      changed={changed}
      invalidated={invalidated}
    />
  );
  // On phones each schedule is a card: name, status and "…" on top, then its fields as labelled lines and Run history.
  if (card)
    return (
      <li className='flex flex-col gap-3 rounded-lg border bg-card p-4'>
        <div className='flex items-start justify-between gap-2'>
          <div className='flex min-w-0 flex-wrap items-center gap-2 font-medium'>
            {title}
            {status}
          </div>
          {menu}
        </div>
        <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm'>
          <dt className='text-muted-foreground'>
            {t('schedules.columns.time')}
          </dt>
          <dd>{timing}</dd>
          <dt className='text-muted-foreground'>
            <LastRunLabel otherZone={otherZone} />
          </dt>
          <dd className='min-w-0'>{last}</dd>
          <dt className='text-muted-foreground'>
            {t('schedules.columns.next')}
          </dt>
          <dd>{next}</dd>
        </dl>
        <div className='-mx-2.5 -mb-2'>{history}</div>
      </li>
    );
  return (
    <TableRow>
      <TableCell className='align-top'>{title}</TableCell>
      <TableCell className='align-top'>{timing}</TableCell>
      <TableCell className='align-top'>{last}</TableCell>
      <TableCell className='hidden align-top xl:table-cell'>{next}</TableCell>
      <TableCell className='align-top'>{status}</TableCell>
      <TableCell className='align-top'>
        <div className='flex items-center justify-end gap-1'>
          {history}
          {menu}
        </div>
      </TableCell>
    </TableRow>
  );
}

/** "Last run", with an ⓘ saying times are in the browser's timezone when a schedule keeps another one. */
export function LastRunLabel({ otherZone }: { otherZone?: boolean }) {
  const { t } = useTranslation();
  const format = useScheduleFormatting();
  if (!otherZone) return t('schedules.columns.last');
  return (
    <span className='inline-flex items-center gap-1'>
      {t('schedules.columns.last')}
      <InfoTip label={t('schedules.timesLabel')}>
        <p>{t('schedules.shownIn', { zone: format.zone(format.timeZone) })}</p>
      </InfoTip>
    </span>
  );
}
