import { MARKS, type Mark } from '../core/notebook';
import { Icon } from './Icon';
import type { MessageKey } from './i18n';
import { useI18n } from './I18nContext';

export const MARK_NAMES: Readonly<Record<Mark, MessageKey>> = { important: 'Important', question: 'Question', idea: 'Idea' };

/** What a pencil would put in the margin. A mark from a later version of the app shows as none. */
export function MarkSign({ mark }: { mark: Mark | undefined }) {
  const { t } = useI18n();
  if (!mark || !(mark in MARK_NAMES)) return null;
  return (
    <span className={`mark-sign ${mark}`} role="img" aria-label={t(MARK_NAMES[mark])} title={t(MARK_NAMES[mark])}>
      <Icon name={mark} size={11} />
    </span>
  );
}

/** Pressing the mark that is on takes it off. */
export function MarkPicker({ mark, onChange }: { mark: Mark | null; onChange: (mark: Mark | null) => void }) {
  const { t } = useI18n();
  return (
    <span className="mark-picker" role="group" aria-label={t('Mark')}>
      {MARKS.map((name) => (
        <button key={name} type="button" className={`mark-button ${name}`} aria-pressed={mark === name} aria-label={t(MARK_NAMES[name])} title={t(MARK_NAMES[name])} onClick={() => onChange(mark === name ? null : name)}>
          <Icon name={name} size={14} />
        </button>
      ))}
    </span>
  );
}
