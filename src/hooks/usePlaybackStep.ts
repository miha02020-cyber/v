import { useEffect, useState, type RefObject } from 'react';
import { audioEngine } from '../audio/AudioEngine';

export function useIsPlaying(): boolean {
  const [isPlaying, setIsPlaying] = useState(() => audioEngine.getIsPlaying());

  useEffect(() => {
    return audioEngine.subscribeStep((_step, playing) => {
      setIsPlaying((prev) => (prev === playing ? prev : playing));
    });
  }, []);

  return isPlaying;
}

export function usePlaybackState(): { isPlaying: boolean; currentStep: number } {
  const [state, setState] = useState(() => ({
    isPlaying: audioEngine.getIsPlaying(),
    currentStep: audioEngine.getCurrentStep(),
  }));

  useEffect(() => {
    return audioEngine.subscribeStep((step, playing) => {
      setState((prev) =>
        prev.currentStep === step && prev.isPlaying === playing
          ? prev
          : { isPlaying: playing, currentStep: step }
      );
    });
  }, []);

  return state;
}

/**
 * Drives a playhead line directly via GPU `transform: translate3d(...)` on rAF
 * with ZERO React re-renders so playback glides smoothly even on weak laptops.
 */
export function useSmoothPlayhead(
  elRef: RefObject<HTMLDivElement | null>,
  getPositionPx: (continuousStep: number, playing: boolean) => { x: number; visible: boolean },
  depsKey: string | number
) {
  useEffect(() => {
    const apply = (contStep: number, playing: boolean) => {
      const el = elRef.current;
      if (!el) return;
      const { x, visible } = getPositionPx(contStep, playing);
      if (!visible) {
        el.style.opacity = '0';
        return;
      }
      el.style.opacity = '1';
      el.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    };

    apply(audioEngine.getContinuousStep(), audioEngine.getIsPlaying());
    return audioEngine.subscribeContinuousPlayhead(apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depsKey]);
}
