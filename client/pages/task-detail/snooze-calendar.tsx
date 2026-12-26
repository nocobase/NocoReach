import { parseISO } from 'date-fns';
import type { ReactElement } from 'react';
import { Calendar } from '#components/ui/calendar';
import { useDayPickerLocale } from '../day-picker-locale';
import { dayOf } from './snooze-days';

// Snooze › Pick a date's calendar. It is loaded once a date is to be picked, so react-day-picker and its locales
// stay out of the task page's first load.
export default function SnoozeCalendar({
  picked,
  from,
  onPick,
}: {
  /** The day picked, `YYYY-MM-DD`, or empty. */
  picked: string;
  /** The first day that can be picked. */
  from: Date;
  onPick: (day: string | undefined) => void;
}): ReactElement {
  const locale = useDayPickerLocale();
  return (
    <Calendar
      mode='single'
      selected={picked ? parseISO(picked) : undefined}
      onSelect={(d) => onPick(d ? dayOf(d) : undefined)}
      defaultMonth={picked ? parseISO(picked) : from}
      disabled={{ before: from }}
      showOutsideDays={false}
      locale={locale}
    />
  );
}
