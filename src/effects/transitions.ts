export type TransitionType = 'none' | 'fade' | 'dip-to-black';

export interface ClipTransitionConfig {
  fadeInSec: number;   // e.g. 0.5 seconds
  fadeOutSec: number;  // e.g. 0.5 seconds
  transitionType: TransitionType;
}

export const DEFAULT_TRANSITION_CONFIG: ClipTransitionConfig = {
  fadeInSec: 0,
  fadeOutSec: 0,
  transitionType: 'none',
};

export function computeEffectiveClipOpacity(
  baseOpacity: number,
  clipStartSec: number,
  clipDurationSec: number,
  currentSec: number,
  config: ClipTransitionConfig = DEFAULT_TRANSITION_CONFIG
): { opacity: number; dipBlackAlpha: number } {
  const safeBase = Math.min(1, Math.max(0, baseOpacity));
  if (config.transitionType === 'none' || clipDurationSec <= 0) {
    return { opacity: safeBase, dipBlackAlpha: 0 };
  }

  const elapsed = Math.max(0, currentSec - clipStartSec);
  const remaining = Math.max(0, clipStartSec + clipDurationSec - currentSec);

  let fadeFactor = 1;

  if (config.fadeInSec > 0 && elapsed < config.fadeInSec) {
    fadeFactor = Math.min(fadeFactor, Math.max(0, elapsed / config.fadeInSec));
  }

  if (config.fadeOutSec > 0 && remaining < config.fadeOutSec) {
    fadeFactor = Math.min(fadeFactor, Math.max(0, remaining / config.fadeOutSec));
  }

  // Smoothstep easing so fades look natural instead of linear
  const eased = fadeFactor * fadeFactor * (3 - 2 * fadeFactor);

  if (config.transitionType === 'dip-to-black') {
    return {
      opacity: safeBase,
      dipBlackAlpha: Math.min(1, Math.max(0, 1 - eased)),
    };
  }

  return {
    opacity: safeBase * eased,
    dipBlackAlpha: 0,
  };
}