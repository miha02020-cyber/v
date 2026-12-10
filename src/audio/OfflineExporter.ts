import { Mp3Encoder } from '@breezystack/lamejs';
import { ONLINE_MULTI_INSTRUMENTS, findClosestInstrumentSample } from '../data/onlineSounds';
import type { DawProject } from '../types/daw';
import { buildFxChain, midiToFreq, triggerInstrumentNote } from './dspEngine';
import { sampleCache } from './sampleCache';

export type ExportFormat = 'mp3' | 'mp4' | 'wav' | 'ogg' | 'flac' | 'm4a';

export interface ExportOptions {
  format: ExportFormat;
  mp3Bitrate: 128 | 192 | 320;
  sampleRate: 44100 | 22050;
  range: 'full' | 'loop';
  ecoMode: boolean;
  onProgress?: (percent: number, stage: string) => void;
}

function collectProjectUrls(project: DawProject): string[] {
  const urls = new Set<string>();
  for (const track of project.tracks) {
    if (track.instrument.type === 'sampler' && track.instrument.params.sampleUrl) {
      urls.add(track.instrument.params.sampleUrl);
    } else if (track.instrument.type === 'multisampler') {
      const instId = track.instrument.params.instrumentId;
      const def = ONLINE_MULTI_INSTRUMENTS.find((x) => x.id === instId);
      if (def) {
        for (const clip of track.clips) {
          for (const n of clip.notes) {
            urls.add(findClosestInstrumentSample(def, n.pitch).url);
          }
        }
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
  return Array.from(urls);
}

function audioBufferToWavArrayBuffer(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const dataSize = length * numChannels * bytesPerSample;
  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const left = buffer.getChannelData(0);
  const right = numChannels > 1 ? buffer.getChannelData(1) : left;
  let offset = 44;

  for (let i = 0; i < length; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    offset += 2;
    if (numChannels > 1) {
      const r = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(offset, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      offset += 2;
    }
  }

  return wavBuffer;
}

async function encodeAudioBufferToMp3(
  buffer: AudioBuffer,
  kbps: number,
  onChunkProgress?: (pct: number) => void
): Promise<Blob> {
  const sampleRate = buffer.sampleRate;
  const leftF = buffer.getChannelData(0);
  const rightF = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : leftF;
  const len = leftF.length;

  const leftI16 = new Int16Array(len);
  const rightI16 = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const l = Math.max(-1, Math.min(1, leftF[i]));
    const r = Math.max(-1, Math.min(1, rightF[i]));
    leftI16[i] = l < 0 ? l * 0x8000 : l * 0x7fff;
    rightI16[i] = r < 0 ? r * 0x8000 : r * 0x7fff;
  }

  const encoder = new Mp3Encoder(2, sampleRate, kbps);
  const blockSize = 1152 * 16;
  const mp3Parts: Uint8Array<ArrayBuffer>[] = [];

  for (let i = 0; i < len; i += blockSize) {
    const end = Math.min(len, i + blockSize);
    const lChunk = leftI16.subarray(i, end);
    const rChunk = rightI16.subarray(i, end);
    const mp3buf = encoder.encodeBuffer(lChunk, rChunk);
    if (mp3buf.length > 0) {
      const copy = new Uint8Array(new ArrayBuffer(mp3buf.length));
      copy.set(mp3buf);
      mp3Parts.push(copy);
    }
    onChunkProgress?.(Math.round((end / len) * 100));
    // Yield to browser UI so weak laptops stay responsive
    if (i % (blockSize * 4) === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    const copy = new Uint8Array(new ArrayBuffer(flushed.length));
    copy.set(flushed);
    mp3Parts.push(copy);
  }

  return new Blob(mp3Parts, { type: 'audio/mpeg' });
}

export async function renderAndExportProject(
  project: DawProject,
  opts: ExportOptions
): Promise<{ blob: Blob; filename: string }> {
  const { format, mp3Bitrate, sampleRate, range, ecoMode, onProgress } = opts;
  onProgress?.(5, 'Завантаження інтернет-семплів...');

  const stepsPerBar = project.beatsPerBar === 3 ? 12 : project.beatsPerBar === 6 ? 12 : 16;
  const startBar = range === 'loop' ? project.loopStartBar : 0;
  const endBar = range === 'loop' ? project.loopEndBar : project.totalBars;
  const barsCount = Math.max(1, endBar - startBar);

  const stepDurationSec = 60 / project.bpm / 4;
  const tailSec = 1.6;
  const songDurationSec = barsCount * stepsPerBar * stepDurationSec + tailSec;
  const totalSamples = Math.ceil(songDurationSec * sampleRate);

  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);

  // Preload all needed samples using offlineCtx
  const urls = collectProjectUrls(project);
  const preloaded = new Map<string, AudioBuffer>();
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const buf = await sampleCache.getOrLoad(url, offlineCtx);
    if (buf) preloaded.set(url, buf);
    onProgress?.(5 + Math.round(((i + 1) / Math.max(1, urls.length)) * 20), 'Підготовка звуків...');
  }

  onProgress?.(30, 'Побудова мікшера та FX-плагінів...');

  const masterGain = offlineCtx.createGain();
  masterGain.gain.value = project.masterVolume;

  const masterLimiter = offlineCtx.createDynamicsCompressor();
  masterLimiter.threshold.value = -1.2;
  masterLimiter.ratio.value = 12;

  const masterChan = project.mixerChannels.find((c) => c.id === 'master');
  const masterFx = buildFxChain(offlineCtx, masterChan?.fxChain ?? [], ecoMode);
  masterFx.output.connect(masterGain);
  masterGain.connect(masterLimiter);
  masterLimiter.connect(offlineCtx.destination);

  const anyMixerSolo = project.mixerChannels.some((c) => c.id !== 'master' && c.solo);
  const channelNodes = new Map<string, GainNode>();

  for (const ch of project.mixerChannels) {
    if (ch.id === 'master') continue;
    const chGain = offlineCtx.createGain();
    const muted = ch.mute || (anyMixerSolo && !ch.solo);
    chGain.gain.value = muted ? 0 : ch.volume;
    const panner = offlineCtx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, ch.pan));
    const fx = buildFxChain(offlineCtx, ch.fxChain, ecoMode);
    chGain.connect(panner);
    panner.connect(fx.input);
    fx.output.connect(masterFx.input);
    channelNodes.set(ch.id, chGain);
  }

  const getDest = (id: string) => channelNodes.get(id) ?? masterFx.input;

  onProgress?.(40, 'Рендеринг нот та патернів...');

  // Schedule Beat Patterns
  for (let bar = startBar; bar < endBar; bar++) {
    const relBar = bar - startBar;
    for (const pat of project.beatPatterns) {
      if (!pat.activeBars.includes(bar)) continue;
      for (let s = 0; s < stepsPerBar; s++) {
        const patStep = s % pat.lengthSteps;
        const swingOffset = patStep % 2 === 1 ? pat.swing * stepDurationSec * 0.65 : 0;
        const t = (relBar * stepsPerBar + s) * stepDurationSec + swingOffset;

        for (const row of pat.rows) {
          if (row.mute || !row.steps[patStep]) continue;
          const vel = (row.velocities[patStep] ?? 0.85) * row.volume;
          const dest = getDest(row.mixerChannelId);
          if (row.instrument) {
            triggerInstrumentNote({
              ctx: offlineCtx,
              destination: dest,
              instrument: row.instrument,
              midi: row.pitch,
              startTime: t,
              durationSec: stepDurationSec * 1.4,
              velocity: vel,
              ecoMode,
              preloadedBuffers: preloaded,
            });
          } else if (row.sampleUrl) {
            const buf = preloaded.get(row.sampleUrl);
            if (buf) {
              const src = offlineCtx.createBufferSource();
              src.buffer = buf;
              src.playbackRate.setValueAtTime(midiToFreq(row.pitch) / midiToFreq(60), t);
              const g = offlineCtx.createGain();
              g.gain.value = vel;
              src.connect(g);
              g.connect(dest);
              src.start(t);
            }
          }
        }
      }
    }
  }

  // Schedule Song Tracks
  const anyTrackSolo = project.tracks.some((t) => t.solo);
  for (const track of project.tracks) {
    if (track.mute || (anyTrackSolo && !track.solo)) continue;
    const dest = getDest(track.mixerChannelId);

    if (track.kind === 'instrument') {
      for (const clip of track.clips) {
        for (const note of clip.notes) {
          const absStep = clip.startBar * stepsPerBar + note.startStep - startBar * stepsPerBar;
          if (absStep < 0 || absStep >= barsCount * stepsPerBar) continue;
          const t = absStep * stepDurationSec;
          const dur = Math.max(0.05, note.durationSteps * stepDurationSec);
          triggerInstrumentNote({
            ctx: offlineCtx,
            destination: dest,
            instrument: track.instrument,
            midi: note.pitch,
            startTime: t,
            durationSec: dur,
            velocity: note.velocity * track.volume,
            ecoMode,
            preloadedBuffers: preloaded,
          });
        }
      }
    } else {
      for (const ac of track.audioClips) {
        if (ac.startBar < startBar || ac.startBar >= endBar) continue;
        const buf = preloaded.get(ac.sampleUrl);
        if (!buf) continue;
        const t = (ac.startBar - startBar) * stepsPerBar * stepDurationSec;
        const maxDur = ac.lengthBars * stepsPerBar * stepDurationSec;
        const src = offlineCtx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(Math.pow(2, ac.pitchSemitones / 12), t);
        const g = offlineCtx.createGain();
        g.gain.value = ac.gain * track.volume;
        src.connect(g);
        g.connect(dest);
        src.start(t);
        src.stop(t + Math.min(buf.duration / src.playbackRate.value, maxDur));
      }
    }
  }

  onProgress?.(55, 'Офлайн-синтез аудіо...');
  const renderedBuffer = await offlineCtx.startRendering();

  const safeTitle =
    project.title.replace(/[^\p{L}\p{N}\s._-]/gu, '').trim() || 'LMMS-Track';

  if (format === 'wav') {
    onProgress?.(95, 'Формування WAV...');
    const wavArr = audioBufferToWavArrayBuffer(renderedBuffer);
    onProgress?.(100, 'Готово');
    return {
      blob: new Blob([wavArr], { type: 'audio/wav' }),
      filename: `${safeTitle}.wav`,
    };
  }

  if (format === 'mp3') {
    onProgress?.(65, `Кодування MP3 (${mp3Bitrate} kbps)...`);
    const mp3Blob = await encodeAudioBufferToMp3(renderedBuffer, mp3Bitrate, (pct) => {
      onProgress?.(65 + Math.round(pct * 0.34), `Кодування MP3 (${pct}%)...`);
    });
    onProgress?.(100, 'Готово');
    return {
      blob: mp3Blob,
      filename: `${safeTitle}.mp3`,
    };
  }

  // MP4 / OGG / FLAC / M4A via server ffmpeg transcoding (lightweight for weak laptops!)
  onProgress?.(72, `Конвертація у ${format.toUpperCase()} на сервері...`);
  const wavArr = audioBufferToWavArrayBuffer(renderedBuffer);
  const resp = await fetch(
    `/api/export-media?format=${encodeURIComponent(format)}&title=${encodeURIComponent(safeTitle)}&bpm=${project.bpm}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wavArr,
    }
  );

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Помилка експорту ${format.toUpperCase()}: ${errText}`);
  }

  const outBlob = await resp.blob();
  onProgress?.(100, 'Готово');
  return {
    blob: outBlob,
    filename: `${safeTitle}.${format}`,
  };
}
