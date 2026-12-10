import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { sampleCache } from '../audio/sampleCache';
import type { DawProject } from '../types/daw';

export interface CustomSoundEntry {
  id: string;
  name: string;
  url: string;
  durationSec: number;
  isVoice?: boolean;
}

interface VoiceAudioEditorProps {
  project: DawProject;
  customSounds: CustomSoundEntry[];
  onRegisterCustomSound: (entry: CustomSoundEntry) => void;
  onDeleteCustomSound: (id: string) => void;
  onAddSamplerTrack: (sound: { id: string; name: string; url: string }) => void;
  onAddToBeatRow: (sound: { id: string; name: string; url: string }) => void;
  onOpenMixerChannel: (channelId: string) => void;
}

function audioBufferToWavBytes(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const dataSize = length * numChannels * 2;
  const wav = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wav);
  const writeStr = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const l = buffer.getChannelData(0);
  const r = numChannels > 1 ? buffer.getChannelData(1) : l;
  let off = 44;
  for (let i = 0; i < length; i++) {
    const lv = Math.max(-1, Math.min(1, l[i]));
    view.setInt16(off, lv < 0 ? lv * 0x8000 : lv * 0x7fff, true);
    off += 2;
    if (numChannels > 1) {
      const rv = Math.max(-1, Math.min(1, r[i]));
      view.setInt16(off, rv < 0 ? rv * 0x8000 : rv * 0x7fff, true);
      off += 2;
    }
  }
  return wav;
}

async function processAudioBufferDsp(
  source: AudioBuffer,
  opts: {
    trimStart: number;
    trimEnd: number;
    noiseGateDb: number; // -80 (off) to -20 (strong gate)
    highPassHz: number; // 0 (off) to 240 Hz
    gain: number;
    normalize: boolean;
    fadeInMs: number;
    fadeOutMs: number;
    reverse: boolean;
  }
): Promise<AudioBuffer> {
  const sr = source.sampleRate;
  const startSample = Math.floor(Math.max(0, Math.min(0.95, opts.trimStart)) * source.length);
  const endSample = Math.floor(Math.max(opts.trimStart + 0.02, Math.min(1, opts.trimEnd)) * source.length);
  const sliceLen = Math.max(256, endSample - startSample);
  const channels = source.numberOfChannels;

  const offline = new OfflineAudioContext(channels, sliceLen, sr);
  const sliceBuf = offline.createBuffer(channels, sliceLen, sr);

  for (let ch = 0; ch < channels; ch++) {
    const srcData = source.getChannelData(ch);
    const dstData = sliceBuf.getChannelData(ch);
    for (let i = 0; i < sliceLen; i++) {
      dstData[i] = srcData[startSample + i] ?? 0;
    }
    if (opts.reverse) {
      dstData.reverse();
    }
  }

  // Apply high-pass de-rumble via Web Audio BiquadFilter
  const srcNode = offline.createBufferSource();
  srcNode.buffer = sliceBuf;
  let cursor: AudioNode = srcNode;

  if (opts.highPassHz >= 25) {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = opts.highPassHz;
    hp.Q.value = 0.707;
    cursor.connect(hp);
    cursor = hp;
  }

  cursor.connect(offline.destination);
  srcNode.start(0);
  const filtered = await offline.startRendering();

  // Apply smooth Noise Gate + Gain + Fade + Normalize directly on PCM
  const gateThresh = opts.noiseGateDb <= -78 ? 0 : Math.pow(10, opts.noiseGateDb / 20);
  const attackCoef = Math.exp(-1 / (0.008 * sr));
  const releaseCoef = Math.exp(-1 / (0.08 * sr));

  if (gateThresh > 0) {
    const env = new Float32Array(sliceLen);
    const ch0 = filtered.getChannelData(0);
    let level = 0;
    for (let i = 0; i < sliceLen; i++) {
      const abs = Math.abs(ch0[i]);
      level = abs > level ? attackCoef * level + (1 - attackCoef) * abs : releaseCoef * level + (1 - releaseCoef) * abs;
      const targetGain = level >= gateThresh ? 1 : Math.pow(level / gateThresh, 2.2);
      env[i] = targetGain;
    }
    for (let ch = 0; ch < channels; ch++) {
      const data = filtered.getChannelData(ch);
      for (let i = 0; i < sliceLen; i++) {
        data[i] *= env[i];
      }
    }
  }

  // Find peak for Normalize
  let maxPeak = 0;
  for (let ch = 0; ch < channels; ch++) {
    const data = filtered.getChannelData(ch);
    for (let i = 0; i < sliceLen; i++) {
      const a = Math.abs(data[i]);
      if (a > maxPeak) maxPeak = a;
    }
  }

  const normMul = opts.normalize && maxPeak > 0.001 ? 0.94 / maxPeak : 1;
  const totalMul = normMul * opts.gain;
  const fadeInSamples = Math.min(sliceLen, Math.floor((opts.fadeInMs / 1000) * sr));
  const fadeOutSamples = Math.min(sliceLen, Math.floor((opts.fadeOutMs / 1000) * sr));

  for (let ch = 0; ch < channels; ch++) {
    const data = filtered.getChannelData(ch);
    for (let i = 0; i < sliceLen; i++) {
      let s = data[i] * totalMul;
      if (fadeInSamples > 0 && i < fadeInSamples) {
        s *= i / fadeInSamples;
      }
      if (fadeOutSamples > 0 && i >= sliceLen - fadeOutSamples) {
        s *= (sliceLen - i) / fadeOutSamples;
      }
      data[i] = Math.max(-1, Math.min(1, s));
    }
  }

  return filtered;
}

export const VoiceAudioEditor: React.FC<VoiceAudioEditorProps> = ({
  project,
  customSounds,
  onRegisterCustomSound,
  onDeleteCustomSound,
  onAddSamplerTrack,
  onAddToBeatRow,
  onOpenMixerChannel,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    () => customSounds[0]?.id ?? null
  );
  const [recording, setRecording] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Editing parameters
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(1);
  const [noiseGateDb, setNoiseGateDb] = useState(-52);
  const [highPassHz, setHighPassHz] = useState(95);
  const [gain, setGain] = useState(1.0);
  const [normalize, setNormalize] = useState(true);
  const [fadeInMs, setFadeInMs] = useState(15);
  const [fadeOutMs, setFadeOutMs] = useState(40);
  const [reverse, setReverse] = useState(false);
  const [processing, setProcessing] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const meterTimerRef = useRef<number | null>(null);

  const activeEntry = customSounds.find((s) => s.id === selectedId) ?? customSounds[0] ?? null;
  const activeBuffer = activeEntry ? sampleCache.getCachedSync(activeEntry.url) : null;

  // Draw waveform cleanly on canvas whenever buffer or trim changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx2d.fillStyle = '#0B0D11';
    ctx2d.fillRect(0, 0, w, h);

    // Center line
    ctx2d.strokeStyle = '#1F2530';
    ctx2d.beginPath();
    ctx2d.moveTo(0, h / 2);
    ctx2d.lineTo(w, h / 2);
    ctx2d.stroke();

    if (!activeBuffer) return;

    const data = activeBuffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / w));
    ctx2d.fillStyle = '#22C55E';

    for (let x = 0; x < w; x++) {
      const start = x * step;
      let min = 1;
      let max = -1;
      for (let j = 0; j < step; j++) {
        const v = data[start + j] ?? 0;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const yTop = ((1 - max) / 2) * h;
      const yBot = ((1 - min) / 2) * h;
      ctx2d.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
    }

    // Draw Trim overlays
    const trimX1 = Math.round(trimStart * w);
    const trimX2 = Math.round(trimEnd * w);
    ctx2d.fillStyle = 'rgba(0, 0, 0, 0.62)';
    if (trimX1 > 0) ctx2d.fillRect(0, 0, trimX1, h);
    if (trimX2 < w) ctx2d.fillRect(trimX2, 0, w - trimX2, h);

    ctx2d.strokeStyle = '#F59E0B';
    ctx2d.lineWidth = 2;
    ctx2d.beginPath();
    ctx2d.moveTo(trimX1, 0);
    ctx2d.lineTo(trimX1, h);
    ctx2d.moveTo(trimX2, 0);
    ctx2d.lineTo(trimX2, h);
    ctx2d.stroke();
  }, [activeBuffer, trimStart, trimEnd, selectedId]);

  const stopRecordingCleanup = () => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setMicLevel(0);
    setRecording(false);
  };

  useEffect(() => {
    return () => stopRecordingCleanup();
  }, []);

  const startVoiceRecording = async () => {
    setMicError('');
    setStatusMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      const audioCtx = audioEngine.getContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      meterTimerRef.current = window.setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i += 4) {
          const v = Math.abs((data[i] - 128) / 128);
          if (v > peak) peak = v;
        }
        setMicLevel(peak);
      }, 60);

      const chunks: BlobPart[] = [];
      const rec = new MediaRecorder(stream);
      mediaRecRef.current = rec;

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      rec.onstop = async () => {
        stopRecordingCleanup();
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        const raw = await blob.arrayBuffer();
        const ctx = audioEngine.getContext();
        const decoded = await ctx.decodeAudioData(raw.slice(0));
        const id = `voice-${Date.now()}`;
        const url = `local://${id}.wav`;
        const wavBytes = audioBufferToWavBytes(decoded);
        sampleCache.registerLocalBuffer(url, decoded, wavBytes);

        const count = customSounds.filter((s) => s.isVoice).length + 1;
        const entry: CustomSoundEntry = {
          id,
          name: `Голос #${count}`,
          url,
          durationSec: decoded.duration,
          isVoice: true,
        };
        onRegisterCustomSound(entry);
        setSelectedId(id);
        setTrimStart(0);
        setTrimEnd(1);
        setStatusMsg('Запис збережено! Можна прибрати шум і додати ефекти.');
      };

      rec.start();
      setRecording(true);
    } catch {
      setMicError('Немає доступу до мікрофона. Дозвольте мікрофон у браузері.');
      stopRecordingCleanup();
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setMicError('');
    const ctx = audioEngine.getContext();
    for (const file of Array.from(files)) {
      try {
        const raw = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(raw.slice(0));
        const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const url = `local://${id}`;
        sampleCache.registerLocalBuffer(url, decoded, raw);
        const entry: CustomSoundEntry = {
          id,
          name: file.name.replace(/\.[^/.]+$/, ''),
          url,
          durationSec: decoded.duration,
          isVoice: false,
        };
        onRegisterCustomSound(entry);
        setSelectedId(id);
        setTrimStart(0);
        setTrimEnd(1);
      } catch {
        setMicError(`Не вдалося відкрити файл ${file.name}`);
      }
    }
  };

  const handlePreviewProcessed = async () => {
    if (!activeBuffer) return;
    setProcessing(true);
    try {
      const processed = await processAudioBufferDsp(activeBuffer, {
        trimStart,
        trimEnd,
        noiseGateDb,
        highPassHz,
        gain,
        normalize,
        fadeInMs,
        fadeOutMs,
        reverse,
      });
      await audioEngine.previewBuffer(processed);
    } finally {
      setProcessing(false);
    }
  };

  const handleApplyAndSave = async () => {
    if (!activeEntry || !activeBuffer) return;
    setProcessing(true);
    try {
      const processed = await processAudioBufferDsp(activeBuffer, {
        trimStart,
        trimEnd,
        noiseGateDb,
        highPassHz,
        gain,
        normalize,
        fadeInMs,
        fadeOutMs,
        reverse,
      });
      const wavBytes = audioBufferToWavBytes(processed);
      sampleCache.registerLocalBuffer(activeEntry.url, processed, wavBytes);
      setTrimStart(0);
      setTrimEnd(1);
      setGain(1);
      setNoiseGateDb(-80);
      setHighPassHz(0);
      setReverse(false);
      setStatusMsg('Зміни застосовано (шум зменшено, хвилю оновлено)!');
    } finally {
      setProcessing(false);
    }
  };

  const resetEffects = () => {
    setTrimStart(0);
    setTrimEnd(1);
    setNoiseGateDb(-52);
    setHighPassHz(95);
    setGain(1);
    setNormalize(true);
    setFadeInMs(15);
    setFadeOutMs(40);
    setReverse(false);
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-0 bg-[#101318] overflow-y-auto md:overflow-hidden">
      {/* Left / Top: Recordings & Uploaded Sounds List */}
      <div className="w-full md:w-72 shrink-0 bg-[#14171D] border-b md:border-b-0 md:border-r border-[#252A34] flex flex-col max-h-64 md:max-h-none">
        <div className="p-3 border-b border-[#222731] space-y-2">
          <div className="text-xs font-semibold text-white">Запис голосу та свої звуки</div>

          {!recording ? (
            <button
              type="button"
              onClick={() => void startVoiceRecording()}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white rounded transition-colors"
            >
              <Mic className="w-4 h-4" />
              Записати голос з мікрофона
            </button>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={stopVoiceRecording}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black rounded"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Зупинити запис
              </button>
              <div className="w-full h-2 bg-[#0B0D11] rounded overflow-hidden border border-[#282E3A]">
                <div
                  className="h-full bg-red-500"
                  style={{ width: `${Math.min(100, Math.round(micLevel * 180))}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 py-1.5 px-3 text-xs font-medium bg-[#1E232D] hover:bg-[#272D3A] border border-[#2D3442] text-[#E6E9EF] rounded"
          >
            <Upload className="w-3.5 h-3.5" />
            Завантажити MP3 / WAV / OGG
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            multiple
            className="hidden"
            onChange={(e) => void handleUploadFiles(e.target.files)}
          />

          {micError && <p className="text-[11px] text-red-400">{micError}</p>}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#1D222B]">
          {customSounds.length === 0 ? (
            <div className="p-4 text-xs text-[#7E8799] leading-relaxed">
              Натисніть «Записати голос» або завантажте свій звук. Після запису тут можна прибрати
              фоновий шум, обрізати, нормалізувати та додати ефекти мікшера.
            </div>
          ) : (
            customSounds.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  setSelectedId(item.id);
                  setStatusMsg('');
                }}
                className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer ${
                  activeEntry?.id === item.id ? 'bg-[#1D2430]' : 'hover:bg-[#181C24]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">{item.name}</div>
                  <div className="text-[10px] font-mono-tabular text-[#8F98AA]">
                    {item.isVoice ? 'Мікрофон' : 'Файл'} · {item.durationSec.toFixed(1)} с
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteCustomSound(item.id);
                  }}
                  title="Видалити"
                  className="p-1 text-[#7E8799] hover:text-red-400 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right / Bottom: Waveform & Noise Reduction / Audio Editor */}
      <div className="flex-1 flex flex-col min-w-0 md:overflow-y-auto p-3.5 sm:p-5 space-y-4">
        {!activeEntry || !activeBuffer ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 text-[#8F98AA]">
            <Mic className="w-10 h-10 text-[#3B4354]" />
            <div className="text-sm font-medium text-white">Редактор голосу та аудіо</div>
            <p className="text-xs max-w-md">
              Запишіть вокал, бітбокс або інструмент із мікрофона чи завантажте файл, щоб очистити
              шум, обрізати та вставити у трек.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">{activeEntry.name}</h2>
                <p className="text-xs text-[#8F98AA] font-mono-tabular">
                  Тривалість: {activeBuffer.duration.toFixed(2)} с · {activeBuffer.sampleRate} Hz
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => void handlePreviewProcessed()}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#202632] hover:bg-[#2A3242] text-white border border-[#323A4A] rounded"
                >
                  <Play className="w-3.5 h-3.5 text-emerald-400" />
                  Прослухати з обробкою
                </button>

                <button
                  type="button"
                  disabled={processing}
                  onClick={() => void handleApplyAndSave()}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-black rounded"
                >
                  <Check className="w-3.5 h-3.5" />
                  Застосувати до файлу
                </button>

                <button
                  type="button"
                  onClick={() => onAddSamplerTrack(activeEntry)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 rounded"
                >
                  <Plus className="w-3.5 h-3.5" />
                  На доріжку пісні
                </button>

                <button
                  type="button"
                  onClick={() => onAddToBeatRow(activeEntry)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E232D] hover:bg-[#282F3D] text-[#E6E9EF] border border-[#2F3747] rounded"
                >
                  <Plus className="w-3.5 h-3.5" />
                  В Біт
                </button>
              </div>
            </div>

            {statusMsg && (
              <div className="px-3 py-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded">
                {statusMsg}
              </div>
            )}

            {/* Waveform Canvas */}
            <div className="bg-[#0B0D11] border border-[#252A34] rounded-md p-2">
              <canvas
                ref={canvasRef}
                width={900}
                height={150}
                className="w-full h-36 rounded"
              />
            </div>

            {/* DSP Controls Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Noise Reduction & Cleanup */}
              <div className="p-4 bg-[#14171D] border border-[#252A34] rounded-md space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                    <Wand2 className="w-3.5 h-3.5" />
                    Зменшення шуму (De-Noise)
                  </span>
                  <button
                    type="button"
                    onClick={resetEffects}
                    className="text-[11px] text-[#8F98AA] hover:text-white flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Скинути
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9AA3B5]">Шумодав (Noise Gate)</span>
                    <span className="font-mono-tabular text-white">
                      {noiseGateDb <= -78 ? 'Вимк' : `${noiseGateDb} dB`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-80}
                    max={-22}
                    step={1}
                    value={noiseGateDb}
                    onChange={(e) => setNoiseGateDb(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                  <p className="text-[10px] text-[#758096]">
                    Прибирає тихий фоновий шум і шипіння у паузах між словами.
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9AA3B5]">Зріз гулу знизу (High-Pass)</span>
                    <span className="font-mono-tabular text-white">
                      {highPassHz < 25 ? 'Вимк' : `${highPassHz} Hz`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={220}
                    step={5}
                    value={highPassHz}
                    onChange={(e) => setHighPassHz(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 text-xs text-[#E6E9EF] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={normalize}
                      onChange={(e) => setNormalize(e.target.checked)}
                      className="accent-emerald-500 w-3.5 h-3.5"
                    />
                    Авто-нормалізація гучності
                  </label>

                  <label className="flex items-center gap-2 text-xs text-[#E6E9EF] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reverse}
                      onChange={(e) => setReverse(e.target.checked)}
                      className="accent-amber-500 w-3.5 h-3.5"
                    />
                    Реверс (Задом наперед)
                  </label>
                </div>
              </div>

              {/* Trim, Gain, Fade & Mixer Effects */}
              <div className="p-4 bg-[#14171D] border border-[#252A34] rounded-md space-y-3">
                <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5" />
                  Обрізка, Гучність та Фейди
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9AA3B5]">Старт</span>
                      <span className="font-mono-tabular text-white">
                        {Math.round(trimStart * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.01}
                      value={trimStart}
                      onChange={(e) =>
                        setTrimStart(Math.min(trimEnd - 0.05, Number(e.target.value)))
                      }
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9AA3B5]">Кінець</span>
                      <span className="font-mono-tabular text-white">
                        {Math.round(trimEnd * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.01}
                      value={trimEnd}
                      onChange={(e) =>
                        setTrimEnd(Math.max(trimStart + 0.05, Number(e.target.value)))
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9AA3B5] flex items-center gap-1">
                      <Volume2 className="w-3 h-3" /> Підсилення (Gain)
                    </span>
                    <span className="font-mono-tabular text-white">{gain.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.4}
                    step={0.05}
                    value={gain}
                    onChange={(e) => setGain(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9AA3B5]">Fade In</span>
                      <span className="font-mono-tabular text-white">{fadeInMs} ms</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={400}
                      step={5}
                      value={fadeInMs}
                      onChange={(e) => setFadeInMs(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9AA3B5]">Fade Out</span>
                      <span className="font-mono-tabular text-white">{fadeOutMs} ms</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={600}
                      step={10}
                      value={fadeOutMs}
                      onChange={(e) => setFadeOutMs(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-[#222731] flex items-center justify-between">
                  <span className="text-[11px] text-[#8F98AA]">
                    Додати Reverb / EQ / Compressor на голос:
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenMixerChannel(project.mixerChannels[1]?.id ?? 'master')}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs bg-[#1E2430] hover:bg-emerald-500 hover:text-black text-emerald-300 rounded"
                  >
                    <Sparkles className="w-3 h-3" />
                    Ефекти мікшера
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
