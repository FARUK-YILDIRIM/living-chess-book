import { Chess } from 'chess.js';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { RawBook } from '../analysis/analyzeBook';
import type { LineMove } from '../core/uci';
import { annotate, bookAnchor, nodeOfEntry, ownLineText, startNode, writtenBeside, type BoardPlace } from '../core/annotatedLine';
import { roomForSmallBoard } from '../core/columns';
import { findSavedPosition, highlightsOnPage, moveLabel, notebookToMarkdown, resolveAnchor, samePosition, type Anchor, type NotebookEntry } from '../core/notebook';
import { movesOf, ownFen, ownLastMove, ownLineOf, playAlong, sansOf, standAt, writeAlone, type OwnLine } from '../core/ownLine';
import { bookToPgn, lineToPgn, type PgnNames } from '../core/pgn';
import type { PositionHit } from '../core/positions';
import { GRADES, type Grade } from '../core/repetition';
import type { StudyStep } from '../core/studyPlan';
import { bookMovesFrom, chapterProgress, diagramKey, nextUnsolved, solvableDiagrams, type Chapter, type MoveJudgement } from '../core/guess';
import { dueEntries } from '../core/repetition';
import {
  correctDiagram,
  correctMove,
  diagramFen,
  dismissReview,
  findBookLine,
  INITIAL_FEN,
  isSeenFromBlack,
  moveAt,
  numberOffsetAt,
  placeIn,
  previousMove,
  setDiagramSide,
  startFenOf,
  type BookPlace,
} from '../core/overlay';
import type { BookOverlay, Box, MoveNode, ReviewItem, Word } from '../core/types';
import { relabelCluster, type Calibration } from '../vision/classifySquares';
import { Board, type Promotion } from './Board';
import { AiPanel } from './AiPanel';
import { BoardControls, BoardHead } from './BoardTools';
import { EMPTY_BOARD, type BoardState } from './boardState';
import { ColumnEdge } from './ColumnEdge';
import { CoachDock } from './CoachDock';
import { isKnownMessage } from './i18n';
import { readSetting, useI18n, writeSetting } from './I18nContext';
import { Icon } from './Icon';
import { MoreMenu, PopoverButton } from './MoreMenu';
import { MoveList } from './MoveList';
import { NotebookPanel, type PlayedMove } from './NotebookPanel';
import { PreparationBar } from './PreparationBar';
import type { Progress } from './preparation';
import { hashBytes, openPdf, readBook, readChapters, readPageText, renderCover, renderJob, readWords, runAnalysis } from './bookLoader';
import { diagramName } from './diagramName';
import { Library } from './Library';
import { PositionFinder, PositionTools } from './PositionTools';
import { SearchBox, type FoundText } from './SearchBox';
import { PlanBar } from './StudyToday';
import { useStudyPlan } from './useStudyPlan';
import { SettingsDialog } from './SettingsDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { SmallBoard } from './SmallBoard';
import { addBook, bookTitle, canRetryAnalysis, loadBookBytes, markAnalysisRetried, loadOverlay, openedBook, lastPlaceOf, refreshCover, rememberPage, rememberPlace, saveOverlay, storedTitle } from './store';
import { useAiSettings } from './useAiSettings';
import { useCoach, type CoachMoment } from './useCoach';
import { useColumns } from './useColumns';
import { useEngine, type EngineState } from './useEngine';
import { useGuessMode } from './useGuessMode';
import { useNotebook } from './useNotebook';
import { useOwnLines } from './useOwnLines';
import { usePageTurning } from './usePageTurning';
import { useReviewMode, type ReviewMode } from './useReviewMode';
import { BookMap, GuessBar, NextStep, ReviewBar } from './StudyTools';
import { DEFAULT_ENGINE_SETTINGS, EnginePanel, EvalBar, type EngineSettings } from './EnginePanel';
import { threatFen } from '../core/engineView';
import { isDiagramDoubtful, liveDiagram } from '../core/pageBoard';
import { analysisFromFile, analysisToFile, notebookFromFile, notebookToFile, readerCorrections, type ImportedAnalysis } from '../core/sharing';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { PageView, type Noted } from './PageView';
import { DiagramEditPanel, DoubtBar, PiecesPanel, ReviewPanel } from './Panels';


const ENGINE_ON = 'chess-coach.engine-on';
const ENGINE_SETTINGS = 'chess-coach.engine-settings';

function readEngineSettings(): EngineSettings {
  try {
    const stored = JSON.parse(readSetting(ENGINE_SETTINGS) ?? 'null') as Partial<EngineSettings> | null;
    const merged = { ...DEFAULT_ENGINE_SETTINGS, ...(stored ?? {}) };
    return { ...merged, lines: [1, 3, 5].includes(merged.lines) ? merged.lines : DEFAULT_ENGINE_SETTINGS.lines };
  } catch {
    return DEFAULT_ENGINE_SETTINGS;
  }
}
const BOARD_FLIPPED = 'chess-coach.board-flipped';
const NOTEBOOK_HIDDEN = 'chess-coach.notebook-hidden';
const PAGE_ZOOM = 'chess-coach.page-zoom';
const BOARD_HIDDEN = 'chess-coach.board-hidden';
const PAGE_BOARD = 'chess-coach.page-board';
const BLINDFOLD = 'chess-coach.blindfold';
/** The first shows the whole page. The others are times the width of the page's column. */
const ZOOMS = ['fit', 1, 1.25, 1.5, 2] as const;

type Tab = 'moves' | 'review' | 'pieces' | 'ai';

/** From this width there is room for the page, the board and the notebook side by side. */
const ROOMY_QUERY = '(min-width: 1100px)';
/** Up to this width there is no room for two of them, and they stand one above the other, as the styles have it. */
const STACKED_QUERY = '(max-width: 760px)';

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

function downloadText(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

const HINT_SEEN = 'chess-coach.hint-seen';
const RESULT_SHOWN_MS = 8000;

interface OpenBook {
  name: string;
  hash: string;
  pdf: PDFDocumentProxy;
}

const PAGE_SAVE_DELAY_MS = 500;
/** Doubts above this share of the moves read make AI reading worth suggesting. */
const AI_SUGGESTION_SHARE = 0.05;

export function App() {
  const { t, tm, language } = useI18n();
  const [book, setBook] = useState<OpenBook | null>(null);
  const [overlay, setOverlay] = useState<BookOverlay | null>(null);
  const [raw, setRaw] = useState<RawBook | null>(null);
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [calibrationDirty, setCalibrationDirty] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [board, setBoard] = useState<BoardState>(EMPTY_BOARD);
  const [tab, setTab] = useState<Tab>('moves');
  const [showSideLines, setShowSideLines] = useState(true);
  /** A new analysis replaces the reader's corrections, so it asks first. */
  const [pendingReplace, setPendingReplace] = useState<(() => void) | null>(null);
  const [analysisRun, setAnalysisRun] = useState(0);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  /** The book whose reader chose AI reading as they added it, which opens once the first reading is done. */
  const [aiChoice, setAiChoice] = useState<{ hash: string; id: number } | null>(null);
  /** A book the app read with many doubts, for which AI reading is worth suggesting. */
  const [suggestAi, setSuggestAi] = useState(false);
  const [hasSeenHint, setHasSeenHint] = useState(() => readSetting(HINT_SEEN) === 'yes');
  /** The number of moves just found, shown for a moment as the result. */
  const [foundMoves, setFoundMoves] = useState<number | null>(null);
  /** Asks before a book that is still being prepared is left. `then` is what the reader wanted to do next. */
  const [leaving, setLeaving] = useState<{ then?: () => void } | null>(null);
  const ai = useAiSettings();
  const refreshChatGpt = ai.chatGpt.refresh;
  const refreshCopilot = ai.copilot.refresh;
  const refreshPlans = useCallback(() => {
    refreshChatGpt();
    refreshCopilot();
  }, [refreshChatGpt, refreshCopilot]);
  const notebook = useNotebook(book?.hash ?? null);
  const isWide = useMediaQuery(ROOMY_QUERY);
  const hasColumns = !useMediaQuery(STACKED_QUERY);
  const [isBoardOpen, setIsBoardOpen] = useState(() => readSetting(BOARD_HIDDEN) !== 'yes');
  /** The notebook can have a column of its own. Otherwise it opens over the page. */
  const hasRoomForNotes = isWide || (hasColumns && !isBoardOpen);
  const [isNotebookOpen, setIsNotebookOpen] = useState(() => hasRoomForNotes && readSetting(NOTEBOOK_HIDDEN) !== 'yes');
  const [isCoachOpen, setIsCoachOpen] = useState(false);
  const isFixing = tab !== 'moves';
  /** The place being checked. */
  const [reviewMark, setReviewMark] = useState<ReviewItem | null>(null);
  /** A diagram the reader chose to correct from the board, shown instead of the Check list. */
  const [editedDiagramId, setEditedDiagramId] = useState<string | null>(null);
  /** Fixing the reading walks through the book, and closing it goes back to where the reader was. */
  const placeBeforeFixing = useRef<{ page: number; board: BoardState } | null>(null);
  const [isFlipped, setIsFlipped] = useState(() => readSetting(BOARD_FLIPPED) === 'yes');
  const [zoomStep, setZoomStep] = useState(() => {
    const stored = ZOOMS.findIndex((zoom) => String(zoom) === readSetting(PAGE_ZOOM));
    return stored === -1 ? 0 : stored;
  });
  /** Whether a diagram becomes a live board on the page itself, beside showing on the board at the side. */
  const [isPageBoardWanted, setIsPageBoardWanted] = useState(() => readSetting(PAGE_BOARD) !== 'no');
  const [isEngineWanted, setIsEngineWanted] = useState(() => readSetting(ENGINE_ON) === 'yes');
  const [engineSettings, setEngineSettingsState] = useState(readEngineSettings);
  const setEngineSettings = useCallback((next: EngineSettings) => {
    setEngineSettingsState(next);
    writeSetting(ENGINE_SETTINGS, JSON.stringify(next));
  }, []);
  const [isThreat, setIsThreat] = useState(false);
  /** In hint mode, the position whose moves the reader asked to see. */
  const [revealedFen, setRevealedFen] = useState<string | null>(null);
  /** What the reader drew on the board, for as long as it shows the same position. */
  const [drawing, setDrawing] = useState<{ fen: string; drawn: readonly string[] } | null>(null);
  /** Most of the board on the page is in view. */
  const [isPageBoardSeen, setIsPageBoardSeen] = useState(true);
  /** The reader has closed the small board. It comes back with whatever they do next at the board. */
  const [isSmallBoardAway, setIsSmallBoardAway] = useState(false);
  const [smallBoardX, setSmallBoardX] = useState(0);
  const isBackWhereLeft = useRef(false);
  useEffect(() => {
    // Where the reader left off last time is no move they have just asked to see.
    setIsSmallBoardAway(isBackWhereLeft.current);
    isBackWhereLeft.current = false;
  }, [board]);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  /** A line pointed at in the engine's panel, shown on the board without being played. */
  const [preview, setPreview] = useState<{ fen: string; lastMove: [string, string] } | null>(null);
  const [coachPrefill, setCoachPrefill] = useState<{ text: string; id: number } | null>(null);
  const [boardReset, setBoardReset] = useState(0);
  const [isBlindfold, setIsBlindfold] = useState(() => readSetting(BLINDFOLD) === 'yes');
  const changeBlindfold = useCallback((isOn: boolean) => {
    setIsBlindfold(isOn);
    writeSetting(BLINDFOLD, isOn ? 'yes' : 'no');
  }, []);
  /** Whether the row of things to do with the position is out, and whether it is being looked up in other books. */
  const [isPositionOpen, setIsPositionOpen] = useState(false);
  const [isFinding, setIsFinding] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [foundText, setFoundText] = useState<FoundText | null>(null);
  const study = useStudyPlan();
  /** Today's study while it is under way. It goes from book to book, so no book holds it. */
  const [planRun, setPlanRun] = useState<{ steps: readonly StudyStep[]; at: number; solved: number } | null>(null);
  /** The part of it to start once its book is open. */
  const [pendingStep, setPendingStep] = useState<StudyStep | null>(null);

  /** Only the latest request may touch the screen. Anything older has been cancelled. */
  const request = useRef<AbortController | null>(null);
  const wordCache = useRef<{ hash: string; pages: Word[][] } | null>(null);
  const pageRef = useRef(0);
  pageRef.current = page;
  const bookRef = useRef<OpenBook | null>(null);
  bookRef.current = book;
  /** Where the reader was reading when practice began, which leaving it goes back to. */
  const placeBeforePractice = useRef<{ page: number; board: BoardState } | null>(null);

  const dismissHint = useCallback(() => {
    setHasSeenHint(true);
    writeSetting(HINT_SEEN, 'yes');
  }, []);

  const beginRequest = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    return controller;
  }, []);

  const closeBook = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setLeaving(null);
    // Today's study goes on in another book only when it opens that one itself.
    setPlanRun(null);
    setPendingStep(null);
    setTab('moves');
    placeBeforeFixing.current = null;
    setFoundMoves(null);
    setProgress(null);
    setPendingReplace(null);
    setOverlay(null);
    setRaw(null);
    setCalibration(null);
    setError(null);
    setNotice(null);
    setIsSearchOpen(false);
    setFoundText(null);
    setIsFinding(false);
    setDrawing(null);
    const current = bookRef.current;
    if (current) {
      // The delayed save below is cancelled with the book, so this one must not wait.
      void rememberPage(current.hash, placeBeforePractice.current?.page ?? pageRef.current).catch(() => {});
      void current.pdf.loadingTask.destroy();
    }
    setBook(null);
  }, []);

  const analyze = useCallback(
    async (target: OpenBook, givenCalibration?: Calibration, givenRaw?: RawBook): Promise<boolean> => {
      const controller = beginRequest();
      const { signal } = controller;
      setError(null);
      setFoundMoves(null);
      setProgress({ stage: 'reading', share: 0 });
      const report = (next: Progress) => {
        if (!signal.aborted) setProgress(next);
      };
      try {
        const source = givenRaw ?? (await readBook(target.pdf, target.hash, report, signal));
        if (signal.aborted) return false;
        setRaw(source);
        const result = await runAnalysis(source, givenCalibration, report, signal);
        if (signal.aborted) return false;
        setCalibration(result.calibration);
        setCalibrationDirty(false);
        setOverlay(result.overlay);
        setFoundMoves(result.overlay.moves.length);
        setAnalysisRun((run) => run + 1);
        setBoard(EMPTY_BOARD);
        await saveOverlay(result.overlay);
        return true;
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error && isKnownMessage(cause.message) ? cause.message : 'The analysis stopped unexpectedly.');
        return false;
      } finally {
        if (!signal.aborted) setProgress(null);
      }
    },
    [beginRequest],
  );

  /** Opens a book from wherever `load` gets it. A known hash means it came from the library. */
  const openBook = useCallback(
    async (load: () => Promise<{ bytes: Uint8Array; name: string; hash?: string }>, wantsAi = false, target?: { page: number; place: BookPlace }) => {
      setError(null);
      setNotice(null);
      setSuggestAi(false);
      const controller = beginRequest();
      try {
        setProgress({ stage: 'opening', share: 0 });
        const { bytes, name, hash: knownHash } = await load();
        const hash = knownHash ?? (await hashBytes(bytes));
        const pdf = await openPdf(bytes);
        if (controller.signal.aborted) {
          void pdf.loadingTask.destroy();
          return;
        }
        // A book goes by the name it has in the library, whatever its file is called now.
        const opened: OpenBook = { name: (await storedTitle(hash).catch(() => null)) ?? bookTitle({ name }), hash, pdf };

        // A book that cannot be kept can still be read, this once.
        let startPage = await openedBook(hash).catch(() => null);
        // Read before the book shows, as the board's empty start would soon be saved over it.
        const lastPlace = await lastPlaceOf(hash).catch(() => null);
        if (startPage === null && !knownHash) {
          try {
            await addBook({ hash, name, pageCount: pdf.numPages, ...(await renderCover(pdf)) }, bytes);
            startPage = 0;
          } catch {
            setNotice('This book could not be added to your library, so you will need to choose the file again next time.');
          }
        }
        if (controller.signal.aborted) {
          void pdf.loadingTask.destroy();
          return;
        }

        void refreshCover(hash, () => renderCover(pdf)).catch(() => {});
        setBook(opened);
        setPage(Math.min(target?.page ?? startPage ?? 0, pdf.numPages - 1));
        setBoard(EMPTY_BOARD);
        setCalibration(null);
        setRaw(null);

        const stored = await loadOverlay(hash);
        if (controller.signal.aborted) return;
        if (stored) {
          setOverlay(stored);
          const wanted = target?.place ?? lastPlace;
          const place = wanted && placeIn(stored, wanted);
          const move = place?.moveId ? stored.moves.find((m) => m.id === place.moveId) : undefined;
          if (place) {
            isBackWhereLeft.current = true;
            setBoard({ ...place, own: null, lastMove: move ? lastMoveOf(stored, move) : undefined });
          }
          setProgress(null);
          // Every diagram impossible and no moves means the reading failed. A corrected diagram
          // would not look like this, so nothing of the reader's is lost by trying once more.
          const hasFailed = stored.moves.length === 0 && stored.diagrams.length > 0 && stored.diagrams.every((d) => d.issues.length > 0);
          if (hasFailed && (await canRetryAnalysis(hash).catch(() => false)) && !controller.signal.aborted) {
            if (await analyze(opened)) await markAnalysisRetried(hash).catch(() => {});
          }
        } else {
          setOverlay(null);
          // A finished analysis is the newest request, though it has replaced this one's.
          if ((await analyze(opened)) && !wantsAi) setSuggestAi(true);
        }
        // Still this book, and not one opened or closed meanwhile.
        if (wantsAi && bookRef.current?.hash === hash) setAiChoice({ hash, id: Date.now() });
      } catch (cause) {
        if (controller.signal.aborted) return;
        setProgress(null);
        setPlanRun(null);
        setPendingStep(null);
        setError(cause instanceof Error && isKnownMessage(cause.message) ? cause.message : 'This PDF could not be opened.');
      }
    },
    [analyze, beginRequest],
  );

  const openFile = useCallback(
    (file: File, wantsAi: boolean) => {
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
        setError('Please choose a PDF file.');
        return;
      }
      void openBook(
        async () => ({
          bytes: new Uint8Array(await file.arrayBuffer()),
          name: file.name.replace(/\.pdf$/i, ''),
        }),
        wantsAi,
      );
    },
    [openBook],
  );

  const openSample = useCallback(() => {
    void openBook(async () => {
      const response = await fetch(`${import.meta.env.BASE_URL}sample-book.pdf`).catch(() => null);
      if (!response?.ok) throw new Error('The sample book could not be loaded.');
      return { bytes: new Uint8Array(await response.arrayBuffer()), name: t('Sample book') };
    });
  }, [openBook, t]);

  const openStored = useCallback(
    (hash: string, name: string, target?: { page: number; place: BookPlace }) => {
      void openBook(
        async () => {
          const bytes = await loadBookBytes(hash);
          if (!bytes) throw new Error('The copy of this book is gone. Remove it, then open the file again.');
          return { bytes, name, hash };
        },
        false,
        target,
      );
    },
    [openBook],
  );

  useEffect(() => {
    if (!book) return;
    const timer = setTimeout(() => void rememberPage(book.hash, page).catch(() => {}), PAGE_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [book, page]);

  useEffect(() => {
    if (foundMoves === null) return;
    const timer = setTimeout(() => setFoundMoves(null), RESULT_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [foundMoves]);

  // Closing the window would throw the work away as well, so the browser asks first.
  const isPreparing = Boolean(book && progress && progress.stage !== 'opening');
  useEffect(() => {
    if (!isPreparing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isPreparing]);

  const update = useCallback((next: BookOverlay) => {
    setOverlay(next);
    void saveOverlay(next).catch(() => setError('Your corrections could not be saved.'));
  }, []);

  const moveById = useCallback((id: string | null) => overlay?.moves.find((m) => m.id === id) ?? null, [overlay]);
  const currentMove = moveById(board.moveId);

  const place = useMemo<BoardPlace>(() => ({ moveId: board.moveId, diagramId: board.diagramId, ...(board.startOf ? { startOf: board.startOf } : {}) }), [board.moveId, board.diagramId, board.startOf]);
  /** The board's place in a line. A diagram in the middle of a game stands at the move that leads to it. */
  const standing = useMemo(() => (overlay ? moveAt(overlay, place) : null), [overlay, place]);
  /** It stays in sight when the board has gone back to where it starts. */
  const lineFrom = standing?.id ?? board.startOf ?? null;
  const line = useMemo<MoveNode[]>(() => (overlay && lineFrom ? findBookLine(overlay, lineFrom) : []), [overlay, lineFrom]);
  const isPrintedFromBlack = useMemo(() => Boolean(overlay && isSeenFromBlack(overlay, place)), [overlay, place]);

  const bookFenNow = currentMove?.fen ?? (overlay && board.diagramId ? diagramFen(overlay, board.diagramId) : null);
  const bookFen = bookFenNow ?? INITIAL_FEN;
  const isExploring = board.own !== null;
  const fen = board.own ? ownFen(board.own) : bookFen;
  const lastMove = board.own ? ownLastMove(board.own) : board.lastMove;

  /** Brings the place on the board into view on the page, also where the reader had gone away from it by scrolling. */
  const [asked, setAsked] = useState(0);
  const askForPlace = useCallback(() => setAsked((count) => count + 1), []);

  /** For a move played by hand. The page stays, as the book can print the move anywhere, also among its solutions. */
  const followTo = useCallback((move: MoveNode) => setBoard({ moveId: move.id, diagramId: move.diagramId, own: null, lastMove: lastMoveOf(overlay, move) }), [overlay]);
  const goToMove = useCallback(
    (move: MoveNode) => {
      followTo(move);
      setPage(move.page);
      askForPlace();
    },
    [followTo, askForPlace],
  );

  const resetBoard = useCallback(() => setBoardReset((count) => count + 1), []);
  const leaveExploring = useCallback(() => setBoard((b) => ({ ...b, own: null })), []);
  const engineRef = useRef<EngineState | null>(null);
  const judgeMove = useCallback(
    (target: string, readerUci: string, bookSan: string): Promise<MoveJudgement | null> =>
      engineRef.current ? engineRef.current.judgeMove(target, readerUci, bookSan) : Promise.resolve(null),
    [],
  );
  const recordStudy = study.record;
  const onSolved = useCallback(
    (diagramId: string) => {
      const diagram = overlay?.diagrams.find((d) => d.id === diagramId);
      if (!diagram || notebook.solved?.includes(diagramKey(diagram))) return;
      notebook.markSolved(diagramKey(diagram));
      recordStudy({ solved: 1 });
      setPlanRun((run) => (run ? { ...run, solved: run.solved + 1 } : run));
    },
    [overlay, notebook, recordStudy],
  );
  const onAnswered = useCallback((wasFirstTry: boolean) => recordStudy({ asked: 1, found: wasFirstTry ? 1 : 0 }), [recordStudy]);
  const onGraded = useCallback((grade: Grade) => recordStudy({ practised: 1, known: grade === 'again' ? 0 : 1 }), [recordStudy]);
  const anchorRef = useRef<Anchor | null>(null);
  const onMissed = useCallback(() => {
    const here = anchorRef.current;
    // The book's own position, where the move was missed, and not moves being tried or the page on screen.
    return here ? notebook.addMissed({ ...here, fen: here.bookFen, page: here.bookPage ?? here.page }) : Promise.resolve(false);
  }, [notebook]);
  const guess = useGuessMode({ overlay, fen, bookFen: bookFenNow, isExploring, place, goToMove, resetBoard, leaveExploring, judgeMove, onMissed, onSolved, onAnswered });
  const [isPractising, setIsPractising] = useState(false);
  // What these are about happens at the board, so they bring it back for as long as they last.
  const needsBoard = guess.isOn || isPractising || isFixing;
  const isBoardShown = isBoardOpen || needsBoard;
  // It would give away the moves being worked out. With the board's column closed there is nobody to think for.
  const isEngineShown = Boolean(book) && isEngineWanted && isBoardShown && !guess.isOn && !isPractising;
  const threatPosition = useMemo(() => threatFen(fen), [fen]);
  const isThreatShown = isThreat && threatPosition !== null;
  const engineFen = isThreatShown ? threatPosition : fen;
  const engine = useEngine(engineFen, isEngineShown, { lines: engineSettings.lines, strong: engineSettings.strong });
  useEffect(() => setPreview(null), [fen, isEngineShown]);
  engineRef.current = engine;

  // A question asked before this may name moves, or get an answer that shows what is being worked out.
  const isGuessingNow = guess.isOn;
  const stopCoachRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (isGuessingNow) stopCoachRef.current?.();
  }, [isGuessingNow]);

  const stopGuessing = guess.stop;
  useEffect(() => {
    if (!book) stopGuessing();
  }, [book, stopGuessing]);

  const shownLine = useMemo(() => {
    if (!guess.isOn && !isPractising) return line;
    const index = line.findIndex((m) => m.id === standing?.id);
    return line.slice(0, index + 1);
  }, [guess.isOn, isPractising, line, standing]);

  const ownLines = useOwnLines({
    bookHash: book?.hash ?? null,
    overlay: overlay ?? EMPTY_OVERLAY,
    board,
    setBoard,
    bookFen,
    page,
    isRemembered: !isPractising,
    followTo,
    resetBoard,
    keepLine: notebook.keepLine,
  });

  const toggleFlip = useCallback(() => {
    setIsFlipped((flipped) => {
      writeSetting(BOARD_FLIPPED, flipped ? 'no' : 'yes');
      return !flipped;
    });
  }, []);

  const changeZoom = useCallback((change: number) => {
    setZoomStep((step) => {
      const next = Math.min(ZOOMS.length - 1, Math.max(0, step + change));
      writeSetting(PAGE_ZOOM, String(ZOOMS[next]));
      return next;
    });
  }, []);

  const openFixing = () => {
    placeBeforeFixing.current = { page, board };
    setTab('review');
    setEditedDiagramId(null);
  };

  const closeFixing = useCallback(() => {
    setTab('moves');
    setEditedDiagramId(null);
    const before = placeBeforeFixing.current;
    placeBeforeFixing.current = null;
    if (!before) return;
    setPage(before.page);
    setBoard(before.board);
  }, []);

  /** Leaves fixing where it is, for something the reader wants to do with what is on screen. */
  const showNotebook = useCallback(() => {
    setTab('moves');
    setEditedDiagramId(null);
    placeBeforeFixing.current = null;
    setIsNotebookOpen(true);
  }, []);

  /** Whether the diagram's editor was opened from the Check list, which it then goes back to. */
  const isDiagramFromList = useRef(false);
  const fixDiagram = (diagramId: string) => {
    const diagram = overlay?.diagrams.find((d) => d.id === diagramId);
    if (!diagram) return;
    isDiagramFromList.current = tab === 'review';
    if (!isFixing) placeBeforeFixing.current = { page, board };
    setTab('review');
    setEditedDiagramId(diagramId);
    setPage(diagram.page);
    setBoard({ moveId: null, diagramId, own: null });
  };

  /** After a save, or a move elsewhere: the reader stays where they are, to see the board it gives. */
  const leaveDiagramEditor = useCallback(() => {
    setEditedDiagramId(null);
    if (isDiagramFromList.current) return;
    setTab('moves');
    placeBeforeFixing.current = null;
  }, []);

  const cancelDiagramEditor = () => {
    if (isDiagramFromList.current) setEditedDiagramId(null);
    else closeFixing();
  };

  // Closing the column, practising or closing the book all leave the Check tab, and the editor with it.
  useEffect(() => {
    if (tab !== 'review') setEditedDiagramId(null);
  }, [tab]);

  // A click on another diagram or move takes the board away from the one being corrected.
  useEffect(() => {
    if (editedDiagramId && board.diagramId !== editedDiagramId) leaveDiagramEditor();
  }, [board.diagramId, editedDiagramId, leaveDiagramEditor]);

  // The reader chose AI reading as they added the book: it opens once the first reading is done.
  const aiChoiceId = aiChoice?.id;
  const isAiChoiceReady = Boolean(aiChoice && book?.hash === aiChoice.hash && overlay && !progress);
  const openedAiChoice = useRef<number | null>(null);
  useEffect(() => {
    if (!isAiChoiceReady || aiChoiceId === undefined || openedAiChoice.current === aiChoiceId) return;
    openedAiChoice.current = aiChoiceId;
    placeBeforeFixing.current = { page: pageRef.current, board: EMPTY_BOARD };
    setTab('ai');
  }, [isAiChoiceReady, aiChoiceId]);

  const setBoardShown = useCallback((isShown: boolean) => {
    setIsBoardOpen(isShown);
    writeSetting(BOARD_HIDDEN, isShown ? 'no' : 'yes');
  }, []);

  // Over the page it is only opened when asked for, as the page is what the reader came to see. Closing the board to
  // see more of the page does not bring it out either, so this goes by the window alone.
  const roomForNotes = useRef(hasRoomForNotes);
  roomForNotes.current = hasRoomForNotes;
  useEffect(() => setIsNotebookOpen(roomForNotes.current && readSetting(NOTEBOOK_HIDDEN) !== 'yes'), [isWide, hasColumns]);

  const setNotebookShown = useCallback(
    (isShown: boolean) => {
      setIsNotebookOpen(isShown);
      if (hasRoomForNotes) writeSetting(NOTEBOOK_HIDDEN, isShown ? 'no' : 'yes');
    },
    [hasRoomForNotes],
  );

  const toggleEngine = useCallback(() => {
    // Asked for while the board is away, the engine comes with it.
    const isWanted = isBoardShown ? !isEngineWanted : true;
    setIsEngineWanted(isWanted);
    writeSetting(ENGINE_ON, isWanted ? 'yes' : 'no');
    if (!isBoardShown) setBoardShown(true);
  }, [isBoardShown, isEngineWanted, setBoardShown]);

  const stepForward = useCallback(() => {
    if (!overlay || guess.isOn || isPractising) return;
    if (board.own) {
      setBoard((b) => (b.own ? { ...b, own: standAt(b.own, b.own.at + 1) } : b));
      return;
    }
    const first = overlay.moves.find((m) => (board.startOf ? m.id === board.startOf : m.parentId === null && m.diagramId === null && m.isMainLine));
    const next = place.moveId || (place.diagramId && !board.startOf) ? bookMovesFrom(overlay, place)[0] : first;
    if (next) goToMove(next);
  }, [overlay, board, place, goToMove, guess.isOn, isPractising]);

  const stepBack = useCallback(() => {
    // A card is about its own position.
    if (isPractising) return;
    if (board.own) {
      const back = standAt(board.own, board.own.at - 1);
      const isAtBook = board.own.at === 0 || (back.at === 0 && samePosition(back.start, bookFen));
      setBoard((b) => ({ ...b, own: isAtBook ? null : back }));
      return;
    }
    if (!overlay || !standing) return;
    const previous = previousMove(overlay, standing.id);
    if (previous) goToMove(previous);
    else setBoard({ moveId: null, diagramId: standing.diagramId, own: null, startOf: standing.id });
  }, [overlay, board.own, bookFen, standing, goToMove, isPractising]);

  /** To the start or the end of the line, whether it is the book's or the reader's own. */
  const stepFar = useCallback(
    (isForward: boolean) => {
      if (!overlay || guess.isOn || isPractising) return;
      if (board.own) {
        if (isForward) setBoard((b) => (b.own ? { ...b, own: standAt(b.own, b.own.moves.length) } : b));
        else leaveExploring();
        return;
      }
      const first = line[0];
      const last = line[line.length - 1];
      if (isForward) {
        if (last) goToMove(last);
        else stepForward();
      } else if (first) setBoard({ moveId: null, diagramId: first.diagramId, own: null, startOf: first.id });
    },
    [overlay, board.own, line, goToMove, stepForward, leaveExploring, guess.isOn, isPractising],
  );

  /** Filled in below, where what they call is defined. */
  const shortcuts = useRef<Readonly<Record<string, () => void>>>({});

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A window or a menu that has just closed on this key has had its use of it.
      if (event.defaultPrevented || isSettingsOpen || isShortcutsOpen || !bookRef.current) return;
      // The browser's own search sees only the page on screen. Pressed again, it still comes.
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f' && shortcuts.current['/'] && !isSearchOpen) {
        event.preventDefault();
        setIsSearchOpen(true);
        return;
      }
      // Arrow keys belong to whatever is being typed in.
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'ArrowRight') stepForward();
      else if (event.key === 'ArrowLeft') stepBack();
      else if (event.key === 'Home') stepFar(false);
      else if (event.key === 'End') stepFar(true);
      else if (event.key === 'PageDown' && overlay) setPage((p) => Math.min(p + 1, overlay.pageCount - 1));
      else if (event.key === 'PageUp') setPage((p) => Math.max(p - 1, 0));
      else if (event.metaKey || event.ctrlKey || event.altKey) return;
      else if (shortcuts.current[event.key.toLowerCase()]) shortcuts.current[event.key.toLowerCase()]!();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepForward, stepBack, stepFar, overlay, isSettingsOpen, isShortcutsOpen, isSearchOpen]);

  const reviewRef = useRef<ReviewMode | null>(null);
  const tryMove = useCallback(
    (from: string, to: string, promotion: Promotion = 'q') => {
      if (reviewRef.current?.isOn && reviewRef.current.tryMove(from, to, promotion)) return;
      if (guess.isOn) {
        guess.tryMove(from, to, promotion);
        return;
      }
      ownLines.tryMove(from, to, promotion);
    },
    [guess, ownLines],
  );

  const goToReview = useCallback(
    (item: ReviewItem) => {
      setReviewMark(item);
      setPage(item.page);
      const move = moveById(item.targetId);
      if (move) goToMove(move);
      else if (overlay?.diagrams.some((d) => d.id === item.targetId)) {
        setBoard({ moveId: null, diagramId: item.targetId, own: null });
      }
    },
    [moveById, goToMove, overlay],
  );

  /** The words of the book, which stay in memory only. A stored analysis does not have them. */
  const getWords = useCallback(
    async (signal: AbortSignal): Promise<Word[][]> => {
      if (raw) return raw.pageWords;
      if (!book) return [];
      const known = wordCache.current;
      if (known?.hash === book.hash) return known.pages;
      const pages = await readWords(book.pdf, signal);
      wordCache.current = { hash: book.hash, pages };
      return pages;
    },
    [raw, book],
  );


  const analysisInput = useRef<HTMLInputElement>(null);
  const notebookInput = useRef<HTMLInputElement>(null);

  const exportAnalysis = useCallback(() => {
    if (!overlay || !book) return;
    downloadText(`${book.name}.analysis.json`, analysisToFile(overlay), 'application/json');
  }, [overlay, book]);

  const applyAnalysis = useCallback(
    (imported: ImportedAnalysis) => {
      // Nothing running may write over it afterwards.
      beginRequest();
      setProgress(null);
      update(imported.overlay);
      setAnalysisRun((run) => run + 1);
      setBoard(EMPTY_BOARD);
      setSuggestAi(false);
      const moves = imported.overlay.moves.length.toLocaleString(language);
      setNotice(
        imported.dropped
          ? t('The analysis was added, with {moves} moves. {dropped} moves did not fit the rules of chess, so they were left out, and their places are listed to check.', { moves, dropped: imported.dropped })
          : t('The analysis was added, with {moves} moves.', { moves }),
      );
    },
    [beginRequest, update, language, t],
  );

  const importAnalysis = useCallback(
    async (file: File) => {
      if (!book) return;
      setError(null);
      setNotice(null);
      try {
        const imported = analysisFromFile(await file.text(), { hash: book.hash, pageCount: book.pdf.numPages });
        // The reader's own corrections are work, and are not replaced without asking.
        if (readerCorrections(overlay) > 0) setPendingReplace(() => () => applyAnalysis(imported));
        else applyAnalysis(imported);
      } catch (cause) {
        setError(cause instanceof Error && isKnownMessage(cause.message) ? cause.message : 'This is not a file this app can read.');
      }
    },
    [book, overlay, applyAnalysis],
  );

  const pgnNames = useMemo<PgnNames>(
    () => ({
      book: book?.name ?? '',
      diagram: (label) => diagramName(label, t),
      game: (number) => t('Game {number}', { number }),
      page: (number) => t('Page {page}', { page: number }),
    }),
    [book, t],
  );

  const exportMoves = useCallback(() => {
    if (!overlay || !book) return;
    const { notes, own } = writtenBeside(overlay, notebook.entries);
    downloadText(`${book.name}.pgn`, bookToPgn(overlay, { names: pgnNames, notes, own: { name: t('Your own line'), at: own } }), 'application/x-chess-pgn');
  }, [overlay, book, notebook.entries, pgnNames, t]);

  const exportNotebook = useCallback(() => {
    if (!book) return;
    const kept = { schemaVersion: 1 as const, bookHash: book.hash, entries: notebook.entries, ...(notebook.solved ? { solved: notebook.solved } : {}) };
    downloadText(`${book.name}.notebook.json`, notebookToFile(kept), 'application/json');
  }, [book, notebook.entries, notebook.solved]);

  const importNotebook = useCallback(
    async (file: File) => {
      if (!book) return;
      setError(null);
      setNotice(null);
      try {
        const imported = notebookFromFile(await file.text(), book.hash);
        const added = await notebook.importEntries(imported);
        if (added === null) return;
        setNotice(t('{added} entries were added to your notebook, and {already} were already in it.', { added, already: imported.entries.length - added }));
      } catch (cause) {
        setError(cause instanceof Error && isKnownMessage(cause.message) ? cause.message : 'This is not a file this app can read.');
      }
    },
    [book, notebook, t],
  );

  const exportNotes = useCallback(() => {
    if (!book) return;
    const markdown = notebookToMarkdown(notebook.entries, {
      title: t('Notes on {name}', { name: book.name }),
      page: (number) => t('Page {page}', { page: number }),
      savedPosition: t('Saved position'),
      ownMoves: t('Your own moves'),
      coach: t('Coach'),
      marks: { important: t('Important'), question: t('Question'), idea: t('Idea') },
      ownLine: (anchor) => ownLineText(overlay ?? EMPTY_OVERLAY, anchor),
    });
    downloadText(`${book.name}.notes.md`, markdown, 'text/markdown');
  }, [book, overlay, notebook.entries, t]);

  /** What the reader drew on the board, now or when they wrote about this position. */
  const drawn = useMemo(() => {
    if (drawing && samePosition(drawing.fen, fen)) return drawing.drawn;
    // A plan drawn before comes back with its position, but not while it could give an answer away.
    if (guess.isOn || isPractising) return NOTHING_DRAWN;
    return notebook.entries.find((entry) => entry.anchor.drawn?.length && samePosition(entry.anchor.fen, fen))?.anchor.drawn ?? NOTHING_DRAWN;
  }, [drawing, fen, guess.isOn, isPractising, notebook.entries]);
  const onDraw = useCallback((shapes: string[]) => setDrawing({ fen, drawn: shapes }), [fen]);
  // It is about one position. Coming back to that brings up what was kept, whatever was wiped off the board meanwhile.
  useEffect(() => setDrawing((now) => (now && samePosition(now.fen, fen) ? now : null)), [fen]);
  const isWorkingOut = guess.isOn || isPractising;
  useEffect(() => {
    if (isWorkingOut) setDrawing(null);
  }, [isWorkingOut]);

  /** What the reader is looking at, which anything they write attaches to. */
  const anchor = useMemo<Anchor>(() => {
    const book = bookAnchor(overlay ?? EMPTY_OVERLAY, place, page);
    const drawings = drawn.length ? { drawn } : {};
    if (!board.own) return { ...book, ...(book.fen ? drawings : {}) };
    // A game's start is a position of the book as well, once something has been played from it.
    const from = book.bookFen ?? INITIAL_FEN;
    const line = board.own.at > 0 && samePosition(board.own.start, from) ? { line: sansOf(board.own) } : {};
    return { ...book, bookFen: from, fen: ownFen(board.own), ...line, ...drawings };
  }, [page, board.own, place, overlay, drawn]);

  anchorRef.current = anchor;

  const noted = useMemo(() => {
    const places = new Map<string, Noted>();
    // Pointing at a move shows its note, which could hold the answer.
    if (isWorkingOut) return places;
    for (const entry of notebook.entries) {
      const found = nodeOfEntry(overlay ?? EMPTY_OVERLAY, entry.anchor)?.place;
      const id = found?.moveId ?? found?.diagramId;
      if (!id) continue;
      const before = places.get(id);
      const text = entry.kind === 'coach' ? '' : entry.text;
      places.set(id, { text: [before?.text, text].filter(Boolean).join('\n'), mark: before?.mark ?? entry.mark ?? null });
    }
    return places;
  }, [overlay, notebook.entries, isWorkingOut]);
  const savedHere = anchor.fen ? findSavedPosition(notebook.entries, anchor.fen) : null;

  /**
   * Goes back to where something was written, or to the first `at` of the reader's own moves there. `startOf`
   * keeps a line in the list that has been looked at. A card in practice comes without what was drawn on it.
   */
  const goToAnchor = useCallback(
    (written: Anchor, { at, startOf, isCard = false }: { at?: number; startOf?: string | undefined; isCard?: boolean } = {}) => {
      const book = overlay ?? EMPTY_OVERLAY;
      const target = resolveAnchor(book, written);
      if (bookRef.current) setPage(Math.min(target.page, bookRef.current.pdf.numPages - 1));
      if (!target.board) return;
      askForPlace();
      const found = nodeOfEntry(book, written);
      // What the book no longer has is shown as the reader's own.
      const own = found ? found.own : ownLineOf(written);
      const { moveId, diagramId } = target.board;
      const move = moveById(moveId);
      const start = startOf ?? found?.place.startOf;
      setBoard({ moveId, diagramId, ...(start ? { startOf: start } : {}), own: own && at !== undefined ? standAt(own, at) : own, lastMove: move ? lastMoveOf(overlay, move) : undefined });
      setDrawing(!isCard && at === undefined && written.fen && written.drawn?.length ? { fen: written.fen, drawn: written.drawn } : null);
    },
    [overlay, moveById, askForPlace],
  );
  const goToEntry = useCallback((entry: NotebookEntry) => goToAnchor(entry.anchor), [goToAnchor]);
  const goToOwnMove = useCallback((entry: NotebookEntry, at: number) => goToAnchor(entry.anchor, { at }), [goToAnchor]);
  const goToCard = useCallback((entry: NotebookEntry) => goToAnchor(entry.anchor, { isCard: true }), [goToAnchor]);

  const review = useReviewMode({
    overlay,
    fen,
    place,
    isExploring,
    goToEntry: goToCard,
    goToMove,
    resetBoard,
    saveReview: notebook.saveReview,
    judgeMove,
    onGraded,
  });
  reviewRef.current = review;
  const isReviewOn = review.isOn;
  useEffect(() => setIsPractising(isReviewOn), [isReviewOn]);
  // A card in practice is not where the reader was reading.
  const boardMoveId = board.moveId;
  const boardDiagramId = board.diagramId;
  useEffect(() => {
    if (!book || isReviewOn) return;
    const place = { moveId: boardMoveId, diagramId: boardDiagramId };
    const timer = setTimeout(() => void rememberPlace(book.hash, place).catch(() => {}), PAGE_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [book, boardMoveId, boardDiagramId, isReviewOn]);

  // Leaving practice goes back to the page being read, and not to the last card.
  const isBookOpen = Boolean(book);
  useEffect(() => {
    const before = placeBeforePractice.current;
    if (isReviewOn || !before) return;
    placeBeforePractice.current = null;
    if (!isBookOpen) return;
    setPage(before.page);
    setBoard(before.board);
    resetBoard();
  }, [isReviewOn, isBookOpen, resetBoard]);
  const stopReview = review.stop;
  useEffect(() => {
    if (!book) stopReview();
  }, [book, stopReview]);

  // It needs the book's moves to ask about, and a new analysis would move the board under a card.
  const dueNow = overlay && !progress ? dueEntries(notebook.entries, Date.now()) : [];
  const startPractice = () => {
    guess.stop();
    coach.stop();
    setIsCoachOpen(false);
    setTab('moves');
    placeBeforeFixing.current = null;
    placeBeforePractice.current = { page, board };
    review.start(dueNow);
  };

  const getMoment = useCallback((): CoachMoment => {
    const index = line.findIndex((m) => m.id === standing?.id);
    const toBookMove = (move: MoveNode) => ({ label: moveLabel(move), isDoubtful: move.confidence === 'low' });
    return {
      anchor,
      isExploring,
      isGuessing: guess.isOn,
      bookLine: line.slice(0, index + 1).map(toBookMove),
      // Not while the reader is working the moves out for themselves.
      bookNext: guess.isOn || isPractising ? [] : line.slice(index + 1, index + 7).map(toBookMove),
    };
  }, [line, standing, isExploring, anchor, guess.isOn, isPractising]);

  const getPageText = useCallback((target: number) => {
    const current = bookRef.current;
    return current ? readPageText(current.pdf, target) : Promise.resolve('');
  }, []);

  const coach = useCoach({
    bookHash: book?.hash ?? null,
    provider: ai.resolved,
    language,
    notebook,
    engine,
    getMoment,
    getPageText,
    explainQuestion: t('Explain the selected passage.'),
  });

  stopCoachRef.current = coach.stop;

  const playAnswerMove = useCallback(
    (entry: NotebookEntry, move: PlayedMove) => {
      const target = resolveAnchor(overlay ?? EMPTY_OVERLAY, entry.anchor);
      if (bookRef.current) setPage(Math.min(target.page, bookRef.current.pdf.numPages - 1));
      // The coach's line goes on from the position asked about, so its moves can be gone through one by one.
      const { fen: from } = entry.anchor;
      const isFromBook = target.board !== null && target.board.exploreFen === null;
      const start: OwnLine | null = !from ? null : isFromBook ? { start: from, moves: [], at: 0 } : (nodeOfEntry(overlay ?? EMPTY_OVERLAY, entry.anchor)?.own ?? ownLineOf(entry.anchor));
      const moves = from ? movesOf(from, move.path) : null;
      setBoard({
        moveId: target.board?.moveId ?? null,
        diagramId: target.board?.diagramId ?? null,
        own: start && moves ? playAlong(start, moves) : { start: move.fen, moves: [], at: 0 },
      });
    },
    [overlay],
  );

  const onSelectionNote = useCallback(
    (text: string, boxes: Box[]) => {
      notebook.setPendingSelection({ page, text, boxes });
      notebook.focusComposer();
      showNotebook();
    },
    [notebook, page, showNotebook],
  );

  const onSelectionExplain = useCallback(
    (text: string, boxes: Box[]) => {
      setIsCoachOpen(true);
      void coach.ask({ selection: { page, text, boxes } });
    },
    [coach, page],
  );

  // A selection belongs to its page, and must not go with a question about another.
  const selectionPage = notebook.pendingSelection?.page;
  const clearSelection = notebook.setPendingSelection;
  useEffect(() => {
    if (selectionPage !== undefined && selectionPage !== page) clearSelection(null);
  }, [selectionPage, page, clearSelection]);

  // A repeat that has just come due shows without waiting for something else to change.
  const [, setMinuteTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setMinuteTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  const [chapters, setChapters] = useState<readonly Chapter[]>([]);
  const openPdfDocument = book?.pdf ?? null;
  useEffect(() => {
    setChapters([]);
    if (!openPdfDocument) return;
    let isCurrent = true;
    void readChapters(openPdfDocument).then((found) => {
      if (isCurrent) setChapters(found);
    });
    return () => {
      isCurrent = false;
    };
  }, [openPdfDocument]);

  const solvedKeys = useMemo(() => new Set(notebook.solved ?? []), [notebook.solved]);
  const solvedDiagramIds = useMemo(
    () => new Set((overlay?.diagrams ?? []).filter((d) => solvedKeys.has(diagramKey(d))).map((d) => d.id)),
    [overlay, solvedKeys],
  );
  const solvable = useMemo(() => (overlay ? solvableDiagrams(overlay) : []), [overlay]);
  const currentDiagram = overlay?.diagrams.find((d) => d.id === board.diagramId) ?? null;
  const nextDiagram = overlay ? nextUnsolved(overlay, solvedKeys, page, currentDiagram) : null;
  const goToNextDiagram = nextDiagram
    ? () => {
        setPage(nextDiagram.page);
        setBoard({ moveId: null, diagramId: nextDiagram.id, own: null });
      }
    : null;
  const solveNextDiagram = goToNextDiagram
    ? () => {
        goToNextDiagram();
        // Started on the next render, once the board is at the diagram.
        setShouldStartGuessing(true);
      }
    : null;
  const [shouldStartGuessing, setShouldStartGuessing] = useState(false);
  const startGuessing = guess.start;
  useEffect(() => {
    if (!shouldStartGuessing) return;
    setShouldStartGuessing(false);
    startGuessing();
  }, [shouldStartGuessing, startGuessing]);
  // Not while the diagram is being corrected, since a save replays the lines being guessed.
  const isDiagramSolvable = Boolean(!editedDiagramId && !guess.isOn && !review.isOn && !board.moveId && !isExploring && currentDiagram && solvable.some((d) => d.id === currentDiagram.id));

  // The diagram on the board comes first while it is still to be solved. Otherwise the next one is.
  const isStepHere = Boolean(isDiagramSolvable && currentDiagram && !solvedKeys.has(diagramKey(currentDiagram)));
  const stepDiagram = isStepHere ? currentDiagram : nextDiagram;

  const doubtfulMove = currentMove?.confidence === 'low' && !isExploring && !guess.isOn && !review.isOn && !isFixing ? currentMove : null;
  const doubtItem = doubtfulMove ? overlay?.review.find((item) => item.targetId === doubtfulMove.id) : undefined;
  // A book can print one move in several lines, which is one choice for the reader.
  const choices = overlay && !isExploring && !guess.isOn && !review.isOn
    ? bookMovesFrom(overlay, place).filter((move, index, all) => all.findIndex((other) => other.san === move.san) === index)
    : [];

  const onSavePosition = useCallback(() => {
    // The star shows that it was saved, with no need to cover the page. Pressing it again goes to the entry.
    if (savedHere) {
      notebook.showEntry(savedHere.id);
      showNotebook();
    } else void notebook.savePosition(anchor);
  }, [savedHere, notebook, anchor, showNotebook]);

  // The engine's view, drawn on the board and offered to the coach.
  const bookNext = overlay && !isExploring && !isThreatShown ? bookMovesFrom(overlay, place)[0] : undefined;
  const bookMoveForEngine = useMemo(() => {
    if (!bookNext) return null;
    try {
      const played = new Chess(fen).move(bookNext.san);
      return { san: played.san, uci: `${played.from}${played.to}${played.promotion ?? ''}` };
    } catch {
      return null;
    }
  }, [bookNext, fen]);
  const isRevealed = revealedFen === fen;
  const engineArrows = useMemo<DrawShape[]>(() => {
    if (!isEngineShown || !engineSettings.arrows || preview || (engineSettings.hints && !isRevealed)) return [];
    return engine.lines.slice(0, engineSettings.lines).flatMap((found) => {
      const first = found.moves[0];
      if (!first) return [];
      return [{ orig: first.from as Key, dest: first.to as Key, brush: found.rank === 1 ? (isThreatShown ? 'red' : 'green') : 'paleBlue' }];
    });
  }, [isEngineShown, engineSettings, preview, isRevealed, engine.lines, isThreatShown]);
  // The printed drawing stays in sight while the reading is being checked against it.
  const liveDiagramId = useMemo(
    () => (isPageBoardWanted && overlay && !isFixing && !isPractising ? (liveDiagram(overlay, place, page)?.id ?? null) : null),
    [isPageBoardWanted, overlay, isFixing, isPractising, place, page],
  );
  /** Where the book does not say whose move it is, and no moves tell either. The reader then can. */
  const isSideOpen = Boolean(currentDiagram && !board.moveId && !isExploring && !guess.isOn && !review.isOn && (currentDiagram.sideToMove === null || currentDiagram.sideFrom === 'reader') && choices.length === 0);
  const switchSide =
    isSideOpen && overlay && currentDiagram
      ? () => update(setDiagramSide(overlay, currentDiagram.id, fen.split(' ')[1] === 'b' ? 'w' : 'b'))
      : null;

  const goToPlace = (hit: { page: number; place: BookPlace }) => {
    const move = moveById(hit.place.moveId);
    if (move) goToMove(move);
    else {
      setPage(hit.page);
      if (hit.place.diagramId) showDiagram(hit.place.diagramId);
    }
  };
  const openElsewhere = (hash: string, name: string, hit: PositionHit) => {
    const open = () => openStored(hash, name, { page: hit.page, place: hit.place });
    if (isPreparing) {
      setLeaving({ then: open });
      return;
    }
    closeBook();
    open();
  };

  // Words found are marked until the reader turns to another page.
  const foundPage = foundText?.page;
  useEffect(() => {
    if (foundPage !== undefined && foundPage !== page) setFoundText(null);
  }, [foundPage, page]);

  const beginStep = (steps: readonly StudyStep[], at: number) => {
    const step = steps[at];
    if (!step) {
      setPlanRun(null);
      setNotice(t('That is all for today. Well done.'));
      return;
    }
    const isHere = bookRef.current?.hash === step.hash;
    const before = placeBeforePractice.current;
    if (isHere && before) {
      // New diagrams go on from the page being read, and not from the last card of the practice before them.
      placeBeforePractice.current = null;
      setPage(before.page);
      setBoard(before.board);
    }
    // Practice that has come to its end is still on the screen, and leaving it moves the page.
    review.stop();
    if (bookRef.current && !isHere) closeBook();
    setPlanRun({ steps, at, solved: 0 });
    setPendingStep(step);
    if (!isHere) openStored(step.hash, step.name);
  };
  const isStepReady = Boolean(pendingStep && book?.hash === pendingStep.hash && overlay && !progress && notebook.isLoaded && !review.isOn);
  useEffect(() => {
    if (!isStepReady || !pendingStep) return;
    setPendingStep(null);
    if (pendingStep.kind === 'solve') solveNextDiagram?.();
    else if (dueNow.length) startPractice();
    // Only once its book is there, and not with every change of the book.
  }, [isStepReady]);
  const planStep = planRun?.steps[planRun.at];
  const isStepDone = Boolean(
    planRun && planStep && !pendingStep && book?.hash === planStep.hash && (planStep.kind === 'practice' ? review.isFinished || (!review.isOn && dueNow.length === 0) : planRun.solved >= planStep.count || !nextDiagram),
  );

  const guessNote = !guess.isOn
    ? null
    : guess.feedback === 'right'
      ? t('Right.')
      : guess.feedback === 'wrong' || guess.feedback === 'side-line'
        ? t("Not the book's move")
        : guess.feedback === 'end'
          ? t('That is the end of this line.')
          : null;
  const editedDiagram = overlay?.diagrams.find((d) => d.id === editedDiagramId);
  const isEditedDoubtful = Boolean(overlay && editedDiagram && isDiagramDoubtful(overlay, editedDiagram));
  const showDiagram = (id: string) => {
    const diagram = overlay?.diagrams.find((d) => d.id === id);
    // A board over the drawing would hide the only sign of a misread piece, so that is put right first. In a
    // narrow window the editor would lie over the page itself.
    if (isWide && isPageBoardWanted && overlay && diagram && !guess.isOn && !isFixing && isDiagramDoubtful(overlay, diagram)) fixDiagram(id);
    else {
      const before = overlay && diagram ? moveAt(overlay, { moveId: null, diagramId: id }) : null;
      setBoard({ moveId: null, diagramId: id, own: null, lastMove: before ? lastMoveOf(overlay, before) : undefined });
    }
  };
  const previewLine = useCallback((moves: readonly LineMove[] | null) => {
    const last = moves?.[moves.length - 1];
    setPreview(last ? { fen: last.fen, lastMove: [last.from, last.to] } : null);
  }, []);
  const openNote = useCallback(
    (entry: NotebookEntry) => {
      goToEntry(entry);
      notebook.showEntry(entry.id);
      showNotebook();
    },
    [goToEntry, notebook.showEntry, showNotebook],
  );
  /** Going through what a search has found must not cover the page with the notebook. */
  const findNote = useCallback(
    (entry: NotebookEntry) => {
      if (hasRoomForNotes || isNotebookOpen) openNote(entry);
      else goToEntry(entry);
    },
    [hasRoomForNotes, isNotebookOpen, openNote, goToEntry],
  );
  const toggleNotebook = () => (isFixing ? showNotebook() : setNotebookShown(!isNotebookOpen));
  const viewToggles = useRef<HTMLSpanElement>(null);
  const closeNotebook = () => {
    setNotebookShown(false);
    viewToggles.current?.querySelector<HTMLElement>('button:last-child')?.focus();
  };
  const askCoach = useCallback((text: string) => {
    setIsCoachOpen(true);
    setCoachPrefill({ text, id: Date.now() });
  }, []);

  shortcuts.current = {
    f: toggleFlip,
    b: () => changeBlindfold(!isBlindfold),
    // Neither guessing nor practice has a place for what is found, which would give the moves away.
    ...(overlay && !guess.isOn && !review.isOn ? { '/': () => setIsSearchOpen(true) } : {}),
    '?': () => setIsShortcutsOpen(true),
    ...(review.isOn
      ? Object.fromEntries(GRADES.map((grade, i) => [String(i + 1), () => review.canGrade && void review.grade(grade)]))
      : choices.length > 1
        ? Object.fromEntries(choices.slice(0, 9).map((move, i) => [String(i + 1), () => goToMove(move)]))
        : {}),
    m: toggleNotebook,
    '+': () => changeZoom(1),
    '=': () => changeZoom(1),
    '-': () => changeZoom(-1),
    ...(needsBoard ? {} : { t: () => setBoardShown(!isBoardOpen) }),
    n: () => {
      showNotebook();
      notebook.focusComposer();
    },
    // A menu that is open takes Escape first.
    ...(isFixing || isExploring
      ? {
          escape: () => {
            if (document.querySelector('.more-list')) return;
            if (isFixing) closeFixing();
            else leaveExploring();
          },
        }
      : {}),
    ...(review.isOn
      ? {
          escape: () => {
            if (!document.querySelector('.more-list')) review.stop();
          },
        }
      : { c: () => setIsCoachOpen((open) => !open) }),
    ...(anchor.fen ? { s: onSavePosition } : {}),
    ...(review.isOn || guess.isOn ? {} : { e: toggleEngine }),
    ...(review.isOn || !overlay ? {} : { g: guess.isOn ? guess.stop : guess.start }),
  };

  const annotated = useMemo(
    () => (overlay && !guess.isOn && !isPractising ? annotate(overlay, line, place, notebook.entries, ownLines.trials) : null),
    [overlay, guess.isOn, isPractising, line, place, notebook.entries, ownLines.trials],
  );
  const numberOffset = overlay ? numberOffsetAt(overlay, place) : 0;
  // A card in practice has its own page.
  const turning = usePageTurning(page, book?.pdf.numPages ?? 0, !review.isOn, setPage);
  const hasNotes = isNotebookOpen || isFixing;
  const hasNotesColumn = hasNotes && (isWide || (hasColumns && !isBoardShown));
  const columns = useColumns({ board: isBoardShown && hasColumns, notes: hasNotesColumn });
  const placeName = currentMove ? moveLabel(currentMove) : currentDiagram ? diagramName(currentDiagram.label, t) : board.startOf ? t('Start of the game') : null;
  const placePage = anchor.bookPage;
  const lastOwn = board.own?.moves[board.own.at - 1];
  const orientation = isFlipped !== isPrintedFromBlack ? 'black' : 'white';
  const hasPlace = Boolean(overlay && (board.moveId || board.diagramId || board.startOf || isExploring));
  const canShowSmallBoard = hasPlace && !isBoardShown && !isSmallBoardAway;
  const isSmallBoardShown = canShowSmallBoard && !(liveDiagramId && isPageBoardSeen);
  /**
   * Once the small board has come out, the page keeps clear of it for as long as it can come again. It comes and
   * goes with the diagrams in view as the page is scrolled, and the page must not move sideways each time.
   */
  const [hasRoomBesides, setHasRoomBesides] = useState(false);
  useEffect(() => setHasRoomBesides((has) => canShowSmallBoard && (has || isSmallBoardShown)), [canShowSmallBoard, isSmallBoardShown]);

  // Always the first child below, so that a book opening behind it does not reset what is typed.
  const settingsDialog = isSettingsOpen && ai.isLoaded && <SettingsDialog ai={ai} onClose={() => setIsSettingsOpen(false)} />;

  if (!book) {
    return (
      <>
        {settingsDialog}
        <Library
          error={error}
          progress={progress && <OpeningNote />}
          isBusy={Boolean(progress)}
          onFile={openFile}
          aiDestination={ai.resolved.config ? ai.resolved.destination : null}
          onOpen={(hash, name) => openStored(hash, name)}
          plan={study}
          onStudy={(steps) => beginStep(steps, 0)}
          onSample={openSample}
          onSettings={() => setIsSettingsOpen(true)}
        />
      </>
    );
  }

  return (
    <>
      {settingsDialog}
      {isShortcutsOpen && <ShortcutsDialog onClose={() => setIsShortcutsOpen(false)} />}
    <div className="app">
      <header className="bar">
        <button
          type="button"
          className="quiet"
          onClick={() => {
            if (isPreparing) setLeaving({});
            else closeBook();
          }}
        >
          ‹ {t('Library')}
        </button>
        <h1 title={book.name}>{book.name}</h1>
        <nav className="pager" aria-label={t('Pages')}>
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label={t('Previous page')}>
            ‹
          </button>
          <label>
            <input
              type="number"
              min={1}
              max={book.pdf.numPages}
              value={page + 1}
              aria-label={t('Page number')}
              onChange={(event) => {
                const value = Number(event.target.value) - 1;
                if (value >= 0 && value < book.pdf.numPages) setPage(value);
              }}
              // The page is there already, and the keys go back to the pieces.
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
              }}
            />{' '}
            {t('of {total}', { total: book.pdf.numPages })}
          </label>
          <button
            type="button"
            disabled={page >= book.pdf.numPages - 1}
            onClick={() => setPage(page + 1)}
            aria-label={t('Next page')}
          >
            ›
          </button>
          <span className="zoom">
            <button type="button" disabled={zoomStep === 0} onClick={() => changeZoom(-1)} aria-label={t('Smaller page')} title={t('Smaller page')}>
              −
            </button>
            <span className="zoom-level" title={t('Page size')}>
              {ZOOMS[zoomStep] === 'fit' ? t('Whole page') : `${Math.round(Number(ZOOMS[zoomStep]) * 100)}%`}
            </span>
            <button type="button" disabled={zoomStep === ZOOMS.length - 1} onClick={() => changeZoom(1)} aria-label={t('Larger page')} title={t('Larger page')}>
              +
            </button>
          </span>
        </nav>
        {overlay && !review.isOn && !guess.isOn && (
          <SearchBox
            key={book.hash}
            overlay={overlay}
            isOpen={isSearchOpen}
            onOpenChange={setIsSearchOpen}
            getWords={getWords}
            onMove={goToMove}
            onDiagram={(diagram) => {
              setPage(diagram.page);
              showDiagram(diagram.id);
            }}
            onText={(found) => {
              setPage(found.page);
              setFoundText(found);
            }}
            entries={notebook.entries}
            onNote={findNote}
          />
        )}
        {overlay && solvable.length > 0 && (
          <PopoverButton label={t('Contents')}>
            {(close) => (
              <BookMap
                chapters={chapterProgress(chapters, overlay, solvedKeys)}
                solved={solvable.filter((d) => solvedKeys.has(diagramKey(d))).length}
                total={solvable.length}
                onGoTo={(target) => {
                  setPage(target);
                  close();
                }}
                onNextDiagram={
                  solveNextDiagram && !review.isOn
                    ? () => {
                        solveNextDiagram();
                        close();
                      }
                    : null
                }
              />
            )}
          </PopoverButton>
        )}
        {review.isOn ? (
          <button type="button" className="practise-close" onClick={review.stop} title={`${t('Close practice')} (Esc)`}>
            × {t('Close practice')}
          </button>
        ) : (
          dueNow.length > 0 && (
            <button type="button" className="practise" onClick={startPractice} title={t('Saved positions are waiting to be practised')}>
              {t('Practise ({count})', { count: dueNow.length })}
            </button>
          )
        )}
        <span className="view-toggles" role="group" aria-label={t('The screen')} ref={viewToggles}>
          <button type="button" aria-pressed={isBoardShown} disabled={needsBoard} onClick={() => setBoardShown(!isBoardOpen)} title={`${t('Show or hide the board beside the page')} (T)`}>
            <Icon name="board" size={15} />
            <span>{t('Board')}</span>
          </button>
          <button type="button" aria-pressed={isNotebookOpen && !isFixing} onClick={toggleNotebook} title={`${t('Show or hide the notebook beside the page')} (M)`}>
            <Icon name="notes" size={15} />
            <span>{t('Notebook ({count})', { count: notebook.entries.length })}</span>
          </button>
        </span>
        <MoreMenu>
          {(close) => {
            const item = (label: string, onClick: () => void, extra: { disabled?: boolean; title?: string; isOn?: boolean } = {}) => (
              <button
                type="button"
                className={`quiet${extra.isOn ? ' on' : ''}`}
                aria-pressed={extra.isOn}
                disabled={extra.disabled}
                title={extra.title}
                onClick={() => {
                  onClick();
                  close();
                }}
              >
                {label}
              </button>
            );
            return (
              <>
                {item(t('Settings'), () => setIsSettingsOpen(true))}
                {item(`${t('Keyboard shortcuts')} (?)`, () => setIsShortcutsOpen(true))}
                {overlay &&
                  item(t('Fix the reading ({count})', { count: overlay.review.length }), isFixing ? closeFixing : openFixing, {
                    isOn: isFixing,
                    disabled: review.isOn,
                    title: t('Go over what the app was unsure of when it read this book'),
                  })}

                <h3>{t('On the page')}</h3>
                <label className="toggle">
                  <input type="checkbox" checked={showSideLines} onChange={(e) => setShowSideLines(e.target.checked)} /> {t('Show side lines')}
                </label>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={isPageBoardWanted}
                    onChange={(e) => {
                      setIsPageBoardWanted(e.target.checked);
                      writeSetting(PAGE_BOARD, e.target.checked ? 'yes' : 'no');
                    }}
                  />{' '}
                  {t('Play on the diagrams of the page')}
                </label>

                <h3>{t('Take with you')}</h3>
                {item(t('Export the moves as PGN'), exportMoves, {
                  disabled: !overlay?.moves.length,
                  title: t('Every line of the book, with your notes and your own lines at its moves. The words of the book are not in it.'),
                })}
                {item(t('Export notes'), exportNotes, { disabled: !notebook.entries.length })}

                <h3>{t('Back up and share')}</h3>
                {item(t('Back up the notebook'), exportNotebook, { disabled: !notebook.entries.length })}
                {item(t('Restore a notebook…'), () => notebookInput.current?.click())}
                {item(t('Export the analysis'), exportAnalysis, { disabled: !overlay })}
                {item(t('Import an analysis…'), () => analysisInput.current?.click(), { disabled: Boolean(progress) || review.isOn })}
                {item(t('Analyze again'), () => setPendingReplace(() => () => void analyze(book, undefined, raw ?? undefined)), { disabled: Boolean(progress) || review.isOn })}
                <p className="more-note">{t('An analysis or notebook file fits only the very PDF it was made from, and holds no text of the book.')}</p>
              </>
            );
          }}
        </MoreMenu>
      </header>

      {/* Outside the menu, which is gone by the time a file is chosen. */}
      <input
        ref={analysisInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importAnalysis(file);
        }}
      />
      <input
        ref={notebookInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importNotebook(file);
        }}
      />

      {progress && progress.stage !== 'opening' && <PreparationBar progress={progress} />}

      {planRun && planStep && <PlanBar steps={planRun.steps} at={planRun.at} solved={planRun.solved} isStepDone={isStepDone} onNext={() => beginStep(planRun.steps, planRun.at + 1)} onStop={() => setPlanRun(null)} />}

      {suggestAi && !progress && overlay && overlay.review.length > overlay.moves.length * AI_SUGGESTION_SHARE && (
        <div className="first-hint" role="status">
          <span>{t('The app is unsure of many places in this book, as happens with scanned books. AI reading can make it more accurate.')}</span>
          <button
            type="button"
            onClick={() => {
              setSuggestAi(false);
              openFixing();
              setTab('ai');
            }}
          >
            {t('See AI reading')}
          </button>
          <button type="button" className="quiet" onClick={() => setSuggestAi(false)} aria-label={t('Dismiss')} title={t('Dismiss')}>
            ×
          </button>
        </div>
      )}

      {leaving && isPreparing && (
        <div className="confirm" role="alertdialog" aria-label={t('Leave the book')}>
          <span>{t('Preparing this book will stop, and start over next time.')}</span>
          <button
            type="button"
            onClick={() => {
              closeBook();
              leaving.then?.();
            }}
          >
            {t('Leave the book')}
          </button>
          <button type="button" className="quiet" autoFocus onClick={() => setLeaving(null)}>
            {t('Stay here')}
          </button>
        </div>
      )}

      {foundMoves !== null && !progress && (
        <div className="first-hint ready" role="status">
          <span>
            {foundMoves > 0
              ? t('Ready: {moves} moves found. Click a colored move.', { moves: foundMoves.toLocaleString(language) })
              : t('Ready, but no moves were found in this book. You can still click its diagrams.')}
          </span>
          <button type="button" className="quiet" onClick={() => setFoundMoves(null)} aria-label={t('Dismiss')} title={t('Dismiss')}>
            ×
          </button>
        </div>
      )}

      {foundMoves === null && !hasSeenHint && !progress && Boolean(overlay?.moves.length) && (
        <div className="first-hint" role="status">
          <span>{t('Click a colored move on the page, and the board goes to that position. The app is unsure of the yellow ones.')}</span>
          <button type="button" className="quiet" onClick={dismissHint} aria-label={t('Dismiss')} title={t('Dismiss')}>
            ×
          </button>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {tm(error)}
        </p>
      )}

      {notice && (
        <p className="hint notice" role="status">
          {tm(notice)}
        </p>
      )}

      {pendingReplace && (
        <div className="confirm" role="alertdialog" aria-label={t('Analyze again')}>
          <span>
            {overlay?.moves.some((move) => move.source === 'llm')
              ? t('A new analysis replaces your corrections to this book, and the lines an AI has read again. Your notes stay.')
              : t('A new analysis replaces your corrections to this book. Your notes stay.')}
          </span>
          <button
            type="button"
            onClick={() => {
              pendingReplace();
              setPendingReplace(null);
            }}
          >
            {t('Replace them')}
          </button>
          {/* The safe answer takes focus, because the menu item that opened this has gone. */}
          <button type="button" className="quiet" autoFocus onClick={() => setPendingReplace(null)}>
            {t('Keep them')}
          </button>
        </div>
      )}

      <main
        className={`reader${isBoardShown ? ' with-board' : ''}${hasNotes ? ' notebook-open' : ''}${hasNotesColumn ? ' with-notebook' : ''}`}
        style={{ '--board-width': `${columns.widths.board}px`, '--notes-width': `${columns.widths.notes}px` } as CSSProperties}
      >
        <div className="page-area">
        <section className="left" aria-label={t('Book page')} ref={turning.room} onWheel={turning.onWheel}>
          <PageView
            pdf={book.pdf}
            overlay={overlay ?? EMPTY_OVERLAY}
            page={page}
            currentMoveId={board.moveId}
            currentDiagramId={board.diagramId}
            showSideLines={showSideLines}
            noted={noted}
            hiddenMoveIds={guess.hidden}
            highlights={highlightsOnPage(notebook.entries, page)}
            isCovered={review.coversPage || Boolean(guess.cover && page > guess.cover.page)}
            coverFrom={guess.cover && guess.cover.page === page ? guess.cover.box : null}
            solvedDiagramIds={solvedDiagramIds}
            solvableDiagramId={isDiagramSolvable ? board.diagramId : null}
            onSolve={guess.start}
            markedBox={tab === 'review' && !editedDiagramId && reviewMark?.page === page ? reviewMark.box : null}
            foundBoxes={foundText?.page === page ? foundText.boxes : NO_BOXES}
            asked={asked}
            zoom={ZOOMS[zoomStep] ?? 'fit'}
            besides={hasRoomBesides && hasColumns ? roomForSmallBoard(smallBoardX) : 0}
            onSelectionNote={onSelectionNote}
            onSelectionExplain={onSelectionExplain}
            onMove={(id) => {
              const move = moveById(id);
              if (move) goToMove(move);
              // The hint has done its work once a reader has found the moves.
              dismissHint();
            }}
            onDiagram={showDiagram}
            liveBoard={
              liveDiagramId
                ? {
                    diagramId: liveDiagramId,
                    fen: preview?.fen ?? fen,
                    lastMove: preview?.lastMove ?? lastMove,
                    arrows: engineArrows,
                    drawn: preview ? NOTHING_DRAWN : drawn,
                    onDraw,
                    onSeen: setIsPageBoardSeen,
                    resetKey: boardReset,
                    isPreview: Boolean(preview),
                    onUserMove: tryMove,
                    onStepBack: stepBack,
                    onStepForward: stepForward,
                    canStep: !guess.isOn,
                    note: guessNote,
                    isFromBlack: Boolean(overlay?.diagrams.find((d) => d.id === liveDiagramId)?.fromBlack),
                    isBlindfold,
                    onSwitchSide: switchSide,
                  }
                : null
            }
          />
        </section>
        {isSmallBoardShown && (
          <SmallBoard
            name={placeName}
            ownMove={lastOwn ? writeAlone(lastOwn, numberOffset) : null}
            fen={fen}
            lastMove={lastMove}
            orientation={orientation}
            arrows={NO_ARROWS}
            drawn={drawn}
            onDraw={onDraw}
            resetKey={boardReset}
            isBlindfold={isBlindfold}
            onUserMove={tryMove}
            onStepBack={stepBack}
            onStepForward={stepForward}
            onBackToBook={isExploring ? leaveExploring : null}
            onOpen={() => setBoardShown(true)}
            onClose={() => setIsSmallBoardAway(true)}
            onPlaced={setSmallBoardX}
          />
        )}
        {/* Over the page, because its moves play on the board and must leave that in view. */}
        {!review.isOn && (
          <CoachDock
            key={book.hash}
            coach={coach}
            notebook={notebook}
            anchor={anchor}
            isOpen={isCoachOpen}
            isGuessing={guess.isOn}
            onOpenChange={setIsCoachOpen}
            onGoTo={goToEntry}
            onPlay={playAnswerMove}
            onSettings={() => setIsSettingsOpen(true)}
            prefill={coachPrefill}
          />
        )}
        </div>

        {isBoardShown && (
        <aside className="right" aria-label={t('Board and tools')}>
          <div className="board-side">
          <BoardHead
            name={placeName}
            page={review.isOn ? null : placePage}
            isPageAway={placePage !== null && placePage !== page}
            isWhiteToMove={fen.split(' ')[1] !== 'b'}
            onSwitchSide={switchSide}
            onGoToPage={() => {
              if (placePage === null) return;
              setPage(placePage);
              askForPlace();
            }}
            onBackToBook={isExploring && !review.isOn ? leaveExploring : null}
            onClose={
              needsBoard
                ? null
                : () => {
                    setBoardShown(false);
                    // The button pressed goes with the board, and the one that brings it back is where to go on from.
                    viewToggles.current?.querySelector('button')?.focus();
                  }
            }
          />
          <Board
            fen={preview?.fen ?? fen}
            lastMove={preview?.lastMove ?? lastMove}
            onUserMove={tryMove}
            resetKey={boardReset}
            orientation={orientation}
            arrows={engineArrows}
            drawn={preview ? NOTHING_DRAWN : drawn}
            onDraw={onDraw}
            isPreview={Boolean(preview)}
            isBlindfold={isBlindfold}
          />
          {isEngineShown && !isThreatShown && <EvalBar score={engine.lines[0]?.score ?? null} />}
          </div>

          <div className="board-rest">
          <BoardControls
            onFirst={() => stepFar(false)}
            onBack={stepBack}
            onForward={stepForward}
            onLast={() => stepFar(true)}
            isFlipped={isFlipped}
            onFlip={toggleFlip}
            study={
              review.isOn
                ? null
                : {
                    isEngineOn: isEngineWanted && !guess.isOn,
                    canUseEngine: !guess.isOn,
                    onEngine: toggleEngine,
                    isGuessing: guess.isOn,
                    canGuess: Boolean(overlay),
                    onGuess: guess.isOn ? guess.stop : guess.start,
                    isMoreOpen: isPositionOpen,
                    onMore: () => setIsPositionOpen(!isPositionOpen),
                  }
            }
            isSaved={Boolean(savedHere)}
            canSave={Boolean(anchor.fen)}
            onSave={onSavePosition}
          />

          {/* The notebook says so itself while it is open. */}
          {notebook.problem && !(isNotebookOpen && !isFixing) && (
            <p className="fix-problem" role="alert">
              {t(notebook.problem)}
            </p>
          )}
          {isPositionOpen && !review.isOn && (
            <PositionTools
              fen={fen}
              isFromBlack={isFlipped !== isPrintedFromBlack}
              getPgn={
                overlay && line.length > 0 && !guess.isOn
                  ? () => {
                      // With the line being tried, as that is what is on the board.
                      const tried = board.own?.moves.length && anchor.line ? [{ anchor: { ...anchor, fen: board.own.moves[board.own.moves.length - 1]!.fen, line: board.own.moves.map((move) => move.san) } }] : [];
                      return lineToPgn(overlay, line, { names: pgnNames, own: { name: t('Your own line'), at: writtenBeside(overlay, [], tried).own } });
                    }
                  : null
              }
              isBlindfold={isBlindfold}
              onBlindfold={changeBlindfold}
              isFinding={isFinding}
              canFind={!guess.isOn}
              onFinding={setIsFinding}
            />
          )}
          {isBlindfold && <p className="hint blindfold-note">{t('The pieces are hidden. Play by clicking the squares. B brings them back.')}</p>}
          {/* It shows what is played from here, which is what the reader is working out while guessing. */}
          {isFinding && overlay && !guess.isOn && !review.isOn && (
            <PositionFinder overlay={overlay} bookHash={book.hash} fen={fen} place={isExploring ? NOWHERE : { moveId: standing?.id ?? null, diagramId: board.diagramId }} onGoTo={goToPlace} onOpenBook={openElsewhere} onClose={() => setIsFinding(false)} />
          )}

          {/* Only at the diagram itself, where the board can be compared with the page. */}
          {overlay && board.diagramId && !board.moveId && !isExploring && !guess.isOn && !review.isOn && editedDiagramId !== board.diagramId && (
            <button
              type="button"
              className="quiet fix-diagram"
              title={t('Correct the pieces or the side to move, if the board does not match the page')}
              onClick={() => board.diagramId && fixDiagram(board.diagramId)}
            >
              <Icon name="pencil" size={15} />
              {t('Fix this diagram')}
            </button>
          )}

          {review.isOn && <ReviewBar review={review} />}

          {doubtfulMove && doubtItem && overlay && (
            <DoubtBar
              overlay={overlay}
              move={doubtfulMove}
              onCorrect={(id, san) => update(correctMove(overlay, id, san))}
              onKeep={() => update(dismissReview(overlay, doubtItem.id))}
            />
          )}

          {guess.isOn && <GuessBar guess={guess} onNextDiagram={goToNextDiagram} />}
          {isEngineShown && !review.isOn && (
            <EnginePanel
              engine={engine}
              fen={engineFen}
              settings={engineSettings}
              onSettings={setEngineSettings}
              isThreat={isThreatShown}
              canShowThreat={threatPosition !== null}
              onThreat={setIsThreat}
              isRevealed={isRevealed}
              onReveal={() => setRevealedFen(fen)}
              bookMove={bookMoveForEngine}
              line={line}
              currentMoveId={standing?.id ?? null}
              onGoToMove={goToMove}
              numberOffset={numberOffset}
              onPlay={(moves) => {
                // What follows is a position of its own, and no longer the other side's threat.
                setIsThreat(false);
                ownLines.play(moves, isThreatShown ? engineFen : undefined);
              }}
              onPreview={previewLine}
              onAskCoach={askCoach}
            />
          )}

          {/* Each of these could lead away from the card, or show its answer. */}
          <div hidden={review.isOn} className="tools-below">
          <div className="panel">
            {(shownLine.length > 0 || !guess.isOn) && (
              <MoveList
                overlay={overlay ?? EMPTY_OVERLAY}
                line={shownLine}
                board={board}
                currentId={standing?.id ?? null}
                choices={choices}
                annotated={annotated}
                onSelect={(id) => {
                  const move = moveById(id);
                  if (move) goToMove(move);
                }}
                onOwn={({ node, entry, trial }, at) => {
                  const first = shownLine[0];
                  const isAtStart = first && node === (first.diagramId ?? startNode(first.id));
                  goToAnchor((entry ?? trial)!.anchor, { at, startOf: isAtStart ? first.id : undefined });
                }}
                onKeep={(trial) => void ownLines.keep(trial)}
                onDrop={ownLines.drop}
                onNote={openNote}
              />
            )}
          </div>
          {/* A reader who has the engine on is looking into this position, and not for the next one. */}
          {solvable.length > 0 && !guess.isOn && !review.isOn && !isEngineShown && (
            <NextStep
              solved={solvable.filter((d) => solvedKeys.has(diagramKey(d))).length}
              total={solvable.length}
              next={
                stepDiagram
                  ? {
                      page: stepDiagram.page,
                      chapter: chapters.filter((c) => c.page <= stepDiagram.page).sort((a, b) => b.page - a.page)[0]?.title ?? null,
                      isHere: isStepHere,
                    }
                  : null
              }
              onSolve={() => (isStepHere ? guess.start() : solveNextDiagram?.())}
              onShow={() => goToNextDiagram?.()}
            />
          )}
          </div>
          </div>
        </aside>
        )}

        {/* In the notebook's place, with the page and board beside it. Stays mounted, so that a run, its Stop button and the key outlive closing it. */}
        <aside className="notebook-column fix-column" hidden={!isFixing} aria-label={t('Fix the reading')}>
          <div className="notebook-head">
            <h2>{t('Fix the reading')}</h2>
            <button type="button" className="quiet" aria-label={t('Close')} title={`${t('Close')} (Esc)`} onClick={closeFixing}>
              ×
            </button>
          </div>
          <div className="tabs" role="tablist">
            {(['review', 'pieces', 'ai'] as const).map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={tab === name}
                className={tab === name ? 'active' : ''}
                onClick={() => {
                  setTab(name);
                  setEditedDiagramId(null);
                }}
              >
                {name === 'review' ? t('Check ({count})', { count: overlay?.review.length ?? 0 }) : name === 'pieces' ? t('Pieces') : t('Read with AI')}
              </button>
            ))}
          </div>
          <div className="fix-body">
            {tab === 'review' && overlay && editedDiagramId && (
              <DiagramEditPanel
                overlay={overlay}
                diagramId={editedDiagramId}
                reason={isPageBoardWanted && isEditedDoubtful ? t('This diagram may be misread. Once it is right, you can play on it.') : null}
                onCorrect={(id, placement, side, isFromBlack) => {
                  update(correctDiagram(overlay, id, placement, side, isFromBlack));
                  leaveDiagramEditor();
                }}
                onCancel={cancelDiagramEditor}
              />
            )}
            {tab === 'review' && overlay && !editedDiagramId && (
              <ReviewPanel
                overlay={overlay}
                startPage={page}
                onGoTo={goToReview}
                onDismiss={(id) => update(dismissReview(overlay, id))}
                onCorrectMove={(id, san) => update(correctMove(overlay, id, san))}
                onCorrectDiagram={(id, placement, side, isFromBlack) => update(correctDiagram(overlay, id, placement, side, isFromBlack))}
                onReadWithAi={() => setTab('ai')}
              />
            )}
            {overlay && (
              <AiPanel
                key={book.hash}
                isVisible={tab === 'ai'}
                analysisRun={analysisRun}
                overlay={overlay}
                provider={ai.resolved}
                onRunEnded={refreshPlans}
                onSettings={() => setIsSettingsOpen(true)}
                getWords={getWords}
                renderJob={(job) => renderJob(book.pdf, job)}
                onOverlay={update}
                beginRequest={beginRequest}
                isBusy={Boolean(progress)}
                chosenAtStart={aiChoice?.hash === book.hash ? aiChoice.id : null}
              />
            )}
            {tab === 'pieces' && (
              <PiecesPanel
                calibration={calibration}
                isBusy={Boolean(progress)}
                isDirty={calibrationDirty}
                onLabel={(id, label) => {
                  if (!calibration) return;
                  setCalibration(relabelCluster(calibration, id, label));
                  setCalibrationDirty(true);
                }}
                onApply={() => {
                  if (calibration && raw) setPendingReplace(() => () => void analyze(book, calibration, raw));
                }}
              />
            )}
          </div>
        </aside>

        {isNotebookOpen && !isFixing && (
          <aside
            className="notebook-column"
            aria-label={t('Study notebook')}
            onKeyDown={(event) => {
              // Escape belongs to a note being edited first.
              if (event.key !== 'Escape' || hasNotesColumn || event.defaultPrevented) return;
              event.preventDefault();
              setIsNotebookOpen(false);
            }}
          >
            <div className="notebook-head">
              <h2>{t('Study notebook')}</h2>
              <button type="button" className="quiet icon-button" aria-label={t('Close the notebook')} title={`${t('Close the notebook')} (M)`} onClick={closeNotebook}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <NotebookPanel
              notebook={notebook}
              overlay={overlay ?? EMPTY_OVERLAY}
              chapters={chapters}
              anchor={anchor}
              isHidden={isWorkingOut}
              onGoTo={goToEntry}
              onPlay={playAnswerMove}
              onOwn={goToOwnMove}
            />
          </aside>
        )}

        {/* Last, so that they lie over the columns they part. */}
        {hasColumns && isBoardShown && (
          <ColumnEdge
            label={t('Drag to make the board larger or smaller. Double-click to put it back.')}
            at={columns.edgeAt('board')}
            room={columns.room}
            onMove={(x) => columns.move('board', x)}
            onEnd={columns.keep}
            onReset={columns.reset}
          />
        )}
        {hasNotesColumn && (
          <ColumnEdge
            label={t('Drag to make the notebook wider or narrower. Double-click to put it back.')}
            at={columns.edgeAt('notes')}
            room={columns.room}
            onMove={(x) => columns.move('notes', x)}
            onEnd={columns.keep}
            onReset={columns.reset}
          />
        )}
      </main>
    </div>
    </>
  );
}

const NO_BOXES: readonly Box[] = [];
const NO_ARROWS: readonly DrawShape[] = [];
const NOTHING_DRAWN: readonly string[] = [];
const NOWHERE: BookPlace = { moveId: null, diagramId: null };

const EMPTY_OVERLAY: BookOverlay = {
  schemaVersion: 1,
  bookHash: '',
  pageCount: 0,
  diagrams: [],
  moves: [],
  review: [],
};

function lastMoveOf(overlay: BookOverlay | null, move: MoveNode): [string, string] | undefined {
  if (!overlay) return undefined;
  const parent = move.parentId ? overlay.moves.find((m) => m.id === move.parentId) : null;
  try {
    const before = parent?.fen ?? startFenOf(overlay, move);
    const played = new Chess(before).move(move.san);
    return [played.from, played.to];
  } catch {
    return undefined;
  }
}

function OpeningNote() {
  const { t } = useI18n();
  return (
    <div className="progress" role="status">
      <span>{t('Opening the book')}</span>
    </div>
  );
}
