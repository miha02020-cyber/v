export type WorkspaceTab = 'song' | 'beat' | 'bass' | 'piano' | 'mixer' | 'voice';

export type OscWaveform = 'sine' | 'triangle' | 'sawtooth' | 'square';

export type InstrumentPluginType =
  | 'tripleosc'
  | 'organic'
  | 'fmsynth'
  | 'kicker'
  | 'bitinvader'
  | 'sampler'
  | 'multisampler';

export type FxPluginType =
  | 'eq3'
  | 'compressor'
  | 'delay'
  | 'reverb'
  | 'chorus'
  | 'distortion'
  | 'filter'
  | 'bitcrusher';

export interface TripleOscParams {
  osc1Wave: OscWaveform;
  osc1Vol: number;
  osc1Coarse: number; // semitones -24..24
  osc1Fine: number; // cents -100..100
  osc2Wave: OscWaveform;
  osc2Vol: number;
  osc2Coarse: number;
  osc2Fine: number;
  osc3Wave: OscWaveform;
  osc3Vol: number;
  osc3Coarse: number;
  noiseVol: number;
  filterType: 'lowpass' | 'bandpass' | 'highpass';
  filterCutoff: number; // Hz 80..18000
  filterRes: number; // Q 0.5..16
  attack: number; // sec
  decay: number;
  sustain: number; // 0..1
  release: number;
}

export interface OrganicParams {
  harmonics: [number, number, number, number, number, number]; // 6 drawbars 0..1
  detune: number; // 0..35 cents
  vibratoRate: number; // Hz
  vibratoDepth: number; // cents
  attack: number;
  release: number;
  filterCutoff: number;
}

export interface FmSynthParams {
  carrierWave: OscWaveform;
  modWave: OscWaveform;
  modRatio: number; // 0.5..8
  modIndex: number; // 0..600 Hz deviation
  modDecay: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export interface KickerParams {
  startFreq: number; // Hz 60..400
  endFreq: number; // Hz 25..90
  sweepDecay: number; // sec 0.03..0.5
  length: number; // sec 0.1..1.2
  drive: number; // 0..1
  click: number; // 0..1
}

export interface BitInvaderParams {
  wave: 'square' | 'sawtooth' | 'triangle';
  pulseDetune: number;
  crushBits: number; // 3..16
  arpEnabled: boolean;
  arpSemitones: number; // 0, 4, 7, 12
  arpRateHz: number; // 6..24
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export interface SamplerParams {
  sampleId: string;
  sampleName: string;
  sampleUrl: string;
  baseNote: number; // MIDI 60 = C4
  tuneSemitones: number; // -24..24
  gain: number; // 0..2
  reverse: boolean;
  trimStart: number; // 0..0.9
  trimEnd: number; // 0.1..1
  filterCutoff: number;
  attack: number;
  release: number;
}

export interface MultiSamplerParams {
  instrumentId: string; // e.g., 'piano', 'violin'
  instrumentName: string;
  filterCutoff: number;
  attack: number;
  release: number;
  gain: number;
}

export type InstrumentConfig =
  | { type: 'tripleosc'; params: TripleOscParams }
  | { type: 'organic'; params: OrganicParams }
  | { type: 'fmsynth'; params: FmSynthParams }
  | { type: 'kicker'; params: KickerParams }
  | { type: 'bitinvader'; params: BitInvaderParams }
  | { type: 'sampler'; params: SamplerParams }
  | { type: 'multisampler'; params: MultiSamplerParams };

export interface FxInstance {
  id: string;
  type: FxPluginType;
  name: string;
  enabled: boolean;
  params: Record<string, number | string>;
}

export interface MixerChannel {
  id: string;
  name: string;
  volume: number; // 0..1.5 (1 = 0dB)
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  fxChain: FxInstance[];
}

export interface MidiNote {
  id: string;
  pitch: number; // MIDI 24..108
  startStep: number; // in 16th steps (e.g. 0, 0.5, 1...)
  durationSteps: number; // in 16th steps
  velocity: number; // 0.1..1
}

export interface PatternClip {
  id: string;
  name: string;
  startBar: number; // 0-indexed bar
  lengthBars: number; // integer or 0.5 bars
  notes: MidiNote[];
  color?: string;
}

export interface AudioClip {
  id: string;
  name: string;
  sampleId: string;
  sampleUrl: string;
  startBar: number;
  lengthBars: number;
  gain: number;
  pitchSemitones: number;
}

export interface Track {
  id: string;
  name: string;
  kind: 'instrument' | 'audio';
  color: string;
  volume: number; // 0..1.5
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  mixerChannelId: string;
  instrument: InstrumentConfig;
  clips: PatternClip[];
  audioClips: AudioClip[];
}

export interface BeatStepRow {
  id: string;
  name: string;
  sampleId?: string;
  sampleUrl?: string;
  instrument?: InstrumentConfig;
  pitch: number; // MIDI note triggered
  volume: number;
  pan: number;
  mute: boolean;
  mixerChannelId: string;
  steps: boolean[]; // 16 or 32 steps
  velocities: number[]; // 0.1..1 per step
}

export interface BeatPattern {
  id: string;
  name: string;
  lengthSteps: 16 | 32;
  swing: number; // 0..0.5
  rows: BeatStepRow[];
  activeBars: number[]; // bars in Song Editor where this pattern plays
}

export interface OptimizationSettings {
  ecoMode: boolean; // Caps voices, disables CSS transitions, 15fps meters, lightweight IR
  maxVoices: number;
  lookaheadMs: number;
  meterFps: number;
  maxCachedSamples: number;
}

export interface DawProject {
  id: string;
  title: string;
  bpm: number;
  beatsPerBar: 4 | 3 | 6;
  totalBars: number;
  loopEnabled: boolean;
  loopStartBar: number;
  loopEndBar: number;
  masterVolume: number;
  tracks: Track[];
  beatPatterns: BeatPattern[];
  activeBeatPatternId: string;
  mixerChannels: MixerChannel[];
}

export interface OnlineSoundItem {
  id: string;
  name: string;
  category: 'drums' | 'bass' | 'synth' | 'loops' | 'fx' | 'ir';
  subcategory: string;
  url: string;
  durationHint?: string;
  tags: string[];
}

export interface MultiInstrumentDef {
  id: string;
  name: string;
  category: string;
  baseUrl: string;
  notes: string[]; // e.g. ['C3', 'Fs3', 'A3', ...]
}

export type AiProviderId =
  | 'gemini-flash'
  | 'gemini-lite'
  | 'chatgpt'
  | 'qwen'
  | 'claude'
  | 'deepseek';

export interface StudioSettings {
  authorName: string;
  defaultAiProvider: AiProviderId;
  metronomeVolume: number; // 0.2 .. 1.5
}
