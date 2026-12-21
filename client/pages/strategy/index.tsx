import { googleLocalFreshness } from '../../../shared/google-cache.js';
import {
  useMessageState,
  translateSystemError,
  $t,
  $tj,
  $legacyText,
} from '#i18n';
import { rowsFor, type Row } from './board';
import { signalDisposition } from '../../../shared/strategy-pending.js';
import {
  AreaList,
  metricItems,
  type SourceCard,
  type MetricWindow,
  type Area,
} from './insights-view';
import { situationLines } from './situation-lines';
import {
  FoldedSituation,
  History,
  MetricTiles,
  Today,
  WaitingNote,
  WaitingNoteSkeleton,
} from './briefing';
import { dayOf, conversationDayOf, feedOf } from './feed';
import {
  Composer,
  InsightChatProvider,
  insightThreads,
  insightThreadsKey,
} from './threads';
import { EarlyRequests } from './early-requests';
import {
  insightsState,
  RECHECK_REUSE_MS,
  useRecheckHandover,
  type InsightsState,
} from './insights-state';
import { useOnlineApi } from '../../online-agent/api';
import { useOptionalOnlineChat } from '../../online-agent/context';
import { useChatPanel } from '@nocobase/app-plugin-agents/client/chat';
import { createUuid } from '@nocobase/app-client';
import { Link, useNavigate } from 'react-router';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { InfoTip } from '#components/reach/info-tip';
import { nocobaseClient as api } from '#lib/nocoreach-api';
import { useFreshData, useWorkspaceCache } from '../workspace-cache';
import { RequestBlock } from './request-block';
import { AnalysisAlert } from './analysis-alert';
import { PageContainer, PageHeader } from '#components/reach/page';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '#components/ui/button';
import { RefreshButton } from '#components/reach/refresh-button';
import { taskRecords, useProject } from '../reach-data';
import { taskListKey } from '../task-list-key';
import { PageSkeleton } from '../workspace-cache';
import { type Work } from '../task-execution-types';
import type { StrategyState } from './model';
import { refreshNavBadges } from '#components/app-shell/nav-badges';
import { useMe } from '../me';
import { isWaitingTask } from '../task-waiting';
import { latestActivityFirst } from '../../../shared/task-activity.js';
import {
  handOff,
  handOffResult,
  recommendedFor,
  HandOffNotice,
  type HandOffResult,
} from './hand-off';
import { OpportunityHandOffDialog } from './places';
import { placesOf } from './places-model';
import { localizeWorkSnapshots } from '../playbook-snapshot';
import { stepOf } from '../task-list-model';
import {
  playbookRequest,
  localizePlaybookList,
  stageName,
  type PlaybookList,
} from '../playbook-model';
import {
  request,
  analysisRequest,
  judgeMissing,
  type AnalysisStatus,
} from './service';
import { dailyScheduleTime } from '#lib/schedule-time';
import '../reach-workspace.css';
import './strategy.css';
type Task = {
  id: number;
  title: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  evidence?: { work?: Work; createdBy?: { id?: string } };
};
// What Insights reads besides its state. ProjectInsights starts these together with the state rather than after it;
// Insights reads them with the same keys, requests and freshness.
const insightTasksKey = taskListKey;
const insightTasks = (projectId: number) => taskRecords<Task>(projectId);
const insightSummaryKey = (projectId: number) =>
  `insights-summary:${projectId}`;
const insightSummary = (projectId: number) =>
  api.action<{ areas: Area[] }>('nrInsights', 'summary', {
    method: 'POST',
    body: { projectId },
    unwrap: 'data',
  });
const insightOverviewKey = (projectId: number) =>
  `data-view:overview:${projectId}:${JSON.stringify({ range: String(METRIC_DAYS), sameWindow: true })}`;
const insightOverview = (projectId: number) =>
  api.action<{ cards: SourceCard[]; window?: MetricWindow }>(
    'nrDataViews',
    'overview',
    {
      method: 'POST',
      body: { projectId, range: String(METRIC_DAYS), sameWindow: true },
      unwrap: 'data',
    },
  );
// Insights (SPEC §5): the key numbers, then the daily analysis as a conversation: today's summary, the decisions
// waiting and what else needs you, then the earlier days; Ask AI continues in the chat. The analysis runs on the
// server (the daily workflow or Update analysis).
export default function StrategyPage() {
  const { project, error: projectError } = useProject();
  if (!project)
    return projectError ? (
      <PageContainer className='nr-page'>
        <p role='alert'>{projectError}</p>
      </PageContainer>
    ) : (
      <PageSkeleton title={$t('strategy.insights')} />
    );
  return <ProjectInsights key={project.id} projectId={project.id} />;
}
function ProjectInsights({ projectId }: { projectId: number }) {
  const cache = useWorkspaceCache(),
    withChat = useOptionalOnlineChat() !== null,
    store = insightsState(cache, projectId);
  const [state, setState] = useState<StrategyState | undefined>(
      () => store.shown,
    ),
    // Whether the state shown was read (or written) by this mount, not the one the store last showed.
    [fresh, setFresh] = useState(false),
    // A mount on the state last shown renders Insights at once, which reads what it needs itself; the early requests
    // are for a mount that waits for the state (the first visit).
    [showsAtOnce] = useState(() => store.shown !== undefined),
    [error, setError] = useMessageState(''),
    [attempt, setAttempt] = useState(0);
  // A mount right after an access re-check unmounted the page takes over what that mount had started and read,
  // instead of sending it again; any other mount reads afresh.
  const afterRecheck = useRecheckHandover(store),
    [early] = useState(
      () => (afterRecheck && store.early) || new EarlyRequests(),
    ),
    startedRef = useRef(afterRecheck ? `${projectId}:0` : '');
  useEffect(() => {
    store.keepEarly(early);
  }, [store, early]);
  useEffect(
    () =>
      store.subscribe((next) => {
        setState(next);
        setFresh(true);
        setError('');
      }),
    [store, setError],
  );
  // Reads the state again after a failed read while the state last shown stays on screen.
  const retry = () => {
    setError('');
    store
      .read()
      .catch(() => setError(() => $t('strategy.notLoadInsightsTryAgain')));
  };
  useEffect(() => {
    let active = true;
    setError('');
    store.read(afterRecheck && attempt === 0).catch(() => {
      if (active) setError(() => $t('strategy.notLoadInsightsTryAgain'));
    });
    return () => {
      active = false;
    };
  }, [store, afterRecheck, attempt, setError]);
  // Started right after the state, once per attempt: the overview through the cache as Insights reads it (it may still
  // be fresh), the others handed to Insights' first read of each. The conversations start in EarlyThreads.
  useEffect(() => {
    const attemptKey = `${projectId}:${attempt}`;
    if (startedRef.current === attemptKey) return;
    startedRef.current = attemptKey;
    if (showsAtOnce) return;
    // The tasks start with the state too: "Waiting for you" waits for them, so asking for them once Insights mounted
    // made the page ready a round trip later. On a slow link their download shares the bandwidth with the state's.
    early.start(cache, insightSummaryKey(projectId), () =>
      insightSummary(projectId),
    );
    early.start(cache, insightTasksKey(projectId), () =>
      insightTasks(projectId),
    );
    cache
      .load(
        insightOverviewKey(projectId),
        () => insightOverview(projectId),
        false,
        googleLocalFreshness,
      )
      .catch(() => undefined);
  }, [projectId, attempt, cache, early, showsAtOnce]);
  // Kept mounted in the same place while the state loads and after, so its request is not cancelled in between.
  const threads = withChat ? (
    <EarlyThreads projectId={projectId} attempt={attempt} early={early} />
  ) : null;
  if (!state)
    return (
      <>
        {threads}
        {error ? (
          <PageContainer className='nr-page'>
            <p role='alert'>{error}</p>
            <Button onClick={() => setAttempt((n) => n + 1)}>
              {$t('common.reload')}
            </Button>
          </PageContainer>
        ) : (
          <PageSkeleton title={$t('strategy.insights')} />
        )}
      </>
    );
  return (
    <>
      {threads}
      <Insights
        projectId={projectId}
        state={state}
        store={store}
        afterRecheck={afterRecheck}
        early={early}
        readError={error}
        fresh={fresh}
        onRetry={retry}
      />
    </>
  );
}
// Starts the Insights conversations' request with the state where the chat is mounted, as InsightChatProvider reads
// them. It renders nothing; like the provider's own, its request is cancelled when it unmounts, so a mount after an
// access re-check starts it again.
function EarlyThreads({
  projectId,
  attempt,
  early,
}: {
  projectId: number;
  attempt: number;
  early: EarlyRequests;
}) {
  const cache = useWorkspaceCache(),
    onlineApi = useOnlineApi(),
    startedRef = useRef('');
  useEffect(() => {
    const attemptKey = `${projectId}:${attempt}`;
    if (startedRef.current === attemptKey) return;
    startedRef.current = attemptKey;
    early.start(cache, insightThreadsKey(projectId), () =>
      insightThreads(onlineApi, projectId),
    );
  }, [projectId, attempt, cache, onlineApi, early]);
  return null;
}
function Insights({
  projectId,
  state,
  store,
  afterRecheck,
  early,
  readError,
  fresh,
  onRetry,
}: {
  projectId: number;
  state: StrategyState;
  store: InsightsState;
  /** This mount follows an access re-check: its first reads may take an answer from the last RECHECK_REUSE_MS. */
  afterRecheck: boolean;
  early: EarlyRequests;
  /** The state shown is the one last shown, as reading it again failed. */
  readError?: string;
  /** The state was read by this mount; until then it is the one Insights last showed. */
  fresh: boolean;
  onRetry: () => void;
}) {
  const cache = useWorkspaceCache(),
    setState = store.write,
    reuse = { staleTime: afterRecheck ? RECHECK_REUSE_MS : 0 };
  const taskView = useFreshData(
    insightTasksKey(projectId),
    () =>
      early.take(cache, insightTasksKey(projectId), () =>
        insightTasks(projectId),
      ),
    reuse,
  );
  const tasks = taskView.data ?? [];
  const [busy, setBusy] = useState(false),
    [error, setError] = useMessageState(''),
    [notice, setNotice] = useMessageState(''),
    [generating, setGenerating] = useState(false),
    [analysis, setAnalysis] = useState<AnalysisStatus>(),
    [rawPlaybooks, setRawPlaybooks] = useState<PlaybookList>(),
    [handed, setHanded] = useState<HandOffResult>(),
    [handing, setHanding] = useState<Row>(),
    navigate = useNavigate();
  const playbooks = localizePlaybookList(rawPlaybooks);
  const pendingRef = useRef(false),
    operationRef = useRef({ key: '', id: '' });
  async function mutate(action: string, body: object) {
    const key = JSON.stringify([action, state.revision, body]);
    if (operationRef.current.key !== key)
      operationRef.current = { key, id: createUuid() };
    return request<StrategyState>(projectId, action, {
      ...body,
      revision: state.revision,
      requestId: operationRef.current.id,
    });
  }
  const followAnalysis = useCallback(async () => {
    setGenerating(true);
    for (let i = 0; i < 120; i++) {
      const st = await analysisRequest(projectId, 'status').catch(() => null);
      if (st) {
        setAnalysis(st);
        if (!st.running) {
          setGenerating(false);
          if (st.last && !st.last.ok)
            setError(() =>
              $t('strategy.analysisNotCompleteExistingOpportunities', {
                0:
                  translateSystemError(st.runs[0]?.error) ||
                  $t('errors.unknownReason'),
              }),
            );
          else {
            await store.read();
            setNotice(() => $t('strategy.opportunitiesUpdated'));
            refreshNavBadges();
          }
          return;
        }
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
    setGenerating(false);
    setError(() => $t('strategy.analysisTakingWhileRefreshLater'));
  }, [projectId, setError, setNotice, store]);
  async function generate() {
    setError('');
    setNotice('');
    try {
      const st = await analysisRequest(projectId, 'run');
      setAnalysis(st);
      await followAnalysis();
    } catch (e) {
      setGenerating(false);
      setError(() =>
        e instanceof Error
          ? $legacyText(e.message)
          : $t('strategy.notStartAnalysisTryAgain'),
      );
    }
  }
  useEffect(() => {
    void analysisRequest(projectId, 'status')
      .then((st) => {
        setAnalysis(st);
        if (st.running)
          followAnalysis().catch(() =>
            setError(() => $t('strategy.notLoadInsightsTryAgain')),
          );
      })
      .catch(() => undefined);
  }, [projectId, followAnalysis, setError]);
  async function act(fn: () => Promise<void>) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } finally {
      pendingRef.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    void playbookRequest<PlaybookList>('list', projectId)
      .then(setRawPlaybooks)
      .catch(() => undefined);
  }, [projectId]);
  const kindOf = (row: Row) => recommendedFor(row, playbooks?.playbooks)?.kind;
  // Hand off to agent: the task is created and its page opens. An opportunity with several places asks which ones
  // first, then opens on Opportunities with its tasks (the same dialog as there).
  const convert = (row: Row) => {
    if (placesOf(row).length) {
      setHanded(undefined);
      setHanding(row);
      return;
    }
    return act(async () => {
      setHanded(undefined);
      try {
        const r = await handOff(
          projectId,
          state,
          row,
          recommendedFor(row, playbooks?.playbooks)?.id,
        );
        setState(r.state);
        setHanded(handOffResult(row, r, kindOf(row)));
        refreshNavBadges();
        // The new task, so today's message counts the hand-off.
        taskView.reload();
      } catch {
        setError(() => $t('strategy.notHandOffOpportunityKept'));
      }
    });
  };
  const review = (id: string, change: { priority?: string; status?: string }) =>
    act(async () => {
      try {
        setState(
          await mutate('reviewOpportunity', { insightId: id, ...change }),
        );
        refreshNavBadges();
      } catch {
        setError(() => $t('strategy.notSaveRefreshTryAgain'));
      }
    });
  const { mine } = useMe();
  // Waiting for you: a step to review, or a handed-off task to start (2026-10-08) — only the tasks you own, the latest
  // activity first.
  const waiting = latestActivityFirst(
    tasks.filter((t) => isWaitingTask(t, mine)),
  );
  const waitingFor = (w?: Work) => {
    if (!w?.flow) return $t('strategy.waitingStart');
    const st = localizeWorkSnapshots(w).flow!.stages[w.stageIndex || 0];
    // An Agent step or a release waits for you only when something went wrong (a failed run or merge, a step to start
    // again, a change not seen online): say that, as the task list's Current step does, not the step's name.
    if (st?.kind === 'agent' || st?.kind === 'release')
      return stepOf(w)?.text ?? stageName(st);
    return st
      ? st.kind === 'publish'
        ? $t('common.confirmPublish')
        : stageName(st)
      : $t('common.needsConfirmation');
  };
  const summaryView = useFreshData<{ areas: Area[] }>(
    insightSummaryKey(projectId),
    () =>
      early.take(cache, insightSummaryKey(projectId), () =>
        insightSummary(projectId),
      ),
    reuse,
  );
  const overview = useFreshData<{ cards: SourceCard[]; window?: MetricWindow }>(
    insightOverviewKey(projectId),
    () => insightOverview(projectId),
    googleLocalFreshness,
  );
  // When an analysis ends, the numbers, the situation and the tasks are read again with it.
  const wasGeneratingRef = useRef(generating),
    reloadAllRef = useRef(() => {});
  useEffect(() => {
    reloadAllRef.current = () => {
      overview.reload();
      summaryView.reload();
      taskView.reload();
    };
  });
  useEffect(() => {
    if (wasGeneratingRef.current && !generating) reloadAllRef.current();
    wasGeneratingRef.current = generating;
  }, [generating]);
  const { can: canSchedules } = useCan({
      resource: { type: 'page', id: 'scheduler.schedules' },
      action: 'access',
    }),
    { can: canRules } = useCan({
      resource: { type: 'page', id: 'analysis-rules' },
      action: 'access',
    });
  const rows = rowsFor(state),
    metrics = metricItems(
      overview.data?.cards,
      METRIC_DAYS,
      overview.data?.window,
    ),
    feed = feedOf(
      state,
      rows,
      new Map(
        tasks.map((t) => [
          String(t.id),
          {
            createdAt: t.createdAt,
            work: t.evidence?.work,
            status: t.status,
          },
        ]),
      ),
    ),
    analysisDay = conversationDayOf(state.insights?.generatedAt),
    chat = useOptionalOnlineChat(),
    // With the side panel open the day's conversation is there; the page gives it the room.
    docked = useChatPanel().open && !!chat;
  // A change no analysis judged yet (an analysis from before every change got a verdict) is judged once in the
  // background, as the server does after each analysis; the state is read again afterwards, except when the server
  // held the same unjudged set (`held`, nothing changed) or refused while it holds a failure. A mount after an
  // access re-check does not ask again: the earlier mount's request still ends in the store's state.
  const unjudged = (state.insights?.evidence.signals?.items || []).filter(
      (s) => signalDisposition(s, state, tasks).next === 'judge',
    ).length,
    judgedRef = useRef(afterRecheck ? store.judged : '');
  // Judged on the state and tasks this mount read, never on the ones last shown while they are read again.
  const taskDataAvailable = taskView.data !== undefined && !taskView.loading,
    analyzedAt = state.insights?.generatedAt || '';
  useEffect(() => {
    const key = `${projectId}:${analyzedAt}`;
    if (!fresh || !unjudged || !taskDataAvailable || judgedRef.current === key)
      return;
    judgedRef.current = key;
    store.markJudged(key);
    void judgeMissing(projectId)
      .then((result) => (result.held ? undefined : store.read()))
      .then((next) => {
        // New verdicts change the Insights count.
        if (next) refreshNavBadges();
      })
      .catch(() => undefined);
  }, [projectId, analyzedAt, unjudged, taskDataAvailable, store, fresh]);
  const situation = (
    <RequestBlock
      quiet
      title={$t('strategy.currentSituation')}
      info={
        <InfoTip label={$t('strategy.statusExplanation')}>
          {$t('strategy.notWhatChangedHowThings')}
        </InfoTip>
      }
      request={summaryView}
      empty={!situationLines(summaryView.data?.areas).length}
      emptyText={$t('strategy.noCurrentSituation')}
      skeletonRows={8}
    >
      <AreaList quiet areas={summaryView.data?.areas} projectId={projectId} />
    </RequestBlock>
  );
  const attention = situationLines(summaryView.data?.areas).filter(
    (i) => i.attention,
  ).length;
  // Earlier days above today, as in a conversation; the input for today's conversation at the bottom.
  const column = (
    <div className='flex min-w-0 flex-col gap-4 lg:h-full lg:min-h-0'>
      <section
        aria-label={$t('strategy.analysisFeed')}
        className='flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-2'
      >
        <History
          state={state}
          days={feed.days}
          today={dayOf(state.insights?.generatedAt)}
          rows={rows}
        />
        <Today
          state={state}
          rows={rows}
          feed={feed}
          generating={generating}
          projectId={projectId}
          busy={busy || generating}
          onGive={(row) => void convert(row)}
          onIgnore={(row) => void review(row.card.id, { status: 'ignored' })}
          situation={
            docked ? (
              <FoldedSituation count={attention}>{situation}</FoldedSituation>
            ) : undefined
          }
          tasks={
            <RequestBlock
              compact
              title={$t('strategy.taskStatus')}
              request={taskView}
              empty={waiting.length === 0}
              placeholder={<WaitingNoteSkeleton />}
            >
              <WaitingNote tasks={waiting} label={waitingFor} />
            </RequestBlock>
          }
        />
      </section>
      <Composer />
    </div>
  );
  return (
    <PageContainer className='nr-page nr-insights-fill lg:flex lg:h-full lg:flex-col'>
      <PageHeader
        title={$t('strategy.insights')}
        description={
          <HowAnalyzed
            schedule={analysis?.schedule}
            rulesLink={canRules}
            schedulesLink={canSchedules}
          />
        }
        // One refresh, as on Results (2026-10-22 user decision): it runs the analysis again, and every block is read
        // again when it ends.
        actions={
          <RefreshButton
            label={
              generating
                ? $t('strategy.analyzing')
                : $t('strategy.updateAnalysis')
            }
            busy={generating}
            disabled={busy}
            onClick={() => void generate()}
          />
        }
      />
      {(error || readError) && (
        <p role='alert' className='nr-error'>
          {error || readError}
          {!error && readError ? (
            <Button
              variant='outline'
              size='sm'
              className='ml-2'
              onClick={onRetry}
            >
              {$t('common.retry')}
            </Button>
          ) : null}
        </p>
      )}
      {notice && (
        <p role='status' className='nr-success'>
          {notice}
        </p>
      )}
      <HandOffNotice result={handed} />
      {handing && (
        <OpportunityHandOffDialog
          projectId={projectId}
          state={state}
          row={handing}
          playbooks={playbooks?.playbooks}
          onClose={() => setHanding(undefined)}
          onDone={(r) => {
            setHanding(undefined);
            setState(r.state);
            refreshNavBadges();
            void navigate(
              `/opportunities?tab=done&item=${encodeURIComponent(handing.card.id)}`,
            );
          }}
        />
      )}
      <AnalysisAlert
        projectId={projectId}
        status={analysis}
        busy={busy || generating}
        onRun={() => void generate()}
      />
      {/* On wide screens the page fills the window and only the day's conversation scrolls, between the numbers and
          the input (2026-10-22 user feedback). */}
      <div className='flex flex-col gap-6 lg:min-h-0 lg:flex-1'>
        <MetricTiles
          metrics={metrics}
          overview={overview}
          days={METRIC_DAYS}
          window={overview.data?.window}
        />
        {/* The day's conversation, with the standing facts in a narrow quiet column beside it (2026-10-21 user); with the
            side panel open, the facts fold to a line under the day's date. */}
        <div
          className={
            docked
              ? 'flex flex-col lg:min-h-0 lg:flex-1'
              : 'grid items-start gap-8 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_16rem] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch'
          }
        >
          {/* Questions asked from Insights read the chat's records, so only where the chat is mounted. */}
          {chat ? (
            <InsightChatProvider
              projectId={projectId}
              day={analysisDay}
              early={early}
            >
              {column}
            </InsightChatProvider>
          ) : (
            column
          )}
          {/* Room on both sides for a row's hover background, which reaches past the text, so nothing scrolls sideways. */}
          {!docked && (
            <div
              data-situation-column
              className='lg:-mx-2 lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:px-2'
            >
              {situation}
            </div>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
// The subtitle says how the insights are made, not how fresh each source is (2026-10-22 user decision: "data through
// 10/18" beside today's analysis read as analysing stale data; freshness lives under Data sources › Data health): which
// rules, and when the daily analysis runs, each a link to where it is set for those who may open it. No period: each
// rule reads its own window (7, 14, 28 or 30 days); the period belongs to the metric cards, which say so.
// The metric cards: 7 days against the 7 before (nrDataViews:overview; 2026-10-27 user decision: the analysis runs
// daily, so the cards show this week, a whole week against the one before). All five share one window, the latest 7
// days every source has complete, named by its dates above them (2026-10-29 user request); each card opens its page on
// those dates.
const METRIC_DAYS = 7;
const subtleLink = 'nr-link-quiet';
function HowAnalyzed({
  schedule,
  rulesLink,
  schedulesLink,
}: {
  schedule?: AnalysisStatus['schedule'];
  rulesLink: boolean;
  schedulesLink: boolean;
}) {
  const rules = rulesLink ? (
    <Link className={subtleLink} to='/rules'>
      {$t('strategy.analysisRulesLink')}
    </Link>
  ) : (
    $t('strategy.analysisRulesLink')
  );
  const toSchedules = (text: string) =>
    schedulesLink ? (
      <Link className={subtleLink} to='/schedules'>
        {text}
      </Link>
    ) : (
      text
    );
  const time = dailyScheduleTime(schedule);
  if (schedule && !schedule.enabled)
    return $tj('strategy.howAnalyzedPaused', {
      0: rules,
      1: toSchedules($t('strategy.dailyAnalysisPaused')),
    });
  if (schedule && time)
    return $tj('strategy.howAnalyzedDaily', {
      0: rules,
      1: toSchedules($t('strategy.everyDayAt', { 0: time })),
    });
  return $tj('strategy.howAnalyzedManual', { 0: rules });
}
