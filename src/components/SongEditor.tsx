import React, { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  Copy,
  Edit3,
  FileAudio,
  Plus,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { INSTRUMENT_PLUGIN_META } from '../data/pluginPresets';
import { useSmoothPlayhead } from '../hooks/usePlaybackStep';
import type {
  AudioClip,
  DawProject,
  InstrumentPluginType,
  PatternClip,
  Track,
} from '../types/daw';

interface SongEditorProps {
  project: DawProject;
  selectedTrackId: string | null;
  onSelectTrack: (trackId: string) => void;
  onOpenInstrumentEditor: (trackId: string) => void;
  onOpenClipInPianoRoll: (trackId: string, clipId: string) => void;
  onOpenBeatEditor: (patternId: string) => void;
  onAddInstrumentTrack: (type: InstrumentPluginType, label?: string) => void;
  onImportAudioFileTrack: (file: File) => void;
  onUpdateProject: (updater: (p: DawProject) => DawProject) => void;
}

interface ClipDragState {
  kind: 'midi' | 'audio';
  mode: 'move' | 'resize';
  trackId: string;
  clipId: string;
  startX: number;
  origStartBar: number;
  origLengthBars: number;
  moved: boolean;
}

export const SongEditor: React.FC<SongEditorProps> = ({
  project,
  selectedTrackId,
  onSelectTrack,
  onOpenInstrumentEditor,
  onOpenClipInPianoRoll,
  onOpenBeatEditor,
  onAddInstrumentTrack,
  onImportAudioFileTrack,
  onUpdateProject,
}) => {
  const [barWidthPx, setBarWidthPx] = useState(76);
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(new Set());
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [dragState, setDragState] = useState<ClipDragState | null>(null);
  const lastSnappedDeltaRef = useRef<number | null>(null);
  const mp3InputRef = useRef<HTMLInputElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);

  const stepsPerBar = project.beatsPerBar === 3 ? 12 : project.beatsPerBar === 6 ? 12 : 16;

  useSmoothPlayhead(
    playheadRef,
    (continuousStep, playing) => ({
      x: (continuousStep / stepsPerBar) * barWidthPx,
      visible: playing || continuousStep > 0,
    }),
    `${stepsPerBar}-${barWidthPx}`
  );

  const deleteSelectedClips = () => {
    if (selectedClipIds.size === 0) return;
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) => ({
        ...t,
        clips: t.clips.filter((c) => !selectedClipIds.has(c.id)),
        audioClips: t.audioClips.filter((c) => !selectedClipIds.has(c.id)),
      })),
    }));
    setSelectedClipIds(new Set());
  };

  const selectAllClips = () => {
    const all = new Set<string>();
    project.tracks.forEach((t) => {
      t.clips.forEach((c) => all.add(c.id));
      t.audioClips.forEach((c) => all.add(c.id));
    });
    setSelectedClipIds(all);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAllClips();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipIds.size > 0) {
          e.preventDefault();
          deleteSelectedClips();
        }
      } else if (e.key === 'Escape') {
        setSelectedClipIds(new Set());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedClipIds, project.tracks]);

  // Smooth clip drag-to-move and drag-to-resize on timeline (only updates state when snapped bar changes)
  useEffect(() => {
    if (!dragState) {
      lastSnappedDeltaRef.current = null;
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      const dx = e.clientX - dragState.startX;
      const deltaBars = Math.round((dx / barWidthPx) * 2) / 2; // 0.5-bar snap
      if (Math.abs(dx) > 3 && !dragState.moved) {
        dragState.moved = true;
      }
      if (lastSnappedDeltaRef.current === deltaBars) return;
      lastSnappedDeltaRef.current = deltaBars;

      onUpdateProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => {
          if (t.id !== dragState.trackId) return t;
          if (dragState.kind === 'midi') {
            return {
              ...t,
              clips: t.clips.map((c) => {
                if (c.id !== dragState.clipId) return c;
                if (dragState.mode === 'move') {
                  return {
                    ...c,
                    startBar: Math.max(
                      0,
                      Math.min(p.totalBars - c.lengthBars, dragState.origStartBar + deltaBars)
                    ),
                  };
                }
                return {
                  ...c,
                  lengthBars: Math.max(0.5, dragState.origLengthBars + deltaBars),
                };
              }),
            };
          } else {
            return {
              ...t,
              audioClips: t.audioClips.map((c) => {
                if (c.id !== dragState.clipId) return c;
                if (dragState.mode === 'move') {
                  return {
                    ...c,
                    startBar: Math.max(
                      0,
                      Math.min(p.totalBars - c.lengthBars, dragState.origStartBar + deltaBars)
                    ),
                  };
                }
                return {
                  ...c,
                  lengthBars: Math.max(0.5, dragState.origLengthBars + deltaBars),
                };
              }),
            };
          }
        }),
      }));
    };

    const onPointerUp = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [dragState, barWidthPx, onUpdateProject]);

  const toggleBeatBar = (patternId: string, barIdx: number) => {
    onUpdateProject((p) => ({
      ...p,
      beatPatterns: p.beatPatterns.map((pat) => {
        if (pat.id !== patternId) return pat;
        const exists = pat.activeBars.includes(barIdx);
        return {
          ...pat,
          activeBars: exists
            ? pat.activeBars.filter((b) => b !== barIdx)
            : [...pat.activeBars, barIdx].sort((a, b) => a - b),
        };
      }),
    }));
  };

  const deleteBeatPattern = (patternId: string) => {
    onUpdateProject((p) => {
      const remaining = p.beatPatterns.filter((b) => b.id !== patternId);
      return {
        ...p,
        beatPatterns: remaining,
        activeBeatPatternId:
          p.activeBeatPatternId === patternId ? remaining[0]?.id ?? '' : p.activeBeatPatternId,
      };
    });
  };

  const addClipAtBar = (track: Track, barIdx: number) => {
    if (track.kind === 'audio') {
      const template = track.audioClips[0];
      if (!template) return;
      const newAudio: AudioClip = {
        ...template,
        id: `ac-${Date.now()}`,
        startBar: barIdx,
      };
      onUpdateProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) =>
          t.id === track.id ? { ...t, audioClips: [...t.audioClips, newAudio] } : t
        ),
      }));
      return;
    }

    const newClip: PatternClip = {
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Кліп ${track.clips.length + 1}`,
      startBar: barIdx,
      lengthBars: 2,
      notes: [],
    };
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) =>
        t.id === track.id ? { ...t, clips: [...t.clips, newClip] } : t
      ),
    }));
    onOpenClipInPianoRoll(track.id, newClip.id);
  };

  const deleteClip = (trackId: string, clipId: string) => {
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              clips: t.clips.filter((c) => c.id !== clipId),
              audioClips: t.audioClips.filter((c) => c.id !== clipId),
            }
          : t
      ),
    }));
    setSelectedClipIds((prev) => {
      const next = new Set(prev);
      next.delete(clipId);
      return next;
    });
  };

  const duplicateClip = (trackId: string, clip: PatternClip) => {
    const nextStart = Math.min(project.totalBars - clip.lengthBars, clip.startBar + clip.lengthBars);
    const copy: PatternClip = {
      ...clip,
      id: `clip-${Date.now()}`,
      startBar: nextStart,
      notes: clip.notes.map((n) => ({ ...n, id: `${n.id}-cp-${Date.now()}` })),
    };
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) =>
        t.id === trackId ? { ...t, clips: [...t.clips, copy] } : t
      ),
    }));
  };

  const bars = Array.from({ length: project.totalBars }, (_, i) => i);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#101318]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 bg-[#141923] border-b border-[#252E3E]">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-white">Редактор пісні</span>
          <button
            type="button"
            onClick={selectAllClips}
            title="Виділити всі кліпи (Ctrl+A)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#1E2534] hover:bg-[#293246] text-[#DCE3F0] rounded-md"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Виділити все
          </button>
          {selectedClipIds.size > 0 && (
            <button
              type="button"
              onClick={deleteSelectedClips}
              title="Видалити виділені кліпи (Delete)"
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/40 rounded-md"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Видалити ({selectedClipIds.size})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs text-[#9AA3B5]">
            <span>Тактів:</span>
            <button
              type="button"
              onClick={() =>
                onUpdateProject((p) => ({ ...p, totalBars: Math.max(8, p.totalBars - 4) }))
              }
              className="px-2 py-1 bg-[#1E2534] rounded hover:text-white"
            >
              -4
            </button>
            <span className="font-mono-tabular text-white w-6 text-center">{project.totalBars}</span>
            <button
              type="button"
              onClick={() =>
                onUpdateProject((p) => ({ ...p, totalBars: Math.min(64, p.totalBars + 4) }))
              }
              className="px-2 py-1 bg-[#1E2534] rounded hover:text-white"
            >
              +4
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#9AA3B5]">
            <span>Масштаб</span>
            <input
              type="range"
              min={48}
              max={120}
              value={barWidthPx}
              onChange={(e) => setBarWidthPx(Number(e.target.value))}
              className="studio-slider w-20"
            />
          </div>

          <button
            type="button"
            onClick={() => mp3InputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#1E2534] hover:bg-[#273044] border border-[#2F3A4E] text-[#E6E9EF] rounded-md"
          >
            <FileAudio className="w-4 h-4 text-amber-400" />
            + MP3 / Голос
          </button>
          <input
            ref={mp3InputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportAudioFileTrack(f);
              e.target.value = '';
            }}
          />

          <div className="relative">
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-[#09100C] rounded-md"
            >
              <Plus className="w-4 h-4" />
              Інструмент
            </button>
            {addMenuOpen && (
              <div
                className="absolute right-0 top-full mt-1 w-72 bg-[#161B26] border border-[#2D3648] rounded-lg shadow-2xl py-1.5 z-50"
                onMouseLeave={() => setAddMenuOpen(false)}
              >
                {INSTRUMENT_PLUGIN_META.map((m) => (
                  <button
                    key={m.type}
                    type="button"
                    onClick={() => {
                      onAddInstrumentTrack(m.type, m.name);
                      setAddMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#E2E6EE] hover:bg-[#232B3B]"
                  >
                    <div className="font-semibold text-white">{m.name}</div>
                    <div className="text-[11px] text-[#8F98AA] truncate">{m.shortDesc}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Timeline Scroll Area */}
      <div className="flex-1 overflow-auto relative bg-[#0D1017]">
        <div className="inline-flex flex-col min-w-full">
          {/* Ruler Header Row */}
          <div className="flex sticky top-0 z-20 bg-[#12161F] border-b border-[#252E3E]">
            <div className="w-48 sm:w-64 md:w-72 shrink-0 px-3 py-2 text-xs font-semibold text-[#8F98AA] border-r border-[#252E3E] bg-[#12161F] sticky left-0 z-30 truncate">
              Доріжки та інструменти
            </div>
            <div className="relative flex" style={{ width: project.totalBars * barWidthPx }}>
              {bars.map((b) => {
                const inLoop =
                  project.loopEnabled &&
                  b >= project.loopStartBar &&
                  b < project.loopEndBar;
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() =>
                      onUpdateProject((p) => ({
                        ...p,
                        loopEndBar: b >= p.loopStartBar ? b + 1 : p.loopEndBar,
                      }))
                    }
                    title="Клацніть, щоб змінити кінець петлі"
                    style={{ width: barWidthPx }}
                    className={`shrink-0 h-8 text-xs font-mono-tabular text-left pl-2 border-r border-[#222938] ${
                      inLoop ? 'bg-amber-500/10 text-amber-300' : 'text-[#8F98AA] hover:bg-[#1B212E]'
                    }`}
                  >
                    {b + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Beat + Bassline Pattern Rows (Deletable!) */}
          {project.beatPatterns.map((pat) => (
            <div key={pat.id} className="flex border-b border-[#1E2533] bg-[#121620]">
              <div className="w-48 sm:w-64 md:w-72 shrink-0 px-3 py-2.5 border-r border-[#252E3E] bg-[#141923] sticky left-0 z-10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-amber-300 truncate">{pat.name}</div>
                  <div className="text-[11px] text-[#8691A7]">Біт патерн · {pat.lengthSteps} кр.</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenBeatEditor(pat.id)}
                    className="px-2.5 py-1.5 text-xs font-medium bg-[#1E2534] hover:bg-amber-500 hover:text-black text-[#E2E7F0] rounded-md"
                  >
                    Редаг.
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteBeatPattern(pat.id)}
                    title="Видалити біт-патерн повністю"
                    className="p-1.5 text-[#8691A7] hover:text-red-400 bg-[#1E2534] rounded-md"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div
                className="relative flex items-center"
                style={{ width: project.totalBars * barWidthPx }}
              >
                {bars.map((b) => {
                  const active = pat.activeBars.includes(b);
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => toggleBeatBar(pat.id, b)}
                      style={{ width: barWidthPx }}
                      className={`h-14 shrink-0 border-r border-[#1E2533] p-1 ${
                        active ? 'bg-amber-500/10' : 'hover:bg-[#19202D]'
                      }`}
                    >
                      {active && (
                        <div className="w-full h-full rounded bg-amber-500/25 border border-amber-500/60 flex items-center justify-center text-xs font-mono-tabular font-semibold text-amber-200">
                          БІТ
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Instrument & Audio Tracks */}
          {project.tracks.map((track) => {
            const isSelected = track.id === selectedTrackId;
            return (
              <div
                key={track.id}
                onClick={() => onSelectTrack(track.id)}
                className={`flex border-b border-[#1D222B] ${
                  isSelected ? 'bg-[#151A22]' : 'bg-[#101318]'
                }`}
              >
                <div className="w-48 sm:w-64 md:w-72 shrink-0 px-3 py-2.5 border-r border-[#252E3E] bg-[#12161F] sticky left-0 z-10 space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: track.color }}
                      />
                      <span className="text-[13px] font-semibold text-white truncate">
                        {track.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {track.kind === 'instrument' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenInstrumentEditor(track.id);
                          }}
                          title="Змінити або налаштувати інструмент"
                          className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500 hover:text-black bg-[#1D2432] border border-[#2E384A] rounded transition-colors"
                        >
                          <Sliders className="w-3 h-3" />
                          Звук
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateProject((p) => ({
                            ...p,
                            tracks: p.tracks.filter((t) => t.id !== track.id),
                          }));
                        }}
                        title="Видалити доріжку"
                        className="p-1.5 text-[#7E8799] hover:text-red-400 bg-[#1D2432] rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateProject((p) => ({
                          ...p,
                          tracks: p.tracks.map((t) =>
                            t.id === track.id ? { ...t, mute: !t.mute } : t
                          ),
                        }));
                      }}
                      className={`px-2 py-1 text-xs font-semibold rounded border ${
                        track.mute
                          ? 'bg-red-500/20 text-red-300 border-red-500/40'
                          : 'bg-[#1D2432] text-[#A2AEC4] border-[#2E384A]'
                      }`}
                    >
                      {track.mute ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateProject((p) => ({
                          ...p,
                          tracks: p.tracks.map((t) =>
                            t.id === track.id ? { ...t, solo: !t.solo } : t
                          ),
                        }));
                      }}
                      className={`px-2 py-1 text-xs font-semibold rounded border ${
                        track.solo
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-[#1D2432] text-[#A2AEC4] border-[#2E384A]'
                      }`}
                    >
                      S
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1.3}
                      step={0.02}
                      value={track.volume}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateProject((p) => ({
                          ...p,
                          tracks: p.tracks.map((t) =>
                            t.id === track.id ? { ...t, volume: Number(e.target.value) } : t
                          ),
                        }))
                      }
                      className="studio-slider flex-1"
                    />
                    <select
                      value={track.mixerChannelId}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateProject((p) => ({
                          ...p,
                          tracks: p.tracks.map((t) =>
                            t.id === track.id ? { ...t, mixerChannelId: e.target.value } : t
                          ),
                        }))
                      }
                      className="bg-[#1B212E] border border-[#2E384A] rounded px-1.5 py-1 text-[11px] text-[#C5CEDE] max-w-[82px]"
                    >
                      {project.mixerChannels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Track Timeline Grid (CSS lines = 0 extra DOM nodes per bar) + Draggable Clips */}
                <div
                  onClick={(e) => {
                    if (e.target !== e.currentTarget) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const barIdx = Math.max(
                      0,
                      Math.min(project.totalBars - 1, Math.floor((e.clientX - rect.left) / barWidthPx))
                    );
                    addClipAtBar(track, barIdx);
                  }}
                  className="relative flex min-h-[76px] cursor-crosshair"
                  style={{
                    width: project.totalBars * barWidthPx,
                    backgroundImage: `repeating-linear-gradient(to right, transparent 0, transparent ${
                      barWidthPx - 1
                    }px, #1C212A ${barWidthPx - 1}px, #1C212A ${barWidthPx}px)`,
                  }}
                >

                  {/* MIDI Pattern Clips */}
                  {track.clips.map((clip) => {
                    const clipSelected = selectedClipIds.has(clip.id);
                    return (
                      <div
                        key={clip.id}
                        onPointerDown={(e) => {
                          if ((e.target as HTMLElement).closest('button')) return;
                          e.stopPropagation();
                          setDragState({
                            kind: 'midi',
                            mode: 'move',
                            trackId: track.id,
                            clipId: clip.id,
                            startX: e.clientX,
                            origStartBar: clip.startBar,
                            origLengthBars: clip.lengthBars,
                            moved: false,
                          });
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (e.ctrlKey || e.metaKey || e.shiftKey) {
                            setSelectedClipIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(clip.id)) next.delete(clip.id);
                              else next.add(clip.id);
                              return next;
                            });
                          } else {
                            setSelectedClipIds(new Set([clip.id]));
                          }
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onOpenClipInPianoRoll(track.id, clip.id);
                        }}
                        title="Тягніть щоб перемістити · Подвійний клік — ноти · Правий край — розтягнути"
                        style={{
                          left: clip.startBar * barWidthPx + 2,
                          width: Math.max(24, clip.lengthBars * barWidthPx - 4),
                          borderColor: clipSelected ? '#FFFFFF' : track.color,
                        }}
                        className={`touch-none group absolute top-1.5 bottom-1.5 rounded bg-[#1B222D] hover:bg-[#222B3A] border cursor-grab active:cursor-grabbing overflow-hidden flex flex-col justify-between p-1 select-none ${
                          clipSelected ? 'ring-1 ring-white' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-semibold text-white truncate">
                            {clip.name}
                          </span>
                          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenClipInPianoRoll(track.id, clip.id);
                              }}
                              title="Редагувати ноти"
                              className="p-0.5 text-emerald-300 hover:bg-black/40 rounded"
                            >
                              <Edit3 className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                duplicateClip(track.id, clip);
                              }}
                              title="Дублювати кліп"
                              className="p-0.5 text-[#CBD2DF] hover:bg-black/40 rounded"
                            >
                              <Copy className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteClip(track.id, clip.id);
                              }}
                              title="Видалити кліп"
                              className="p-0.5 text-red-400 hover:bg-black/40 rounded"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>

                        <div className="relative flex-1 w-full mt-0.5 opacity-80">
                          {clip.notes.slice(0, 32).map((n) => {
                            const totalClipSteps = clip.lengthBars * stepsPerBar;
                            const leftPct = (n.startStep / totalClipSteps) * 100;
                            const widthPct = Math.max(3, (n.durationSteps / totalClipSteps) * 100);
                            const topPct = Math.max(0, Math.min(85, ((92 - n.pitch) / 56) * 100));
                            return (
                              <div
                                key={n.id}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                  top: `${topPct}%`,
                                  backgroundColor: track.color,
                                }}
                                className="absolute h-1 rounded-xs"
                              />
                            );
                          })}
                        </div>

                        {/* Right edge resize handle */}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              kind: 'midi',
                              mode: 'resize',
                              trackId: track.id,
                              clipId: clip.id,
                              startX: e.clientX,
                              origStartBar: clip.startBar,
                              origLengthBars: clip.lengthBars,
                              moved: false,
                            });
                          }}
                          className="touch-none absolute right-0 top-0 bottom-0 w-3 sm:w-2 cursor-ew-resize hover:bg-white/25"
                        />
                      </div>
                    );
                  })}

                  {/* Audio / MP3 Voice Clips */}
                  {track.audioClips.map((ac) => {
                    const clipSelected = selectedClipIds.has(ac.id);
                    return (
                      <div
                        key={ac.id}
                        onPointerDown={(e) => {
                          if ((e.target as HTMLElement).closest('button')) return;
                          e.stopPropagation();
                          setDragState({
                            kind: 'audio',
                            mode: 'move',
                            trackId: track.id,
                            clipId: ac.id,
                            startX: e.clientX,
                            origStartBar: ac.startBar,
                            origLengthBars: ac.lengthBars,
                            moved: false,
                          });
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedClipIds(new Set([ac.id]));
                        }}
                        style={{
                          left: ac.startBar * barWidthPx + 2,
                          width: Math.max(24, ac.lengthBars * barWidthPx - 4),
                          borderColor: clipSelected ? '#FFFFFF' : '#F59E0B',
                        }}
                        className={`touch-none group absolute top-1.5 bottom-1.5 rounded bg-[#231D15] hover:bg-[#2C241A] border cursor-grab active:cursor-grabbing overflow-hidden flex flex-col justify-between p-1 select-none ${
                          clipSelected ? 'ring-1 ring-white' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-semibold text-amber-200 truncate">
                            {ac.name}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteClip(track.id, ac.id);
                            }}
                            className="hidden group-hover:block p-0.5 text-red-400 hover:bg-black/40 rounded"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        </div>
                        <div className="text-[9px] text-amber-400/80 font-mono-tabular">
                          Аудіо · {ac.lengthBars} т.
                        </div>
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              kind: 'audio',
                              mode: 'resize',
                              trackId: track.id,
                              clipId: ac.id,
                              startX: e.clientX,
                              origStartBar: ac.startBar,
                              origLengthBars: ac.lengthBars,
                              moved: false,
                            });
                          }}
                          className="touch-none absolute right-0 top-0 bottom-0 w-3 sm:w-2 cursor-ew-resize hover:bg-white/25"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div
            ref={playheadRef}
            className="pointer-events-none absolute top-0 bottom-0 left-48 sm:left-64 md:left-72 w-0.5 bg-emerald-400 z-30 will-change-transform"
            style={{ opacity: 0 }}
          />
        </div>
      </div>
    </div>
  );
};
