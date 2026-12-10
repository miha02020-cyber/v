import type {
  FxInstance,
  FxPluginType,
  InstrumentConfig,
  InstrumentPluginType,
} from '../types/daw';

export const INSTRUMENT_PLUGIN_META: Array<{
  type: InstrumentPluginType;
  name: string;
  shortDesc: string;
  cpuWeight: 'Низьке' | 'Середнє';
}> = [
  {
    type: 'tripleosc',
    name: 'TripleOscillator (3xOsc)',
    shortDesc: 'Класичний 3-осциляторний синтезатор LMMS з фільтром та ADSR',
    cpuWeight: 'Низьке',
  },
  {
    type: 'kicker',
    name: 'Kicker / 808 Bass',
    shortDesc: 'Синтезатор саб-басу 808 та панчових електронних бочок',
    cpuWeight: 'Низьке',
  },
  {
    type: 'fmsynth',
    name: 'FM Synth OP-4',
    shortDesc: 'FM-синтезатор для електропіано, дзвоників та жорстких басів',
    cpuWeight: 'Низьке',
  },
  {
    type: 'organic',
    name: 'Organic (Additive)',
    shortDesc: 'Адитивний орган та теплі пади з 6 гармоніками',
    cpuWeight: 'Середнє',
  },
  {
    type: 'bitinvader',
    name: 'BitInvader 8-Bit',
    shortDesc: 'Чіптюн-синтезатор з біткрашем і вбудованим арпеджіатором',
    cpuWeight: 'Низьке',
  },
  {
    type: 'sampler',
    name: 'AudioFileProcessor',
    shortDesc: 'Семплер одного звуку з обрізкою, реверсом і висотою тону',
    cpuWeight: 'Низьке',
  },
  {
    type: 'multisampler',
    name: 'MultiSampler (Онлайн)',
    shortDesc: 'Хроматичний семплер живих інструментів з інтернету',
    cpuWeight: 'Середнє',
  },
];

export const FX_PLUGIN_META: Array<{
  type: FxPluginType;
  name: string;
  shortDesc: string;
}> = [
  { type: 'eq3', name: 'Parametric EQ 3-Band', shortDesc: '3-смуговий еквалайзер (Low / Mid / High)' },
  { type: 'compressor', name: 'Dynamics Compressor', shortDesc: 'Компресор для щільного звучання міксу' },
  { type: 'delay', name: 'Stereo Echo Delay', shortDesc: 'Відлуння з регулятором зворотного зв’язку' },
  { type: 'reverb', name: 'Convolver Reverb', shortDesc: 'Реверберація залу / кімнати (IR з мережі)' },
  { type: 'chorus', name: 'Chorus / Ensemble', shortDesc: 'Розширення стерео та м’який модульований хорус' },
  { type: 'distortion', name: 'Overdrive Saturator', shortDesc: 'Теплий ламповий драйв або агресивний перегруз' },
  { type: 'filter', name: 'Auto-Filter / Wah', shortDesc: 'Резонансний фільтр з LFO-модуляцією' },
  { type: 'bitcrusher', name: 'Lo-Fi Bitcrusher', shortDesc: 'Зниження бітності для вінтажного lo-fi звуку' },
];

export function createDefaultInstrument(type: InstrumentPluginType): InstrumentConfig {
  switch (type) {
    case 'tripleosc':
      return {
        type: 'tripleosc',
        params: {
          osc1Wave: 'sawtooth',
          osc1Vol: 0.65,
          osc1Coarse: 0,
          osc1Fine: -6,
          osc2Wave: 'sawtooth',
          osc2Vol: 0.55,
          osc2Coarse: 0,
          osc2Fine: 7,
          osc3Wave: 'square',
          osc3Vol: 0.25,
          osc3Coarse: -12,
          noiseVol: 0,
          filterType: 'lowpass',
          filterCutoff: 3600,
          filterRes: 2.2,
          attack: 0.015,
          decay: 0.25,
          sustain: 0.65,
          release: 0.25,
        },
      };
    case 'organic':
      return {
        type: 'organic',
        params: {
          harmonics: [0.9, 0.55, 0.35, 0.2, 0.12, 0.08],
          detune: 8,
          vibratoRate: 4.5,
          vibratoDepth: 6,
          attack: 0.04,
          release: 0.45,
          filterCutoff: 5200,
        },
      };
    case 'fmsynth':
      return {
        type: 'fmsynth',
        params: {
          carrierWave: 'sine',
          modWave: 'sine',
          modRatio: 2,
          modIndex: 180,
          modDecay: 0.35,
          attack: 0.008,
          decay: 0.4,
          sustain: 0.35,
          release: 0.3,
        },
      };
    case 'kicker':
      return {
        type: 'kicker',
        params: {
          startFreq: 165,
          endFreq: 44,
          sweepDecay: 0.09,
          length: 0.45,
          drive: 0.25,
          click: 0.35,
        },
      };
    case 'bitinvader':
      return {
        type: 'bitinvader',
        params: {
          wave: 'square',
          pulseDetune: 4,
          crushBits: 6,
          arpEnabled: false,
          arpSemitones: 7,
          arpRateHz: 12,
          attack: 0.005,
          decay: 0.18,
          sustain: 0.7,
          release: 0.12,
        },
      };
    case 'sampler':
      return {
        type: 'sampler',
        params: {
          sampleId: 'drum-CR78-kick',
          sampleName: 'Roland CR-78 · Бочка (Kick)',
          sampleUrl: 'https://tonejs.github.io/audio/drum-samples/CR78/kick.mp3',
          baseNote: 60,
          tuneSemitones: 0,
          gain: 1,
          reverse: false,
          trimStart: 0,
          trimEnd: 1,
          filterCutoff: 16000,
          attack: 0.002,
          release: 0.2,
        },
      };
    case 'multisampler':
      return {
        type: 'multisampler',
        params: {
          instrumentId: 'piano',
          instrumentName: 'Рояль (Grand Piano)',
          filterCutoff: 14000,
          attack: 0.005,
          release: 0.45,
          gain: 1,
        },
      };
  }
}

export function createDefaultFx(type: FxPluginType, id: string): FxInstance {
  switch (type) {
    case 'eq3':
      return {
        id,
        type,
        name: 'Parametric EQ 3-Band',
        enabled: true,
        params: { lowGain: 0, midGain: 0, midFreq: 1000, highGain: 0 },
      };
    case 'compressor':
      return {
        id,
        type,
        name: 'Dynamics Compressor',
        enabled: true,
        params: { threshold: -18, ratio: 4, attack: 0.01, release: 0.15, makeup: 1.15 },
      };
    case 'delay':
      return {
        id,
        type,
        name: 'Stereo Echo Delay',
        enabled: true,
        params: { timeMs: 320, feedback: 0.36, mix: 0.28, tone: 4500 },
      };
    case 'reverb':
      return {
        id,
        type,
        name: 'Convolver Reverb',
        enabled: true,
        params: {
          mix: 0.25,
          decay: 1.8,
          irUrl: 'https://tonejs.github.io/audio/impulse-responses/matrix-reverb1.mp3',
        },
      };
    case 'chorus':
      return {
        id,
        type,
        name: 'Chorus / Ensemble',
        enabled: true,
        params: { rate: 1.2, depthMs: 6, mix: 0.35 },
      };
    case 'distortion':
      return {
        id,
        type,
        name: 'Overdrive Saturator',
        enabled: true,
        params: { drive: 22, tone: 5000, mix: 0.45 },
      };
    case 'filter':
      return {
        id,
        type,
        name: 'Auto-Filter / Wah',
        enabled: true,
        params: { filterType: 'lowpass', cutoff: 2200, resonance: 3.5, lfoRate: 1.5, lfoDepth: 800 },
      };
    case 'bitcrusher':
      return {
        id,
        type,
        name: 'Lo-Fi Bitcrusher',
        enabled: true,
        params: { bits: 8, warmth: 4200, mix: 0.5 },
      };
  }
}

export interface BassSynthPreset {
  id: string;
  name: string;
  shortDesc: string;
  instrument: InstrumentConfig;
}

export const BASS_SYNTH_PRESETS: BassSynthPreset[] = [
  {
    id: 'bass-808-sub',
    name: '808 Trap Sub Bass',
    shortDesc: 'Глибокий саб-бас 808 з м’якою сатурацією та пробивним ударом',
    instrument: {
      type: 'kicker',
      params: {
        startFreq: 145,
        endFreq: 42,
        sweepDecay: 0.08,
        length: 0.72,
        drive: 0.35,
        click: 0.25,
      },
    },
  },
  {
    id: 'bass-reese',
    name: 'Reese Analog Bass',
    shortDesc: 'Жирний розстроєний бас із низьким фільтром для хіп-хопу та електроніки',
    instrument: {
      type: 'tripleosc',
      params: {
        osc1Wave: 'sawtooth',
        osc1Vol: 0.85,
        osc1Coarse: -12,
        osc1Fine: -12,
        osc2Wave: 'sawtooth',
        osc2Vol: 0.85,
        osc2Coarse: -12,
        osc2Fine: 12,
        osc3Wave: 'sine',
        osc3Vol: 0.75,
        osc3Coarse: -24,
        noiseVol: 0,
        filterType: 'lowpass',
        filterCutoff: 650,
        filterRes: 3.4,
        attack: 0.02,
        decay: 0.35,
        sustain: 0.85,
        release: 0.28,
      },
    },
  },
  {
    id: 'bass-acid-303',
    name: 'Acid 303 Bass',
    shortDesc: 'Резонансний кислотний бас для техно та рейву',
    instrument: {
      type: 'tripleosc',
      params: {
        osc1Wave: 'sawtooth',
        osc1Vol: 0.9,
        osc1Coarse: -12,
        osc1Fine: 0,
        osc2Wave: 'square',
        osc2Vol: 0.4,
        osc2Coarse: -12,
        osc2Fine: 4,
        osc3Wave: 'sine',
        osc3Vol: 0.4,
        osc3Coarse: -24,
        noiseVol: 0,
        filterType: 'lowpass',
        filterCutoff: 1150,
        filterRes: 8.5,
        attack: 0.005,
        decay: 0.18,
        sustain: 0.3,
        release: 0.12,
      },
    },
  },
  {
    id: 'bass-fm-punch',
    name: 'FM Slap / House Bass',
    shortDesc: 'Пружний перкусивний FM-бас для хаусу, фанку й поп-треків',
    instrument: {
      type: 'fmsynth',
      params: {
        carrierWave: 'sine',
        modWave: 'triangle',
        modRatio: 2,
        modIndex: 280,
        modDecay: 0.22,
        attack: 0.004,
        decay: 0.28,
        sustain: 0.45,
        release: 0.18,
      },
    },
  },
  {
    id: 'bass-lofi-warm',
    name: 'Lo-Fi Warm Sub',
    shortDesc: 'Теплий округлий саб-бас без різких високих частот',
    instrument: {
      type: 'tripleosc',
      params: {
        osc1Wave: 'triangle',
        osc1Vol: 0.95,
        osc1Coarse: -12,
        osc1Fine: 0,
        osc2Wave: 'sine',
        osc2Vol: 0.85,
        osc2Coarse: -24,
        osc2Fine: 0,
        osc3Wave: 'sine',
        osc3Vol: 0,
        osc3Coarse: 0,
        noiseVol: 0,
        filterType: 'lowpass',
        filterCutoff: 420,
        filterRes: 1.2,
        attack: 0.015,
        decay: 0.3,
        sustain: 0.78,
        release: 0.24,
      },
    },
  },
];

