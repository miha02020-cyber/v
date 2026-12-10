import React from 'react';
import { Volume2, X } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { ONLINE_MULTI_INSTRUMENTS, ONLINE_SOUNDS } from '../data/onlineSounds';
import { createDefaultInstrument } from '../data/pluginPresets';
import type { InstrumentConfig, InstrumentPluginType, OscWaveform, Track } from '../types/daw';

interface InstrumentEditorModalProps {
  track: Track | null;
  onClose: () => void;
  onUpdateInstrument: (trackId: string, instrument: InstrumentConfig, newName?: string) => void;
}

const WAVEFORMS: Array<{ id: OscWaveform; label: string }> = [
  { id: 'sine', label: 'Sine' },
  { id: 'triangle', label: 'Tri' },
  { id: 'sawtooth', label: 'Saw' },
  { id: 'square', label: 'Square' },
];

const TEST_KEYS = [
  { midi: 48, label: 'C3' },
  { midi: 55, label: 'G3' },
  { midi: 60, label: 'C4' },
  { midi: 64, label: 'E4' },
  { midi: 67, label: 'G4' },
  { midi: 72, label: 'C5' },
];

const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (val: number) => void;
}> = ({ label, value, min, max, step, unit = '', onChange }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-xs text-[#9AA3B5] w-32 truncate">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-slider flex-1"
    />
    <span className="text-xs font-mono-tabular text-[#E6E9EF] w-16 text-right">
      {Number(value.toFixed(step < 0.05 ? 3 : step < 1 ? 2 : 0))}{unit}
    </span>
  </div>
);

export const InstrumentEditorModal: React.FC<InstrumentEditorModalProps> = ({
  track,
  onClose,
  onUpdateInstrument,
}) => {
  if (!track) return null;

  const inst = track.instrument;
  const update = (next: InstrumentConfig, newName?: string) =>
    onUpdateInstrument(track.id, next, newName);

  const quickKey =
    inst.type === 'multisampler'
      ? `multi:${inst.params.instrumentId}`
      : `plugin:${inst.type}`;

  const handleSwapInstrument = (val: string) => {
    if (val.startsWith('multi:')) {
      const id = val.slice(6);
      const found =
        ONLINE_MULTI_INSTRUMENTS.find((x) => x.id === id) ?? ONLINE_MULTI_INSTRUMENTS[0];
      audioEngine.preloadMultiInstrument(found.id);
      update(
        {
          type: 'multisampler',
          params: {
            instrumentId: found.id,
            instrumentName: found.name,
            filterCutoff: 14000,
            attack: 0.004,
            release: 0.14,
            gain: 1,
          },
        },
        found.name
      );
    } else {
      const pType = val.slice(7) as InstrumentPluginType;
      update(createDefaultInstrument(pType));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4">
      <div className="w-full max-w-2xl bg-[#141923] border border-[#2C3546] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-4 py-3.5 bg-[#19202D] border-b border-[#262F3F]">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white">{track.name}</h2>
            <p className="text-xs text-[#929CB2]">Налаштування або заміна звуку інструменту</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#8F98AA] hover:text-white rounded hover:bg-[#242D3D]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Quick Instrument Swapper */}
          <div className="p-3 bg-[#0D1017] border border-[#252E3E] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-xs font-semibold text-[#D5DDEC]">
              Змінити інструмент доріжки:
            </span>
            <select
              value={quickKey}
              onChange={(e) => handleSwapInstrument(e.target.value)}
              className="flex-1 sm:max-w-xs bg-[#181E2B] border border-emerald-500/40 rounded-md px-3 py-2 text-xs sm:text-[13px] font-medium text-emerald-300 focus:outline-none"
            >
              <optgroup label="Живі інструменти з інтернету">
                {ONLINE_MULTI_INSTRUMENTS.map((m) => (
                  <option key={m.id} value={`multi:${m.id}`}>
                    {m.name} ({m.category})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Синтезатори та Бас">
                <option value="plugin:kicker">808 Саб-Бас (Kicker)</option>
                <option value="plugin:tripleosc">TripleOsc Синт</option>
                <option value="plugin:fmsynth">FM Синтезатор</option>
                <option value="plugin:organic">Organic Орган</option>
                <option value="plugin:bitinvader">BitInvader 8-Bit</option>
                <option value="plugin:sampler">Одиночний Семпл</option>
              </optgroup>
            </select>
          </div>
          {/* TripleOscillator */}
          {inst.type === 'tripleosc' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {([1, 2, 3] as const).map((n) => {
                  const waveKey = `osc${n}Wave` as 'osc1Wave' | 'osc2Wave' | 'osc3Wave';
                  const volKey = `osc${n}Vol` as 'osc1Vol' | 'osc2Vol' | 'osc3Vol';
                  const coarseKey = `osc${n}Coarse` as 'osc1Coarse' | 'osc2Coarse' | 'osc3Coarse';
                  return (
                    <div key={n} className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2.5">
                      <div className="text-xs font-semibold text-emerald-400">Осцилятор {n}</div>
                      <div className="grid grid-cols-4 gap-1">
                        {WAVEFORMS.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              update({
                                type: 'tripleosc',
                                params: { ...inst.params, [waveKey]: w.id },
                              })
                            }
                            className={`py-1 text-[10px] rounded border ${
                              inst.params[waveKey] === w.id
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : 'bg-[#191D25] text-[#8F98AA] border-[#262C37]'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                      <SliderRow
                        label="Рівень"
                        value={inst.params[volKey]}
                        min={0}
                        max={1}
                        step={0.01}
                        onChange={(v) =>
                          update({ type: 'tripleosc', params: { ...inst.params, [volKey]: v } })
                        }
                      />
                      <SliderRow
                        label="Півтони"
                        value={inst.params[coarseKey]}
                        min={-24}
                        max={24}
                        step={1}
                        onChange={(v) =>
                          update({ type: 'tripleosc', params: { ...inst.params, [coarseKey]: v } })
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2">
                  <div className="text-xs font-semibold text-white">Фільтр та Шум</div>
                  <div className="flex gap-1">
                    {(['lowpass', 'bandpass', 'highpass'] as const).map((ft) => (
                      <button
                        key={ft}
                        type="button"
                        onClick={() =>
                          update({ type: 'tripleosc', params: { ...inst.params, filterType: ft } })
                        }
                        className={`flex-1 py-1 text-[11px] rounded border ${
                          inst.params.filterType === ft
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-[#191D25] text-[#8F98AA] border-[#262C37]'
                        }`}
                      >
                        {ft}
                      </button>
                    ))}
                  </div>
                  <SliderRow
                    label="Зріз (Cutoff)"
                    value={inst.params.filterCutoff}
                    min={120}
                    max={16000}
                    step={20}
                    unit=" Hz"
                    onChange={(v) =>
                      update({ type: 'tripleosc', params: { ...inst.params, filterCutoff: v } })
                    }
                  />
                  <SliderRow
                    label="Резонанс (Q)"
                    value={inst.params.filterRes}
                    min={0.5}
                    max={14}
                    step={0.1}
                    onChange={(v) =>
                      update({ type: 'tripleosc', params: { ...inst.params, filterRes: v } })
                    }
                  />
                  <SliderRow
                    label="Білий шум"
                    value={inst.params.noiseVol}
                    min={0}
                    max={0.8}
                    step={0.01}
                    onChange={(v) =>
                      update({ type: 'tripleosc', params: { ...inst.params, noiseVol: v } })
                    }
                  />
                </div>

                <div className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2">
                  <div className="text-xs font-semibold text-white">Огинаюча (ADSR)</div>
                  <SliderRow
                    label="Attack"
                    value={inst.params.attack}
                    min={0.002}
                    max={1.2}
                    step={0.005}
                    unit=" s"
                    onChange={(v) =>
                      update({ type: 'tripleosc', params: { ...inst.params, attack: v } })
                    }
                  />
                  <SliderRow
                    label="Decay"
                    value={inst.params.decay}
                    min={0.02}
                    max={1.5}
                    step={0.01}
                    unit=" s"
                    onChange={(v) =>
                      update({ type: 'tripleosc', params: { ...inst.params, decay: v } })
                    }
                  />
                  <SliderRow
                    label="Sustain"
                    value={inst.params.sustain}
                    min={0.05}
                    max={1}
                    step={0.01}
                    onChange={(v) =>
                      update({ type: 'tripleosc', params: { ...inst.params, sustain: v } })
                    }
                  />
                  <SliderRow
                    label="Release"
                    value={inst.params.release}
                    min={0.02}
                    max={2.0}
                    step={0.01}
                    unit=" s"
                    onChange={(v) =>
                      update({ type: 'tripleosc', params: { ...inst.params, release: v } })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* Organic */}
          {inst.type === 'organic' && (
            <div className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2.5">
              <div className="text-xs font-semibold text-emerald-400">Гармоніки (Drawbars)</div>
              {inst.params.harmonics.map((h, idx) => (
                <SliderRow
                  key={idx}
                  label={`Гармоніка ${idx + 1}x`}
                  value={h}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(v) => {
                    const nextH = [...inst.params.harmonics] as [number, number, number, number, number, number];
                    nextH[idx] = v;
                    update({ type: 'organic', params: { ...inst.params, harmonics: nextH } });
                  }}
                />
              ))}
              <SliderRow
                label="Розстройка (Detune)"
                value={inst.params.detune}
                min={0}
                max={35}
                step={1}
                unit=" ct"
                onChange={(v) =>
                  update({ type: 'organic', params: { ...inst.params, detune: v } })
                }
              />
              <SliderRow
                label="Фільтр Cutoff"
                value={inst.params.filterCutoff}
                min={300}
                max={14000}
                step={50}
                unit=" Hz"
                onChange={(v) =>
                  update({ type: 'organic', params: { ...inst.params, filterCutoff: v } })
                }
              />
              <SliderRow
                label="Attack"
                value={inst.params.attack}
                min={0.005}
                max={1.2}
                step={0.01}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'organic', params: { ...inst.params, attack: v } })
                }
              />
              <SliderRow
                label="Release"
                value={inst.params.release}
                min={0.05}
                max={2.0}
                step={0.01}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'organic', params: { ...inst.params, release: v } })
                }
              />
            </div>
          )}

          {/* FM Synth */}
          {inst.type === 'fmsynth' && (
            <div className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2.5">
              <div className="text-xs font-semibold text-emerald-400">FM Синтез (Carrier + Modulator)</div>
              <SliderRow
                label="Mod Ratio"
                value={inst.params.modRatio}
                min={0.5}
                max={8}
                step={0.5}
                onChange={(v) =>
                  update({ type: 'fmsynth', params: { ...inst.params, modRatio: v } })
                }
              />
              <SliderRow
                label="FM Глибина (Index)"
                value={inst.params.modIndex}
                min={0}
                max={600}
                step={5}
                onChange={(v) =>
                  update({ type: 'fmsynth', params: { ...inst.params, modIndex: v } })
                }
              />
              <SliderRow
                label="Mod Decay"
                value={inst.params.modDecay}
                min={0.03}
                max={1.5}
                step={0.02}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'fmsynth', params: { ...inst.params, modDecay: v } })
                }
              />
              <SliderRow
                label="Attack"
                value={inst.params.attack}
                min={0.002}
                max={0.8}
                step={0.005}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'fmsynth', params: { ...inst.params, attack: v } })
                }
              />
              <SliderRow
                label="Decay"
                value={inst.params.decay}
                min={0.04}
                max={1.5}
                step={0.02}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'fmsynth', params: { ...inst.params, decay: v } })
                }
              />
              <SliderRow
                label="Sustain"
                value={inst.params.sustain}
                min={0}
                max={1}
                step={0.02}
                onChange={(v) =>
                  update({ type: 'fmsynth', params: { ...inst.params, sustain: v } })
                }
              />
              <SliderRow
                label="Release"
                value={inst.params.release}
                min={0.04}
                max={1.8}
                step={0.02}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'fmsynth', params: { ...inst.params, release: v } })
                }
              />
            </div>
          )}

          {/* Kicker / 808 */}
          {inst.type === 'kicker' && (
            <div className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2.5">
              <div className="text-xs font-semibold text-amber-400">Kicker / 808 Sub Bass</div>
              <SliderRow
                label="Початкова частота"
                value={inst.params.startFreq}
                min={60}
                max={420}
                step={5}
                unit=" Hz"
                onChange={(v) =>
                  update({ type: 'kicker', params: { ...inst.params, startFreq: v } })
                }
              />
              <SliderRow
                label="Кінцева частота"
                value={inst.params.endFreq}
                min={25}
                max={95}
                step={1}
                unit=" Hz"
                onChange={(v) =>
                  update({ type: 'kicker', params: { ...inst.params, endFreq: v } })
                }
              />
              <SliderRow
                label="Швидкість спаду"
                value={inst.params.sweepDecay}
                min={0.02}
                max={0.4}
                step={0.01}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'kicker', params: { ...inst.params, sweepDecay: v } })
                }
              />
              <SliderRow
                label="Довжина хвоста"
                value={inst.params.length}
                min={0.1}
                max={1.4}
                step={0.02}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'kicker', params: { ...inst.params, length: v } })
                }
              />
              <SliderRow
                label="Насичення (Drive)"
                value={inst.params.drive}
                min={0}
                max={1}
                step={0.02}
                onChange={(v) =>
                  update({ type: 'kicker', params: { ...inst.params, drive: v } })
                }
              />
              <SliderRow
                label="Клік атаки"
                value={inst.params.click}
                min={0}
                max={1}
                step={0.02}
                onChange={(v) =>
                  update({ type: 'kicker', params: { ...inst.params, click: v } })
                }
              />
            </div>
          )}

          {/* BitInvader */}
          {inst.type === 'bitinvader' && (
            <div className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2.5">
              <div className="text-xs font-semibold text-emerald-400">BitInvader 8-Bit</div>
              <div className="flex items-center gap-2">
                {(['square', 'sawtooth', 'triangle'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => update({ type: 'bitinvader', params: { ...inst.params, wave: w } })}
                    className={`px-3 py-1 text-xs rounded border ${
                      inst.params.wave === w
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-[#191D25] text-[#8F98AA] border-[#262C37]'
                    }`}
                  >
                    {w}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    update({
                      type: 'bitinvader',
                      params: { ...inst.params, arpEnabled: !inst.params.arpEnabled },
                    })
                  }
                  className={`ml-auto px-3 py-1 text-xs rounded border ${
                    inst.params.arpEnabled
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-[#191D25] text-[#8F98AA] border-[#262C37]'
                  }`}
                >
                  Арпеджіо: {inst.params.arpEnabled ? 'Увімк' : 'Вимк'}
                </button>
              </div>
              <SliderRow
                label="Бітність (Bits)"
                value={inst.params.crushBits}
                min={3}
                max={16}
                step={1}
                unit=" bit"
                onChange={(v) =>
                  update({ type: 'bitinvader', params: { ...inst.params, crushBits: v } })
                }
              />
              <SliderRow
                label="Арп. інтервал"
                value={inst.params.arpSemitones}
                min={0}
                max={12}
                step={1}
                unit=" st"
                onChange={(v) =>
                  update({ type: 'bitinvader', params: { ...inst.params, arpSemitones: v } })
                }
              />
              <SliderRow
                label="Арп. швидкість"
                value={inst.params.arpRateHz}
                min={6}
                max={24}
                step={1}
                unit=" Hz"
                onChange={(v) =>
                  update({ type: 'bitinvader', params: { ...inst.params, arpRateHz: v } })
                }
              />
              <SliderRow
                label="Release"
                value={inst.params.release}
                min={0.02}
                max={1.0}
                step={0.02}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'bitinvader', params: { ...inst.params, release: v } })
                }
              />
            </div>
          )}

          {/* AudioFileProcessor (Single Sampler) */}
          {inst.type === 'sampler' && (
            <div className="p-3 bg-[#101318] border border-[#242934] rounded space-y-2.5">
              <div className="text-xs font-semibold text-emerald-400">
                Семпл: {inst.params.sampleName}
              </div>
              <div>
                <label className="block text-[11px] text-[#8F98AA] mb-1">
                  Обрати інший звук з інтернету:
                </label>
                <select
                  value={inst.params.sampleUrl}
                  onChange={(e) => {
                    const found = ONLINE_SOUNDS.find((s) => s.url === e.target.value);
                    if (found) {
                      update({
                        type: 'sampler',
                        params: {
                          ...inst.params,
                          sampleId: found.id,
                          sampleName: found.name,
                          sampleUrl: found.url,
                        },
                      });
                    }
                  }}
                  className="w-full bg-[#191D25] border border-[#2B313D] rounded px-2.5 py-1.5 text-xs text-white focus:outline-none"
                >
                  {ONLINE_SOUNDS.filter((s) => s.category !== 'ir').map((s) => (
                    <option key={s.id} value={s.url}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    update({
                      type: 'sampler',
                      params: { ...inst.params, reverse: !inst.params.reverse },
                    })
                  }
                  className={`px-3 py-1 text-xs rounded border ${
                    inst.params.reverse
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-[#191D25] text-[#8F98AA] border-[#262C37]'
                  }`}
                >
                  Реверс: {inst.params.reverse ? 'Так' : 'Ні'}
                </button>
              </div>
              <SliderRow
                label="Тон (Півтони)"
                value={inst.params.tuneSemitones}
                min={-24}
                max={24}
                step={1}
                onChange={(v) =>
                  update({ type: 'sampler', params: { ...inst.params, tuneSemitones: v } })
                }
              />
              <SliderRow
                label="Початок (Trim)"
                value={inst.params.trimStart}
                min={0}
                max={0.85}
                step={0.01}
                onChange={(v) =>
                  update({ type: 'sampler', params: { ...inst.params, trimStart: v } })
                }
              />
              <SliderRow
                label="Кінець (Trim)"
                value={inst.params.trimEnd}
                min={0.1}
                max={1}
                step={0.01}
                onChange={(v) =>
                  update({ type: 'sampler', params: { ...inst.params, trimEnd: v } })
                }
              />
              <SliderRow
                label="Фільтр Cutoff"
                value={inst.params.filterCutoff}
                min={300}
                max={18000}
                step={100}
                unit=" Hz"
                onChange={(v) =>
                  update({ type: 'sampler', params: { ...inst.params, filterCutoff: v } })
                }
              />
            </div>
          )}

          {/* MultiSampler */}
          {inst.type === 'multisampler' && (
            <div className="p-3.5 bg-[#0D1017] border border-[#252E3E] rounded-lg space-y-3">
              <div className="text-xs font-semibold text-emerald-400">
                Хроматичний онлайн-інструмент
              </div>
              <select
                value={inst.params.instrumentId}
                onChange={(e) => {
                  const found = ONLINE_MULTI_INSTRUMENTS.find((x) => x.id === e.target.value);
                  if (found) {
                    audioEngine.preloadMultiInstrument(found.id);
                    update(
                      {
                        type: 'multisampler',
                        params: {
                          ...inst.params,
                          instrumentId: found.id,
                          instrumentName: found.name,
                        },
                      },
                      found.name
                    );
                  }
                }}
                className="w-full bg-[#181E2B] border border-[#2E384A] rounded-md px-3 py-2 text-xs text-white focus:outline-none"
              >
                {ONLINE_MULTI_INSTRUMENTS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.category})
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-[#8F98AA]">Довжина нот:</span>
                {[
                  { label: 'Коротка (0.08с)', val: 0.08 },
                  { label: 'Звичайна (0.16с)', val: 0.16 },
                  { label: 'Довга (0.50с)', val: 0.5 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      update({
                        type: 'multisampler',
                        params: { ...inst.params, release: preset.val },
                      })
                    }
                    className={`px-2.5 py-1 text-xs rounded border ${
                      Math.abs(inst.params.release - preset.val) < 0.03
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45'
                        : 'bg-[#19202D] text-[#A9B4C9] border-[#2C3546]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <SliderRow
                label="Фільтр Cutoff"
                value={inst.params.filterCutoff}
                min={300}
                max={16000}
                step={100}
                unit=" Hz"
                onChange={(v) =>
                  update({ type: 'multisampler', params: { ...inst.params, filterCutoff: v } })
                }
              />
              <SliderRow
                label="Attack"
                value={inst.params.attack}
                min={0.002}
                max={0.6}
                step={0.005}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'multisampler', params: { ...inst.params, attack: v } })
                }
              />
              <SliderRow
                label="Хвіст (Release)"
                value={inst.params.release}
                min={0.04}
                max={1.2}
                step={0.02}
                unit=" s"
                onChange={(v) =>
                  update({ type: 'multisampler', params: { ...inst.params, release: v } })
                }
              />
            </div>
          )}

          {/* Test Mini Keyboard */}
          <div className="pt-2 border-t border-[#242934] flex items-center justify-between gap-2">
            <span className="text-xs text-[#8F98AA] flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5" />
              Перевірити звук:
            </span>
            <div className="flex items-center gap-1.5">
              {TEST_KEYS.map((k) => (
                <button
                  key={k.midi}
                  type="button"
                  onClick={() =>
                    audioEngine.auditionInstrumentNote(inst, k.midi, track.mixerChannelId, 0.45)
                  }
                  className="px-3 py-1.5 text-xs font-mono-tabular bg-[#1F242E] hover:bg-emerald-500 hover:text-black text-[#E6E9EF] border border-[#2F3644] rounded transition-colors"
                >
                  {k.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
