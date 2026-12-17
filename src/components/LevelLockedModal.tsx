import React, { useEffect } from 'react';
import { Lock, LockOpen, Sparkles, Star, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { LevelInfo } from '../types';
import { NeonButton } from './ui/NeonButton';

interface LevelLockedModalProps {
  level: LevelInfo | null;
  /** Уровень, который реально откроет доступ к `level` — обычно предыдущий
   * по `id` уровень (цепочка `UNLOCK_NEXT_LEVEL_STARS` в `App.tsx`
   * разблокирует уровни строго по одному), а если и он ещё не открыт —
   * `continueLevelId` из `getContinueLevelId` уже указывает на первый
   * реально доступный шаг игрока к цели. */
  continueLevel: LevelInfo;
  /** Сколько звёзд нужно набрать в `continueLevel` (UNLOCK_NEXT_LEVEL_STARS). */
  requiredStars?: number;
  onClose: () => void;
  onPlayContinue: () => void;
}

export const LevelLockedModal: React.FC<LevelLockedModalProps> = ({
  level,
  continueLevel,
  requiredStars = 2,
  onClose,
  onPlayContinue
}) => {
  const have = Math.min(continueLevel.stars ?? 0, 3);
  const left = Math.max(requiredStars - have, 0);

  // Esc закрывает модалку (клавиатура / внешняя клавиатура на планшете).
  useEffect(() => {
    if (!level) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [level, onClose]);

  return (
    <AnimatePresence>
      {level && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="lock-overlay"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Уровень ${level.id} заблокирован`}
            initial={{ scale: 0.92, y: 28, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.92, y: 28, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="lock-card"
            onClick={e => e.stopPropagation()}
          >
            <div className="lock-orb lock-orb--a" aria-hidden="true" />
            <div className="lock-orb lock-orb--b" aria-hidden="true" />
            <button onClick={onClose} className="lock-close" aria-label="Закрыть">
              <X size={22} />
            </button>

            <div className="lock-medal">
              <Lock size={44} />
            </div>

            <div className="lock-kicker">Уровень #{level.id}</div>
            <h3 className="lock-title">Пока закрыт</h3>

            <p className="lock-topic">
              Тема: <strong>{level.title}</strong>
            </p>

            <div className="lock-req">
              <div className="lock-req-head">
                <Sparkles size={16} /> Как открыть
              </div>
              <div className="lock-req-body">
                Пройди уровень {continueLevel.id} «<strong>{continueLevel.title}</strong>» минимум на {requiredStars} ⭐ — и этот откроется.
              </div>
              <div
                className="lock-stars"
                role="progressbar"
                aria-label="Звёзды для открытия"
                aria-valuemin={0}
                aria-valuemax={requiredStars}
                aria-valuenow={Math.min(have, requiredStars)}
              >
                {Array.from({ length: requiredStars }, (_, i) => (
                  <span
                    key={i}
                    className={`lock-star-slot ${i < have ? 'is-earned' : 'is-empty'}`}
                    style={{ '--i': i } as React.CSSProperties}
                  >
                    <Star size={24} className={i < have ? 'lock-star is-earned' : 'lock-star is-empty'} />
                  </span>
                ))}
                <span className={`lock-goal${left === 0 ? ' is-ready' : ''}`} aria-hidden="true">
                  <LockOpen size={14} /> Уровень {level.id}
                </span>
                <span className={`lock-stars-note${left === 0 ? ' is-done' : ''}`}>
                  {left > 0 ? `${Math.min(have, requiredStars)} из ${requiredStars} · ещё ${left} ⭐` : 'Условие выполнено ✓'}
                </span>
              </div>
            </div>

            <NeonButton className="lock-cta" onClick={onPlayContinue}>
              Играть в уровень {continueLevel.id} 🚀
            </NeonButton>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
