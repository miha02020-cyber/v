import React, { useMemo, useState } from 'react';
import { Layers, Music2, Play, Plus, Sliders, Volume2 } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { ONLINE_MULTI_INSTRUMENTS, ONLINE_SOUNDS } from '../data/onlineSounds';
import { BASS_SYNTH_PRESETS } from '../data/pluginPresets';
import type {
  DawProject,
  InstrumentConfig,
  MidiNote,
  Track,
} from '../types/daw';

interface BassStudioProps {
  project: DawProject;
  onAddBassTrackToSong: (name: string, instrument: InstrumentConfig, notes: MidiNote[]) => void;
  onAddBassToBeat: (name: string, instrument: InstrumentConfig | null, sampleUrl: string | null, pitch: number) => void;
  onOpenInstrumentEditor: (trackId: string) => void;
}

const BASS_GROOVES: Array<{
  id: string;
  label: string;
  steps: Array<{ step: number; offset: number; dur: number }>;
}> = [
  {
    id: 'empty',
    label: 'Порожній (сам намалюю)',
    steps: [],
  },
  {
    id: 'trap808',
    label: '808 Trap Кач',
    steps: [
      { step: 0, offset: 0, dur: 4 },
      { step: 6, offset: 0, dur: 2 },
      { step: 8, offset: 3, dur: 3 },
      { step: 12, offset: 5, dur: 2 },
      { step: 14, offset: 3, dur: 2 },
    ],
  },
  {
    id: 'house',
    label: 'House Offbeat',
    steps: [
      { step: 2, offset: 0, dur: 2 },
      { step: 6, offset: 0, dur: 2 },
      { step: 10, offset: 5, dur: 2 },
      { step: 14, offset: 7, dur: 2 },
    ],
  },
  {
    id: 'synthwave',
    label: 'Synthwave 1/8',
    steps: [0, 2, 4, 6, 8, 10, 12, 14].map((s, idx) => ({
      step: s,
      offset: idx < 4 ? 0 : idx < 6 ? 5 : 7,
      dur: 2,
    })),
  },
  {
    id: 'lofi',
    label: 'Lo-Fi Root-Fifth',
    steps: [
      { step: 0, offset: 0, dur: 6 },
      { step: 8, offset: 7, dur: 4 },
      { step: 12, offset: 5, dur: 4 },
    ],
  },
];

const ROOT_NOTES = [
  { label: 'C', offset: 0 },
  { label: 'D', offset: 2 },
  { label: 'E', offset: 4 },
  { label: 'F', offset: 5 },
  { label: 'G', offset: 7 },
  { label: 'A', offset: 9 },
  { label: 'B', offset: 11 },
];

export const BassStudio: React.FC<BassStudioProps> = ({
  project,
  onAddBassTrackToSong,
  onAddBassToBeat,
  onOpenInstrumentEditor,
}) => {
  const [sourceKind, setSourceKind] = useState<'synth' | 'multi' | 'sample'>('synth');
  const [selectedSynthId, setSelectedSynthId] = useState(BASS_SYNTH_PRESETS[0].id);
  const [selectedMultiId, setSelectedMultiId] = useState('bass-electric');
  const [selectedSampleId, setSelectedSampleId] = useState(
    () => ONLINE_SOUNDS.find((s) => s.category === 'bass')?.id ?? ''
  );

  const [octave, setOctave] = useState<number>(2); // C2 = MIDI 36
  const [rootOffset, setRootOffset] = useState<number>(0);
  const [cutoffHz, setCutoffHz] = useState<number>(1100);
  const [grooveId, setGrooveId] = useState<string>('trap808');
  const [stepGrid, setStepGrid] = useState<Array<number | null>>(() => {
    const arr = Array<number | null>(16).fill(null);
    BASS_GROOVES[1].steps.forEach((s) => {
      arr[s.step] = s.offset;
    });
    return arr;
  });

  const bassMultiInstruments = useMemo(
    () =>
      ONLINE_MULTI_INSTRUMENTS.filter(
        (m) => m.id.includes('bass') || m.id === 'tuba' || m.id === 'cello'
      ),
    []
  );

  const bassSamples = useMemo(
    () => ONLINE_SOUNDS.filter((s) => s.category === 'bass'),
    []
  );

  const existingBassTracks = useMemo(
    () =>
      project.tracks.filter(
        (t) =>
          t.name.toLowerCase().includes('бас') ||
          t.name.toLowerCase().includes('bass') ||
          t.name.includes('808') ||
          t.instrument.type === 'kicker'
      ),
    [project.tracks]
  );

  const rootMidi = (octave + 1) * 12 + rootOffset;

  const buildActiveInstrument = (): {
    name: string;
    instrument: InstrumentConfig;
    sampleUrl: string | null;
  } => {
    if (sourceKind === 'synth') {
      const preset =
        BASS_SYNTH_PRESETS.find((p) => p.id === selectedSynthId) ?? BASS_SYNTH_PRESETS[0];
      const inst = structuredClone(preset.instrument);
      if (inst.type === 'tripleosc') {
        inst.params.filterCutoff = cutoffHz;
      }
      return { name: preset.name, instrument: inst, sampleUrl: null };
    }

    if (sourceKind === 'multi') {
      const multi =
        bassMultiInstruments.find((m) => m.id === selectedMultiId) ?? bassMultiInstruments[0];
      return {
        name: multi.name,
        instrument: {
          type: 'multisampler',
          params: {
            instrumentId: multi.id,
            instrumentName: multi.name,
            filterCutoff: Math.max(400, cutoffHz * 3),
            attack: 0.004,
            release: 0.14,
            gain: 1.05,
          },
        },
        sampleUrl: null,
      };
    }

    const smp = bassSamples.find((s) => s.id === selectedSampleId) ?? bassSamples[0];
    return {
      name: smp?.name ?? 'Bass Sample',
      instrument: {
        type: 'sampler',
        params: {
          sampleId: smp?.id ?? 'bass-sample',
          sampleName: smp?.name ?? 'Bass Sample',
          sampleUrl: smp?.url ?? '',
          baseNote: 48,
          tuneSemitones: 0,
          gain: 1,
          reverse: false,
          trimStart: 0,
          trimEnd: 1,
          filterCutoff: Math.max(400, cutoffHz * 3),
          attack: 0.004,
          release: 0.25,
        },
      },
      sampleUrl: smp?.url ?? null,
    };
  };

  const applyGroovePreset = (id: string) => {
    setGrooveId(id);
    const g = BASS_GROOVES.find((x) => x.id === id);
    if (!g) return;
    const arr = Array<number | null>(16).fill(null);
    g.steps.forEach((s) => {
      arr[s.step] = s.offset;
    });
    setStepGrid(arr);
  };

  const toggleGridStep = (idx: number) => {
    setStepGrid((prev) => {
      const next = [...prev];
      if (next[idx] === null) {
        next[idx] = 0;
      } else if (next[idx] === 0) {
        next[idx] = 5; // 4th
      } else if (next[idx] === 5) {
        next[idx] = 7; // 5th
      } else {
        next[idx] = null;
      }
      return next;
    });
  };

  const buildNotesFromGrid = (): MidiNote[] => {
    const notes: MidiNote[] = [];
    stepGrid.forEach((off, idx) => {
      if (off === null) return;
      notes.push({
        id: `bass-n-${Date.now()}-${idx}`,
        pitch: Math.max(24, Math.min(64, rootMidi + off)),
        startStep: idx,
        durationSteps: 2,
        velocity: 0.9,
      });
    });
    return notes;
  };

  const handleAudition = async () => {
    const { instrument, sampleUrl } = buildActiveInstrument();
    if (sourceKind === 'sample' && sampleUrl) {
      await audioEngine.previewUrl(sampleUrl);
      return;
    }
    audioEngine.auditionInstrumentNote(instrument, rootMidi, 'master', 0.45);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0D1017] overflow-y-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#141923] border-b border-[#252E3E] shrink-0">
        <div>
          <h2 className="text-base font-semibold text-white">Відділ Бас (Bass Studio)</h2>
          <p className="text-xs text-[#8F98AA]">
            Оберіть тип басу, налаштуйте грув і додайте басову партію в Пісню або в Біт.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleAudition()}
          className="flex items-center gap-2 px-4 py-2 text-[13px] font-medium bg-[#1E2533] hover:bg-[#273145] border border-[#2F3A4E] text-white rounded-md min-h-[42px]"
        >
          <Volume2 className="w-4 h-4 text-emerald-400" />
          Прослухати ноту басу
        </button>
      </div>

      <div className="p-4 sm:p-6 max-w-5xl w-full mx-auto space-y-5">
        {/* Source Type Switcher */}
        <div className="grid grid-cols-3 gap-2 bg-[#131822] p-1.5 rounded-lg border border-[#252E3E]">
          {(
            [
              { id: 'synth', label: '808 і Синт-бас' },
              { id: 'multi', label: 'Живий бас (CDN)' },
              { id: 'sample', label: 'Бас-семпли' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSourceKind(tab.id);
                if (tab.id === 'multi') {
                  audioEngine.preloadMultiInstrument(selectedMultiId);
                }
              }}
              className={`py-2.5 px-3 text-[13px] font-semibold rounded-md transition-colors min-h-[44px] ${
                sourceKind === tab.id
                  ? 'bg-emerald-500 text-black'
                  : 'text-[#9AA3B5] hover:text-white hover:bg-[#1D2330]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Instrument Selector Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {sourceKind === 'synth' &&
            BASS_SYNTH_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedSynthId(p.id)}
                className={`text-left p-4 rounded-lg border transition-colors ${
                  selectedSynthId === p.id
                    ? 'bg-emerald-500/15 border-emerald-500/60 text-white'
                    : 'bg-[#131822] border-[#252E3E] hover:border-[#3A465C] text-[#D5DCE8]'
                }`}
              >
                <div className="text-[13px] font-semibold text-white">{p.name}</div>
                <div className="mt-1 text-xs text-[#8F98AA] leading-snug">{p.shortDesc}</div>
              </button>
            ))}

          {sourceKind === 'multi' &&
            bassMultiInstruments.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSelectedMultiId(m.id);
                  audioEngine.preloadMultiInstrument(m.id);
                }}
                className={`text-left p-4 rounded-lg border transition-colors ${
                  selectedMultiId === m.id
                    ? 'bg-emerald-500/15 border-emerald-500/60 text-white'
                    : 'bg-[#131822] border-[#252E3E] hover:border-[#3A465C] text-[#D5DCE8]'
                }`}
              >
                <div className="text-[13px] font-semibold text-white">{m.name}</div>
                <div className="mt-1 text-xs text-[#8F98AA]">
                  {m.category} · {m.notes.length} семплів з інтернету
                </div>
              </button>
            ))}

          {sourceKind === 'sample' &&
            bassSamples.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSampleId(s.id)}
                className={`text-left p-3.5 rounded-lg border transition-colors ${
                  selectedSampleId === s.id
                    ? 'bg-emerald-500/15 border-emerald-500/60 text-white'
                    : 'bg-[#14171D] border-[#252A34] hover:border-[#374050] text-[#D5DCE8]'
                }`}
              >
                <div className="text-xs font-semibold text-white truncate">{s.name}</div>
                <div className="mt-1 text-[11px] text-[#8F98AA] truncate">{s.subcategory}</div>
              </button>
            ))}
        </div>

        {/* Tone & Root Note Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#14171D] border border-[#252A34] rounded-lg p-4">
          <div className="space-y-3">
            <div className="text-xs font-semibold text-white">Тональність та Октава басу</div>
            <div className="flex flex-wrap gap-1.5">
              {ROOT_NOTES.map((r) => (
                <button
                  key={r.label}
                  type="button"
                  onClick={() => setRootOffset(r.offset)}
                  className={`min-w-[40px] h-10 rounded text-xs font-semibold border ${
                    rootOffset === r.offset
                      ? 'bg-emerald-500 text-black border-emerald-400'
                      : 'bg-[#1A1F28] text-[#D5DCE8] border-[#293140]'
                  }`}
                >
                  {r.label}
                </button>
              ))}
              <div className="flex items-center gap-1 ml-auto">
                {[1, 2, 3].map((oct) => (
                  <button
                    key={oct}
                    type="button"
                    onClick={() => setOctave(oct)}
                    className={`px-2.5 h-10 rounded text-xs font-mono-tabular border ${
                      octave === oct
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                        : 'bg-[#1A1F28] text-[#8F98AA] border-[#293140]'
                    }`}
                  >
                    Окт {oct}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9AA3B5]">Теплота / Зріз фільтра (Low-Pass)</span>
              <span className="font-mono-tabular text-white">{cutoffHz} Hz</span>
            </div>
            <input
              type="range"
              min={180}
              max={4200}
              step={20}
              value={cutoffHz}
              onChange={(e) => setCutoffHz(Number(e.target.value))}
              className="studio-slider w-full"
            />
            <p className="text-[11px] text-[#7E8799]">
              Менша частота дає глибший саб-бас; більша — яскравіший атакувальний тембр.
            </p>
          </div>
        </div>

        {/* 16-Step Bass Groove Builder */}
        <div className="bg-[#14171D] border border-[#252A34] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-white">Басова лінія (16 кроків)</div>
              <div className="text-[11px] text-[#8F98AA]">
                Торкніться кроку, щоб увімкнути або змінити висоту ноти (0 / +5 / +7)
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {BASS_GROOVES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => applyGroovePreset(g.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded border ${
                    grooveId === g.id
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
                      : 'bg-[#1A1F28] text-[#9AA3B5] border-[#28303E] hover:text-white'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="grid grid-cols-8 sm:grid-cols-16 gap-1.5 min-w-[300px]">
              {stepGrid.map((off, idx) => {
                const active = off !== null;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => toggleGridStep(idx)}
                    className={`h-12 rounded border flex flex-col items-center justify-center font-mono-tabular transition-colors ${
                      active
                        ? 'bg-emerald-500/25 border-emerald-400 text-white'
                        : Math.floor(idx / 4) % 2 === 1
                        ? 'bg-[#191E28] border-[#282F3D] text-[#758096]'
                        : 'bg-[#11141B] border-[#222834] text-[#6B7487]'
                    }`}
                  >
                    <span className="text-[10px]">{idx + 1}</span>
                    <span className="text-[11px] font-semibold">
                      {off === null ? '—' : off === 0 ? 'R' : `+${off}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Primary Add Actions (Zero auto-playback on add!) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <button
            type="button"
            onClick={() => {
              const { name, instrument } = buildActiveInstrument();
              onAddBassTrackToSong(name, instrument, buildNotesFromGrid());
            }}
            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 text-xs sm:text-sm font-semibold bg-emerald-500 hover:bg-emerald-400 text-black rounded-lg min-h-[48px]"
          >
            <Layers className="w-4 h-4" />
            <Plus className="w-4 h-4 -ml-1" />
            Додати бас як доріжку в Пісню
          </button>

          <button
            type="button"
            onClick={() => {
              const { name, instrument, sampleUrl } = buildActiveInstrument();
              onAddBassToBeat(
                name,
                sourceKind === 'sample' ? null : instrument,
                sampleUrl,
                rootMidi
              );
            }}
            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 text-xs sm:text-sm font-semibold bg-[#1E2430] hover:bg-[#283040] border border-[#313A4B] text-white rounded-lg min-h-[48px]"
          >
            <Music2 className="w-4 h-4 text-amber-400" />
            Додати бас у Біт і Бас
          </button>
        </div>

        {/* Existing Bass Tracks in Project */}
        {existingBassTracks.length > 0 && (
          <div className="bg-[#14171D] border border-[#252A34] rounded-lg p-4 space-y-2">
            <div className="text-xs font-semibold text-[#9AA3B5]">
              Басові доріжки у цьому проєкті ({existingBassTracks.length})
            </div>
            <div className="divide-y divide-[#202531]">
              {existingBassTracks.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-2 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: t.color }}
                    />
                    <span className="text-xs font-medium text-white truncate">{t.name}</span>
                    <span className="text-[11px] text-[#7E8799] font-mono-tabular">
                      {t.clips.reduce((acc, c) => acc + c.notes.length, 0)} нот
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenInstrumentEditor(t.id)}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#1E2430] hover:bg-[#272F3E] text-[#D5DCE8] rounded"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      Звук
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        audioEngine.auditionInstrumentNote(
                          t.instrument,
                          rootMidi,
                          t.mixerChannelId,
                          0.35
                        )
                      }
                      className="p-1.5 bg-[#1E2430] hover:bg-emerald-500 hover:text-black text-emerald-400 rounded"
                      title="Прослухати"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
