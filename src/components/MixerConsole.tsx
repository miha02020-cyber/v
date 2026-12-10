import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Power, Sliders, Trash2, Volume2, VolumeX } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { ONLINE_SOUNDS } from '../data/onlineSounds';
import { FX_PLUGIN_META } from '../data/pluginPresets';
import { useIsPlaying } from '../hooks/usePlaybackStep';
import type { DawProject, FxInstance, FxPluginType, MixerChannel } from '../types/daw';

interface MixerConsoleProps {
  project: DawProject;
  selectedChannelId: string;
  onSelectChannel: (id: string) => void;
  onAddFxToChannel: (channelId: string, fxType: FxPluginType) => void;
  onUpdateProject: (updater: (p: DawProject) => DawProject) => void;
}

interface VerticalFaderProps {
  value: number;
  max?: number;
  isMaster?: boolean;
  meterRef?: (el: HTMLDivElement | null) => void;
  onChange: (val: number) => void;
}

const VerticalFader: React.FC<VerticalFaderProps> = ({
  value,
  max = 1.4,
  isMaster = false,
  meterRef,
  onChange,
}) => {
  const handlePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const updateFromClientY = (clientY: number) => {
      const rect = target.getBoundingClientRect();
      const ratio = 1 - (clientY - rect.top) / Math.max(1, rect.height);
      const clamped = Math.max(0, Math.min(1, ratio));
      onChange(Math.round(clamped * max * 100) / 100);
    };

    updateFromClientY(e.clientY);

    const onMove = (ev: PointerEvent) => {
      updateFromClientY(ev.clientY);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const unityPct = Math.round((1 / max) * 100);

  return (
    <div className="flex items-center justify-center gap-2 h-32 select-none">
      {/* Vertical fader track (custom pointer slider so nothing rotates/overlaps) */}
      <div
        onPointerDown={handlePointer}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onChange(1);
        }}
        title="Потягніть для зміни гучності (подвійний клік = 100%)"
        className="relative w-7 h-full bg-[#0C0F14] border border-[#272D39] rounded cursor-ns-resize touch-none flex items-center justify-center"
      >
        {/* 0dB / 100% unity mark */}
        <div
          className="absolute left-0.5 right-0.5 border-t border-dashed border-[#465066] pointer-events-none"
          style={{ bottom: `${unityPct}%` }}
        />
        {/* Active fill */}
        <div
          className={`absolute bottom-0 left-1 right-1 rounded-b pointer-events-none ${
            isMaster ? 'bg-amber-500/35' : 'bg-emerald-500/35'
          }`}
          style={{ height: `${pct}%` }}
        />
        {/* Fader cap */}
        <div
          className={`absolute left-0.5 right-0.5 h-3 rounded-sm border pointer-events-none ${
            isMaster
              ? 'bg-amber-400 border-amber-200'
              : 'bg-[#DCE3EF] border-white'
          }`}
          style={{ bottom: `calc(${pct}% - 6px)` }}
        />
      </div>

      {/* Peak meter bar driven directly on GPU scaleY without React re-renders */}
      <div className="w-2 h-full bg-[#0B0D11] border border-[#232833] rounded-sm overflow-hidden flex flex-col justify-end">
        <div
          ref={meterRef}
          className="w-full h-full origin-bottom bg-emerald-500 will-change-transform"
          style={{ transform: 'scaleY(0)' }}
        />
      </div>
    </div>
  );
};

export const MixerConsole: React.FC<MixerConsoleProps> = ({
  project,
  selectedChannelId,
  onSelectChannel,
  onAddFxToChannel,
  onUpdateProject,
}) => {
  const isPlaying = useIsPlaying();
  const [selectedFxId, setSelectedFxId] = useState<string | null>(null);
  const [newFxByChannel, setNewFxByChannel] = useState<Record<string, FxPluginType>>({});
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const meterElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const channelsRef = useRef(project.mixerChannels);
  channelsRef.current = project.mixerChannels;

  useEffect(() => {
    const resetAll = () => {
      meterElsRef.current.forEach((el) => {
        el.style.transform = 'scaleY(0)';
      });
    };
    if (!isPlaying) {
      resetAll();
      return;
    }
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const peak = audioEngine.getPeakLevel();
      const list = channelsRef.current;
      const anySoloNow = list.some((c) => c.id !== 'master' && c.solo);
      for (const ch of list) {
        const el = meterElsRef.current.get(ch.id);
        if (!el) continue;
        const isM = ch.id === 'master';
        const muted = !isM && (ch.mute || (anySoloNow && !ch.solo));
        const val = isM ? peak : muted ? 0 : Math.min(1, peak * ch.volume * 0.85);
        const ratio = Math.min(1, val * 1.15);
        el.style.transform = `scaleY(${ratio.toFixed(3)})`;
        el.style.backgroundColor =
          ratio > 0.88 ? '#EF4444' : ratio > 0.65 ? '#F59E0B' : '#10B981';
      }
    }, 66);
    return () => {
      window.clearInterval(id);
      resetAll();
    };
  }, [isPlaying]);

  const masterChannel =
    project.mixerChannels.find((c) => c.id === 'master') ?? project.mixerChannels[0];
  const insertChannels = project.mixerChannels.filter((c) => c.id !== 'master');

  const selectedChannel =
    project.mixerChannels.find((c) => c.id === selectedChannelId) ??
    masterChannel;

  const activeFx: FxInstance | null =
    selectedChannel?.fxChain.find((f) => f.id === selectedFxId) ??
    selectedChannel?.fxChain[0] ??
    null;

  const updateFxParam = (
    channelId: string,
    fxId: string,
    key: string,
    val: number | string
  ) => {
    onUpdateProject((p) => ({
      ...p,
      mixerChannels: p.mixerChannels.map((ch) =>
        ch.id === channelId
          ? {
              ...ch,
              fxChain: ch.fxChain.map((fx) =>
                fx.id === fxId ? { ...fx, params: { ...fx.params, [key]: val } } : fx
              ),
            }
          : ch
      ),
    }));
  };

  const addMixerChannel = () => {
    const id = `fx-${Date.now()}`;
    onUpdateProject((p) => ({
      ...p,
      mixerChannels: [
        ...p.mixerChannels,
        {
          id,
          name: `Канал ${p.mixerChannels.length}`,
          volume: 0.95,
          pan: 0,
          mute: false,
          solo: false,
          fxChain: [],
        },
      ],
    }));
    onSelectChannel(id);
  };

  const deleteMixerChannel = (channelId: string) => {
    if (channelId === 'master') return;
    onUpdateProject((p) => ({
      ...p,
      mixerChannels: p.mixerChannels.filter((c) => c.id !== channelId),
      tracks: p.tracks.map((t) =>
        t.mixerChannelId === channelId ? { ...t, mixerChannelId: 'master' } : t
      ),
      beatPatterns: p.beatPatterns.map((pat) => ({
        ...pat,
        rows: pat.rows.map((r) =>
          r.mixerChannelId === channelId ? { ...r, mixerChannelId: 'master' } : r
        ),
      })),
    }));
    if (selectedChannelId === channelId) {
      onSelectChannel('master');
    }
  };

  const renderStrip = (ch: MixerChannel, isMaster: boolean) => {
    const isSelected = ch.id === selectedChannel?.id;
    const assignedTracks = isMaster
      ? project.tracks.filter((t) => t.mixerChannelId === 'master').length
      : project.tracks.filter((t) => t.mixerChannelId === ch.id).length;
    const selectedNewFx = newFxByChannel[ch.id] ?? 'eq3';

    return (
      <div
        key={ch.id}
        onClick={() => onSelectChannel(ch.id)}
        className={`w-34 sm:w-40 shrink-0 flex flex-col bg-[#14171D] border rounded-md p-2 sm:p-2.5 cursor-pointer overflow-hidden ${
          isSelected
            ? isMaster
              ? 'border-amber-400/70'
              : 'border-emerald-500/70'
            : 'border-[#252A34]'
        }`}
      >
        {/* Channel Header */}
        <div className="flex items-center justify-between gap-1 pb-2 border-b border-[#222731] min-w-0">
          {isMaster ? (
            <span className="text-xs font-bold text-amber-300 truncate">{ch.name}</span>
          ) : (
            <input
              type="text"
              value={ch.name}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const name = e.target.value;
                onUpdateProject((p) => ({
                  ...p,
                  mixerChannels: p.mixerChannels.map((c) =>
                    c.id === ch.id ? { ...c, name } : c
                  ),
                }));
              }}
              aria-label={`Назва каналу ${ch.name}`}
              className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-white focus:outline-none border border-transparent focus:border-[#343B49] rounded px-1 py-0.5 truncate"
            />
          )}

          {!isMaster && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                deleteMixerChannel(ch.id);
              }}
              title="Видалити канал (доріжки перейдуть на Master)"
              className="p-1 text-[#6B7487] hover:text-red-400 shrink-0"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Assigned tracks counter + Mute/Solo */}
        <div className="flex items-center justify-between py-1.5 border-b border-[#222731]">
          <span className="text-[10px] text-[#7E8799] font-mono-tabular">
            Доріжок: {assignedTracks}
          </span>
          {!isMaster ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateProject((p) => ({
                    ...p,
                    mixerChannels: p.mixerChannels.map((c) =>
                      c.id === ch.id ? { ...c, mute: !c.mute } : c
                    ),
                  }));
                }}
                title="Вимкнути звук каналу (Mute)"
                className={`p-1 rounded border ${
                  ch.mute
                    ? 'bg-red-500/20 text-red-300 border-red-500/40'
                    : 'bg-[#1D222B] text-[#8F98AA] border-[#29303D]'
                }`}
              >
                {ch.mute ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateProject((p) => ({
                    ...p,
                    mixerChannels: p.mixerChannels.map((c) =>
                      c.id === ch.id ? { ...c, solo: !c.solo } : c
                    ),
                  }));
                }}
                title="Соло каналу"
                className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                  ch.solo
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-[#1D222B] text-[#8F98AA] border-[#29303D]'
                }`}
              >
                S
              </button>
            </div>
          ) : (
            <span className="text-[10px] font-semibold text-amber-300/80">OUT</span>
          )}
        </div>

        {/* Vertical Fader + Peak + Pan */}
        <div className="py-2.5 space-y-2 border-b border-[#222731]">
          <VerticalFader
            value={ch.volume}
            isMaster={isMaster}
            meterRef={(el) => {
              if (el) meterElsRef.current.set(ch.id, el);
              else meterElsRef.current.delete(ch.id);
            }}
            onChange={(val) => {
              onUpdateProject((p) => ({
                ...p,
                masterVolume: isMaster ? val : p.masterVolume,
                mixerChannels: p.mixerChannels.map((c) =>
                  c.id === ch.id ? { ...c, volume: val } : c
                ),
              }));
            }}
          />

          <div className="text-center text-[11px] font-mono-tabular text-white">
            {Math.round(ch.volume * 100)}%
          </div>

          {!isMaster && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-[#8F98AA]">Панорама</span>
                <span className="font-mono-tabular text-[#D5DCE8]">
                  {ch.pan === 0
                    ? 'C'
                    : ch.pan < 0
                    ? `L${Math.round(Math.abs(ch.pan) * 100)}`
                    : `R${Math.round(ch.pan * 100)}`}
                </span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={ch.pan}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateProject((p) => ({
                    ...p,
                    mixerChannels: p.mixerChannels.map((c) =>
                      c.id === ch.id ? { ...c, pan: val } : c
                    ),
                  }));
                }}
                className="studio-slider w-full"
              />
            </div>
          )}
        </div>

        {/* FX Chain Slots */}
        <div className="flex-1 min-h-[72px] pt-2 space-y-1 overflow-y-auto">
          <div className="text-[10px] font-semibold text-[#8F98AA]">
            Ефекти ({ch.fxChain.length})
          </div>
          {ch.fxChain.length === 0 && (
            <div className="text-[10px] text-[#5B6476]">Немає ефектів</div>
          )}
          {ch.fxChain.map((fx) => {
            const isFxActive = activeFx?.id === fx.id && isSelected;
            return (
              <div
                key={fx.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectChannel(ch.id);
                  setSelectedFxId(fx.id);
                  setInspectorOpen(true);
                }}
                className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded text-[11px] border ${
                  isFxActive
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-white'
                    : 'bg-[#191D25] border-[#262C37] text-[#CBD2DF] hover:border-[#343C4B]'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateProject((p) => ({
                      ...p,
                      mixerChannels: p.mixerChannels.map((c) =>
                        c.id === ch.id
                          ? {
                              ...c,
                              fxChain: c.fxChain.map((f) =>
                                f.id === fx.id ? { ...f, enabled: !f.enabled } : f
                              ),
                            }
                          : c
                      ),
                    }));
                  }}
                  title={fx.enabled ? 'Вимкнути ефект' : 'Увімкнути ефект'}
                  className={fx.enabled ? 'text-emerald-400 shrink-0' : 'text-[#5A6275] shrink-0'}
                >
                  <Power className="w-3 h-3" />
                </button>
                <span className="truncate flex-1">{fx.name}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateProject((p) => ({
                      ...p,
                      mixerChannels: p.mixerChannels.map((c) =>
                        c.id === ch.id
                          ? { ...c, fxChain: c.fxChain.filter((f) => f.id !== fx.id) }
                          : c
                      ),
                    }));
                  }}
                  title="Видалити ефект"
                  className="text-[#6B7487] hover:text-red-400 shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Add FX */}
        <div className="pt-2 mt-1 border-t border-[#222731] flex items-center gap-1 min-w-0">
          <select
            value={selectedNewFx}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) =>
              setNewFxByChannel((prev) => ({
                ...prev,
                [ch.id]: e.target.value as FxPluginType,
              }))
            }
            aria-label="Обрати FX плагін"
            className="flex-1 min-w-0 bg-[#0F1115] border border-[#282E3A] rounded px-1.5 py-1 text-[10px] text-[#D5DCE8]"
          >
            {FX_PLUGIN_META.map((m) => (
              <option key={m.type} value={m.type}>
                {m.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAddFxToChannel(ch.id, selectedNewFx);
              setInspectorOpen(true);
            }}
            title="Додати FX на цей канал"
            className="px-2 py-1 bg-emerald-500 hover:bg-emerald-400 text-black font-semibold rounded text-[10px] shrink-0"
          >
            +
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-[#101318]">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-[#161A22] border-b border-[#252A34] shrink-0">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold text-white">Мікшер каналів</span>
          <span className="text-[11px] text-[#7E8799] font-mono-tabular">
            ({project.mixerChannels.length} кан.)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1C212A] hover:bg-[#232935] border border-[#2B3240] text-[#D5DCE8] rounded"
          >
            {inspectorOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
            Налаштування FX
          </button>

          <button
            type="button"
            onClick={addMixerChannel}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-black rounded transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Новий канал
          </button>
        </div>
      </div>

      {/* Non-overlapping Channel Strips Bay: Pinned Master on sm+, inline scrollable on phones */}
      <div className="flex-1 min-h-0 min-w-0 flex overflow-hidden">
        {masterChannel && (
          <div className="hidden sm:flex shrink-0 p-3 border-r border-[#252A34] bg-[#12151C] overflow-y-auto">
            {renderStrip(masterChannel, true)}
          </div>
        )}

        <div className="flex-1 min-w-0 overflow-x-auto overflow-y-auto p-3 flex items-stretch gap-2.5 sm:gap-3">
          {masterChannel && (
            <div className="flex sm:hidden shrink-0">
              {renderStrip(masterChannel, true)}
            </div>
          )}
          {insertChannels.map((ch) => renderStrip(ch, false))}
        </div>
      </div>

      {/* Bottom FX Parameter Rack (no sidebar overlap on any screen size) */}
      {inspectorOpen && (
        <div className="shrink-0 bg-[#14171D] border-t border-[#252A34] px-4 py-3 max-h-56 overflow-y-auto">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#222731]">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-white">
                Параметри ефекту · {selectedChannel?.name}
              </span>
              {activeFx && (
                <>
                  <span className="text-[#4B5366]">/</span>
                  <span className="font-semibold text-emerald-400">{activeFx.name}</span>
                  <span className="text-[11px] text-[#8F98AA]">
                    ({activeFx.enabled ? 'Увімкнено' : 'Вимкнено'})
                  </span>
                </>
              )}
            </div>
          </div>

          {!activeFx ? (
            <p className="text-xs text-[#7E8799] py-2">
              Оберіть або додайте FX-плагін на будь-якому каналі вище, щоб налаштувати еквалайзер,
              реверберацію, компресію чи затримку.
            </p>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {Object.entries(activeFx.params).map(([key, val]) => {
                if (key === 'irUrl') {
                  return (
                    <div key={key} className="space-y-1">
                      <label className="block text-[11px] text-[#9AA3B5]">
                        Імпульс (IR з мережі)
                      </label>
                      <select
                        value={String(val)}
                        onChange={(e) =>
                          updateFxParam(selectedChannel.id, activeFx.id, key, e.target.value)
                        }
                        className="w-full bg-[#0F1115] border border-[#282E3A] rounded px-2 py-1 text-xs text-white"
                      >
                        {ONLINE_SOUNDS.filter((s) => s.category === 'ir').map((ir) => (
                          <option key={ir.id} value={ir.url}>
                            {ir.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }

                if (key === 'filterType') {
                  return (
                    <div key={key} className="space-y-1">
                      <label className="block text-[11px] text-[#9AA3B5]">Тип фільтра</label>
                      <select
                        value={String(val)}
                        onChange={(e) =>
                          updateFxParam(selectedChannel.id, activeFx.id, key, e.target.value)
                        }
                        className="w-full bg-[#0F1115] border border-[#282E3A] rounded px-2 py-1 text-xs text-white"
                      >
                        <option value="lowpass">Lowpass</option>
                        <option value="bandpass">Bandpass</option>
                        <option value="highpass">Highpass</option>
                      </select>
                    </div>
                  );
                }

                const numVal = Number(val);
                const bounds = getFxParamBounds(activeFx.type, key);
                return (
                  <div
                    key={key}
                    className="space-y-1 bg-[#181C24] border border-[#252A34] rounded px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9AA3B5] truncate">{bounds.label}</span>
                      <span className="font-mono-tabular text-white ml-2">
                        {Number(numVal.toFixed(bounds.step < 0.1 ? 2 : 1))}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={bounds.min}
                      max={bounds.max}
                      step={bounds.step}
                      value={numVal}
                      onChange={(e) =>
                        updateFxParam(
                          selectedChannel.id,
                          activeFx.id,
                          key,
                          Number(e.target.value)
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

function getFxParamBounds(
  _type: FxPluginType,
  key: string
): { label: string; min: number; max: number; step: number } {
  const map: Record<string, { label: string; min: number; max: number; step: number }> = {
    lowGain: { label: 'Низькі (Low dB)', min: -12, max: 12, step: 0.5 },
    midGain: { label: 'Середні (Mid dB)', min: -12, max: 12, step: 0.5 },
    midFreq: { label: 'Частота Mid (Hz)', min: 250, max: 4000, step: 25 },
    highGain: { label: 'Високі (High dB)', min: -12, max: 12, step: 0.5 },
    threshold: { label: 'Поріг (dB)', min: -48, max: -2, step: 1 },
    ratio: { label: 'Співвідношення', min: 1.5, max: 16, step: 0.5 },
    attack: { label: 'Атака (s)', min: 0.002, max: 0.1, step: 0.002 },
    release: { label: 'Спад (s)', min: 0.03, max: 0.6, step: 0.01 },
    makeup: { label: 'Посилення', min: 0.5, max: 2.5, step: 0.05 },
    timeMs: { label: 'Затримка (ms)', min: 40, max: 1200, step: 10 },
    feedback: { label: 'Відгук (Feedback)', min: 0, max: 0.82, step: 0.02 },
    mix: { label: 'Баланс (Wet/Dry)', min: 0, max: 1, step: 0.02 },
    tone: { label: 'Тон фільтра (Hz)', min: 600, max: 12000, step: 100 },
    decay: { label: 'Хвіст (s)', min: 0.4, max: 3.8, step: 0.1 },
    rate: { label: 'Швидкість LFO', min: 0.2, max: 6, step: 0.1 },
    depthMs: { label: 'Глибина (ms)', min: 1, max: 14, step: 0.5 },
    drive: { label: 'Перегруз (Drive)', min: 2, max: 60, step: 1 },
    cutoff: { label: 'Зріз (Hz)', min: 150, max: 12000, step: 50 },
    resonance: { label: 'Резонанс (Q)', min: 0.5, max: 14, step: 0.2 },
    lfoRate: { label: 'LFO швидкість', min: 0.2, max: 8, step: 0.1 },
    lfoDepth: { label: 'LFO глибина', min: 0, max: 3000, step: 50 },
    bits: { label: 'Бітність', min: 3, max: 16, step: 1 },
    warmth: { label: 'Теплота (Hz)', min: 800, max: 12000, step: 100 },
  };
  return map[key] ?? { label: key, min: 0, max: 1, step: 0.05 };
}
