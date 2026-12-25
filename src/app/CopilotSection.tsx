import { useEffect } from 'react';
import { COPILOT_API, COPILOT_USAGE_URL, GITHUB_ACCESS_URL, GITHUB_CODE_URL, type CopilotModel, type CopilotProgramStatus } from '../llm/copilotProtocol';
import { COPILOT_PLAN } from '../llm/settings';
import { useI18n } from './I18nContext';
import type { AiSettingsControl } from './useAiSettings';
import { usePlanModels } from './usePlanAccount';

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

/** Asks before GitHub's own program is downloaded, and shows how far it has come. */
function ProgramDownload({ program, onDownload, onCancel }: { program: CopilotProgramStatus; onDownload: () => void; onCancel: () => void }) {
  const { t, tm } = useI18n();
  const { page, bytes, received, problem } = program;
  const percent = received === null ? 0 : Math.floor((received / bytes) * 100);
  const progress = percent < 100 ? t('Downloading the program: {percent}%', { percent }) : t('Checking and unpacking the program.');

  return (
    <>
      <p className="hint">
        {t("This plan needs a program of GitHub's own, which does not come with this app. It is downloaded once, from npm, where GitHub publishes it: about {size} MB, and 300 MB on your disk. Nothing about you or your books goes with the request. The program has licences of its own.", {
          size: megabytes(bytes),
        })}{' '}
        <a href={page} target="_blank" rel="noreferrer">
          {t('See it at npm')}
        </a>
      </p>
      {received === null ? (
        <div className="chatgpt-actions">
          <button type="button" onClick={onDownload}>
            {t("Download GitHub's program")}
          </button>
        </div>
      ) : (
        <div className="program-download">
          <p className="hint">{progress}</p>
          <progress max={bytes} value={received} aria-label={t("Download GitHub's program")} />
          <button type="button" className="quiet" onClick={onCancel}>
            {t('Cancel')}
          </button>
        </div>
      )}
      {problem && (
        <p className="fix-problem" role="alert">
          {tm(problem)}
        </p>
      )}
    </>
  );
}

/** Connects a GitHub Copilot plan, with a code the reader types at GitHub. */
export function CopilotSection({ ai }: { ai: AiSettingsControl }) {
  const { t, tm } = useI18n();
  const { settings, change, copilot } = ai;
  const { status, needsProgram, download, cancelDownload, signIn, cancelSignIn, signOut, refresh } = copilot;
  const { models, modelProblem } = usePlanModels<CopilotModel>(COPILOT_API, status.isSignedIn && !needsProgram ? (status.account ?? '') : null);
  const selected = settings.otherModels[COPILOT_PLAN] ?? '';

  // A sign-in can end at any time, and this is where a reader comes to check.
  useEffect(refresh, [refresh]);

  // A saved model the account no longer offers would only fail later.
  useEffect(() => {
    if (!models.length || models.some((model) => model.id === selected)) return;
    change({ otherModels: { ...settings.otherModels, [COPILOT_PLAN]: models[0]!.id } });
  }, [models, selected, settings.otherModels, change]);

  const copyCode = () => {
    // The code is on screen too, so a refusal costs the reader only some typing.
    if (status.code) void navigator.clipboard?.writeText(status.code).catch(() => {});
  };

  return (
    <div className="chatgpt-card">
      <p>
        <strong>{t('Use your GitHub Copilot plan')}</strong>
      </p>

      {!status.isOffered && <p className="hint">{t("This needs the app's local helper, which runs in the desktop app, or when the app is started with npm run dev.")}</p>}

      {status.isOffered && !status.isSignedIn && !status.code && (
        <p className="hint">{t('Use AI reading and the coach with what your GitHub Copilot plan includes, with no API key. The app asks GitHub for no access to your repositories.')}</p>
      )}

      {status.isOffered && status.program && needsProgram && <ProgramDownload program={status.program} onDownload={download} onCancel={cancelDownload} />}

      {status.isOffered && !needsProgram && !status.isSignedIn && !status.code && (
        <div className="chatgpt-actions">
          <button type="button" onClick={signIn}>
            {t('Continue with GitHub')}
          </button>
          {status.program && (
            <button type="button" className="quiet" onClick={signOut}>
              {t("Delete GitHub's program")}
            </button>
          )}
        </div>
      )}

      {status.code && (
        <>
          <p className="hint">{t('Type this code on the page that GitHub opens, then come back here.')}</p>
          <p className="sign-in-code">{status.code}</p>
          <div className="chatgpt-actions">
            <a href={GITHUB_CODE_URL} target="_blank" rel="noreferrer" onClick={copyCode}>
              {t('Copy the code and open GitHub')}
            </a>
            <button type="button" className="quiet" onClick={cancelSignIn}>
              {t('Cancel')}
            </button>
          </div>
        </>
      )}

      {status.isSignedIn && (
        <>
          <p className="hint">{status.login ? t('Connected as {email}.', { email: status.login }) : t('Connected.')}</p>
          {!needsProgram && (
            <label className="field">
              {t('Model, which must be able to read images')}
              <select value={selected} disabled={!models.length} onChange={(event) => change({ otherModels: { ...settings.otherModels, [COPILOT_PLAN]: event.target.value } })}>
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {modelProblem && <p className="fix-problem">{tm(modelProblem)}</p>}
          <div className="chatgpt-actions">
            <a href={COPILOT_USAGE_URL} target="_blank" rel="noreferrer">
              {t('Manage usage')}
            </a>
            <button type="button" className="quiet" onClick={signOut}>
              {t('Sign out')}
            </button>
          </div>
          <p className="hint">
            {status.program ? t("Signing out forgets the sign-in on this computer, and deletes GitHub's program.") : t('Signing out forgets the sign-in on this computer.')}{' '}
            <a href={GITHUB_ACCESS_URL} target="_blank" rel="noreferrer">
              {t('Take back access at GitHub')}
            </a>
          </p>
        </>
      )}

      {status.problem && (
        <p className="fix-problem" role="alert">
          {tm(status.problem)}
        </p>
      )}
    </div>
  );
}
