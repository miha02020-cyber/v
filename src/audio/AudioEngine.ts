import { ONLINE_MULTI_INSTRUMENTS, findClosestInstrumentSample } from '../data/onlineSounds';
import type {
  DawProject,
  InstrumentConfig,
  MixerChannel,
  OptimizationSettings,
} from '../types/daw';
import {
  buildFxChain,
  midiToFreq,
  triggerDrumFallback,
  triggerInstrumentNote,
  type FxChainBuildResult,
} from './dspEngine';
import { sampleCache } from './sampleCache';

interface ActiveVoice {
  stop: () => void;
  endTime: number;
}

class DawAudioEngine {
  private ctx: AudioContext | null = null;
  private masterMixBus: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private masterFx: FxChainBuildResult | null = null;

  private channelInputs = new Map<string, GainNode>();
  private channelPanners = new Map<string, StereoPannerNode>();
  private channelFxChains = new Map<string, FxChainBuildResult>();

  private project: DawProject | null = null;
  private optimization: OptimizationSettings = {
    ecoMode: false,
    maxVoices: 36,
    lookaheadMs: 40,
    meterFps: 30,
    maxCachedSamples: 96,
  };

  private isPlaying = false;
  private playMode: 'song' | 'beat' = 'song';
  private currentStep = 0; // scheduled lookahead step
  private visualStep = 0; // actual audible integer step synced to AudioContext.currentTime
  private pausedContinuousStep = 0; // exact fractional step preserved when paused
  private playOriginAudioTime = 0;
  private playOriginStep = 0;
  private nextStepTime = 0;
  private timerId: number | null = null;
  private rafId: number | null = null;
  private lastVisualNotifyTime = 0;
  private lastRafFrame = 0;
  private metronomeVolume = 0.85;
  private activeVoices: ActiveVoice[] = [];
  private stepListeners = new Set<(step: number, playing: boolean) => void>();
  private continuousListeners = new Set<(step: number, playing: boolean) => void>();
  private voiceListeners = new Set<(count: number) => void>();
  private lastNotifiedVoiceCount = -1;
  private lastMixerChannelsRef: DawProject['mixerChannels'] | null = null;
  private lastMasterVol = -1;

  private meterData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));

  ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({
        latencyHint: 'interactive',
      });

      this.masterMixBus = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -1.5;
      this.masterLimiter.ratio.value = 12;
      this.masterLimiter.attack.value = 0.002;
      this.masterLimiter.release.value = 0.08;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.72;
      this.meterData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.masterMixBus.connect(this.masterGain);
      this.masterGain.connect(this.masterLimiter);
      this.masterLimiter.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  getContext(): AudioContext {
    return this.ensureContext();
  }

  setOptimization(settings: OptimizationSettings) {
    const prevEco = this.optimization.ecoMode;
    this.optimization = settings;
    sampleCache.setMaxBuffers(settings.maxCachedSamples);
    if (this.project && prevEco !== settings.ecoMode) {
      this.rebuildMixerRouting(this.project);
    }
  }

  setMetronomeVolume(volume: number) {
    this.metronomeVolume = Math.max(0.1, Math.min(1.5, volume));
  }

  syncProject(project: DawProject) {
    // Rebase playhead origin smoothly if BPM is changed live mid-playback
    if (this.isPlaying && this.ctx && this.project && this.project.bpm !== project.bpm) {
      this.playOriginStep = this.getContinuousStep();
      this.playOriginAudioTime = this.ctx.currentTime;
    }

    const prevChannels = this.lastMixerChannelsRef;
    this.project = project;

    if (this.ctx && this.masterGain) {
      if (this.lastMasterVol !== project.masterVolume) {
        this.lastMasterVol = project.masterVolume;
        this.masterGain.gain.setTargetAtTime(project.masterVolume, this.ctx.currentTime, 0.015);
      }

      if (prevChannels !== project.mixerChannels) {
        this.lastMixerChannelsRef = project.mixerChannels;
        const prevFxKey = prevChannels
          ?.map(
            (c) =>
              `${c.id}:${c.fxChain
                .map((f) => `${f.id}-${f.enabled}-${JSON.stringify(f.params)}`)
                .join(',')}`
          )
          .join('|');
        const nextFxKey = project.mixerChannels
          .map(
            (c) =>
              `${c.id}:${c.fxChain
                .map((f) => `${f.id}-${f.enabled}-${JSON.stringify(f.params)}`)
                .join(',')}`
          )
          .join('|');
        const prevChanIds = prevChannels?.map((c) => c.id).join(',') ?? '';
        const nextChanIds = project.mixerChannels.map((c) => c.id).join(',');

        if (prevFxKey !== nextFxKey || prevChanIds !== nextChanIds) {
          this.rebuildMixerRouting(project);
        } else {
          this.updateChannelGains(project);
        }
      }
    }
  }

  private updateChannelGains(project: DawProject) {
    if (!this.ctx) return;
    const anySolo = project.mixerChannels.some((c) => c.id !== 'master' && c.solo);
    for (const ch of project.mixerChannels) {
      if (ch.id === 'master') continue;
      const gainNode = this.channelInputs.get(ch.id);
      if (gainNode) {
        const muted = ch.mute || (anySolo && !ch.solo);
        gainNode.gain.setTargetAtTime(muted ? 0 : ch.volume, this.ctx.currentTime, 0.015);
      }
      const panNode = this.channelPanners.get(ch.id);
      if (panNode) {
        panNode.pan.setTargetAtTime(Math.max(-1, Math.min(1, ch.pan)), this.ctx.currentTime, 0.015);
      }
    }
  }

  private rebuildMixerRouting(project: DawProject) {
    if (!this.ctx || !this.masterGain || !this.masterMixBus) return;

    // Disconnect masterMixBus from previous masterFx chain and clean up old FX cleanly
    try {
      this.masterMixBus.disconnect();
    } catch {
      // ignore
    }
    this.channelFxChains.forEach((fx) => fx.cleanup());
    this.channelFxChains.clear();
    this.masterFx?.cleanup();
    this.masterFx = null;

    const masterChan = project.mixerChannels.find((c) => c.id === 'master');
    const masterFxChain = buildFxChain(
      this.ctx,
      masterChan?.fxChain ?? [],
      this.optimization.ecoMode
    );
    this.masterMixBus.connect(masterFxChain.input);
    masterFxChain.output.connect(this.masterGain);
    this.masterFx = masterFxChain;

    const anySolo = project.mixerChannels.some((c) => c.id !== 'master' && c.solo);
    const activeIds = new Set(project.mixerChannels.map((c) => c.id));

    // Remove deleted channels
    for (const [id, g] of this.channelInputs.entries()) {
      if (!activeIds.has(id)) {
        try {
          g.disconnect();
        } catch {
          // ignore
        }
        this.channelInputs.delete(id);
        this.channelPanners.get(id)?.disconnect();
        this.channelPanners.delete(id);
      }
    }

    for (const ch of project.mixerChannels) {
      if (ch.id === 'master') continue;
      this.buildSingleChannel(ch, anySolo, this.masterMixBus);
    }
  }

  private buildSingleChannel(ch: MixerChannel, anySolo: boolean, masterMixBus: AudioNode) {
    if (!this.ctx) return;

    // Keep persistent GainNode & StereoPannerNode so active voices never lose routing mid-note!
    let chGain = this.channelInputs.get(ch.id);
    let panner = this.channelPanners.get(ch.id);

    if (!chGain || !panner) {
      chGain = this.ctx.createGain();
      panner = this.ctx.createStereoPanner();
      chGain.connect(panner);
      this.channelInputs.set(ch.id, chGain);
      this.channelPanners.set(ch.id, panner);
    } else {
      try {
        panner.disconnect();
      } catch {
        // ignore
      }
    }

    const muted = ch.mute || (anySolo && !ch.solo);
    chGain.gain.setTargetAtTime(muted ? 0 : ch.volume, this.ctx.currentTime, 0.01);
    panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, ch.pan)), this.ctx.currentTime, 0.01);

    const fxChain = buildFxChain(this.ctx, ch.fxChain, this.optimization.ecoMode);
    panner.connect(fxChain.input);
    fxChain.output.connect(masterMixBus);

    this.channelFxChains.set(ch.id, fxChain);
  }

  private getChannelDestination(mixerChannelId: string): AudioNode {
    const ctx = this.ensureContext();
    if (!this.masterFx && this.project) {
      this.rebuildMixerRouting(this.project);
    }
    return (
      this.channelInputs.get(mixerChannelId) ??
      this.masterMixBus ??
      this.masterGain ??
      ctx.destination
    );
  }

  private registerVoice(stop: () => void, endTime: number) {
    const now = this.ctx?.currentTime ?? 0;
    // Trim expired voices lazily
    if (this.activeVoices.length > 0) {
      this.activeVoices = this.activeVoices.filter((v) => v.endTime > now);
    }

    const cap = this.optimization.ecoMode
      ? Math.max(24, this.optimization.maxVoices)
      : Math.max(36, this.optimization.maxVoices);

    while (this.activeVoices.length >= cap) {
      const oldest = this.activeVoices.shift();
      oldest?.stop();
    }

    this.activeVoices.push({ stop, endTime });
    this.notifyVoicesIfChanged();
  }

  private notifyVoicesIfChanged() {
    const count = this.activeVoices.length;
    if (count !== this.lastNotifiedVoiceCount) {
      this.lastNotifiedVoiceCount = count;
      this.voiceListeners.forEach((fn) => fn(count));
    }
  }

  subscribeStep(fn: (step: number, playing: boolean) => void): () => void {
    this.stepListeners.add(fn);
    return () => this.stepListeners.delete(fn);
  }

  subscribeContinuousPlayhead(fn: (step: number, playing: boolean) => void): () => void {
    this.continuousListeners.add(fn);
    return () => this.continuousListeners.delete(fn);
  }

  subscribeVoices(fn: (count: number) => void): () => void {
    this.voiceListeners.add(fn);
    return () => this.voiceListeners.delete(fn);
  }

  getContinuousStep(): number {
    if (!this.isPlaying || !this.ctx || !this.project) {
      return this.pausedContinuousStep;
    }
    const p = this.project;
    const stepDur = 60 / p.bpm / 4;
    const elapsed = Math.max(0, this.ctx.currentTime - this.playOriginAudioTime);
    const rawStep = this.playOriginStep + elapsed / stepDur;

    if (this.playMode === 'beat') {
      const pat =
        p.beatPatterns.find((b) => b.id === p.activeBeatPatternId) ?? p.beatPatterns[0];
      const len = pat?.lengthSteps ?? 16;
      return rawStep % len;
    }
    if (p.loopEnabled) {
      const sBar = p.beatsPerBar === 3 ? 12 : p.beatsPerBar === 6 ? 12 : 16;
      const lStart = p.loopStartBar * sBar;
      const lLen = Math.max(1, (p.loopEndBar - p.loopStartBar) * sBar);
      if (rawStep >= lStart) {
        return lStart + ((rawStep - lStart) % lLen);
      }
    }
    const sBar = p.beatsPerBar === 3 ? 12 : p.beatsPerBar === 6 ? 12 : 16;
    return Math.min(p.totalBars * sBar, rawStep);
  }

  getPeakLevel(): number {
    if (!this.analyser || !this.isPlaying) return 0;
    this.analyser.getByteTimeDomainData(this.meterData);
    let peak = 0;
    for (let i = 0; i < this.meterData.length; i += 4) {
      const v = Math.abs((this.meterData[i] - 128) / 128);
      if (v > peak) peak = v;
    }
    return peak;
  }

  async previewBuffer(buf: AudioBuffer) {
    const ctx = this.ensureContext();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = 0.88;
    src.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    src.start();
    this.registerVoice(() => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }, ctx.currentTime + buf.duration);
  }

  async previewUrl(url: string) {
    const ctx = this.ensureContext();
    const buf = await sampleCache.getOrLoad(url, ctx);
    if (!buf) return false;
    await this.previewBuffer(buf);
    return true;
  }

  preloadMultiInstrument(instrumentId: string) {
    const def = ONLINE_MULTI_INSTRUMENTS.find((i) => i.id === instrumentId);
    if (!def) return;
    const ctx = this.ensureContext();
    const targetMidis = [36, 48, 60, 72];
    for (const m of targetMidis) {
      const { url } = findClosestInstrumentSample(def, m);
      void sampleCache.getOrLoad(url, ctx);
    }
  }

  auditionInstrumentNote(
    instrument: InstrumentConfig,
    midi: number,
    mixerChannelId = 'master',
    durationSec = 0.35
  ) {
    const ctx = this.ensureContext();
    const fire = () => {
      const dest = this.getChannelDestination(mixerChannelId);
      triggerInstrumentNote({
        ctx,
        destination: dest,
        instrument,
        midi,
        startTime: ctx.currentTime + 0.004,
        durationSec,
        velocity: 0.85,
        ecoMode: this.optimization.ecoMode,
        onVoiceStart: (stop, end) => this.registerVoice(stop, end),
      });
    };
    if (ctx.state === 'suspended') {
      void ctx.resume().then(fire);
    } else {
      fire();
    }
  }

  async preloadProjectSamples(project: DawProject): Promise<number> {
    const ctx = this.ensureContext();
    const urls = new Set<string>();

    for (const track of project.tracks) {
      if (track.instrument.type === 'sampler' && track.instrument.params.sampleUrl) {
        urls.add(track.instrument.params.sampleUrl);
      } else if (track.instrument.type === 'multisampler') {
        const instId = track.instrument.params.instrumentId;
        const def = ONLINE_MULTI_INSTRUMENTS.find((i) => i.id === instId);
        if (def) {
          for (const clip of track.clips) {
            for (const note of clip.notes) {
              urls.add(findClosestInstrumentSample(def, note.pitch).url);
            }
          }
          urls.add(findClosestInstrumentSample(def, 60).url);
        }
      }
      for (const ac of track.audioClips) {
        if (ac.sampleUrl) urls.add(ac.sampleUrl);
      }
    }

    for (const pat of project.beatPatterns) {
      for (const row of pat.rows) {
        if (row.sampleUrl) urls.add(row.sampleUrl);
        if (row.instrument?.type === 'sampler' && row.instrument.params.sampleUrl) {
          urls.add(row.instrument.params.sampleUrl);
        }
      }
    }

    for (const ch of project.mixerChannels) {
      for (const fx of ch.fxChain) {
        if (fx.type === 'reverb' && typeof fx.params.irUrl === 'string' && fx.params.irUrl) {
          urls.add(fx.params.irUrl);
        }
      }
    }

    let loaded = 0;
    const list = Array.from(urls);
    for (let i = 0; i < list.length; i += 3) {
      const batch = list.slice(i, i + 3);
      const res = await Promise.all(batch.map((u) => sampleCache.getOrLoad(u, ctx)));
      loaded += res.filter(Boolean).length;
    }
    return loaded;
  }

  async startPlayback(
    project: DawProject,
    mode: 'song' | 'beat',
    metronomeEnabled: boolean,
    startAtBar = 0
  ) {
    this.syncProject(project);
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (!this.masterFx) {
      this.rebuildMixerRouting(project);
    }

    // Background preload without stalling UI
    void this.preloadProjectSamples(project);

    this.stopPlayback(false);
    this.isPlaying = true;
    this.playMode = mode;

    const stepsPerBar = project.beatsPerBar === 3 ? 12 : project.beatsPerBar === 6 ? 12 : 16;
    const startStep = startAtBar * stepsPerBar;
    this.currentStep = startStep;
    this.visualStep = startStep;
    this.pausedContinuousStep = startStep;
    this.playOriginStep = startStep;
    this.playOriginAudioTime = ctx.currentTime + 0.015;
    this.nextStepTime = this.playOriginAudioTime;

    this.stepListeners.forEach((fn) => fn(this.visualStep, true));
    this.continuousListeners.forEach((fn) => fn(startStep, true));

    const scheduleTick = () => {
      if (!this.isPlaying || !this.project || !this.ctx) return;
      const p = this.project;
      const stepDurationSec = 60 / p.bpm / 4;
      const lookaheadSec = Math.max(0.11, (this.optimization.lookaheadMs * 2.5) / 1000);

      // Guard against CPU/tab-switch stall bursts that would otherwise flood polyphony & kill notes
      if (this.nextStepTime < this.ctx.currentTime - 0.14) {
        this.nextStepTime = this.ctx.currentTime + 0.01;
      }

      while (this.nextStepTime < this.ctx.currentTime + lookaheadSec) {
        this.scheduleStepEvents(
          p,
          this.currentStep,
          this.nextStepTime,
          stepDurationSec,
          mode,
          metronomeEnabled
        );

        this.nextStepTime += stepDurationSec;
        this.currentStep += 1;

        if (mode === 'beat') {
          const pat =
            p.beatPatterns.find((b) => b.id === p.activeBeatPatternId) ?? p.beatPatterns[0];
          const len = pat?.lengthSteps ?? 16;
          if (this.currentStep >= len) {
            this.currentStep = 0;
          }
        } else {
          const loopStartStep = p.loopStartBar * stepsPerBar;
          const loopEndStep = p.loopEndBar * stepsPerBar;
          const songEndStep = p.totalBars * stepsPerBar;

          if (p.loopEnabled && this.currentStep >= loopEndStep) {
            this.currentStep = loopStartStep;
          } else if (!p.loopEnabled && this.currentStep >= songEndStep) {
            this.stopPlayback(true);
            return;
          }
        }
      }
    };

    // Smooth continuous GPU playhead loop (decoupled from React re-renders & audio lookahead)
    const startVisualLoop = () => {
      const tickVisual = (nowMs: number) => {
        if (!this.isPlaying || !this.ctx || !this.project) return;
        if (!document.hidden) {
          const rafGap = this.optimization.ecoMode ? 32 : 14;
          if (nowMs - this.lastRafFrame >= rafGap) {
            this.lastRafFrame = nowMs;
            const contStep = this.getContinuousStep();
            this.continuousListeners.forEach((fn) => fn(contStep, true));

            const minStepNotify = this.optimization.ecoMode ? 60 : 30;
            if (nowMs - this.lastVisualNotifyTime >= minStepNotify) {
              this.lastVisualNotifyTime = nowMs;
              const mappedStep = Math.floor(contStep);
              if (mappedStep !== this.visualStep) {
                this.visualStep = mappedStep;
                this.stepListeners.forEach((fn) => fn(this.visualStep, true));
              }
              // Trim expired voices count softly
              const nowAudio = this.ctx.currentTime;
              if (this.activeVoices.length > 0) {
                this.activeVoices = this.activeVoices.filter((v) => v.endTime > nowAudio);
                this.notifyVoicesIfChanged();
              }
            }
          }
        }
        this.rafId = window.requestAnimationFrame(tickVisual);
      };
      this.rafId = window.requestAnimationFrame(tickVisual);
    };

    scheduleTick();
    this.timerId = window.setInterval(scheduleTick, this.optimization.lookaheadMs);
    startVisualLoop();
  }

  private scheduleStepEvents(
    project: DawProject,
    step: number,
    time: number,
    stepDurationSec: number,
    mode: 'song' | 'beat',
    metronomeEnabled: boolean
  ) {
    if (!this.ctx) return;
    const stepsPerBar = project.beatsPerBar === 3 ? 12 : project.beatsPerBar === 6 ? 12 : 16;
    const barIndex = Math.floor(step / stepsPerBar);
    const stepInBar = step % stepsPerBar;

    if (metronomeEnabled && stepInBar % 4 === 0) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(stepInBar === 0 ? 1320 : 880, time);
      const clickPeak = (stepInBar === 0 ? 0.16 : 0.09) * this.metronomeVolume;
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(clickPeak, time + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
      osc.connect(g);
      g.connect(this.masterGain ?? this.ctx.destination);
      osc.start(time);
      osc.stop(time + 0.05);
    }

    if (mode === 'beat') {
      const pat =
        project.beatPatterns.find((b) => b.id === project.activeBeatPatternId) ??
        project.beatPatterns[0];
      if (pat) {
        const patStep = step % pat.lengthSteps;
        this.triggerBeatPatternStep(pat, patStep, time, stepDurationSec);
      }
      return;
    }

    for (const pat of project.beatPatterns) {
      if (pat.activeBars.includes(barIndex)) {
        const patStep = stepInBar % pat.lengthSteps;
        this.triggerBeatPatternStep(pat, patStep, time, stepDurationSec);
      }
    }

    const anyTrackSolo = project.tracks.some((t) => t.solo);
    for (const track of project.tracks) {
      if (track.mute || (anyTrackSolo && !track.solo)) continue;
      const dest = this.getChannelDestination(track.mixerChannelId);

      if (track.kind === 'instrument') {
        for (const clip of track.clips) {
          const clipStartStep = Math.round(clip.startBar * stepsPerBar);
          const clipEndStep = Math.round((clip.startBar + clip.lengthBars) * stepsPerBar);
          if (step < clipStartStep || step >= clipEndStep) continue;

          const relStep = step - clipStartStep;
          for (const note of clip.notes) {
            if (note.startStep >= relStep - 0.001 && note.startStep < relStep + 0.999) {
              const subOffset = Math.max(0, note.startStep - relStep) * stepDurationSec;
              const dur = Math.max(0.05, note.durationSteps * stepDurationSec);
              triggerInstrumentNote({
                ctx: this.ctx,
                destination: dest,
                instrument: track.instrument,
                midi: note.pitch,
                startTime: time + subOffset,
                durationSec: dur,
                velocity: note.velocity * track.volume,
                ecoMode: this.optimization.ecoMode,
                onVoiceStart: (s, e) => this.registerVoice(s, e),
              });
            }
          }
        }
      } else if (track.kind === 'audio' && stepInBar === 0) {
        for (const aClip of track.audioClips) {
          if (Math.round(aClip.startBar) === barIndex) {
            const buf = sampleCache.getCachedSync(aClip.sampleUrl);
            if (buf) {
              const src = this.ctx.createBufferSource();
              src.buffer = buf;
              src.playbackRate.setValueAtTime(Math.pow(2, aClip.pitchSemitones / 12), time);
              const g = this.ctx.createGain();
              g.gain.value = aClip.gain * track.volume;
              src.connect(g);
              g.connect(dest);
              const maxDur = aClip.lengthBars * stepsPerBar * stepDurationSec;
              src.start(time);
              src.stop(time + Math.min(buf.duration / src.playbackRate.value, maxDur));
              this.registerVoice(() => {
                try {
                  src.stop();
                } catch {
                  // ignore
                }
              }, time + Math.min(2.5, maxDur));
            } else if (aClip.sampleUrl) {
              void sampleCache.getOrLoad(aClip.sampleUrl, this.ctx);
            }
          }
        }
      }
    }
  }

  private triggerBeatPatternStep(
    pat: DawProject['beatPatterns'][number],
    patStep: number,
    time: number,
    stepDurationSec: number
  ) {
    if (!this.ctx) return;
    const swingOffset = patStep % 2 === 1 ? pat.swing * stepDurationSec * 0.65 : 0;
    const t = time + swingOffset;

    for (const row of pat.rows) {
      if (row.mute || !row.steps[patStep]) continue;
      const vel = (row.velocities[patStep] ?? 0.85) * row.volume;
      const dest = this.getChannelDestination(row.mixerChannelId);

      if (row.instrument) {
        triggerInstrumentNote({
          ctx: this.ctx,
          destination: dest,
          instrument: row.instrument,
          midi: row.pitch,
          startTime: t,
          durationSec: stepDurationSec * 1.4,
          velocity: vel,
          ecoMode: this.optimization.ecoMode,
          onVoiceStart: (s, e) => this.registerVoice(s, e),
        });
      } else if (row.sampleUrl) {
        const buf = sampleCache.getCachedSync(row.sampleUrl);
        if (buf) {
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.setValueAtTime(midiToFreq(row.pitch) / midiToFreq(60), t);
          const g = this.ctx.createGain();
          g.gain.value = vel;
          src.connect(g);
          g.connect(dest);
          src.start(t);
          this.registerVoice(() => {
            try {
              src.stop();
            } catch {
              // ignore
            }
          }, t + Math.min(1.5, buf.duration));
        } else {
          // Instant fallback drum synthesis while CDN sample downloads so beat NEVER goes silent!
          void sampleCache.getOrLoad(row.sampleUrl, this.ctx);
          triggerDrumFallback(this.ctx, dest, row.name, t, vel, (s, e) => this.registerVoice(s, e));
        }
      }
    }
  }

  stopPlayback(resetPosition = true) {
    if (this.isPlaying && !resetPosition) {
      this.pausedContinuousStep = this.getContinuousStep();
    }
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.activeVoices.forEach((v) => v.stop());
    this.activeVoices = [];
    this.notifyVoicesIfChanged();
    if (resetPosition) {
      this.currentStep = 0;
      this.visualStep = 0;
      this.pausedContinuousStep = 0;
    }
    this.stepListeners.forEach((fn) => fn(this.visualStep, false));
    this.continuousListeners.forEach((fn) => fn(this.pausedContinuousStep, false));
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  getCurrentStep(): number {
    return this.visualStep;
  }
}

export const audioEngine = new DawAudioEngine();
