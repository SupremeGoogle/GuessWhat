import React, { useEffect, useState } from 'react';
import { Play, Volume2, VolumeX, Trophy, Star, Grid } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { audio } from '../utils/audio';
import { GameStats, LevelInfo } from '../types';

/** Плавный счётчик: от прежнего значения к новому за ~700 мс (без анимации при reduced-motion). */
const useCountUp = (target: number, disabled: boolean) => {
  const [value, setValue] = useState(disabled ? target : 0);
  useEffect(() => {
    if (disabled) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, disabled]);
  return value;
};

interface StartMenuProps {
  onStartGame: () => void;
  onOpenLevelSelect: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  stats: GameStats;
  levels: LevelInfo[];
  /** Уровень, который откроет кнопка «Играть»/«Продолжить» — см.
   * `getContinueLevelId` в `src/lib/storage.ts`. */
  continueLevelId: number;
}

export const StartMenu: React.FC<StartMenuProps> = ({
  onStartGame,
  onOpenLevelSelect,
  isMuted,
  onToggleMute,
  stats,
  levels,
  continueLevelId
}) => {
  // Раньше это число было захардкожено текстом («11 уровней») и переставало
  // соответствовать реальному состоянию `levels` при любой правке
  // разблокировок — тот же класс бага, что уже чинили в `LevelSelect.tsx`
  // (см. «Хардкоженная надпись "Уровень 1 открыт!"», 2026-08-26).
  const unlockedCount = levels.filter(lvl => lvl.isUnlocked).length;
  // Пока у игрока нет ни одной звезды ни на одном уровне — это новый игрок
  // без прогресса: кнопка одноразово подписана «ИГРАТЬ» и ведёт на уровень 1
  // (в этом состоянии `continueLevelId` и так всегда равен 1). Как только
  // появляется хотя бы одна звезда, кнопка становится «ПРОДОЛЖИТЬ» и ведёт на
  // первый неоконченный уровень.
  const hasProgress = stats.starsEarned > 0;
  const handleStart = () => {
    audio.playClick();
    onStartGame();
  };

  const handleLevels = () => {
    audio.playClick();
    onOpenLevelSelect();
  };

  const reduce = useReducedMotion();
  const starsShown = useCountUp(stats.starsEarned, !!reduce);
  const scoreShown = useCountUp(stats.totalScore, !!reduce);
  const maxStars = levels.length * 3;
  const starsLeft = Math.max(0, maxStars - stats.starsEarned);
  const pathPct = levels.length ? Math.round((unlockedCount / levels.length) * 100) : 0;
  const starPct = maxStars ? Math.round((stats.starsEarned / maxStars) * 100) : 0;
  const rise = (i: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { delay: 0.08 * i, duration: 0.45, ease: 'easeOut' as const }
        };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="menu-stage flex flex-col justify-between h-full p-5 pb-8"
    >
      <div className="splash-orb splash-orb--purple" aria-hidden="true" />
      <div className="splash-orb splash-orb--cyan" aria-hidden="true" />
      <div className="menu-halo" aria-hidden="true" />
      {/* Header bar */}
      <motion.div {...rise(0)} className="menu-bar">
        <div className="menu-stat menu-stat--gold" aria-label={`Звёзды: ${stats.starsEarned}`}>
          <Star size={18} fill="var(--accent-gold)" color="var(--accent-gold)" />
          <span>{starsShown}</span>
        </div>
        <div className="menu-stat menu-stat--cyan" aria-label={`Очки: ${stats.totalScore}`}>
          <Trophy size={18} color="var(--accent-cyan)" />
          <span>{scoreShown}</span>
        </div>
        <motion.button
          whileTap={{ scale: 0.92 }}
          className="menu-icon-btn"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
          aria-pressed={isMuted}
        >
          {isMuted ? <VolumeX size={20} color="#ff6b8a" /> : <Volume2 size={20} color="var(--accent-green)" />}
        </motion.button>
      </motion.div>

      {/* Hero */}
      <div className="flex flex-col items-center text-center gap-3 my-auto">
        <motion.div {...rise(1)} className="menu-logo-wrap">
          <span className="menu-orbit" aria-hidden="true" />
          <span className="menu-orbit menu-orbit--inner" aria-hidden="true" />
          <span className="menu-spark menu-spark--a" aria-hidden="true" />
          <span className="menu-spark menu-spark--b" aria-hidden="true" />
          <div className="splash-logo menu-logo">
          <motion.span
            aria-hidden="true"
            className="text-6xl"
            animate={reduce ? undefined : { y: [0, -6, 0] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
          >
            🧠
          </motion.span>
          </div>
        </motion.div>

        <motion.h1 {...rise(2)} className="splash-title text-5xl font-black leading-tight mt-3">
          GuessWhat
        </motion.h1>

        <motion.p {...rise(3)} className="menu-tagline">
          Интеллектуальная игра соревнований и неожиданных фактов
        </motion.p>

        <motion.ul {...rise(3.5)} className="menu-pills" aria-label="Как играть">
          <li className="menu-pill"><span aria-hidden="true">🆚</span>Сравни</li>
          <li className="menu-pill"><span aria-hidden="true">🔥</span>Серия</li>
          <li className="menu-pill"><span aria-hidden="true">⭐</span>3 звезды</li>
        </motion.ul>
      </div>

      {/* Bottom dock: прогресс + действия в зоне большого пальца */}
      <motion.div {...rise(4)} className="menu-dock">
      <div className="menu-progress">
        <div className="menu-prog-head">
          <span className="menu-prog-title">Твой путь</span>
          <span className="menu-prog-count">
            {unlockedCount}<span className="menu-prog-of"> / {levels.length}</span>
          </span>
        </div>
        <div
          className="menu-path"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={levels.length}
          aria-valuenow={unlockedCount}
          aria-label="Открытые уровни"
        >
          <div className="menu-path-fill" style={{ width: `${pathPct}%` }} />
        </div>
        <div className="menu-stars-row">
          <Star size={16} fill="var(--accent-gold)" color="var(--accent-gold)" aria-hidden="true" />
          <div
            className="menu-stars-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={maxStars}
            aria-valuenow={stats.starsEarned}
            aria-label="Собрано звёзд"
          >
            <div className="menu-stars-fill" style={{ width: `${starPct}%` }} />
          </div>
          <span className="menu-stars-note">
            {starsLeft === 0 ? 'Все ⭐!' : `ещё ${starsLeft} ⭐`}
          </span>
        </div>
      </div>
        <div className="menu-actions">
          <button onClick={handleStart} className="menu-cta">
            <Play fill="currentColor" size={22} />
            <span className="menu-cta-label">
              <span>{hasProgress ? 'ПРОДОЛЖИТЬ' : 'ИГРАТЬ'}</span>
              <span className="menu-cta-sub">Уровень {continueLevelId}</span>
            </span>
          </button>

          <button onClick={handleLevels} className="menu-secondary">
            <Grid size={18} color="var(--accent-cyan)" />
            <span>Выбор уровней ({levels.length})</span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
