import { useState, type ReactNode } from 'react';
import { Button } from '#components/ui/button';
import { $t } from '#i18n';

const batchSize = 30;

/** Keep lane counts and queue positions global while mounting only the cards the reader asks for. */
export function TaskBatch<T>({
  items,
  render,
  ordered = false,
}: {
  items: readonly T[];
  render: (item: T, index: number) => ReactNode;
  ordered?: boolean;
}) {
  const [limit, setLimit] = useState(batchSize);
  const cards = items.slice(0, limit).map(render);
  return (
    <>
      {ordered ? (
        <ol className='m-0 flex list-none flex-col gap-1 p-0'>{cards}</ol>
      ) : (
        cards
      )}
      {limit < items.length && (
        <Button
          variant='ghost'
          size='sm'
          onClick={() => setLimit((n) => n + batchSize)}
        >
          {$t('messages.showMore', {
            0: Math.min(batchSize, items.length - limit),
          })}
        </Button>
      )}
    </>
  );
}
