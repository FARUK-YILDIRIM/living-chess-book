import { useEffect, useRef } from 'react';
import { titleFromFile } from '../core/library';
import { useI18n } from './I18nContext';

/**
 * How to analyze a book that is being added. The app's own reading always runs first, since AI reading
 * starts from its diagrams and its doubts, and only then is the exact cost known. See ADR-0019.
 */
export function AnalysisChoice(props: { file: File; aiDestination: string | null; onChoose: (wantsAi: boolean) => void; onCancel: () => void; onSettings: () => void }) {
  const { file, aiDestination, onChoose, onCancel, onSettings } = props;
  const { t, tm } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="settings analysis-choice" aria-labelledby="analysis-choice-title" onClose={onCancel}>
      <h2 id="analysis-choice-title">{t('How should this book be read?')}</h2>
      <p className="hint">{titleFromFile(file.name.replace(/\.pdf$/i, ''))}</p>
      <button type="button" className="choice" autoFocus onClick={() => onChoose(false)}>
        <strong>{t('Quick, and free')}</strong>
        <span>{t('Read on this computer in a few minutes, and nothing leaves it. Nearly all moves come out right in a digital book. In a scanned one fewer do, and those in doubt are marked for you to check.')}</span>
      </button>
      <button type="button" className="choice" disabled={!aiDestination} onClick={() => onChoose(true)}>
        <strong>{t('With AI, more accurate and paid')}</strong>
        <span>
          {aiDestination
            ? t('The same quick reading first, and then the lines of moves are read again by {destination}, which helps most with scanned books. The exact cost and time are shown after the first reading, and nothing is sent before you agree. Only for a book you may share this way.', { destination: tm(aiDestination) })
            : t('This needs an AI provider, chosen in Settings.')}
        </span>
      </button>
      <div className="settings-actions">
        {!aiDestination && (
          <button type="button" className="quiet" onClick={onSettings}>
            {t('Open Settings')}
          </button>
        )}
        <button type="button" className="quiet" onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </dialog>
  );
}
