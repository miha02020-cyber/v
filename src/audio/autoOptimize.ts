// Automatic hardware-adaptive optimization for weak laptops, tablets, and phones
import type { OptimizationSettings } from '../types/daw';

export function detectOptimalSettings(): OptimizationSettings {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const mem =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? Number((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4)
      : 4;
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const isTouchDevice =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: coarse)').matches;

  const isLowSpec = cores <= 4 || mem <= 4 || prefersReducedMotion || isTouchDevice;

  return {
    ecoMode: isLowSpec,
    maxVoices: isLowSpec ? 28 : 48,
    lookaheadMs: isLowSpec ? 45 : 35,
    meterFps: isLowSpec ? 15 : 30,
    maxCachedSamples: isLowSpec ? 96 : 140,
  };
}
