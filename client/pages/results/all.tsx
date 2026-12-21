import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Outlet, useLocation, useSearchParams } from 'react-router';
import { usePageBreadcrumb } from '@nocobase/app-client';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ListChecks,
  MoreHorizontal,
  RefreshCw,
  SearchX,
  X,
} from 'lucide-react';
import { $t } from '#i18n';
import { PageContainer, PageHeader } from '#components/reach/page';
import { EmptyState, ListSkeleton } from '#components/reach/states';
import { InfoTip } from '#components/reach/info-tip';
import { RouteChildPage } from '#components/route-child-page';
import { SortableHeader } from '#components/seo/sortable-header';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#components/ui/dropdown-menu';
import { Input } from '#components/ui/input';
import { Spinner } from '#components/ui/spinner';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '#components/ui/tooltip';
import { useMediaQuery } from '#hooks/use-media-query';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { useProject } from '../reach-data.js';
import { RangePicker } from '../range-picker.js';
import { customRangeError, useRange, validRange } from '../range-state.js';
import { PrimaryComparison } from './comparison.js';
import {
  DEFAULT_RESULT_RANGE,
  LIST_PARAMS,
  denied,
  RESULT_RANGES,
  shortDate,
} from './format.js';
import { ClippedLink } from './clipped-link.js';
import { FoundBy } from '../found-by.js';
import { ResultsLoadError } from './states.js';
import { ResultTag } from './status-tag.js';
import type { ResultSummary } from './types.js';

// 全部成果 (/results/all): every result of the dashboard's period, over the dashboard. The period is the dashboard's
// own (`days`, `from`, `to`), so the two always count the same records; search, status, order and page are this
// page's parameters (LIST_PARAMS), which the breadcrumb back drops.
export default function AllResultsPage() {
  const { project } = useProject();
  return (
    <RouteChildPage>
      {project ? (
        <ResultsList key={project.id} projectId={String(project.id)} />
      ) : null}
    </RouteChildPage>
  );
}

// Filter values follow the tags: work that is not live by its phase, live work by its comparison status.
const STATUS_FILTERS = [
  'delivered',
  'up',
  'down',
  'flat',
  'waiting',
  'insufficient',
  'unavailable',
];
const filterLabel = (value: string) =>
  value === 'all'
    ? $t('results.allStatuses')
    : $t(
        value === 'delivered'
          ? `results.phase.${value}`
          : `results.status.${value}`,
      );

function ResultsList({ projectId }: { projectId: string }) {
  const [params, setParams] = useSearchParams(),
    location = useLocation();
  const [range, setRange] = useRange(DEFAULT_RESULT_RANGE);
  const r = RESULT_RANGES.includes(range.range)
    ? range
    : { range: DEFAULT_RESULT_RANGE };
  const valid = validRange(r);
  const rangeError = valid ? null : customRangeError(r.from, r.to);
  const parent = new URLSearchParams(params);
  for (const key of LIST_PARAMS) parent.delete(key);
  usePageBreadcrumb([
    {
      label: $t('results.title'),
      to: { pathname: '/results', search: parent.toString() },
    },
    { label: $t('results.allTitle') },
  ]);
  const page = Math.max(1, Number(params.get('page')) || 1),
    q = params.get('q') || '',
    status = STATUS_FILTERS.includes(params.get('status') || '')
      ? params.get('status')!
      : '',
    order = params.get('order') === 'asc' ? 'asc' : 'desc';
  // The box keeps what is typed; the URL changes only when the search is submitted (A7).
  const [query, setQuery] = useState(q);
  const refreshRef = useRef<HTMLButtonElement>(null);
  const [reload, setReload] = useState({ count: 0, refresh: false });
  const request = JSON.stringify({ ...r, page, q, status, order }),
    key = `${request}:${reload.count}`;
  const [result, setResult] = useState<{
    key: string;
    data?: { items: ResultSummary[]; total: number };
    error?: unknown;
  }>();
  useEffect(() => {
    if (!valid) return;
    let alive = true;
    const requested = `${request}:${reload.count}`;
    const {
      status: s,
      q: text,
      ...rest
    } = JSON.parse(request) as {
      status: string;
      q: string;
    };
    void api
      .action<{ items: ResultSummary[]; total: number }>(
        'nrTaskWork',
        'results',
        {
          method: 'POST',
          body: {
            projectId,
            ...rest,
            ...(text ? { q: text } : {}),
            ...(s ? { status: s } : {}),
          },
          unwrap: 'data',
        },
      )
      .then(
        (data) => {
          if (alive) setResult({ key: requested, data });
        },
        (error: unknown) => {
          if (alive)
            setResult((previous) => ({
              key: requested,
              error,
              data: denied(error) ? undefined : previous?.data,
            }));
        },
      );
    return () => {
      alive = false;
    };
  }, [projectId, request, reload.count, valid]);
  const loading = valid && result?.key !== key;
  const data = result?.data,
    error = loading ? undefined : result?.error;
  const filtered = Boolean(q || status);
  const change = (next: Record<string, string>) => {
    const p = new URLSearchParams(params);
    p.delete('page');
    for (const [k, v] of Object.entries(next))
      if (v) p.set(k, v);
      else p.delete(k);
    setParams(p);
  };
  const searchRef = useRef<HTMLInputElement>(null);
  // "清除筛选" goes away with the filters: keep focus in the search box (A6).
  const clear = () => {
    setQuery('');
    change({ q: '', status: '' });
    searchRef.current?.focus();
  };
  const retry = () => {
    setReload((n) => ({ count: n.count + 1, refresh: true }));
    refreshRef.current?.focus();
  };
  // Phones get one card per result and the controls in two rows (M1.1, M3.1); the table needs 50rem.
  const wide = useMediaQuery('(min-width: 48rem)', true);
  const rangePicker = (compact: boolean) => (
    <RangePicker
      value={r}
      onChange={(next) => {
        setReload((n) => ({ ...n, refresh: false }));
        setRange(next, ['page']);
      }}
      options={RESULT_RANGES}
      compact={compact}
      className={compact ? 'flex-1' : undefined}
    />
  );
  const search = (
    <Input
      ref={searchRef}
      className={wide ? 'w-full sm:max-w-xs' : 'min-w-0 flex-1'}
      aria-label={$t('results.search')}
      placeholder={$t('results.search')}
      value={query}
      onChange={(e) => setQuery(e.target.value)}
    />
  );
  const searchButton = (
    <Button variant='outline' type='submit'>
      {$t('results.searchButton')}
    </Button>
  );
  const statusFilter = (
    <Select
      value={status || 'all'}
      onValueChange={(value) =>
        change({ status: value === 'all' ? '' : String(value) })
      }
    >
      <SelectTrigger
        className={wide ? 'w-full sm:w-40' : 'w-auto min-w-0 flex-1'}
        aria-label={$t('results.statusLabel')}
      >
        <SelectValue>{(value: string) => filterLabel(value)}</SelectValue>
      </SelectTrigger>
      <SelectContent className='w-auto max-w-[min(var(--container-sm),var(--available-width))] min-w-(--anchor-width) [&_[data-slot=select-item]>:first-child]:whitespace-normal'>
        <SelectGroup>
          {['all', ...STATUS_FILTERS].map((value) => (
            <SelectItem key={value} value={value}>
              {filterLabel(value)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
  const toggleOrder = () => change({ order: order === 'asc' ? '' : 'asc' });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    change({ q: query.trim() });
  };
  return (
    <PageContainer>
      <PageHeader
        compact
        title={$t('results.allTitle')}
        description={$t('results.allDescription')}
        info={
          <InfoTip label={$t('common.aboutData')}>
            {/* The header leaves the description out on phones. */}
            <p className='sm:hidden'>{$t('results.allDescription')}</p>
            <p>{$t('results.board.caveat')}</p>
          </InfoTip>
        }
        actions={
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  ref={refreshRef}
                  variant='outline'
                  size='icon'
                  aria-label={$t('results.refresh')}
                  onClick={() =>
                    setReload((n) => ({ count: n.count + 1, refresh: true }))
                  }
                />
              }
            >
              <RefreshCw
                className={
                  loading && reload.refresh ? 'animate-spin' : undefined
                }
              />
            </TooltipTrigger>
            <TooltipContent>{$t('results.refresh')}</TooltipContent>
          </Tooltip>
        }
      />
      {wide ? (
        <>
          {rangePicker(false)}
          <form className='flex flex-wrap items-center gap-2' onSubmit={submit}>
            {search}
            {searchButton}
            {statusFilter}
            {filtered ? (
              <Button variant='ghost' type='button' onClick={clear}>
                {$t('results.clear')}
              </Button>
            ) : null}
            {/* A new search, filter, order or period keeps the rows and says it is loading (I4). */}
            {loading && data ? (
              <span className='inline-flex items-center gap-1 text-sm text-muted-foreground'>
                <Spinner />
                {$t('common.loading')}
              </span>
            ) : null}
          </form>
        </>
      ) : (
        // Two rows: the search, then period, status, order and Clear filters; the order the table header sorts by.
        <form className='flex flex-col gap-2' onSubmit={submit}>
          <div className='flex items-center gap-2'>
            {search}
            {loading && data ? (
              <Spinner className='text-muted-foreground' />
            ) : null}
            {searchButton}
          </div>
          <div className='flex items-start gap-2'>
            {rangePicker(true)}
            {statusFilter}
            <Button
              variant='outline'
              size='icon'
              type='button'
              aria-label={$t(
                order === 'asc' ? 'results.oldestFirst' : 'results.newestFirst',
              )}
              title={$t(
                order === 'asc' ? 'results.oldestFirst' : 'results.newestFirst',
              )}
              onClick={toggleOrder}
            >
              {order === 'asc' ? (
                <ArrowUpNarrowWide />
              ) : (
                <ArrowDownWideNarrow />
              )}
            </Button>
            {filtered ? (
              <Button
                variant='ghost'
                size='icon'
                type='button'
                aria-label={$t('results.clear')}
                title={$t('results.clear')}
                onClick={clear}
              >
                <X />
              </Button>
            ) : null}
          </div>
        </form>
      )}
      {error && data ? (
        <ResultsLoadError
          title={$t('results.stale')}
          error={error}
          onRetry={retry}
        />
      ) : null}
      {error && !data ? (
        <ResultsLoadError
          title={$t('results.board.loadFailed')}
          error={error}
          onRetry={retry}
        />
      ) : rangeError ? (
        <Alert variant='destructive'>
          <AlertDescription>{$t(rangeError)}</AlertDescription>
        </Alert>
      ) : !data || (loading && !data.items.length) ? (
        // An empty answer to the previous filters says nothing about the next ones: wait for them.
        <ListSkeleton rows={6} />
      ) : !data.items.length ? (
        filtered ? (
          <EmptyState
            className='min-h-48'
            icon={<SearchX />}
            title={$t('results.noMatches')}
            action={
              <Button variant='outline' onClick={clear}>
                {$t('results.clear')}
              </Button>
            }
          />
        ) : (
          <EmptyState
            className='min-h-48'
            icon={<ListChecks />}
            title={$t('results.board.empty')}
            description={$t('results.board.emptyDescription')}
          />
        )
      ) : (
        <div aria-busy={loading || undefined} className='flex flex-col gap-4'>
          {wide ? (
            <div className='overflow-hidden rounded-lg border'>
              <Table className='min-w-[50rem]'>
                <TableHeader>
                  <TableRow>
                    <TableHead>{$t('results.board.task')}</TableHead>
                    <TableHead>{$t('results.change')}</TableHead>
                    <TableHead>{$t('results.windowsLabel')}</TableHead>
                    <TableHead
                      aria-sort={order === 'asc' ? 'ascending' : 'descending'}
                    >
                      <SortableHeader
                        label={$t('results.occurred')}
                        help={false}
                        column={{
                          getIsSorted: () => order,
                          getToggleSortingHandler: () => toggleOrder,
                        }}
                      />
                    </TableHead>
                    <TableHead>{$t('results.board.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((item) => (
                    <TableRow key={item.taskId}>
                      <TableCell className='max-w-sm'>
                        <ClippedLink
                          text={resultName(item)}
                          to={{
                            pathname: item.taskId,
                            search: location.search,
                          }}
                        />
                        <TaskLine item={item} />
                      </TableCell>
                      <TableCell>
                        {item.latest ? (
                          <PrimaryComparison result={item.latest} />
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className='text-xs tabular-nums'>
                        {item.latest ? (
                          <>
                            <b>{$t('results.day', { 0: item.latest.day })}</b>
                            <p>
                              {item.latest.baseline.start} –{' '}
                              {item.latest.baseline.end}
                            </p>
                            <p>
                              {item.latest.after.start} –{' '}
                              {item.latest.after.end}
                            </p>
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className='tabular-nums'>
                        {occurred(item)}
                      </TableCell>
                      <TableCell>
                        <ResultTag phase={item.phase} status={item.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <ul className='flex flex-col gap-2'>
              {data.items.map((item) => (
                <ResultCard
                  key={item.taskId}
                  item={item}
                  search={location.search}
                />
              ))}
            </ul>
          )}
          <div className='flex flex-wrap items-center justify-end gap-3'>
            <span className='text-sm text-muted-foreground'>
              {$t('results.total', { 0: data.total })}
            </span>
            <Button
              variant='outline'
              disabled={page <= 1}
              onClick={() => change({ page: String(page - 1) })}
            >
              {$t('results.previous')}
            </Button>
            <Button
              variant='outline'
              disabled={page * 20 >= data.total}
              onClick={() => change({ page: String(page + 1) })}
            >
              {$t('results.next')}
            </Button>
          </div>
        </div>
      )}
      <Outlet />
    </PageContainer>
  );
}

const resultName = (item: ResultSummary) =>
  `${item.taskNo ? `T-${item.taskNo} · ` : ''}${item.title}`;
const occurred = (item: ResultSummary) =>
  item.occurredAt ? shortDate(item.occurredAt) : $t('results.timeUnknown');

// Where the task stands and who found it, under its name in a row or a card.
function TaskLine({ item }: { item: ResultSummary }) {
  return (
    <p className='flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground'>
      <span>
        {$t(`results.taskState.${item.taskState}`)}
        {item.archived ? ` · ${$t('results.archived')}` : ''}
        {item.simulated ? ` · ${$t('results.simulated')}` : ''}
      </span>
      {item.found && <FoundBy source={item.found} />}
    </p>
  );
}

// A result on a phone: name and its menu on the first row, status under the name, then the change, the date and the
// comparison windows, so nothing needs a sideways scroll. The menu opens the result or its original task, as the row and the drawer do.
function ResultCard({ item, search }: { item: ResultSummary; search: string }) {
  const name = resultName(item);
  const to = { pathname: item.taskId, search };
  return (
    <li className='flex flex-col gap-2 rounded-lg border bg-card p-3 text-card-foreground'>
      <div className='flex items-start gap-2'>
        <div className='min-w-0 flex-1'>
          <Link to={to} className='nr-link line-clamp-2 text-sm font-medium'>
            {name}
          </Link>
          {/* The status goes under the name: a long label beside it would squeeze the name out. */}
          <div className='mt-1 flex flex-wrap items-center gap-x-2 gap-y-1'>
            <ResultTag phase={item.phase} status={item.status} />
            <TaskLine item={item} />
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size='icon-sm'
                variant='ghost'
                className='-my-1'
                aria-label={$t('common.moreActions', { 0: name })}
              />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='w-auto'>
            <DropdownMenuItem render={<Link to={to} />}>
              {$t('results.viewResult')}
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link to={`/actions/${item.taskId}`} />}>
              {$t('results.originalTask')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <dl className='grid grid-cols-2 gap-x-3 gap-y-2 text-sm'>
        <div className='min-w-0'>
          <dt className='text-xs text-muted-foreground'>
            {$t('results.change')}
          </dt>
          <dd>
            {item.latest ? <PrimaryComparison result={item.latest} /> : '—'}
          </dd>
        </div>
        <div className='min-w-0'>
          <dt className='text-xs text-muted-foreground'>
            {$t('results.occurred')}
          </dt>
          <dd className='tabular-nums'>{occurred(item)}</dd>
        </div>
        {item.latest ? (
          <div className='col-span-2 min-w-0'>
            <dt className='text-xs text-muted-foreground'>
              {$t('results.windowsLabel')}
            </dt>
            <dd className='text-xs tabular-nums'>
              {$t('results.day', { 0: item.latest.day })} ·{' '}
              {item.latest.baseline.start} – {item.latest.baseline.end} ·{' '}
              {item.latest.after.start} – {item.latest.after.end}
            </dd>
          </div>
        ) : null}
      </dl>
    </li>
  );
}
