import { useCallback, useEffect, useState } from 'react';
import { addToLog, dayOf, logFrom, NO_STUDY, type StudyDay, type StudyLog } from '../core/studyLog';
import { planFrom, type PlanSettings } from '../core/studyPlan';
import { readSetting, writeSetting } from './I18nContext';

const LOG = 'chess-coach.study-log';
const PLAN = 'chess-coach.study-plan';

/** What the reader did day by day, and what they want to do each day. Both are kept in this browser only. */
export function useStudyPlan() {
  const [log, setLog] = useState<StudyLog>(() => logFrom(readSetting(LOG)));
  const [settings, setSettingsState] = useState<PlanSettings>(() => planFrom(readSetting(PLAN)));
  const [today, setToday] = useState(() => dayOf(Date.now()));

  // The app can stay open past midnight, and another window can add to the log or change the plan.
  useEffect(() => {
    const refresh = () => {
      setToday(dayOf(Date.now()));
      setLog(logFrom(readSetting(LOG)));
      setSettingsState(planFrom(readSetting(PLAN)));
    };
    const timer = setInterval(refresh, 60_000);
    window.addEventListener('storage', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const record = useCallback((change: Partial<StudyDay>) => {
    const day = dayOf(Date.now());
    const next = addToLog(logFrom(readSetting(LOG)), day, change);
    writeSetting(LOG, JSON.stringify(next));
    setToday(day);
    setLog(next);
  }, []);

  const setSettings = useCallback((next: PlanSettings) => {
    writeSetting(PLAN, JSON.stringify(next));
    setSettingsState(next);
  }, []);

  return { log, today, doneToday: log[today] ?? NO_STUDY, settings, setSettings, record };
}

export type StudyPlan = ReturnType<typeof useStudyPlan>;
