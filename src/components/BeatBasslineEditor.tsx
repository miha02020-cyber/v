import React, { useEffect, useRef, useState } from 'react';
import { Plus, RotateCcw, Shuffle, Trash2, Volume2, VolumeX } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { sampleCache } from '../audio/sampleCache';
import { ONLINE_SOUNDS } from '../data/onlineSounds';
import type { BeatStepRow, DawProject } from '../types/daw';

interface BeatBasslineEditorProps {
  project: DawProject;
  onUpdateProject: (updater: (p: DawProject) => DawProject) => void;
}

const QUICK_KITS = [
  { id: 'CR78', label: 'Roland CR-78 (Lo-Fi)' },
  { id: 'LINN', label: 'LinnDrum (80s Synth)' },
  { id: 'R8', label: 'Roland R-8 (Hip-Hop)' },
  { id: 'Techno', label: 'Techno 909' },
  { id: 'acoustic-kit', label: 'Acoustic Drum Kit' },
  { id: 'breakbeat8', label: 'Breakbeat 8' },
  { id: '4OP-FM', label: '4OP-FM Electronic' },
];

export const BeatBasslineEditor: React.FC<BeatBasslineEditorProps> = ({
  project,
  onUpdateProject,
}) => {
  const [selectedKit, setSelectedKit] = useState('CR78');
  const [drumToAdd, setDrumToAdd] = useState(ONLINE_SOUNDS[0]?.id ?? '');
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const lastHighlightedStepRef = useRef<number>(-1);

  const pattern =
    project.beatPatterns.find((b) => b.id === project.activeBeatPatternId) ??
    project.beatPatterns[0] ??
    null;

  const createDefaultPattern = () => {
    const id = `pat-${Date.now()}`;
    const empty16 = () => Array.from({ length: 16 }, () => false);
    const vel16 = () => Array.from({ length: 16 }, () => 0.85);
    const created = {
      id,
      name: `Біт патерн ${project.beatPatterns.length + 1}`,
      lengthSteps: 16 as const,
      swing: 0,
      activeBars: [0, 1, 2, 3],
      rows: [
        {
          id: `r-k-${Date.now()}`,
          name: 'CR-78 · Бочка (Kick)',
          sampleId: 'drum-CR78-kick',
          sampleUrl: 'https://tonejs.github.io/audio/drum-samples/CR78/kick.mp3',
          pitch: 60,
          volume: 1,
          pan: 0,
          mute: false,
          mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
          steps: empty16(),
          velocities: vel16(),
        },
        {
          id: `r-s-${Date.now()}`,
          name: 'CR-78 · Малий (Snare)',
          sampleId: 'drum-CR78-snare',
          sampleUrl: 'https://tonejs.github.io/audio/drum-samples/CR78/snare.mp3',
          pitch: 60,
          volume: 0.85,
          pan: 0,
          mute: false,
          mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
          steps: empty16(),
          velocities: vel16(),
        },
        {
          id: `r-h-${Date.now()}`,
          name: 'CR-78 · Хет (Hi-Hat)',
          sampleId: 'drum-CR78-hihat',
          sampleUrl: 'https://tonejs.github.io/audio/drum-samples/CR78/hihat.mp3',
          pitch: 60,
          volume: 0.7,
          pan: 0,
          mute: false,
          mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
          steps: empty16(),
          velocities: vel16(),
        },
      ],
    };
    onUpdateProject((p) => ({
      ...p,
      beatPatterns: [...p.beatPatterns, created],
      activeBeatPatternId: id,
    }));
  };

  const patternLength = pattern?.lengthSteps ?? 16;

  useEffect(() => {
    const updateHighlight = (step: number, playing: boolean) => {
      const container = gridContainerRef.current;
      const nextStep = playing ? step % patternLength : -1;
      const prevStep = lastHighlightedStepRef.current;
      if (prevStep === nextStep) return;
      if (container && prevStep >= 0) {
        container
          .querySelectorAll(`[data-beat-step="${prevStep}"]`)
          .forEach((el) => el.classList.remove('ring-2', 'ring-amber-400'));
      }
      if (container && nextStep >= 0) {
        container
          .querySelectorAll(`[data-beat-step="${nextStep}"]`)
          .forEach((el) => el.classList.add('ring-2', 'ring-amber-400'));
      }
      lastHighlightedStepRef.current = nextStep;
    };

    updateHighlight(audioEngine.getCurrentStep(), audioEngine.getIsPlaying());
    return audioEngine.subscribeStep(updateHighlight);
  }, [patternLength]);

  if (!pattern) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#101318] gap-3 text-sm text-[#8F98AA]">
        <p>Біт-патерни видалено. Пісня грає без ударного секвенсора.</p>
        <button
          type="button"
          onClick={createDefaultPattern}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#0A0E0C] rounded"
        >
          <Plus className="w-4 h-4" />
          Створити новий біт-патерн
        </button>
      </div>
    );
  }

  const updatePattern = (updater: (pat: typeof pattern) => typeof pattern) => {
    onUpdateProject((p) => ({
      ...p,
      beatPatterns: p.beatPatterns.map((b) => (b.id === pattern.id ? updater(b) : b)),
    }));
  };

  const deleteCurrentPattern = () => {
    onUpdateProject((p) => {
      const remaining = p.beatPatterns.filter((b) => b.id !== pattern.id);
      return {
        ...p,
        beatPatterns: remaining,
        activeBeatPatternId: remaining[0]?.id ?? '',
      };
    });
  };

  const toggleStep = (rowId: string, stepIdx: number) => {
    updatePattern((pat) => ({
      ...pat,
      rows: pat.rows.map((r) => {
        if (r.id !== rowId) return r;
        const nextSteps = [...r.steps];
        nextSteps[stepIdx] = !nextSteps[stepIdx];
        return { ...r, steps: nextSteps };
      }),
    }));
  };

  const togglePatternLength = (len: 16 | 32) => {
    updatePattern((pat) => ({
      ...pat,
      lengthSteps: len,
      rows: pat.rows.map((r) => {
        const nextSteps = Array.from({ length: len }, (_, i) =>
          i < r.steps.length ? r.steps[i] : r.steps[i % 16] ?? false
        );
        const nextVel = Array.from({ length: len }, (_, i) =>
          i < r.velocities.length ? r.velocities[i] : 0.85
        );
        return { ...r, steps: nextSteps, velocities: nextVel };
      }),
    }));
  };

  const applyKit = (kitId: string) => {
    setSelectedKit(kitId);
    const base = `https://tonejs.github.io/audio/drum-samples/${kitId}`;
    const ctx = audioEngine.ensureContext();
    ['kick', 'snare', 'hihat', 'tom1'].forEach((piece) => {
      void sampleCache.getOrLoad(`${base}/${piece}.mp3`, ctx);
    });
    updatePattern((pat) => {
      const pieces = ['kick', 'snare', 'hihat', 'tom1'];
      const labels = ['Бочка (Kick)', 'Малий (Snare)', 'Хет (Hi-Hat)', 'Том 1'];
      const nextRows = pat.rows.map((r, idx) => {
        if (idx < 4 && r.sampleUrl) {
          const piece = pieces[idx];
          return {
            ...r,
            name: `${kitId} · ${labels[idx]}`,
            sampleId: `drum-${kitId}-${piece}`,
            sampleUrl: `${base}/${piece}.mp3`,
          };
        }
        return r;
      });
      return { ...pat, rows: nextRows };
    });
  };

  const addDrumRow = () => {
    const sound = ONLINE_SOUNDS.find((s) => s.id === drumToAdd) ?? ONLINE_SOUNDS[0];
    if (!sound) return;
    void sampleCache.getOrLoad(sound.url, audioEngine.ensureContext());
    updatePattern((pat) => ({
      ...pat,
      rows: [
        ...pat.rows,
        {
          id: `row-${Date.now()}`,
          name: sound.name,
          sampleId: sound.id,
          sampleUrl: sound.url,
          pitch: 60,
          volume: 0.9,
          pan: 0,
          mute: false,
          mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
          steps: Array.from({ length: pat.lengthSteps }, () => false),
          velocities: Array.from({ length: pat.lengthSteps }, () => 0.85),
        },
      ],
    }));
  };

  const auditionRow = (row: BeatStepRow) => {
    if (row.sampleUrl) {
      void audioEngine.previewUrl(row.sampleUrl);
    } else if (row.instrument) {
      audioEngine.auditionInstrumentNote(row.instrument, row.pitch, row.mixerChannelId, 0.25);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0D1017]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#141923] border-b border-[#252E3E]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-white">Біт і Бас</span>
          <select
            value={pattern.id}
            onChange={(e) =>
              onUpdateProject((p) => ({ ...p, activeBeatPatternId: e.target.value }))
            }
            className="bg-[#0B0E14] border border-[#2E384A] rounded-md px-3 py-1.5 text-xs sm:text-[13px] font-medium text-white min-h-[36px]"
          >
            {project.beatPatterns.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={createDefaultPattern}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#212836] hover:bg-[#2B3446] text-[#E6E9EF] rounded-md min-h-[36px]"
          >
            <Plus className="w-4 h-4" />
            Патерн
          </button>
          <button
            type="button"
            onClick={deleteCurrentPattern}
            title="Видалити цей біт-патерн повністю"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 rounded-md min-h-[36px]"
          >
            <Trash2 className="w-4 h-4" />
            Видалити біт
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <select
              value={drumToAdd}
              onChange={(e) => setDrumToAdd(e.target.value)}
              className="bg-[#0B0E14] border border-[#2E384A] rounded-md px-2.5 py-1.5 text-xs text-[#D5DCE8] max-w-[190px] min-h-[36px]"
            >
              {ONLINE_SOUNDS.filter((s) => s.category === 'drums' || s.category === 'fx').map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addDrumRow}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-black rounded-md min-h-[36px]"
            >
              <Plus className="w-4 h-4" />
              Барабан
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-xs text-[#8F98AA]">Кіт:</span>
            <select
              value={selectedKit}
              onChange={(e) => applyKit(e.target.value)}
              className="bg-[#0B0E14] border border-[#2E384A] rounded-md px-2.5 py-1.5 text-xs font-medium text-emerald-300 min-h-[36px]"
            >
              {QUICK_KITS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 bg-[#0B0E14] p-1 rounded-md border border-[#262E3E]">
            {([16, 32] as const).map((len) => (
              <button
                key={len}
                type="button"
                onClick={() => togglePatternLength(len)}
                className={`px-2.5 py-1 text-xs font-mono-tabular rounded ${
                  pattern.lengthSteps === len
                    ? 'bg-emerald-500 text-black font-semibold'
                    : 'text-[#8F98AA] hover:text-white'
                }`}
              >
                {len}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#9AA3B5]">
            <span>Свінг</span>
            <input
              type="range"
              min={0}
              max={0.45}
              step={0.01}
              value={pattern.swing}
              onChange={(e) =>
                updatePattern((pat) => ({ ...pat, swing: Number(e.target.value) }))
              }
              className="studio-slider w-20"
            />
            <span className="font-mono-tabular w-9 text-right text-white">
              {Math.round(pattern.swing * 100)}%
            </span>
          </div>
        </div>
      </div>

      <div ref={gridContainerRef} className="flex-1 overflow-auto p-3.5 sm:p-5 space-y-3">
        {pattern.rows.map((row) => (
          <div
            key={row.id}
            className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4 p-3 bg-[#131822] border border-[#252E3E] rounded-lg"
          >
            <div className="w-full md:w-64 lg:w-72 shrink-0 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => auditionRow(row)}
                  className="text-[13px] font-semibold text-white hover:text-emerald-300 truncate text-left flex-1"
                  title="Прослухати канал"
                >
                  {row.name}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updatePattern((pat) => ({
                      ...pat,
                      rows: pat.rows.map((r) =>
                        r.id === row.id
                          ? { ...r, steps: r.steps.map(() => false) }
                          : r
                      ),
                    }))
                  }
                  title="Очистити рядок"
                  className="p-1.5 text-[#7E8799] hover:text-white rounded-md"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updatePattern((pat) => ({
                      ...pat,
                      rows: pat.rows.map((r) =>
                        r.id === row.id
                          ? { ...r, steps: r.steps.map(() => Math.random() > 0.72) }
                          : r
                      ),
                    }))
                  }
                  title="Випадковий ритм"
                  className="p-1.5 text-[#7E8799] hover:text-amber-300 rounded-md"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updatePattern((pat) => ({
                      ...pat,
                      rows: pat.rows.filter((r) => r.id !== row.id),
                    }))
                  }
                  title="Видалити канал"
                  className="p-1.5 text-[#7E8799] hover:text-red-400 rounded-md"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    updatePattern((pat) => ({
                      ...pat,
                      rows: pat.rows.map((r) =>
                        r.id === row.id ? { ...r, mute: !r.mute } : r
                      ),
                    }))
                  }
                  className={`p-1.5 rounded-md border ${
                    row.mute
                      ? 'bg-red-500/20 text-red-300 border-red-500/40'
                      : 'bg-[#1C222E] text-[#9AA3B5] border-[#2A3343]'
                  }`}
                >
                  {row.mute ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1.3}
                  step={0.02}
                  value={row.volume}
                  onChange={(e) =>
                    updatePattern((pat) => ({
                      ...pat,
                      rows: pat.rows.map((r) =>
                        r.id === row.id ? { ...r, volume: Number(e.target.value) } : r
                      ),
                    }))
                  }
                  className="studio-slider flex-1"
                />
                <span className="text-[11px] font-mono-tabular text-[#8F98AA] w-9 text-right">
                  {Math.round(row.volume * 100)}%
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-x-auto pb-1">
              <div
                className="grid gap-1.5 min-w-[560px]"
                style={{
                  gridTemplateColumns: `repeat(${pattern.lengthSteps}, minmax(34px, 1fr))`,
                }}
              >
                {row.steps.map((active, sIdx) => {
                  const isGroupAlt = Math.floor(sIdx / 4) % 2 === 1;
                  return (
                    <button
                      key={sIdx}
                      type="button"
                      data-beat-step={sIdx}
                      onClick={() => toggleStep(row.id, sIdx)}
                      className={`h-13 rounded-md border relative flex flex-col justify-end p-0.5 ${
                      active
                        ? 'bg-emerald-500/25 border-emerald-400'
                        : isGroupAlt
                        ? 'bg-[#1A202B] border-[#2B3343] hover:border-[#3E495F]'
                        : 'bg-[#11151E] border-[#252D3D] hover:border-[#3B455B]'
                    }`}
                  >
                    {active && (
                      <div
                        className="w-full bg-emerald-400 rounded-xs"
                        style={{
                          height: `${Math.round((row.velocities[sIdx] ?? 0.85) * 100)}%`,
                        }}
                      />
                    )}
                    <span className="absolute top-0.5 left-1 text-[10px] font-mono-tabular text-[#737E94]">
                      {sIdx + 1}
                    </span>
                  </button>
                );
              })}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
