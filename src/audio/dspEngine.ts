import { ONLINE_MULTI_INSTRUMENTS, findClosestInstrumentSample } from '../data/onlineSounds';
import type { FxInstance, InstrumentConfig } from '../types/daw';
import { sampleCache } from './sampleCache';

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Reusable noise buffer per AudioContext to avoid re-allocating on weak CPUs
const noiseBufferMap = new WeakMap<BaseAudioContext, AudioBuffer>();
export function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = noiseBufferMap.get(ctx);
  if (existing) return existing;
  const length = Math.floor(ctx.sampleRate * 1.5);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferMap.set(ctx, buf);
  return buf;
}

// Cached algorithmic Impulse Response for Eco Mode or instant fallback
const ecoIrMap = new WeakMap<BaseAudioContext, AudioBuffer>();
function getSyntheticIr(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const cached = ecoIrMap.get(ctx);
  if (cached && Math.abs(cached.duration - seconds) < 0.2) return cached;
  const len = Math.max(1024, Math.floor(ctx.sampleRate * seconds));
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      out[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
    }
  }
  ecoIrMap.set(ctx, ir);
  return ir;
}

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const k = Math.max(1, amount);
  const nSamples = 1024;
  const buf = new ArrayBuffer(nSamples * 4);
  const curve = new Float32Array(buf);
  const deg = Math.PI / 180;
  for (let i = 0; i < nSamples; ++i) {
    const x = (i * 2) / nSamples - 1;
    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function makeBitcrushCurve(bits: number): Float32Array<ArrayBuffer> {
  const nSamples = 1024;
  const buf = new ArrayBuffer(nSamples * 4);
  const curve = new Float32Array(buf);
  const levels = Math.pow(2, Math.max(2, Math.min(16, bits)));
  for (let i = 0; i < nSamples; i++) {
    const x = (i * 2) / nSamples - 1;
    curve[i] = Math.round(x * levels) / levels;
  }
  return curve;
}

export interface FxChainBuildResult {
  input: AudioNode;
  output: AudioNode;
  cleanup: () => void;
}

export function buildFxChain(
  ctx: BaseAudioContext,
  fxList: FxInstance[],
  ecoMode: boolean
): FxChainBuildResult {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const activeOscillators: OscillatorNode[] = [];
  const allNodes: AudioNode[] = [input, output];

  let cursor: AudioNode = input;

  for (const fx of fxList) {
    if (!fx.enabled) continue;

    if (fx.type === 'eq3') {
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 180;
      low.gain.value = Number(fx.params.lowGain ?? 0);

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = Number(fx.params.midFreq ?? 1000);
      mid.Q.value = 1.1;
      mid.gain.value = Number(fx.params.midGain ?? 0);

      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 4800;
      high.gain.value = Number(fx.params.highGain ?? 0);

      cursor.connect(low);
      low.connect(mid);
      mid.connect(high);
      cursor = high;
      allNodes.push(low, mid, high);
    } else if (fx.type === 'compressor') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = Number(fx.params.threshold ?? -18);
      comp.ratio.value = Number(fx.params.ratio ?? 4);
      comp.attack.value = Number(fx.params.attack ?? 0.01);
      comp.release.value = Number(fx.params.release ?? 0.15);

      const makeup = ctx.createGain();
      makeup.gain.value = Number(fx.params.makeup ?? 1.1);

      cursor.connect(comp);
      comp.connect(makeup);
      cursor = makeup;
      allNodes.push(comp, makeup);
    } else if (fx.type === 'delay') {
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const merge = ctx.createGain();
      const delay = ctx.createDelay(2.0);
      const feedback = ctx.createGain();
      const tone = ctx.createBiquadFilter();

      const mix = Math.max(0, Math.min(1, Number(fx.params.mix ?? 0.28)));
      dry.gain.value = 1 - mix * 0.4;
      wet.gain.value = mix;
      delay.delayTime.value = Math.max(0.02, Math.min(1.8, Number(fx.params.timeMs ?? 320) / 1000));
      feedback.gain.value = Math.max(0, Math.min(0.85, Number(fx.params.feedback ?? 0.36)));
      tone.type = 'lowpass';
      tone.frequency.value = Number(fx.params.tone ?? 4500);

      cursor.connect(dry);
      dry.connect(merge);

      cursor.connect(delay);
      delay.connect(tone);
      tone.connect(feedback);
      feedback.connect(delay);
      tone.connect(wet);
      wet.connect(merge);

      cursor = merge;
      allNodes.push(dry, wet, merge, delay, feedback, tone);
    } else if (fx.type === 'reverb') {
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const merge = ctx.createGain();
      const convolver = ctx.createConvolver();

      const mix = Math.max(0, Math.min(1, Number(fx.params.mix ?? 0.25)));
      const decay = Math.max(0.4, Math.min(4.0, Number(fx.params.decay ?? 1.8)));
      const irUrl = String(fx.params.irUrl ?? '');

      dry.gain.value = 1 - mix * 0.35;
      wet.gain.value = mix;

      // In Eco Mode use short synthetic IR to save CPU convolution cycles; otherwise use downloaded internet IR!
      const cachedIr = !ecoMode && irUrl ? sampleCache.getCachedSync(irUrl) : null;
      if (cachedIr) {
        convolver.buffer = cachedIr;
      } else {
        convolver.buffer = getSyntheticIr(ctx, ecoMode ? Math.min(0.9, decay) : decay);
        if (!ecoMode && irUrl && ctx instanceof AudioContext) {
          void sampleCache.getOrLoad(irUrl, ctx).then((buf) => {
            if (buf) {
              try {
                convolver.buffer = buf;
              } catch {
                // ignore if disconnected
              }
            }
          });
        }
      }

      cursor.connect(dry);
      dry.connect(merge);
      cursor.connect(convolver);
      convolver.connect(wet);
      wet.connect(merge);

      cursor = merge;
      allNodes.push(dry, wet, merge, convolver);
    } else if (fx.type === 'chorus') {
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const merge = ctx.createGain();
      const delay = ctx.createDelay(0.1);
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();

      const mix = Math.max(0, Math.min(1, Number(fx.params.mix ?? 0.35)));
      dry.gain.value = 1 - mix * 0.3;
      wet.gain.value = mix;
      delay.delayTime.value = 0.018;
      lfo.type = 'sine';
      lfo.frequency.value = Number(fx.params.rate ?? 1.2);
      lfoGain.gain.value = Math.max(0.001, Math.min(0.015, Number(fx.params.depthMs ?? 6) / 1000));

      lfo.connect(lfoGain);
      lfoGain.connect(delay.delayTime);
      lfo.start();
      activeOscillators.push(lfo);

      cursor.connect(dry);
      dry.connect(merge);
      cursor.connect(delay);
      delay.connect(wet);
      wet.connect(merge);

      cursor = merge;
      allNodes.push(dry, wet, merge, delay, lfo, lfoGain);
    } else if (fx.type === 'distortion') {
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const merge = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      const tone = ctx.createBiquadFilter();

      const mix = Math.max(0, Math.min(1, Number(fx.params.mix ?? 0.45)));
      dry.gain.value = 1 - mix;
      wet.gain.value = mix;
      shaper.curve = makeDistortionCurve(Number(fx.params.drive ?? 22));
      shaper.oversample = ecoMode ? 'none' : '2x';
      tone.type = 'lowpass';
      tone.frequency.value = Number(fx.params.tone ?? 5000);

      cursor.connect(dry);
      dry.connect(merge);
      cursor.connect(shaper);
      shaper.connect(tone);
      tone.connect(wet);
      wet.connect(merge);

      cursor = merge;
      allNodes.push(dry, wet, merge, shaper, tone);
    } else if (fx.type === 'filter') {
      const filt = ctx.createBiquadFilter();
      filt.type = (fx.params.filterType as BiquadFilterType) || 'lowpass';
      filt.frequency.value = Number(fx.params.cutoff ?? 2200);
      filt.Q.value = Number(fx.params.resonance ?? 3.5);

      const lfoDepth = Number(fx.params.lfoDepth ?? 800);
      if (lfoDepth > 0 && !ecoMode) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = Number(fx.params.lfoRate ?? 1.5);
        lfoGain.gain.value = lfoDepth;
        lfo.connect(lfoGain);
        lfoGain.connect(filt.frequency);
        lfo.start();
        activeOscillators.push(lfo);
        allNodes.push(lfo, lfoGain);
      }

      cursor.connect(filt);
      cursor = filt;
      allNodes.push(filt);
    } else if (fx.type === 'bitcrusher') {
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const merge = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      const warmth = ctx.createBiquadFilter();

      const mix = Math.max(0, Math.min(1, Number(fx.params.mix ?? 0.5)));
      dry.gain.value = 1 - mix;
      wet.gain.value = mix;
      shaper.curve = makeBitcrushCurve(Number(fx.params.bits ?? 8));
      warmth.type = 'lowpass';
      warmth.frequency.value = Number(fx.params.warmth ?? 4200);

      cursor.connect(dry);
      dry.connect(merge);
      cursor.connect(shaper);
      shaper.connect(warmth);
      warmth.connect(wet);
      wet.connect(merge);

      cursor = merge;
      allNodes.push(dry, wet, merge, shaper, warmth);
    }
  }

  cursor.connect(output);

  return {
    input,
    output,
    cleanup: () => {
      activeOscillators.forEach((osc) => {
        try {
          osc.stop();
        } catch {
          // ignore
        }
      });
      allNodes.forEach((node) => {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      });
    },
  };
}

export interface TriggerNoteOptions {
  ctx: BaseAudioContext;
  destination: AudioNode;
  instrument: InstrumentConfig;
  midi: number;
  startTime: number;
  durationSec: number;
  velocity: number;
  ecoMode: boolean;
  preloadedBuffers?: Map<string, AudioBuffer>;
  onVoiceStart?: (stopFn: () => void, endTime: number) => void;
}

export function triggerInstrumentNote(opts: TriggerNoteOptions): void {
  const {
    ctx,
    destination,
    instrument,
    midi,
    startTime,
    durationSec,
    velocity,
    ecoMode,
    preloadedBuffers,
    onVoiceStart,
  } = opts;

  const vel = Math.max(0.05, Math.min(1, velocity));
  const t0 = Math.max(ctx.currentTime, startTime);

  if (instrument.type === 'tripleosc') {
    const p = instrument.params;
    const amp = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = p.filterType;
    filter.frequency.setValueAtTime(p.filterCutoff, t0);
    filter.Q.setValueAtTime(p.filterRes, t0);

    const stopAt = t0 + durationSec + p.release + 0.04;
    const peak = 0.28 * vel;
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.linearRampToValueAtTime(peak, t0 + Math.max(0.003, p.attack));
    amp.gain.linearRampToValueAtTime(Math.max(0.0001, peak * p.sustain), t0 + p.attack + p.decay);
    amp.gain.setValueAtTime(Math.max(0.0001, peak * p.sustain), t0 + durationSec);
    amp.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    filter.connect(amp);
    amp.connect(destination);

    const oscs: AudioScheduledSourceNode[] = [];
    const addOsc = (wave: OscillatorType, vol: number, coarse: number, fine: number) => {
      if (vol <= 0.01) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(midiToFreq(midi + coarse), t0);
      osc.detune.setValueAtTime(fine, t0);
      g.gain.value = vol;
      osc.connect(g);
      g.connect(filter);
      osc.start(t0);
      osc.stop(stopAt + 0.02);
      oscs.push(osc);
    };

    addOsc(p.osc1Wave, p.osc1Vol, p.osc1Coarse, p.osc1Fine);
    addOsc(p.osc2Wave, p.osc2Vol, p.osc2Coarse, p.osc2Fine);
    if (!ecoMode || p.osc3Vol > 0.05) {
      addOsc(p.osc3Wave, p.osc3Vol, p.osc3Coarse, 0);
    }

    if (p.noiseVol > 0.01) {
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      noise.loop = true;
      const ng = ctx.createGain();
      ng.gain.value = p.noiseVol * 0.4;
      noise.connect(ng);
      ng.connect(filter);
      noise.start(t0);
      noise.stop(stopAt + 0.02);
      oscs.push(noise);
    }

    onVoiceStart?.(() => {
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {
          // ignore
        }
      });
    }, stopAt);
  } else if (instrument.type === 'organic') {
    const p = instrument.params;
    const amp = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = p.filterCutoff;

    const stopAt = t0 + durationSec + p.release + 0.04;
    const peak = 0.22 * vel;
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.linearRampToValueAtTime(peak, t0 + Math.max(0.005, p.attack));
    amp.gain.setValueAtTime(peak, t0 + durationSec);
    amp.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    filter.connect(amp);
    amp.connect(destination);

    const baseFreq = midiToFreq(midi);
    const maxHarmonics = ecoMode ? 4 : 6;
    const oscs: OscillatorNode[] = [];

    for (let i = 0; i < maxHarmonics; i++) {
      const level = p.harmonics[i] ?? 0;
      if (level <= 0.02) continue;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * (i + 1), t0);
      osc.detune.setValueAtTime((i % 2 === 0 ? 1 : -1) * p.detune, t0);
      g.gain.value = level / (i + 1);
      osc.connect(g);
      g.connect(filter);
      osc.start(t0);
      osc.stop(stopAt + 0.02);
      oscs.push(osc);
    }

    onVoiceStart?.(() => {
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {
          // ignore
        }
      });
    }, stopAt);
  } else if (instrument.type === 'fmsynth') {
    const p = instrument.params;
    const baseFreq = midiToFreq(midi);
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const amp = ctx.createGain();

    carrier.type = p.carrierWave;
    carrier.frequency.setValueAtTime(baseFreq, t0);
    mod.type = p.modWave;
    mod.frequency.setValueAtTime(baseFreq * p.modRatio, t0);

    const stopAt = t0 + durationSec + p.release + 0.04;
    modGain.gain.setValueAtTime(p.modIndex * vel, t0);
    modGain.gain.exponentialRampToValueAtTime(1, t0 + Math.max(0.03, p.modDecay));

    const peak = 0.34 * vel;
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.linearRampToValueAtTime(peak, t0 + Math.max(0.003, p.attack));
    amp.gain.linearRampToValueAtTime(Math.max(0.0001, peak * p.sustain), t0 + p.attack + p.decay);
    amp.gain.setValueAtTime(Math.max(0.0001, peak * p.sustain), t0 + durationSec);
    amp.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(amp);
    amp.connect(destination);

    carrier.start(t0);
    mod.start(t0);
    carrier.stop(stopAt + 0.02);
    mod.stop(stopAt + 0.02);

    onVoiceStart?.(() => {
      try {
        carrier.stop();
        mod.stop();
      } catch {
        // ignore
      }
    }, stopAt);
  } else if (instrument.type === 'kicker') {
    const p = instrument.params;
    // Pitch follows MIDI around C2 (36) for 808 basslines!
    const semitoneOffset = midi - 36;
    const pitchScale = Math.pow(2, semitoneOffset / 12);
    const startF = Math.min(800, Math.max(40, p.startFreq * pitchScale));
    const endF = Math.min(350, Math.max(24, p.endFreq * pitchScale));
    const totalLen = Math.max(0.1, p.length);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startF, t0);
    osc.frequency.exponentialRampToValueAtTime(endF, t0 + Math.max(0.02, p.sweepDecay));

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.001, t0);
    amp.gain.linearRampToValueAtTime(0.85 * vel, t0 + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + totalLen);

    let lastNode: AudioNode = osc;
    if (p.drive > 0.05) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(p.drive * 40);
      osc.connect(shaper);
      lastNode = shaper;
    }

    lastNode.connect(amp);
    amp.connect(destination);

    const sources: AudioScheduledSourceNode[] = [osc];
    if (p.click > 0.05) {
      const clickNoise = ctx.createBufferSource();
      clickNoise.buffer = getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(p.click * 0.45 * vel, t0);
      cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.018);
      clickNoise.connect(hp);
      hp.connect(cg);
      cg.connect(destination);
      clickNoise.start(t0);
      clickNoise.stop(t0 + 0.025);
      sources.push(clickNoise);
    }

    osc.start(t0);
    osc.stop(t0 + totalLen + 0.02);

    onVoiceStart?.(() => {
      sources.forEach((s) => {
        try {
          s.stop();
        } catch {
          // ignore
        }
      });
    }, t0 + totalLen);
  } else if (instrument.type === 'bitinvader') {
    const p = instrument.params;
    const osc = ctx.createOscillator();
    osc.type = p.wave;
    const baseFreq = midiToFreq(midi);
    osc.frequency.setValueAtTime(baseFreq, t0);
    osc.detune.setValueAtTime(p.pulseDetune, t0);

    if (p.arpEnabled && p.arpSemitones !== 0 && durationSec > 0.08) {
      const stepSec = 1 / Math.max(4, p.arpRateHz);
      const count = Math.min(16, Math.floor(durationSec / stepSec));
      for (let i = 1; i <= count; i++) {
        const semi = i % 3 === 1 ? p.arpSemitones : i % 3 === 2 ? p.arpSemitones + 5 : 0;
        osc.frequency.setValueAtTime(midiToFreq(midi + semi), t0 + i * stepSec);
      }
    }

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeBitcrushCurve(p.crushBits);

    const amp = ctx.createGain();
    const stopAt = t0 + durationSec + p.release + 0.02;
    const peak = 0.25 * vel;
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.linearRampToValueAtTime(peak, t0 + Math.max(0.002, p.attack));
    amp.gain.linearRampToValueAtTime(Math.max(0.0001, peak * p.sustain), t0 + p.attack + p.decay);
    amp.gain.setValueAtTime(Math.max(0.0001, peak * p.sustain), t0 + durationSec);
    amp.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc.connect(shaper);
    shaper.connect(amp);
    amp.connect(destination);

    osc.start(t0);
    osc.stop(stopAt + 0.02);

    onVoiceStart?.(() => {
      try {
        osc.stop();
      } catch {
        // ignore
      }
    }, stopAt);
  } else if (instrument.type === 'sampler') {
    const p = instrument.params;
    const playBuffer = (buffer: AudioBuffer) => {
      const src = ctx.createBufferSource();
      let useBuf = buffer;
      if (p.reverse) {
        useBuf = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          const orig = buffer.getChannelData(ch);
          const rev = useBuf.getChannelData(ch);
          for (let i = 0; i < orig.length; i++) rev[i] = orig[orig.length - 1 - i];
        }
      }
      src.buffer = useBuf;
      const semitones = midi - p.baseNote + p.tuneSemitones;
      src.playbackRate.setValueAtTime(Math.pow(2, semitones / 12), t0);

      const startOffset = Math.max(0, Math.min(0.9, p.trimStart)) * useBuf.duration;
      const endOffset = Math.max(startOffset + 0.02, Math.min(1, p.trimEnd) * useBuf.duration);
      const playDur = (endOffset - startOffset) / src.playbackRate.value;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = p.filterCutoff;

      const amp = ctx.createGain();
      const peak = p.gain * vel * 0.85;
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.linearRampToValueAtTime(peak, t0 + Math.max(0.002, p.attack));
      const fadeStart = t0 + Math.max(0.01, playDur - p.release);
      amp.gain.setValueAtTime(peak, fadeStart);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + playDur + 0.02);

      src.connect(filter);
      filter.connect(amp);
      amp.connect(destination);

      src.start(t0, startOffset, endOffset - startOffset);
      onVoiceStart?.(() => {
        try {
          src.stop();
        } catch {
          // ignore
        }
      }, t0 + Math.min(1.6, playDur + 0.02));
    };

    const cached = preloadedBuffers?.get(p.sampleUrl) || sampleCache.getCachedSync(p.sampleUrl);
    if (cached) {
      playBuffer(cached);
    } else if (ctx instanceof AudioContext) {
      void sampleCache.getOrLoad(p.sampleUrl, ctx);
      triggerDrumFallback(ctx, destination, p.sampleName, t0, vel, onVoiceStart);
    }
  } else if (instrument.type === 'multisampler') {
    const p = instrument.params;
    const def =
      ONLINE_MULTI_INSTRUMENTS.find((x) => x.id === p.instrumentId) ??
      ONLINE_MULTI_INSTRUMENTS[0];
    const { url, rootMidi } = findClosestInstrumentSample(def, midi);

    const playMulti = (buffer: AudioBuffer, bufferRootMidi: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.setValueAtTime(Math.pow(2, (midi - bufferRootMidi) / 12), t0);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = p.filterCutoff;

      const amp = ctx.createGain();
      const peak = p.gain * vel * 0.82;
      const tailSec = Math.min(0.45, Math.max(0.05, p.release));
      const holdUntil = t0 + Math.max(0.04, durationSec);
      const stopAt = Math.min(t0 + buffer.duration + 0.08, holdUntil + tailSec);
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.linearRampToValueAtTime(peak, t0 + Math.max(0.003, p.attack));
      if (holdUntil > t0 + Math.max(0.003, p.attack) + 0.01) {
        amp.gain.exponentialRampToValueAtTime(Math.max(0.001, peak * 0.52), holdUntil);
      }
      amp.gain.exponentialRampToValueAtTime(0.0001, stopAt);

      src.connect(filter);
      filter.connect(amp);
      amp.connect(destination);

      src.start(t0);
      src.stop(stopAt + 0.02);
      onVoiceStart?.(() => {
        try {
          src.stop();
        } catch {
          // ignore
        }
      }, stopAt);
    };

    const cached = preloadedBuffers?.get(url) || sampleCache.getCachedSync(url);
    if (cached) {
      playMulti(cached, rootMidi);
    } else {
      // Check if ANY already-cached note from this instrument can play immediately with pitch shift (0ms lag!)
      let fallbackHit: { buf: AudioBuffer; noteMidi: number } | null = null;
      const noteNames: Record<string, number> = {
        C: 0, Cs: 1, D: 2, Ds: 3, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11,
      };
      for (const n of def.notes) {
        const candidateUrl = `${def.baseUrl}/${n}.mp3`;
        const b = preloadedBuffers?.get(candidateUrl) || sampleCache.getCachedSync(candidateUrl);
        if (b) {
          const match = /^([A-Gs]+)(-?\d)$/.exec(n);
          const nm = match ? (Number(match[2]) + 1) * 12 + (noteNames[match[1]] ?? 0) : rootMidi;
          fallbackHit = { buf: b, noteMidi: nm };
          break;
        }
      }

      if (fallbackHit) {
        playMulti(fallbackHit.buf, fallbackHit.noteMidi);
      } else {
        // Instant 0ms low-latency warm synth fallback while the CDN sample downloads silently for the next hit
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const amp = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(midiToFreq(midi), t0);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(Math.min(p.filterCutoff, 2800), t0);
        const stopAt = t0 + Math.min(0.45, Math.max(0.08, durationSec + 0.08));
        amp.gain.setValueAtTime(0.0001, t0);
        amp.gain.linearRampToValueAtTime(0.35 * vel, t0 + 0.004);
        amp.gain.exponentialRampToValueAtTime(0.0001, stopAt);
        osc.connect(filt);
        filt.connect(amp);
        amp.connect(destination);
        osc.start(t0);
        osc.stop(stopAt + 0.01);
        onVoiceStart?.(() => {
          try {
            osc.stop();
          } catch {
            // ignore
          }
        }, stopAt);
      }

      if (ctx instanceof AudioContext) {
        void sampleCache.getOrLoad(url, ctx);
      }
    }
  }
}

export function triggerDrumFallback(
  ctx: BaseAudioContext,
  destination: AudioNode,
  label: string,
  startTime: number,
  velocity: number,
  onVoiceStart?: (stopFn: () => void, endTime: number) => void
): void {
  const t0 = Math.max(ctx.currentTime, startTime);
  const vel = Math.max(0.08, Math.min(1, velocity));
  const lower = label.toLowerCase();

  if (lower.includes('kick') || lower.includes('бочк') || lower.includes('808')) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, t0);
    osc.frequency.exponentialRampToValueAtTime(44, t0 + 0.14);
    amp.gain.setValueAtTime(0.65 * vel, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    osc.connect(amp);
    amp.connect(destination);
    osc.start(t0);
    osc.stop(t0 + 0.24);
    onVoiceStart?.(() => {
      try {
        osc.stop();
      } catch {
        // ignore
      }
    }, t0 + 0.22);
    return;
  }

  if (lower.includes('hat') || lower.includes('хет') || lower.includes('cym') || lower.includes('таріл')) {
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.28 * vel, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
    noise.connect(hp);
    hp.connect(amp);
    amp.connect(destination);
    noise.start(t0);
    noise.stop(t0 + 0.08);
    onVoiceStart?.(() => {
      try {
        noise.stop();
      } catch {
        // ignore
      }
    }, t0 + 0.07);
    return;
  }

  // Snare / Clap / Perc fallback
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.38 * vel, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
  noise.connect(bp);
  bp.connect(amp);
  amp.connect(destination);
  noise.start(t0);
  noise.stop(t0 + 0.15);
  onVoiceStart?.(() => {
    try {
      noise.stop();
    } catch {
      // ignore
    }
  }, t0 + 0.14);
}
