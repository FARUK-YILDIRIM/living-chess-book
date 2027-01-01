import { useEffect, useRef } from 'react';
import type { MessageKey } from './i18n';
import { useI18n } from './I18nContext';

type Row = [keys: readonly string[], what: MessageKey];

/** Keys go by what is printed on them. The rest are words, which are translated. */
const GROUPS: readonly { title: MessageKey; rows: readonly Row[] }[] = [
  {
    title: 'Moving through the book',
    rows: [
      [['←', '→'], 'Previous and next move'],
      [['Home', 'End'], 'Start and end of the line'],
      [['1', '…', '9'], 'Choose between the moves the book looks at'],
      [['Esc'], 'From your own moves back to the book'],
      [['Page Up', 'Page Down'], 'Previous and next page'],
      [['+', '−'], 'Larger and smaller page'],
      [['/'], 'Search this book'],
    ],
  },
  {
    title: 'At the board',
    rows: [
      [['N'], 'Write a note on this position'],
      [['S'], 'Save this position for practice'],
      [['G'], 'Guess the move'],
      [['E'], 'Engine'],
      [['F'], 'Flip the board'],
      [['B'], 'Blindfold'],
      [['C'], 'Ask the coach'],
      [['1', '…', '4'], 'In practice, say how well you knew it'],
    ],
  },
  {
    title: 'The screen',
    rows: [
      [['T'], 'Show or hide the board beside the page'],
      [['M'], 'Show or hide the notebook beside the page'],
      [['?'], 'These shortcuts'],
    ],
  },
];

/** Every key there is, since a reader who studies for hours keeps a hand on them. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="settings shortcuts"
      aria-labelledby="shortcuts-title"
      onClose={onClose}
      // A click beside it closes it, as it holds nothing that could be lost.
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
    >
      <form method="dialog">
        <h2 id="shortcuts-title">{t('Keyboard shortcuts')}</h2>
        <div className="shortcut-groups">
          {GROUPS.map(({ title, rows }) => (
            <section key={title}>
              <h3>{t(title)}</h3>
              <dl>
                {rows.map(([keys, what]) => (
                  <div key={what}>
                    <dt>
                      {keys.map((key) => (key === '…' ? <span key={key}>…</span> : <kbd key={key}>{key}</kbd>))}
                    </dt>
                    <dd>{t(what)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p className="hint">{t('Draw arrows and circles on the board with the right mouse button. A note keeps them.')}</p>
        <div className="settings-actions">
          <button type="submit" autoFocus>
            {t('Close')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
