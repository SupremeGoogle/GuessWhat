import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Check, X, ArrowLeft, Volume2, VolumeX, Flame, Star, RotateCcw, CheckCircle2, Share2 } from 'lucide-react';
import confetti from 'canvas-confetti';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { GameItem, PairComparison, LevelInfo } from '../types';
import { audio } from '../utils/audio';
import { GlassCard } from './ui/GlassCard';
import { NeonButton } from './ui/NeonButton';
import { RoundProgress } from './ui/RoundProgress';
import { fisherYatesShuffle } from '../lib/utils';

interface GameLevelProps {
  levelInfo: LevelInfo;
  levelData: GameItem[];
  onBack: () => void;
  onLevelComplete: (score: number, stars: number) => void;
  isMuted: boolean;
  onToggleMute: () => void;
}

// Единый источник порогов звёзд по финальному счёту уровня — раньше 4/8 были
// захардкожены отдельно в расчёте stars при завершении уровня и отдельно в
// разметке модалки победы (заливка второй/третьей звезды), из-за чего их
// легко было развести правкой в одном месте и забыть про другое.
// Пересчитаны под экономику очков с множителем серии (см. getStreakMultiplier
// ниже): идеальное прохождение без единой ошибки теперь даёт 25 очков вместо
// прежних 10, а не 4/8 — 40%/80% от нового максимума, сохраняя прежнюю
// "щедрость" порогов относительно потолка очков.
const STAR_SCORE_THRESHOLDS = { second: 10, third: 20 } as const;

function getStarsForScore(score: number): number {
  if (score >= STAR_SCORE_THRESHOLDS.third) return 3;
  if (score >= STAR_SCORE_THRESHOLDS.second) return 2;
  return 1;
}

// Каждые STREAK_BONUS_STEP верных ответов подряд поднимают множитель очков за
// верный ответ на 1. Множитель считается по серии ПОСЛЕ текущего верного
// ответа (streak=1..2 → x1, 3..5 → x2, 6..8 → x3, ...), поэтому бонус
// ощущается сразу в момент, когда серия переваливает за очередной порог, а не
// с опозданием на один раунд.
const STREAK_BONUS_STEP = 3;

function getStreakMultiplier(streakAfterAnswer: number): number {
  return Math.floor(streakAfterAnswer / STREAK_BONUS_STEP) + 1;
}

// Русское склонение по числительному (1 очко / 2 очка / 5 очков) — без этого
// текст шеринга результата звучал бы неестественно на любом счёте, кроме 1.
function pluralizeRu(count: number, forms: [one: string, few: string, many: string]): string {
  const absCount = Math.abs(count);
  const mod10 = absCount % 10;
  const mod100 = absCount % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

// Сколько времени показывать статус кнопки «Поделиться» после клика (текст
// вида «Скопировано!») прежде чем вернуть исходную подпись.
const SHARE_FEEDBACK_DURATION_MS = 2000;

export const GameLevel: React.FC<GameLevelProps> = ({
  levelInfo,
  levelData,
  onBack,
  onLevelComplete,
  isMuted,
  onToggleMute
}) => {
  const TOTAL_ROUNDS = 10;
  const reduceMotion = useReducedMotion();
  const [round, setRound] = useState(1);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  // Статистика только для экрана итогов — на очки и механику не влияет.
  const [correctCount, setCorrectCount] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [currentPair, setCurrentPair] = useState<PairComparison | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isRevealed, setIsRevealed] = useState(false);
  const [floatingScore, setFloatingScore] = useState<{ text: string; type: 'plus' | 'minus'; id: number } | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [imageErrorMap, setImageErrorMap] = useState<Record<string, boolean>>({});
  // Временная подпись на кнопке «Поделиться» после клика («Скопировано!» /
  // «Не удалось скопировать») — null означает исходный текст кнопки.
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const nextRoundTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareFeedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Очередь уникальных пар на текущую игровую сессию (см. buildPairQueue) —
  // не даёт одной и той же паре встретиться дважды, пока не исчерпаны все
  // возможные комбинации.
  const pairQueueRef = useRef<[GameItem, GameItem][]>([]);

  // Выход из игры (размонтирование во время анимации перехода к следующему
  // раунду) не должен оставлять висящий колбэк, который дёргает
  // onLevelComplete по уже пропавшему компоненту.
  useEffect(() => {
    return () => {
      if (nextRoundTimeoutRef.current) {
        clearTimeout(nextRoundTimeoutRef.current);
      }
      if (shareFeedbackTimeoutRef.current) {
        clearTimeout(shareFeedbackTimeoutRef.current);
      }
    };
  }, []);

  const generateNewPair = useCallback(() => {
    // Очередь опустела (начало сессии или все уникальные пары уже
    // показывались) — строим и перетасовываем новую методом Фишера-Йетса.
    if (pairQueueRef.current.length === 0) {
      pairQueueRef.current = buildPairQueue(levelData);
    }

    const nextPair = pairQueueRef.current.shift();
    if (!nextPair) return; // в уровне меньше двух карточек — сравнивать нечего

    // Случайно решаем, какой из пары окажется сверху/снизу, чтобы позиция не
    // зависела от порядка построения очереди пар.
    const [itemA, itemB] = Math.random() < 0.5 ? nextPair : [nextPair[1], nextPair[0]];

    const isAMax = itemA.value >= itemB.value;
    const isAMin = itemA.value <= itemB.value;
    let correctItemId = '';

    if (levelInfo.comparisonType === 'max') {
      correctItemId = isAMax ? itemA.id : itemB.id;
    } else {
      correctItemId = isAMin ? itemA.id : itemB.id;
    }

    setCurrentPair({ itemA, itemB, correctItemId });
    setSelectedId(null);
    setIsRevealed(false);
  }, [levelData, levelInfo.comparisonType]);

  useEffect(() => {
    generateNewPair();
  }, [generateNewPair]);

  const handleCardClick = (item: GameItem) => {
    if (isRevealed || !currentPair) return;

    const isCorrect = item.id === currentPair.correctItemId;
    setSelectedId(item.id);
    setIsRevealed(true);

    // Очки за этот раунд считаем один раз здесь, чтобы одно и то же значение
    // пошло и в setScore, и в расчёт finalScore ниже — иначе легко разъехаться
    // при следующей правке экономики очков.
    const scoreDelta = isCorrect ? getStreakMultiplier(streak + 1) : -2;

    if (isCorrect) {
      audio.playCorrect();
      setScore(prev => prev + scoreDelta);
      setStreak(prev => prev + 1);
      setCorrectCount(prev => prev + 1);
      setBestStreak(prev => Math.max(prev, streak + 1));
      setFloatingScore({ text: `+${scoreDelta}`, type: 'plus', id: Date.now() });
    } else {
      audio.playWrong();
      setScore(prev => prev + scoreDelta);
      setStreak(0);
      setFloatingScore({ text: `${scoreDelta}`, type: 'minus', id: Date.now() });
    }

    if (nextRoundTimeoutRef.current) {
      clearTimeout(nextRoundTimeoutRef.current);
    }
    nextRoundTimeoutRef.current = setTimeout(() => {
      if (round >= TOTAL_ROUNDS) {
        const finalScore = score + scoreDelta;
        const stars = getStarsForScore(finalScore);

        setIsFinished(true);
        audio.playVictory();
        confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
        onLevelComplete(finalScore, stars);
      } else {
        setRound(prev => prev + 1);
        generateNewPair();
      }
    }, 1400);
  };

  const handleRestart = () => {
    audio.playClick();
    setRound(1);
    setScore(0);
    setStreak(0);
    setCorrectCount(0);
    setBestStreak(0);
    setIsFinished(false);
    pairQueueRef.current = []; // новая сессия — новая перетасованная очередь пар
    generateNewPair();
  };

  const handleImageError = (id: string) => {
    setImageErrorMap(prev => ({ ...prev, [id]: true }));
  };

  // Делится итогом прохождения: на устройствах с нативным шерингом (в
  // основном мобильные — а игра mobile-first) открывает системное меню
  // «Поделиться», иначе копирует текст в буфер обмена с подтверждением на
  // самой кнопке. Отмена пользователем системного диалога — не ошибка,
  // поэтому молча игнорируется.
  const showShareFeedback = (text: string) => {
    if (shareFeedbackTimeoutRef.current) {
      clearTimeout(shareFeedbackTimeoutRef.current);
    }
    setShareFeedback(text);
    shareFeedbackTimeoutRef.current = setTimeout(() => setShareFeedback(null), SHARE_FEEDBACK_DURATION_MS);
  };

  const handleShare = async () => {
    audio.playClick();
    const stars = getStarsForScore(score);
    const shareText = `Я набрал ${score} ${pluralizeRu(score, ['очко', 'очка', 'очков'])} и получил ${stars} ${pluralizeRu(stars, ['звезду', 'звезды', 'звёзд'])} на уровне «${levelInfo.title}» в GuessWhat! Сможешь лучше? 🎮`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ text: shareText, title: 'GuessWhat' });
      } catch {
        // AbortError при отмене диалога пользователем или API недоступен —
        // в обоих случаях показывать ошибку игроку незачем.
      }
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareText);
        showShareFeedback('Скопировано!');
      } catch {
        showShareFeedback('Не удалось скопировать');
      }
    } else {
      showShareFeedback('Не удалось скопировать');
    }
  };

  if (!currentPair) return null;

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.05 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col justify-between h-full p-4 overflow-hidden"
    >
      {/* Top Navigation Bar */}
      <div className="game-bar mb-3 shrink-0">
        <motion.button
          whileTap={{ scale: 0.9 }}
          className="menu-icon-btn shrink-0"
          onClick={onBack}
          title="Выход"
          aria-label="Выйти в меню"
        >
          <ArrowLeft size={22} />
        </motion.button>

        <div className="text-center px-1 min-w-0">
          <div className="game-kicker truncate">
            Уровень {levelInfo.id} • Задание {round}/{TOTAL_ROUNDS}
          </div>
          <div className="game-title truncate">
            {levelInfo.title} {levelInfo.icon}
          </div>
        </div>

        <motion.button
          whileTap={{ scale: 0.9 }}
          className="menu-icon-btn shrink-0"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
          aria-pressed={isMuted}
        >
          {isMuted ? <VolumeX size={20} className="icon-off" /> : <Volume2 size={20} className="icon-on" />}
        </motion.button>
      </div>

      {/* Round Progress Bar */}
      <div className="px-1 mb-4 shrink-0">
        <RoundProgress current={round} total={TOTAL_ROUNDS} />
      </div>

      {/* HUD: очки, путь к звёздам и серия в одной стеклянной панели */}
      {(() => {
        const curStars = getStarsForScore(score);
        const { second, third } = STAR_SCORE_THRESHOLDS;
        const target = curStars === 1 ? second : third;
        const pct = Math.max(0, Math.min(100, (score / third) * 100));
        const mult = getStreakMultiplier(streak);
        return (
          <div className="game-hud shrink-0 mb-3">
            <div className="game-hud-score">
              <small>Очки</small>
              <motion.strong
                key={score}
                className={`game-score-value${score < 0 ? ' is-neg' : ''}`}
                initial={reduceMotion ? false : { scale: 1.5 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 500, damping: 18 }}
              >
                {score}
              </motion.strong>
            </div>

            <div className="game-hud-goal">
              <div
                className="game-goal-track"
                role="progressbar"
                aria-label="Путь к звёздам"
                aria-valuemin={0}
                aria-valuemax={third}
                aria-valuenow={Math.max(0, Math.min(third, score))}
              >
                <div className="game-goal-fill" style={{ width: `${pct}%` }} />
                <span className={`game-goal-star is-lit`} style={{ left: '0%' }} aria-hidden="true"><Star size={14} /></span>
                <span className={`game-goal-star${curStars >= 2 ? ' is-lit' : ''}`} style={{ left: `${(second / third) * 100}%` }} aria-hidden="true"><Star size={14} /></span>
                <span className={`game-goal-star${curStars >= 3 ? ' is-lit' : ''}`} style={{ left: '100%' }} aria-hidden="true"><Star size={14} /></span>
              </div>
              <div className="game-goal-label">
                {curStars >= 3 ? '⭐⭐⭐ максимум' : `ещё ${Math.max(0, target - score)} до ${curStars + 1} ⭐`}
              </div>
            </div>

            <div className={`game-hud-streak${streak > 0 ? ' is-on' : ''}${streak >= STREAK_BONUS_STEP ? ' is-hot' : ''}`} aria-live="polite">
              <div className="game-streak-main">
                <Flame size={20} className="game-flame" aria-hidden="true" />
                <strong>{streak}</strong>
                {mult > 1 && <span className="game-streak-mult" title="Бонус очков за серию верных ответов подряд">×{mult}</span>}
              </div>
              <div className="game-streak-pips" aria-hidden="true">
                {Array.from({ length: STREAK_BONUS_STEP }, (_, i) => (
                  <span key={i} className={`game-streak-pip${i < streak % STREAK_BONUS_STEP ? ' is-on' : ''}`} />
                ))}
              </div>
              <span className="sr-only">Серия верных ответов: {streak}</span>
            </div>
          </div>
        );
      })()}

      {/* Floating Score Popups */}
      <AnimatePresence>
        {floatingScore && (
          <motion.div
            key={floatingScore.id}
            initial={{ opacity: 0, y: 0, scale: 0.5 }}
            animate={{ opacity: [0, 1, 1, 0], y: -100, scale: [0.5, 1.4, 1.2, 1] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1, ease: "easeOut" }}
            className={`float-score ${floatingScore.type === 'plus' ? 'is-plus' : 'is-minus'}`}
          >
            {floatingScore.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Gameplay Battle Arena */}
      <div className="flex flex-col flex-1 justify-center gap-4 relative py-2">
        {renderItemCard(
          currentPair.itemA,
          currentPair.correctItemId,
          selectedId,
          isRevealed,
          handleCardClick,
          imageErrorMap[currentPair.itemA.id],
          handleImageError,
          levelInfo,
          "top"
        )}

        <motion.div
          animate={reduceMotion || isRevealed ? undefined : { scale: [1, 1.1, 1] }}
          transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          className={`game-vs${isRevealed ? (selectedId === currentPair.correctItemId ? ' is-ok' : ' is-bad') : ''}`}
          aria-hidden="true"
        >
          {isRevealed ? (
            <motion.span
              key={round}
              className="game-vs-result"
              initial={reduceMotion ? false : { scale: 0, rotate: -45 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 460, damping: 16 }}
            >
              {selectedId === currentPair.correctItemId ? <Check size={26} strokeWidth={3.5} /> : <X size={26} strokeWidth={3.5} />}
            </motion.span>
          ) : 'VS'}
        </motion.div>

        {renderItemCard(
          currentPair.itemB,
          currentPair.correctItemId,
          selectedId,
          isRevealed,
          handleCardClick,
          imageErrorMap[currentPair.itemB.id],
          handleImageError,
          levelInfo,
          "bottom"
        )}
      </div>

      {/* Victory Modal Overlay */}
      <AnimatePresence>
        {isFinished && (
          <motion.div 
            initial={{ opacity: 0, backdropFilter: "blur(0px)" }}
            animate={{ opacity: 1, backdropFilter: "blur(20px)" }}
            className="win-overlay"
          >
            <motion.div
              initial={{ scale: 0.85, y: 40 }}
              animate={{ scale: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              className="win-card"
              role="dialog"
              aria-label="Итоги уровня"
            >
              <h2 className="win-title">{['', 'Уровень пройден', 'Отличная игра!', 'Безупречно!'][getStarsForScore(score)]}</h2>
              <p className="win-sub">{levelInfo.title} {levelInfo.icon}</p>

              <div className="win-stage">
              <div className="win-halo" aria-hidden="true" />
              <div className="win-rays" aria-hidden="true" />
              <div className="win-stars" aria-label={`Звёзд: ${getStarsForScore(score)} из 3`}>
                {[1, 2, 3].map(n => {
                  const lit = getStarsForScore(score) >= n;
                  return (
                    <motion.div
                      key={n}
                      initial={{ scale: 0, rotate: -40, opacity: 0 }}
                      animate={{ scale: n === 2 ? 1.25 : 1, rotate: n === 1 ? -12 : n === 3 ? 12 : 0, opacity: 1 }}
                      transition={{ delay: 0.15 + n * 0.25, type: "spring", stiffness: 300, damping: 14 }}
                    >
                      <Star size={56} className={`win-star${lit ? ' is-lit' : ''}`} style={{ animationDelay: `${0.5 + n * 0.25}s` }} />
                    </motion.div>
                  );
                })}
              </div>
              </div>


              <div className="win-score">
                <div className="game-kicker">Финишный счёт</div>
                <strong style={score < 0 ? { color: 'var(--accent-pink-soft)' } : undefined}><CountUp value={score} /></strong>
                <div className="win-sub">{pluralizeRu(score, ['очко', 'очка', 'очков'])}</div>
                {getStarsForScore(score) < 3 && (
                  <div className="win-progress" aria-hidden="true">
                    <motion.div
                      className="win-progress-fill"
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(0, Math.min(100, ((score - (getStarsForScore(score) === 1 ? 0 : STAR_SCORE_THRESHOLDS.second)) / ((getStarsForScore(score) === 1 ? STAR_SCORE_THRESHOLDS.second : STAR_SCORE_THRESHOLDS.third - STAR_SCORE_THRESHOLDS.second))) * 100))}%` }}
                      transition={{ delay: 0.9, duration: reduceMotion ? 0 : 0.7, ease: 'easeOut' }}
                    />
                  </div>
                )}
                <div className="win-next">
                  {getStarsForScore(score) >= 3
                    ? '⭐ Максимум — безупречно!'
                    : `Ещё ${(getStarsForScore(score) === 1 ? STAR_SCORE_THRESHOLDS.second : STAR_SCORE_THRESHOLDS.third) - score} до следующей ⭐`}
                </div>
                <div className="win-stats win-stats-inline">
                  <div className="win-stat">
                    <Check size={16} className="icon-on" aria-hidden="true" />
                    <strong>{correctCount}/{TOTAL_ROUNDS}</strong>
                    <span>верных</span>
                  </div>
                  <div className="win-stat">
                    <Flame size={16} className="game-flame" aria-hidden="true" />
                    <strong>{bestStreak}</strong>
                    <span>серия</span>
                  </div>
                </div>
              </div>

              <div className="win-actions">
                <NeonButton className="win-cta w-full whitespace-nowrap px-3 text-lg" onClick={handleRestart}>
                  <RotateCcw size={20} />
                  Ещё раз
                </NeonButton>
                <div className="win-actions-row">
                  <NeonButton variant="secondary" className="flex-1 whitespace-nowrap px-3 text-sm min-h-[48px]" onClick={onBack}>
                    <CheckCircle2 size={18} />
                    Меню
                  </NeonButton>
                  <NeonButton
                    variant="secondary"
                    className="win-share flex-1 whitespace-nowrap px-3 text-sm min-h-[48px]"
                    onClick={handleShare}
                    aria-label="Поделиться результатом уровня"
                  >
                    <Share2 size={16} />
                    {shareFeedback ?? 'Поделиться'}
                  </NeonButton>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

/** Плавный счётчик 0 → value (без анимации при prefers-reduced-motion). */
const CountUp: React.FC<{ value: number }> = ({ value }) => {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce) { setShown(value); return; }
    const start = performance.now();
    const dur = 900;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <>{shown}</>;
};

/**
 * Строит перетасованную очередь всех уникальных пар карточек для одной
 * игровой сессии, чтобы одна и та же пара не выпадала дважды подряд/за
 * сессию (пока не будут показаны все комбинации). Пары с одинаковым
 * значением исключаются из очереди — сравнивать по ним нечего, и раньше
 * это приводило к штрафу за фактически верный ответ. Если у всех карточек
 * значение совпадает (вырожденный набор данных), используем все пары как
 * запасной вариант, чтобы игра не сломалась.
 */
function buildPairQueue(items: GameItem[]): [GameItem, GameItem][] {
  const distinctValuePairs: [GameItem, GameItem][] = [];
  const allPairs: [GameItem, GameItem][] = [];

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const pair: [GameItem, GameItem] = [items[i], items[j]];
      allPairs.push(pair);
      if (items[i].value !== items[j].value) {
        distinctValuePairs.push(pair);
      }
    }
  }

  return fisherYatesShuffle(distinctValuePairs.length > 0 ? distinctValuePairs : allPairs);
}

function resolveAssetUrl(path: string): string {
  if (path.startsWith('http')) return path;
  return import.meta.env.BASE_URL.replace(/\/$/, '') + path;
}

function renderItemCard(
  item: GameItem,
  correctItemId: string,
  selectedId: string | null,
  isRevealed: boolean,
  onClick: (item: GameItem) => void,
  hasImageError: boolean,
  onError: (id: string) => void,
  levelInfo: LevelInfo,
  position: "top" | "bottom"
) {
  const isSelected = selectedId === item.id;
  const isCorrect = item.id === correctItemId;

  let stateClasses = "";
  let animationProps = {};

  if (isRevealed) {
    if (isCorrect) {
      stateClasses = "is-correct";
      animationProps = { scale: [1, 1.04, 1], transition: { duration: 0.5 } };
    } else if (isSelected) {
      stateClasses = "is-wrong";
      animationProps = { x: [0, -12, 12, -12, 12, 0], transition: { duration: 0.5 } };
    } else {
      stateClasses = "is-dim";
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isRevealed) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      onClick(item);
    }
  };

  return (
    <motion.div
      layoutId={item.id + position} // to smoothly animate out/in on new rounds if Framer Motion supports it across renders
      animate={animationProps}
      whileTap={!isRevealed ? { scale: 0.95 } : {}}
      className={`game-card game-card--${position} ${stateClasses}`}
      onClick={() => onClick(item)}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={isRevealed ? -1 : 0}
      aria-label={`${item.nameRu}, нажми, если думаешь, что это верный ответ`}
      aria-disabled={isRevealed}
    >
      {isRevealed && (isCorrect || isSelected) && (
        <motion.div
          initial={{ scale: 0, rotate: -30 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 16 }}
          className={`game-badge ${isCorrect ? 'is-correct' : 'is-wrong'}`}
          aria-hidden="true"
        >
          {isCorrect ? <Check size={20} strokeWidth={3.5} /> : <X size={20} strokeWidth={3.5} />}
        </motion.div>
      )}
      <div className="game-card-media group">
        {item.imageUri && !hasImageError ? (
          <img
            src={resolveAssetUrl(item.imageUri)}
            alt={item.nameRu}
            className="game-card-img"
            onError={() => onError(item.id)}
          />
        ) : (
          <div className="game-card-emoji">{item.emoji}</div>
        )}
        <div className="game-card-name">
          {item.emoji} {item.nameRu}
        </div>
      </div>

      <div className="game-card-foot">
        {isRevealed ? (
          <motion.div 
            initial={{ scale: 0.3, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 400, damping: 15 }}
            className={`game-value ${isCorrect ? 'is-correct' : 'is-wrong'}`}
          >
            <span className="opacity-80">{levelInfo.icon}</span> {item.displayValue}
          </motion.div>
        ) : (
          <div className="game-card-hint">
            <span className="game-card-hint-dot" aria-hidden="true" />
            Нажми, чтобы выбрать
          </div>
        )}
      </div>
    </motion.div>
  );
}
