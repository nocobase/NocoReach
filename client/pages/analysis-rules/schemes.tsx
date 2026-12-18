import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useNavigationGuard } from '@nocobase/app-client';
import { Copy, Pencil, Plus, Loader2 } from 'lucide-react';
import { $t, useMessageState } from '#i18n';
import { Button } from '#components/ui/button';
import { SourceLogo } from '#components/reach/source-logo';
import { Input } from '#components/ui/input';
import { Textarea } from '#components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '#components/ui/dialog';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
} from '#components/ui/alert-dialog';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '#components/ui/tooltip';
import { Section } from '#components/reach/page';
import { confirmUnsavedLeave } from '#components/reach/confirm';
import { useBusinessAccess } from '#hooks/use-business-access';
import { getSourceNames } from '../strategy/board';
import { joinSentences } from '#lib/format';
import type { View, Rule } from './types';
import { schemeName } from './scheme-name';
type Execute = (
  action: 'create' | 'rename' | 'activate' | 'addRule' | 'updateRule',
  body: object,
) => Promise<View | undefined>;
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : $t('common.saveFailed');
// New scheme's dialog has its own address (?newScheme=1 beside the page's other parameters), so a refresh reopens it over
// the same page. Opening pushes a history entry and closing goes back to it. When this page did not push the entry
// (a link, a refresh), closing replaces the address instead: the entry before may belong to another document, or have
// been rewritten by the navigation guard after a declined Back.
const NEW_SCHEME = 'newScheme';
const toggleNew = (on: boolean) => (params: URLSearchParams) => {
  const next = new URLSearchParams(params);
  if (on) next.set(NEW_SCHEME, '1');
  else next.delete(NEW_SCHEME);
  return next;
};
export function SchemeManager({
  view,
  disabled,
  editing,
  editLoading,
  projectId,
  select,
  execute,
}: {
  view: View;
  disabled: boolean;
  /** A rule's parameters are open in their editor; New scheme waits for it rather than covering it. */
  editing: boolean;
  /** Edit parameters was clicked and its rule is loading: New scheme neither opens nor leaves its address until the
   * editor opens (then the address is dropped) or the load fails (then the dialog opens as usual). */
  editLoading: boolean;
  projectId: number;
  select: (id: string) => void;
  execute: Execute;
}) {
  const { can: canCreate, isPending: createPending } = useBusinessAccess(
    'nrAnalysisRules.create',
    projectId,
  );
  const { can: canRename } = useBusinessAccess(
    'nrAnalysisRules.rename',
    projectId,
  );
  const { can: canActivate } = useBusinessAccess(
    'nrAnalysisRules.activate',
    projectId,
  );
  const [dialog, setDialog] = useState<null | 'create' | 'rename' | 'activate'>(
      null,
    ),
    [target, setTarget] = useState(''),
    [name, setName] = useState(''),
    [initialName, setInitialName] = useState(''),
    [error, setError] = useMessageState('');
  const triggerRef = useRef<HTMLElement | null>(null);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const leavingRef = useRef(false);
  const pushedRef = useRef(false);
  const savingRef = useRef(false);
  const inUrl = params.has(NEW_SCHEME);
  const isNew = dialog === 'create' && !target;
  // A name dialog with a changed name; a name typed back to how the dialog opened counts as unchanged.
  const dirty =
    dialog !== null && dialog !== 'activate' && name !== initialName;
  const schemeCount = view.schemes?.length;
  const allowed =
    canCreate &&
    !editing &&
    !editLoading &&
    schemeCount !== undefined &&
    schemeCount < 5;
  const fill = (mode: 'create' | 'rename' | 'activate', id = '') => {
    const initial =
      id && mode === 'create'
        ? `${schemeName(view.schemes?.find((s) => s.id === id)?.name).slice(0, 30)} · ${$t('analysisSchemes.copySuffix')}`.slice(
            0,
            40,
          )
        : mode === 'rename'
          ? schemeName(view.schemes?.find((s) => s.id === id)?.name)
          : '';
    setTarget(id);
    setName(initial);
    setInitialName(initial);
    setError('');
    setDialog(mode);
  };
  // The address decides New scheme's dialog: it opens when ?newScheme appears (a click, a refresh or Forward) and closes
  // when it goes, which the guard below lets happen only once a changed name may be thrown away.
  if (inUrl && dialog === null && allowed) fill('create');
  if (!inUrl && isNew) setDialog(null);
  // Browser Back, or any other way off the dialog's address, asks first when the name was changed; Cancel keeps it.
  useNavigationGuard(async (attempt) => {
    if (leavingRef.current) {
      leavingRef.current = false;
      return true;
    }
    // While a new scheme is being saved, Back waits: the save leaves the address once it succeeds.
    if (isNew && savingRef.current) return false;
    if (!isNew || !dirty) return true;
    if (new URLSearchParams(attempt.destination?.search).has(NEW_SCHEME))
      return true;
    return confirmUnsavedLeave();
  });
  // Cancel, Save and the close button have already decided, so leaving the address does not ask again.
  const leaveNew = () => {
    leavingRef.current = true;
    if (pushedRef.current) {
      pushedRef.current = false;
      void navigate(-1);
    } else setParams(toggleNew(false), { replace: true });
  };
  // Only before the dialog opens: the scheme saved from it may be the fifth while its address is being left.
  const unwanted =
    inUrl &&
    dialog === null &&
    !createPending &&
    !editLoading &&
    schemeCount !== undefined &&
    !allowed;
  useEffect(() => {
    // A link to New scheme for someone who cannot add one, with five schemes already, or Forward while a rule's
    // parameters are being edited, falls back to the page and keeps that editor.
    if (unwanted) setParams(toggleNew(false), { replace: true });
  }, [unwanted, setParams]);
  useEffect(() => {
    if (!dirty) return;
    // Leaving the document, such as Back past an entry the guard above cannot place after a refresh, asks the
    // browser's own question, as New task does.
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);
  if (!view.schemes) return null;
  const open = (mode: 'create' | 'rename' | 'activate', id = '') => {
    triggerRef.current = document.activeElement as HTMLElement;
    if (mode === 'create' && !id) {
      pushedRef.current = true;
      setParams(toggleNew(true));
    } else fill(mode, id);
  };
  // Cancel, the close button and Escape ask before throwing away a changed name.
  const close = async () => {
    if (disabled) return;
    if (dirty && !(await confirmUnsavedLeave())) return;
    if (isNew) leaveNew();
    else setDialog(null);
  };
  const submit = async () => {
    savingRef.current = true;
    try {
      await execute(
        dialog === 'activate'
          ? 'activate'
          : dialog === 'rename'
            ? 'rename'
            : 'create',
        dialog === 'activate'
          ? { schemeId: target, storeRevision: view.storeRevision }
          : dialog === 'rename'
            ? {
                schemeId: target,
                name,
                storeRevision: view.storeRevision,
                selectedSchemeId: view.schemeId,
              }
            : {
                name,
                copyFrom: target || undefined,
                storeRevision: view.storeRevision,
              },
      );
      if (isNew) leaveNew();
      else setDialog(null);
    } catch (e) {
      setError(() => errorText(e));
    } finally {
      savingRef.current = false;
    }
  };
  return (
    <Section
      title={$t('analysisSchemes.title')}
      description={$t('analysisSchemes.help')}
      actions={
        canCreate ? (
          <Button
            variant='outline'
            size='sm'
            disabled={disabled || view.schemes.length >= 5}
            onClick={() => open('create')}
          >
            <Plus className='size-4' />
            {$t('analysisSchemes.new')}
          </Button>
        ) : undefined
      }
    >
      <div className='grid gap-2 sm:grid-cols-2 xl:grid-cols-3'>
        {view.schemes.map((s) => (
          <div
            key={s.id}
            data-scheme={s.id}
            className={`flex items-center gap-2 rounded-lg border p-3 ${s.id === view.schemeId ? 'border-primary bg-primary/5' : ''}`}
          >
            <button
              type='button'
              className='min-w-0 flex-1 text-left text-sm'
              disabled={disabled}
              aria-pressed={s.id === view.schemeId}
              onClick={() => select(s.id)}
            >
              <span className='block break-words font-medium'>
                {schemeName(s.name)}
              </span>
              <span className='text-xs text-muted-foreground'>
                {s.id === view.activeSchemeId
                  ? $t('analysisSchemes.active')
                  : $t('analysisSchemes.inactive')}
              </span>
            </button>
            {canCreate ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant='ghost'
                      size='icon'
                      disabled={disabled || view.schemes!.length >= 5}
                      aria-label={$t('analysisSchemes.copyNamed', {
                        0: schemeName(s.name),
                      })}
                      onClick={() => open('create', s.id)}
                    >
                      <Copy className='size-4' />
                    </Button>
                  }
                />
                <TooltipContent>
                  {$t('analysisSchemes.copyNamed', { 0: schemeName(s.name) })}
                </TooltipContent>
              </Tooltip>
            ) : null}
            {canRename ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant='ghost'
                      size='icon'
                      disabled={disabled}
                      aria-label={$t('analysisSchemes.renameNamed', {
                        0: schemeName(s.name),
                      })}
                      onClick={() => open('rename', s.id)}
                    >
                      <Pencil className='size-4' />
                    </Button>
                  }
                />
                <TooltipContent>
                  {$t('analysisSchemes.renameNamed', { 0: schemeName(s.name) })}
                </TooltipContent>
              </Tooltip>
            ) : null}
            {canActivate && s.id !== view.activeSchemeId ? (
              <Button
                variant='outline'
                size='sm'
                disabled={disabled}
                onClick={() => open('activate', s.id)}
              >
                {$t('analysisSchemes.use')}
              </Button>
            ) : null}
          </div>
        ))}
      </div>
      <p className='text-xs text-muted-foreground'>
        {$t('analysisSchemes.count', { 0: view.schemes.length })}
      </p>
      <Dialog
        open={dialog === 'create' || dialog === 'rename'}
        disablePointerDismissal
        onOpenChange={(open) => {
          if (!open) void close();
        }}
      >
        <DialogContent
          finalFocus={triggerRef}
          className='flex flex-col overflow-hidden sm:max-w-xl'
        >
          <DialogTitle>
            {dialog === 'rename'
              ? $t('analysisSchemes.renameNamed', {
                  0: schemeName(
                    view.schemes.find((s) => s.id === target)?.name,
                  ),
                })
              : target
                ? $t('analysisSchemes.copyNamed', {
                    0: schemeName(
                      view.schemes.find((s) => s.id === target)?.name,
                    ),
                  })
                : $t('analysisSchemes.new')}
          </DialogTitle>
          <DialogDescription>
            {$t(
              dialog === 'rename'
                ? 'analysisSchemes.renameHelp'
                : 'analysisSchemes.copyHelp',
            )}
          </DialogDescription>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className='flex flex-col gap-4'
          >
            <label className='flex flex-col gap-2 text-sm'>
              <span>{$t('analysisSchemes.name')} *</span>
              <Input
                autoFocus
                required
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={disabled}
                aria-invalid={Boolean(error)}
              />
              {error ? (
                <p role='alert' className='text-sm text-destructive'>
                  {error}
                </p>
              ) : null}
            </label>
            <div className='flex justify-end gap-2'>
              <Button
                variant='outline'
                disabled={disabled}
                onClick={() => void close()}
              >
                {$t('common.cancel')}
              </Button>
              <Button type='submit' disabled={disabled}>
                {disabled ? <Loader2 className='size-4 animate-spin' /> : null}
                {$t('common.save')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={dialog === 'activate'}
        onOpenChange={(open) => {
          if (!open) void close();
        }}
      >
        <AlertDialogContent finalFocus={triggerRef}>
          <AlertDialogTitle>
            {$t('analysisSchemes.useNamed', {
              0: schemeName(view.schemes.find((s) => s.id === target)?.name),
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {$t('analysisSchemes.activateHelp')}
          </AlertDialogDescription>
          {error ? (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          ) : null}
          <div className='flex justify-end gap-2'>
            <Button
              variant='outline'
              disabled={disabled}
              onClick={() => void close()}
            >
              {$t('common.cancel')}
            </Button>
            <Button disabled={disabled} onClick={() => void submit()}>
              {$t('analysisSchemes.use')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
export type RuleDraft = {
  name: string;
  source: string;
  condition: string;
  evidence: string;
};
export function AddRule({
  rule,
  view,
  disabled,
  execute,
}: {
  view: View;
  disabled: boolean;
  execute: Execute;
  rule?: Rule;
}) {
  const [open, setOpen] = useState(false),
    [fields, setFields] = useState<RuleDraft>({
      name: '',
      source: '',
      condition: '',
      evidence: '',
    }),
    [error, setError] = useMessageState(''),
    [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({}),
    [revision, setRevision] = useState('');
  const triggerRef = useRef<HTMLElement | null>(null);
  const sources = [...new Set(view.rules.map((r) => r.source))];
  const label = (source: string) =>
    view.rules.find((r) => r.source === source)?.sourceName ||
    getSourceNames()[source] ||
    source;
  const close = () => {
    if (disabled) return;
    setOpen(false);
  };
  const submit = async () => {
    const invalid = Object.fromEntries(
      ['name', 'condition', 'evidence']
        .filter((key) => !fields[key as keyof RuleDraft].trim())
        .map((key) => [key, true]),
    );
    setFieldErrors(invalid);
    if (Object.keys(invalid).length) {
      document
        .querySelector<HTMLElement>(`[name="rule-${Object.keys(invalid)[0]}"]`)
        ?.focus();
      return;
    }
    try {
      const result = await execute(rule ? 'updateRule' : 'addRule', {
        ruleId: rule?.id,
        schemeId: view.schemeId,
        expectedRevision: revision,
        rule: {
          name: fields.name,
          source: fields.source,
          condition: fields.condition,
          evidence: fields.evidence,
        },
      });
      if (result) close();
    } catch (e) {
      setError(() => errorText(e));
    }
  };
  return (
    <>
      <Button
        variant='outline'
        size='sm'
        disabled={disabled}
        onClick={() => {
          triggerRef.current = document.activeElement as HTMLElement;
          setFields(
            rule?.definition || {
              name: '',
              source: sources[0] || '',
              condition: '',
              evidence: '',
            },
          );
          setFieldErrors({});
          setError('');
          setRevision(view.revision);
          setOpen(true);
        }}
      >
        <Plus className='size-4' />
        {$t(rule ? 'common.modify' : 'analysisSchemes.addRule')}
      </Button>
      <Dialog
        open={open}
        disablePointerDismissal
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <DialogContent
          finalFocus={triggerRef}
          className='flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-w-xl'
        >
          <DialogTitle>
            {$t(rule ? 'analysisSchemes.editRule' : 'analysisSchemes.addTo', {
              0: rule?.label || schemeName(view.schemeName),
            })}
          </DialogTitle>
          {/* A rule added here has no growth to compute, so it never becomes an opportunity and is listed under
              Current situation (2026-11-17). */}
          <DialogDescription>
            {joinSentences([
              $t('analysisSchemes.ruleHelp'),
              $t('analysisSchemes.customRuleSituation'),
            ])}
          </DialogDescription>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            onInvalidCapture={(e) => {
              const element = e.target as HTMLInputElement;
              const key = element.name.replace('rule-', '');
              setFieldErrors((current) => ({
                ...current,
                [key]: true,
              }));
            }}
            className='flex min-h-0 flex-col gap-4'
          >
            <div className='min-h-0 flex flex-col gap-4 overflow-y-auto pr-1'>
              <label className='flex flex-col gap-2 text-sm'>
                <span>{$t('analysisSchemes.name')} *</span>
                <Input
                  required
                  maxLength={80}
                  name='rule-name'
                  aria-invalid={Boolean(fieldErrors.name)}
                  disabled={disabled}
                  value={fields.name}
                  onChange={(e) =>
                    setFields({ ...fields, name: e.target.value })
                  }
                />
                {fieldErrors.name ? (
                  <p role='alert' className='text-xs text-destructive'>
                    {$t('analysisSchemes.required')}
                  </p>
                ) : null}
              </label>
              <fieldset className='flex flex-col gap-2'>
                <legend className='text-sm'>
                  {$t('analysisSchemes.source')}
                </legend>
                <div className='flex flex-wrap gap-2'>
                  {sources.map((source) => (
                    <Button
                      key={source}
                      size='sm'
                      variant={
                        source === fields.source ? 'secondary' : 'outline'
                      }
                      aria-pressed={source === fields.source}
                      onClick={() => setFields({ ...fields, source })}
                    >
                      <SourceLogo source={source} size='xs' />
                      {label(source)}
                    </Button>
                  ))}
                </div>
              </fieldset>
              <label className='flex flex-col gap-2 text-sm'>
                <span>{$t('analysisSchemes.condition')} *</span>
                <Textarea
                  required
                  rows={3}
                  maxLength={2000}
                  name='rule-condition'
                  aria-invalid={Boolean(fieldErrors.condition)}
                  disabled={disabled}
                  value={fields.condition}
                  onChange={(e) =>
                    setFields({ ...fields, condition: e.target.value })
                  }
                />
                {fieldErrors.condition ? (
                  <p role='alert' className='text-xs text-destructive'>
                    {$t('analysisSchemes.required')}
                  </p>
                ) : null}
              </label>
              <label className='flex flex-col gap-2 text-sm'>
                <span>{$t('analysisSchemes.evidence')} *</span>
                <Textarea
                  required
                  rows={2}
                  maxLength={2000}
                  name='rule-evidence'
                  aria-invalid={Boolean(fieldErrors.evidence)}
                  disabled={disabled}
                  value={fields.evidence}
                  onChange={(e) =>
                    setFields({ ...fields, evidence: e.target.value })
                  }
                />
                {fieldErrors.evidence ? (
                  <p role='alert' className='text-xs text-destructive'>
                    {$t('analysisSchemes.required')}
                  </p>
                ) : null}
              </label>
              {error ? (
                <p role='alert' className='text-sm text-destructive'>
                  {error}
                </p>
              ) : null}
            </div>
            <div className='flex shrink-0 justify-end gap-2 border-t pt-4'>
              <Button variant='outline' disabled={disabled} onClick={close}>
                {$t('common.cancel')}
              </Button>
              <Button type='submit' disabled={disabled}>
                {disabled ? <Loader2 className='size-4 animate-spin' /> : null}
                {$t(rule ? 'common.save' : 'analysisSchemes.addConfirm')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
