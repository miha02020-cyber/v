import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BoxSelect, CheckSquare, Eraser, Keyboard, Pencil, Sliders, Trash2 } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { ONLINE_MULTI_INSTRUMENTS } from '../data/onlineSounds';
import { createDefaultInstrument } from '../data/pluginPresets';
import { useSmoothPlayhead } from '../hooks/usePlaybackStep';
import type { DawProject, InstrumentConfig, InstrumentPluginType, MidiNote } from '../types/daw';

interface PianoRollProps {
  project: DawProject;
  selectedTrackId: string | null;
  selectedClipId: string | null;
  onSelectTrackAndClip: (trackId: string, clipId: string) => void;
  onOpenInstrumentEditor: (trackId: string) => void;
  onUpdateProject: (updater: (p: DawProject) => DawProject) => void;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MIN_MIDI = 36;
const MAX_MIDI = 84;

const SCALES: Record<string, number[] | null> = {
  all: null,
  cmaj: [0, 2, 4, 5, 7, 9, 11],
  amin: [0, 2, 3, 5, 7, 8, 10],
  pent: [0, 2, 4, 7, 9],
};

const KEY_MAP: Record<string, number> = {
  z: 48, s: 49, x: 50, d: 51, c: 52, v: 53, g: 54, b: 55, h: 56, n: 57, j: 58, m: 59,
  q: 60, '2': 61, w: 62, '3': 63, e: 64, r: 65, '5': 66, t: 67, '6': 68, y: 69, '7': 70, u: 71, i: 72,
};

function midiLabel(midi: number): string {
  const name = NOTE_NAMES[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
}

interface NoteDragState {
  noteId: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  origStartStep: number;
  origPitch: number;
  origDuration: number;
}

export const PianoRoll: React.FC<PianoRollProps> = ({
  project,
  selectedTrackId,
  selectedClipId,
  onSelectTrackAndClip,
  onOpenInstrumentEditor,
  onUpdateProject,
}) => {
  const [tool, setTool] = useState<'draw' | 'select' | 'erase'>('draw');
  const [snapSteps, setSnapSteps] = useState<number>(1);
  const [noteDuration, setNoteDuration] = useState<number>(2);
  const [scaleId, setScaleId] = useState<string>('all');
  const [qwertyEnabled, setQwertyEnabled] = useState<boolean>(true);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [noteDrag, setNoteDrag] = useState<NoteDragState | null>(null);
  const lastNoteDeltaRef = useRef<{ dSteps: number; dPitch: number } | null>(null);
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const stepWidthPx = 34;
  const rowHeightPx = 26;

  const instrumentTracks = project.tracks.filter((t) => t.kind === 'instrument');
  const activeTrack =
    instrumentTracks.find((t) => t.id === selectedTrackId) ?? instrumentTracks[0] ?? null;

  const activeClip =
    activeTrack?.clips.find((c) => c.id === selectedClipId) ?? activeTrack?.clips[0] ?? null;

  const stepsPerBar = project.beatsPerBar === 3 ? 12 : project.beatsPerBar === 6 ? 12 : 16;
  const totalClipSteps = activeClip ? Math.round(activeClip.lengthBars * stepsPerBar) : 32;

  const updateClipNotes = (updater: (notes: MidiNote[]) => MidiNote[]) => {
    if (!activeTrack || !activeClip) return;
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) =>
        t.id === activeTrack.id
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === activeClip.id ? { ...c, notes: updater(c.notes) } : c
              ),
            }
          : t
      ),
    }));
  };

  // Drag-to-move and drag-to-resize notes (deduplicated to avoid redundant React re-renders)
  useEffect(() => {
    if (!noteDrag) {
      lastNoteDeltaRef.current = null;
      return;
    }
    const onPointerMove = (e: PointerEvent) => {
      const dx = e.clientX - noteDrag.startX;
      const dy = e.clientY - noteDrag.startY;
      const dSteps = Math.round((dx / stepWidthPx) / snapSteps) * snapSteps;
      const dPitch = -Math.round(dy / rowHeightPx);

      const prev = lastNoteDeltaRef.current;
      if (prev && prev.dSteps === dSteps && prev.dPitch === dPitch) return;
      lastNoteDeltaRef.current = { dSteps, dPitch };

      updateClipNotes((notes) =>
        notes.map((n) => {
          if (n.id !== noteDrag.noteId) return n;
          if (noteDrag.mode === 'move') {
            return {
              ...n,
              startStep: Math.max(0, Math.min(totalClipSteps - 0.5, noteDrag.origStartStep + dSteps)),
              pitch: Math.max(MIN_MIDI, Math.min(MAX_MIDI, noteDrag.origPitch + dPitch)),
            };
          }
          return {
            ...n,
            durationSteps: Math.max(0.5, noteDrag.origDuration + dSteps),
          };
        })
      );
    };
    const onPointerUp = () => setNoteDrag(null);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [noteDrag, snapSteps, totalClipSteps]);

  const deleteSelectedNotes = () => {
    if (!activeClip || selectedNoteIds.size === 0) return;
    updateClipNotes((notes) => notes.filter((n) => !selectedNoteIds.has(n.id)));
    setSelectedNoteIds(new Set());
  };

  const selectAllNotes = () => {
    if (!activeClip) return;
    setSelectedNoteIds(new Set(activeClip.notes.map((n) => n.id)));
  };

  useEffect(() => {
    const pressed = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAllNotes();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedNoteIds.size > 0) {
          e.preventDefault();
          deleteSelectedNotes();
          return;
        }
      }

      if (e.key === 'Escape') {
        setSelectedNoteIds(new Set());
        return;
      }

      if (!qwertyEnabled || !activeTrack) return;
      const key = e.key.toLowerCase();
      if (pressed.has(key)) return;
      const midi = KEY_MAP[key];
      if (midi !== undefined) {
        pressed.add(key);
        audioEngine.auditionInstrumentNote(
          activeTrack.instrument,
          midi,
          activeTrack.mixerChannelId,
          0.45
        );
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      pressed.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [qwertyEnabled, activeTrack, selectedNoteIds, activeClip]);

  const pitches = useMemo(() => {
    const arr: number[] = [];
    for (let m = MAX_MIDI; m >= MIN_MIDI; m--) arr.push(m);
    return arr;
  }, []);

  if (!activeTrack) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#101318] text-sm text-[#8F98AA]">
        Додайте інструментальну доріжку з лівої панелі, щоб редагувати ноти у Піано-ролл.
      </div>
    );
  }

  const handleCellClick = (pitch: number, stepIdx: number) => {
    if (!activeClip || tool === 'select') return;
    const snapped = Math.floor(stepIdx / snapSteps) * snapSteps;

    if (tool === 'erase') {
      updateClipNotes((notes) =>
        notes.filter(
          (n) =>
            !(
              n.pitch === pitch &&
              snapped >= n.startStep &&
              snapped < n.startStep + n.durationSteps
            )
        )
      );
      return;
    }

    const hit = activeClip.notes.find(
      (n) =>
        n.pitch === pitch &&
        snapped >= n.startStep &&
        snapped < n.startStep + n.durationSteps
    );
    if (hit) {
      updateClipNotes((notes) => notes.filter((n) => n.id !== hit.id));
      return;
    }

    const newNote: MidiNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pitch,
      startStep: snapped,
      durationSteps: noteDuration,
      velocity: 0.85,
    };
    updateClipNotes((notes) => [...notes, newNote]);
    audioEngine.auditionInstrumentNote(
      activeTrack.instrument,
      pitch,
      activeTrack.mixerChannelId,
      0.28
    );
  };

  const handleMarqueeStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'select' || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setMarquee({ x1: x, y1: y, x2: x, y2: y });
  };

  const handleMarqueeMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!marquee || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setMarquee((prev) => (prev ? { ...prev, x2: x, y2: y } : null));
  };

  const handleMarqueeEnd = () => {
    if (!marquee || !activeClip) {
      setMarquee(null);
      return;
    }
    const minX = Math.min(marquee.x1, marquee.x2);
    const maxX = Math.max(marquee.x1, marquee.x2);
    const minY = Math.min(marquee.y1, marquee.y2);
    const maxY = Math.max(marquee.y1, marquee.y2);

    const nextSelected = new Set<string>();
    for (const note of activeClip.notes) {
      const rowIdx = MAX_MIDI - note.pitch;
      const nx1 = note.startStep * stepWidthPx;
      const nx2 = (note.startStep + note.durationSteps) * stepWidthPx;
      const ny1 = 28 + rowIdx * rowHeightPx;
      const ny2 = ny1 + rowHeightPx;
      if (nx2 >= minX && nx1 <= maxX && ny2 >= minY && ny1 <= maxY) {
        nextSelected.add(note.id);
      }
    }
    setSelectedNoteIds(nextSelected);
    setMarquee(null);
  };

  const createClipForTrack = () => {
    const newClip = {
      id: `clip-${Date.now()}`,
      name: `Патерн ${activeTrack.clips.length + 1}`,
      startBar: 0,
      lengthBars: 2,
      notes: [],
    };
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) =>
        t.id === activeTrack.id ? { ...t, clips: [...t.clips, newClip] } : t
      ),
    }));
    onSelectTrackAndClip(activeTrack.id, newClip.id);
  };

  const scaleNotes = SCALES[scaleId];
  const clipStartStep = activeClip ? Math.round(activeClip.startBar * stepsPerBar) : 0;

  useSmoothPlayhead(
    playheadRef,
    (continuousStep, playing) => {
      if (!activeClip || !playing) return { x: 0, visible: false };
      const rel = continuousStep - clipStartStep;
      if (rel < 0 || rel > totalClipSteps) return { x: 0, visible: false };
      return { x: rel * stepWidthPx, visible: true };
    },
    `${activeClip?.id ?? 'none'}-${clipStartStep}-${totalClipSteps}`
  );

  const currentSoundKey =
    activeTrack.instrument.type === 'multisampler'
      ? `multi:${activeTrack.instrument.params.instrumentId}`
      : `plugin:${activeTrack.instrument.type}`;

  const handleQuickInstrumentSwitch = (value: string) => {
    let nextInstrument: InstrumentConfig;
    let nextName = activeTrack.name;

    if (value.startsWith('multi:')) {
      const instId = value.slice(6);
      const found =
        ONLINE_MULTI_INSTRUMENTS.find((x) => x.id === instId) ??
        ONLINE_MULTI_INSTRUMENTS[0];
      nextInstrument = {
        type: 'multisampler',
        params: {
          instrumentId: found.id,
          instrumentName: found.name,
          filterCutoff: 14000,
          attack: 0.004,
          release: 0.14,
          gain: 1,
        },
      };
      nextName = found.name;
      audioEngine.preloadMultiInstrument(found.id);
    } else {
      const pType = value.slice(7) as InstrumentPluginType;
      nextInstrument = createDefaultInstrument(pType);
      const labels: Record<string, string> = {
        kicker: '808 Саб-Бас',
        tripleosc: 'TripleOsc Синт',
        fmsynth: 'FM Синт',
        organic: 'Organic Орган',
        bitinvader: '8-Bit Арп',
      };
      nextName = labels[pType] || activeTrack.name;
    }

    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) =>
        t.id === activeTrack.id ? { ...t, name: nextName, instrument: nextInstrument } : t
      ),
    }));
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0D1017]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 bg-[#141923] border-b border-[#252E3E]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-[#8F98AA]">Доріжка:</span>
            <select
              value={activeTrack.id}
              onChange={(e) => {
                const t = instrumentTracks.find((x) => x.id === e.target.value);
                if (t) onSelectTrackAndClip(t.id, t.clips[0]?.id ?? '');
              }}
              className="bg-[#0B0E14] border border-[#2E384A] rounded-md px-2.5 py-1.5 text-xs sm:text-[13px] font-medium text-white"
            >
              {instrumentTracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-[#8F98AA]">Звук:</span>
            <select
              value={currentSoundKey}
              onChange={(e) => handleQuickInstrumentSwitch(e.target.value)}
              className="bg-[#0B0E14] border border-emerald-500/40 rounded-md px-2.5 py-1.5 text-xs sm:text-[13px] font-medium text-emerald-300"
            >
              <optgroup label="Живі інтернет-інструменти">
                {ONLINE_MULTI_INSTRUMENTS.map((m) => (
                  <option key={m.id} value={`multi:${m.id}`}>
                    {m.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Синтезатори та Бас">
                <option value="plugin:kicker">808 Саб-Бас (Kicker)</option>
                <option value="plugin:tripleosc">TripleOsc Синт</option>
                <option value="plugin:fmsynth">FM Синтезатор</option>
                <option value="plugin:organic">Organic Орган</option>
                <option value="plugin:bitinvader">BitInvader 8-Bit</option>
              </optgroup>
            </select>
          </div>

          <button
            type="button"
            onClick={() => onOpenInstrumentEditor(activeTrack.id)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-[#1D2432] hover:bg-[#273042] border border-[#323D52] text-white rounded-md"
          >
            <Sliders className="w-3.5 h-3.5 text-emerald-400" />
            Налаштувати звук
          </button>

          {activeTrack.clips.length > 0 ? (
            <select
              value={activeClip?.id ?? ''}
              onChange={(e) => onSelectTrackAndClip(activeTrack.id, e.target.value)}
              className="bg-[#0B0E14] border border-[#2E384A] rounded-md px-2.5 py-1.5 text-xs text-amber-300"
            >
              {activeTrack.clips.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Такт {c.startBar + 1})
                </option>
              ))}
            </select>
          ) : (
            <button
              type="button"
              onClick={createClipForTrack}
              className="px-3 py-1.5 text-xs bg-emerald-500 text-black font-semibold rounded-md"
            >
              + Створити кліп
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#0F1115] p-0.5 rounded border border-[#262C37]">
            <button
              type="button"
              onClick={() => setTool('draw')}
              className={`flex items-center gap-1 px-2 py-1 text-xs rounded ${
                tool === 'draw' ? 'bg-emerald-500 text-black font-semibold' : 'text-[#8F98AA]'
              }`}
            >
              <Pencil className="w-3 h-3" />
              Олівець
            </button>
            <button
              type="button"
              onClick={() => setTool('select')}
              className={`flex items-center gap-1 px-2 py-1 text-xs rounded ${
                tool === 'select' ? 'bg-sky-500 text-black font-semibold' : 'text-[#8F98AA]'
              }`}
            >
              <BoxSelect className="w-3 h-3" />
              Виділення
            </button>
            <button
              type="button"
              onClick={() => setTool('erase')}
              className={`flex items-center gap-1 px-2 py-1 text-xs rounded ${
                tool === 'erase' ? 'bg-red-500 text-white font-semibold' : 'text-[#8F98AA]'
              }`}
            >
              <Eraser className="w-3 h-3" />
              Гумка
            </button>
          </div>

          {activeClip && (
            <button
              type="button"
              onClick={selectAllNotes}
              className="flex items-center gap-1 px-2 py-1 text-xs bg-[#1D222B] hover:bg-[#262C38] text-[#D5DCE8] rounded"
            >
              <CheckSquare className="w-3 h-3" />
              Усе
            </button>
          )}

          {selectedNoteIds.size > 0 && (
            <button
              type="button"
              onClick={deleteSelectedNotes}
              className="flex items-center gap-1 px-2 py-1 text-xs bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/40 rounded"
            >
              <Trash2 className="w-3 h-3" />
              Видалити ({selectedNoteIds.size})
            </button>
          )}

          <select
            value={snapSteps}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSnapSteps(v);
              setNoteDuration(Math.max(1, v));
            }}
            className="bg-[#0F1115] border border-[#2B3240] rounded px-2 py-1 text-xs text-[#D5DCE8]"
          >
            <option value={4}>Сітка 1/4</option>
            <option value={2}>Сітка 1/8</option>
            <option value={1}>Сітка 1/16</option>
            <option value={0.5}>Сітка 1/32</option>
          </select>

          <select
            value={scaleId}
            onChange={(e) => setScaleId(e.target.value)}
            className="bg-[#0F1115] border border-[#2B3240] rounded px-2 py-1 text-xs text-[#D5DCE8]"
          >
            <option value="all">Усі ноти</option>
            <option value="cmaj">Лад: До мажор</option>
            <option value="amin">Лад: Ля мінор</option>
            <option value="pent">Пентатоніка</option>
          </select>

          <button
            type="button"
            onClick={() => setQwertyEnabled((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 text-xs rounded border ${
              qwertyEnabled
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-[#191D25] text-[#8F98AA] border-[#282E3A]'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            QWERTY
          </button>

          {activeClip && (
            <button
              type="button"
              onClick={() => {
                updateClipNotes(() => []);
                setSelectedNoteIds(new Set());
              }}
              title="Очистити всі ноти кліпу"
              className="p-1.5 text-[#8F98AA] hover:text-red-400 bg-[#1D222B] rounded"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {activeClip ? (
        <div className="flex-1 overflow-auto relative">
          <div className="inline-flex">
            <div className="w-16 sm:w-20 shrink-0 sticky left-0 z-20 bg-[#12161F] border-r border-[#262E3D]">
              <div className="h-7 bg-[#12161F] border-b border-[#252E3E]" />
              {pitches.map((midi) => {
                const isBlack = [1, 3, 6, 8, 10].includes(midi % 12);
                const isC = midi % 12 === 0;
                return (
                  <button
                    key={midi}
                    type="button"
                    onClick={() =>
                      audioEngine.auditionInstrumentNote(
                        activeTrack.instrument,
                        midi,
                        activeTrack.mixerChannelId,
                        0.28
                      )
                    }
                    style={{ height: rowHeightPx }}
                    className={`w-full flex items-center justify-between px-2 text-xs font-mono-tabular border-b border-[#1D2432] ${
                      isBlack
                        ? 'bg-[#0D1017] text-[#8F98AA] hover:bg-[#1E2636]'
                        : 'bg-[#1B212E] text-[#EFF3FA] hover:bg-[#2A3346]'
                    } ${isC ? 'font-bold text-emerald-300' : ''}`}
                  >
                    <span>{midiLabel(midi)}</span>
                  </button>
                );
              })}
            </div>

            <div
              ref={gridRef}
              onMouseDown={handleMarqueeStart}
              onMouseMove={handleMarqueeMove}
              onMouseUp={handleMarqueeEnd}
              className="relative select-none"
              style={{ width: totalClipSteps * stepWidthPx }}
            >
              <div className="flex h-7 sticky top-0 z-10 bg-[#12161F] border-b border-[#252E3E]">
                {Array.from({ length: totalClipSteps }, (_, s) => (
                  <div
                    key={s}
                    style={{ width: stepWidthPx }}
                    className={`shrink-0 text-[11px] font-mono-tabular pl-1.5 leading-7 border-r ${
                      s % stepsPerBar === 0
                        ? 'border-[#3B4457] text-white font-semibold'
                        : s % 4 === 0
                        ? 'border-[#272D39] text-[#8F98AA]'
                        : 'border-[#1B1F28] text-[#5B6375]'
                    }`}
                  >
                    {s % 4 === 0 ? `${Math.floor(s / stepsPerBar) + 1}.${(s % stepsPerBar) / 4 + 1}` : ''}
                  </div>
                ))}
              </div>

              {/* Pitch rows (49 stripes) + single CSS repeating grid overlay (0 extra step DOM cells) */}
              <div
                onClick={(e) => {
                  if (tool === 'select') return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  const stepIdx = Math.max(0, Math.min(totalClipSteps - 1, Math.floor(x / stepWidthPx)));
                  const rowIdx = Math.max(0, Math.min(pitches.length - 1, Math.floor(y / rowHeightPx)));
                  const pitch = pitches[rowIdx];
                  if (pitch !== undefined) {
                    handleCellClick(pitch, stepIdx);
                  }
                }}
                className="relative cursor-pointer"
                style={{
                  width: totalClipSteps * stepWidthPx,
                  height: pitches.length * rowHeightPx,
                }}
              >
                {pitches.map((midi) => {
                  const isBlack = [1, 3, 6, 8, 10].includes(midi % 12);
                  const inScale = !scaleNotes || scaleNotes.includes(midi % 12);
                  return (
                    <div
                      key={midi}
                      style={{ height: rowHeightPx }}
                      className={`border-b border-[#1A1E26] pointer-events-none ${
                        !inScale
                          ? 'bg-[#0B0D11]'
                          : isBlack
                          ? 'bg-[#101319]'
                          : 'bg-[#141820]'
                      }`}
                    />
                  );
                })}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    backgroundImage: [
                      `repeating-linear-gradient(to right, transparent 0, transparent ${
                        stepsPerBar * stepWidthPx - 1
                      }px, #2E3545 ${stepsPerBar * stepWidthPx - 1}px, #2E3545 ${
                        stepsPerBar * stepWidthPx
                      }px)`,
                      `repeating-linear-gradient(to right, transparent 0, transparent ${
                        4 * stepWidthPx - 1
                      }px, #202633 ${4 * stepWidthPx - 1}px, #202633 ${4 * stepWidthPx}px)`,
                      `repeating-linear-gradient(to right, transparent 0, transparent ${
                        stepWidthPx - 1
                      }px, #171B23 ${stepWidthPx - 1}px, #171B23 ${stepWidthPx}px)`,
                    ].join(', '),
                  }}
                />
              </div>

              {activeClip.notes.map((note) => {
                const rowIdx = MAX_MIDI - note.pitch;
                if (rowIdx < 0 || rowIdx >= pitches.length) return null;
                const isSelected = selectedNoteIds.has(note.id);
                return (
                  <div
                    key={note.id}
                    onPointerDown={(e) => {
                      if (tool === 'erase' || tool === 'select') return;
                      e.stopPropagation();
                      setNoteDrag({
                        noteId: note.id,
                        mode: 'move',
                        startX: e.clientX,
                        startY: e.clientY,
                        origStartStep: note.startStep,
                        origPitch: note.pitch,
                        origDuration: note.durationSteps,
                      });
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (tool === 'erase') {
                        updateClipNotes((notes) => notes.filter((n) => n.id !== note.id));
                      } else if (e.ctrlKey || e.metaKey || e.shiftKey || tool === 'select') {
                        setSelectedNoteIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(note.id)) next.delete(note.id);
                          else next.add(note.id);
                          return next;
                        });
                      } else {
                        setSelectedNoteIds(new Set([note.id]));
                        audioEngine.auditionInstrumentNote(
                          activeTrack.instrument,
                          note.pitch,
                          activeTrack.mixerChannelId,
                          0.3
                        );
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      updateClipNotes((notes) => notes.filter((n) => n.id !== note.id));
                    }}
                    title="Тягніть мишкою щоб рухати ноту · Правий край — довжина · Правий клік — видалити"
                    style={{
                      top: 28 + rowIdx * rowHeightPx + 1,
                      left: note.startStep * stepWidthPx + 1,
                      width: Math.max(16, note.durationSteps * stepWidthPx - 2),
                      height: rowHeightPx - 2,
                      backgroundColor: activeTrack.color,
                    }}
                    className={`touch-none absolute rounded-sm border flex items-center justify-between pl-1.5 pr-2.5 text-[11px] font-mono-tabular font-bold text-black cursor-grab active:cursor-grabbing select-none ${
                      isSelected ? 'border-white ring-2 ring-white' : 'border-black/40'
                    }`}
                  >
                    <span className="truncate">{midiLabel(note.pitch)}</span>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setNoteDrag({
                          noteId: note.id,
                          mode: 'resize',
                          startX: e.clientX,
                          startY: e.clientY,
                          origStartStep: note.startStep,
                          origPitch: note.pitch,
                          origDuration: note.durationSteps,
                        });
                      }}
                      className="touch-none absolute right-0 top-0 bottom-0 w-3 sm:w-2 cursor-ew-resize bg-black/20 hover:bg-black/45"
                    />
                  </div>
                );
              })}

              {marquee && (
                <div
                  className="pointer-events-none absolute border border-sky-400 bg-sky-400/15 z-30"
                  style={{
                    left: Math.min(marquee.x1, marquee.x2),
                    top: Math.min(marquee.y1, marquee.y2),
                    width: Math.abs(marquee.x2 - marquee.x1),
                    height: Math.abs(marquee.y2 - marquee.y1),
                  }}
                />
              )}

              <div
                ref={playheadRef}
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-emerald-400 z-20 will-change-transform"
                style={{ opacity: 0 }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-[#8F98AA]">
          <p>На цій доріжці ще немає кліпів.</p>
          <button
            type="button"
            onClick={createClipForTrack}
            className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-semibold rounded text-xs"
          >
            Створити перший MIDI-кліп
          </button>
        </div>
      )}
    </div>
  );
};
