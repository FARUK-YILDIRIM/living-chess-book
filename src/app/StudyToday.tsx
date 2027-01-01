import { recentDays, streakOf, totalOf } from '../core/studyLog';
import { NEW_PER_DAY, type StudyStep } from '../core/studyPlan';
import { useI18n } from './I18nContext';
import { Icon } from './Icon';
import { whenOf } from './LibraryBooks';
import { PopoverButton } from './MoreMenu';
import { bookTitle, type LibraryBook } from './store';
import type { StudyPlan } from './useStudyPlan';

const DAYS_SHOWN = 7;
const DAYS_JUDGED = 30;
/** After fewer answers than this, a share of them says nothing: one right answer is not `100%`. */
const MIN_JUDGED = 10;
/** Steps beyond these are counted, and not named. */
const STEPS_SHOWN = 3;

/** The last week, a mark for each day with anything done on it. */
function Week({ plan }: { plan: StudyPlan }) {
  const { t, language } = useI18n();
  const at = (day: string) => new Date(`${day}T12:00`);
  return (
    <ol className="week" aria-label={t('The last {days} days', { days: DAYS_SHOWN })}>
      {recentDays(plan.log, plan.today, DAYS_SHOWN).map(({ day, effort }) => {
        const label = t('{day}: {count} exercises', { day: at(day).toLocaleDateString(language, { weekday: 'long', day: 'numeric', month: 'long' }), count: effort });
        return (
          <li key={day} title={label} className={`${effort ? 'done' : ''}${day === plan.today ? ' now' : ''}`}>
            <span className="visually-hidden">{label}</span>
            <span className="week-mark" aria-hidden="true">
              {effort > 0 && <Icon name="check" size={14} />}
            </span>
            <span aria-hidden="true">{at(day).toLocaleDateString(language, { weekday: 'short' })}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What there is to study today over all books, and how it has gone lately. */
export function StudyToday(props: {
  plan: StudyPlan;
  /** What is left to do today, or null while the books are being looked through. */
  steps: readonly StudyStep[] | null;
  /** Saved positions that have settled in the reader's memory. */
  learned: number;
  /** When the next saved position comes back. */
  nextAt: number | null;
  /** The books with moves, and those of them that new diagrams come from. */
  books: readonly LibraryBook[];
  planned: readonly LibraryBook[];
  onPlan: (book: LibraryBook, isIn: boolean) => void;
  isBusy: boolean;
  onStart: (steps: readonly StudyStep[]) => void;
}) {
  const { plan, steps, learned, nextAt, books, planned, onPlan, isBusy, onStart } = props;
  const { t, language } = useI18n();
  const streak = streakOf(plan.log, plan.today);
  const lately = totalOf(plan.log, plan.today, DAYS_JUDGED);
  const share = (part: number, whole: number) => (part / whole).toLocaleString(language, { style: 'percent', maximumFractionDigits: 0 });
  const hasBegun = Object.keys(plan.log).length > 0;
  const facts = [
    lately.practised >= MIN_JUDGED && t('{share} remembered', { share: share(lately.known, lately.practised) }),
    lately.asked >= MIN_JUDGED && t('{share} found at the first try', { share: share(lately.found, lately.asked) }),
    learned > 0 && t('{count} settled in memory', { count: learned }),
  ].filter(Boolean);

  return (
    <section className="today" aria-labelledby="today-title">
      <div className="today-head">
        <h2 id="today-title">{t("Today's study")}</h2>
        <PopoverButton label={t('Adjust')} ariaLabel={t('Adjust the daily study')}>
          {() => (
            <div className="today-settings">
              <fieldset className="per-day">
                <legend>{t('New diagrams a day')}</legend>
                {NEW_PER_DAY.map((count) => (
                  <label key={count}>
                    <input type="radio" name="new-per-day" checked={plan.settings.newPerDay === count} onChange={() => plan.setSettings({ ...plan.settings, newPerDay: count })} />
                    <span>{count}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset>
                <legend>{t('Books they come from')}</legend>
                {books.map((book) => (
                  <label key={book.hash} className="toggle">
                    <input type="checkbox" checked={planned.includes(book)} onChange={(event) => onPlan(book, event.target.checked)} /> {bookTitle(book)}
                  </label>
                ))}
              </fieldset>
            </div>
          )}
        </PopoverButton>
      </div>

      {steps === null && <p className="facts">{t('Looking through your books…')}</p>}
      {steps !== null && steps.length > 0 && (
        <>
          <ul className="today-steps">
            {steps.slice(0, STEPS_SHOWN).map((step) => (
              <li key={`${step.hash}${step.kind}`}>
                <span className={`today-icon ${step.kind}`}>
                  <Icon name={step.kind === 'practice' ? 'repeat' : 'board'} />
                </span>
                <span>
                  <strong>{step.kind === 'practice' ? t('{count} positions to repeat', { count: step.count }) : t('{count} new diagrams', { count: step.count })}</strong>
                  <span className="facts">{step.name}</span>
                </span>
              </li>
            ))}
          </ul>
          {steps.length > STEPS_SHOWN && <p className="facts">{t('and {count} more books', { count: steps.length - STEPS_SHOWN })}</p>}
          <button type="button" className="tonal" disabled={isBusy} onClick={() => onStart(steps)}>
            {t("Start today's study")}
          </button>
        </>
      )}
      {steps !== null && steps.length === 0 && (
        <p className="today-empty">
          {hasBegun && plan.log[plan.today] ? (
            <>
              <span className="today-icon solve">
                <Icon name="check" />
              </span>
              <span>
                <strong>{t('Done for today')}</strong>
                {nextAt !== null && <span className="facts">{t('The next position comes back {when}.', { when: whenOf(nextAt, Date.now(), language) })}</span>}
              </span>
            </>
          ) : (
            <span className="facts">
              {nextAt !== null
                ? t('Nothing is due today. The next position comes back {when}.', { when: whenOf(nextAt, Date.now(), language) })
                : t('Save a position or solve a diagram, and it comes back here when it is time to see it again.')}
            </span>
          )}
        </p>
      )}

      <div className="today-lately">
        <Week plan={plan} />
        {streak > 0 && (
          <p className="streak">
            <strong>{streak}</strong> {streak === 1 ? t('day in a row') : t('days in a row')}
          </p>
        )}
      </div>
      {facts.length > 0 && (
        <p className="facts" title={t('In the last {days} days', { days: DAYS_JUDGED })}>
          {facts.join(' · ')}
        </p>
      )}
    </section>
  );
}

/** Today's study while it is under way, over the page of whichever book it has come to. */
export function PlanBar(props: { steps: readonly StudyStep[]; at: number; solved: number; isStepDone: boolean; onNext: () => void; onStop: () => void }) {
  const { steps, at, solved, isStepDone, onNext, onStop } = props;
  const { t } = useI18n();
  const step = steps[at]!;
  const next = steps[at + 1];
  return (
    <div className="plan-bar" role="status">
      <strong>{t("Today's study")}</strong>
      <span>
        {at + 1}/{steps.length} · {step.kind === 'practice' ? t('Repeating saved positions') : t('New diagrams: {solved} of {count} solved', { solved: Math.min(solved, step.count), count: step.count })}
      </span>
      {isStepDone && (
        <button type="button" className="coach-primary" onClick={onNext}>
          {!next ? t('Finish') : next.hash !== step.hash ? t('Go on in {name}', { name: next.name }) : t('Go on with new diagrams')}
        </button>
      )}
      <button type="button" className="quiet" onClick={onStop} aria-label={t("Leave today's study")} title={t("Leave today's study")}>
        ×
      </button>
    </div>
  );
}
