import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from './audio/AudioEngine';
import { detectOptimalSettings } from './audio/autoOptimize';
import { sampleCache } from './audio/sampleCache';
import { BassStudio } from './components/BassStudio';
import { BeatBasslineEditor } from './components/BeatBasslineEditor';
import { ExportModal } from './components/ExportModal';
import { GeminiProducerPanel, type GeminiMusicAction } from './components/GeminiProducerPanel';
import { InstrumentEditorModal } from './components/InstrumentEditorModal';
import { MainMenu, type SavedProjectMeta } from './components/MainMenu';
import { MixerConsole } from './components/MixerConsole';
import { OnlineSongsHub, type ModerationLinkRequest } from './components/OnlineSongsHub';
import { PianoRoll } from './components/PianoRoll';
import { SettingsModal } from './components/SettingsModal';
import { SongEditor } from './components/SongEditor';
import { SoundBrowser } from './components/SoundBrowser';
import { TopTransportBar } from './components/TopTransportBar';
import { VoiceAudioEditor, type CustomSoundEntry } from './components/VoiceAudioEditor';
import {
  createEmptyProject,
  createStarterProject,
  createSynthwaveTemplate,
  createTrapTemplate,
} from './data/demoProjects';
import { ONLINE_MULTI_INSTRUMENTS } from './data/onlineSounds';
import { createDefaultFx, createDefaultInstrument } from './data/pluginPresets';
import type {
  BeatStepRow,
  DawProject,
  FxPluginType,
  InstrumentConfig,
  InstrumentPluginType,
  MidiNote,
  MultiInstrumentDef,
  OptimizationSettings,
  StudioSettings,
  Track,
  WorkspaceTab,
} from './types/daw';

const PROJECT_STORAGE_KEY = 'lmms-web-project-v1';
const SAVED_LIST_KEY = 'lmms-web-saved-list-v1';
const CUSTOM_SOUNDS_KEY = 'lmms-web-custom-sounds-v1';
const SETTINGS_STORAGE_KEY = 'lmms-web-settings-v1';

const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  authorName: 'Анонімний продюсер',
  defaultAiProvider: 'gemini-flash',
  metronomeVolume: 0.85,
};

const TRACK_COLORS = ['#22C55E', '#D97706', '#38BDF8', '#A855F7', '#F43F5E', '#14B8A6'];

function loadSavedProject(): DawProject {
  try {
    const raw = localStorage.getItem(PROJECT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DawProject;
      if (parsed && Array.isArray(parsed.tracks) && Array.isArray(parsed.mixerChannels)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return createStarterProject();
}

function loadSavedProjectsList(): SavedProjectMeta[] {
  try {
    const raw = localStorage.getItem(SAVED_LIST_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr as SavedProjectMeta[];
    }
  } catch {
    // ignore
  }
  return [];
}

function loadCustomSounds(): CustomSoundEntry[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SOUNDS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr as CustomSoundEntry[];
    }
  } catch {
    // ignore
  }
  return [];
}

function loadStudioSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioSettings>;
      return {
        authorName:
          typeof parsed.authorName === 'string' && parsed.authorName.trim()
            ? parsed.authorName
            : DEFAULT_STUDIO_SETTINGS.authorName,
        defaultAiProvider: parsed.defaultAiProvider || DEFAULT_STUDIO_SETTINGS.defaultAiProvider,
        metronomeVolume:
          typeof parsed.metronomeVolume === 'number'
            ? Math.max(0.2, Math.min(1.5, parsed.metronomeVolume))
            : DEFAULT_STUDIO_SETTINGS.metronomeVolume,
      };
    }
  } catch {
    // ignore
  }
  return DEFAULT_STUDIO_SETTINGS;
}

export default function App() {
  const [inMainMenu, setInMainMenu] = useState(false);
  const [project, setProject] = useState<DawProject>(loadSavedProject);
  const [savedProjects, setSavedProjects] = useState<SavedProjectMeta[]>(loadSavedProjectsList);
  const [customSounds, setCustomSounds] = useState<CustomSoundEntry[]>(loadCustomSounds);
  const [studioSettings, setStudioSettings] = useState<StudioSettings>(loadStudioSettings);
  const [optimization] = useState<OptimizationSettings>(() => detectOptimalSettings());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('song');
  const [metronome, setMetronome] = useState(false);
  const [geminiOpen, setGeminiOpen] = useState(false);
  const [mobileBrowserOpen, setMobileBrowserOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [moderationLink, setModerationLink] = useState<ModerationLinkRequest | null>(null);

  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(
    () => project.tracks[0]?.id ?? null
  );
  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    () => project.tracks[0]?.clips[0]?.id ?? null
  );
  const [editingInstrumentTrackId, setEditingInstrumentTrackId] = useState<string | null>(null);
  const [selectedMixerChannelId, setSelectedMixerChannelId] = useState<string>('master');

  const [exportOpen, setExportOpen] = useState(false);

  const projectRef = useRef(project);
  projectRef.current = project;
  const customSoundsRef = useRef(customSounds);
  customSoundsRef.current = customSounds;

  // Detect ?moderate=<id>&token=<raw> links from email notification to кіберміха
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const modId = params.get('moderate');
    const modToken = params.get('token');
    if (modId && modToken) {
      setModerationLink({ id: modId, token: modToken });
      setOnlineOpen(true);
      params.delete('moderate');
      params.delete('token');
      const nextQuery = params.toString();
      const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  // Sync AudioEngine + debounced localStorage persistence (prevents main-thread UI hiccups!)
  useEffect(() => {
    audioEngine.syncProject(project);
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(project));
      } catch {
        // ignore
      }
    }, 550);
    return () => window.clearTimeout(timer);
  }, [project]);

  // Pre-warm AudioContext and preload project samples once on first interaction (zero re-attach)
  useEffect(() => {
    let warmed = false;
    const warmUp = () => {
      if (warmed) return;
      warmed = true;
      audioEngine.ensureContext();
      void audioEngine.preloadProjectSamples(projectRef.current);
      customSoundsRef.current.forEach((cs) => {
        void sampleCache.getOrLoad(cs.url, audioEngine.getContext());
      });
    };
    window.addEventListener('pointerdown', warmUp, { once: true });
    window.addEventListener('keydown', warmUp, { once: true });
    return () => {
      window.removeEventListener('pointerdown', warmUp);
      window.removeEventListener('keydown', warmUp);
    };
  }, []);

  useEffect(() => {
    audioEngine.setOptimization(optimization);
    document.documentElement.classList.toggle('eco-mode', optimization.ecoMode);
  }, [optimization]);

  useEffect(() => {
    audioEngine.setMetronomeVolume(studioSettings.metronomeVolume);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(studioSettings));
    } catch {
      // ignore
    }
  }, [studioSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_SOUNDS_KEY, JSON.stringify(customSounds));
    } catch {
      // ignore
    }
  }, [customSounds]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_LIST_KEY, JSON.stringify(savedProjects));
    } catch {
      // ignore
    }
  }, [savedProjects]);

  const handleTogglePlay = useCallback(() => {
    if (audioEngine.getIsPlaying()) {
      audioEngine.stopPlayback(false);
    } else {
      const mode = activeTab === 'beat' ? 'beat' : 'song';
      void audioEngine.startPlayback(project, mode, metronome, 0);
    }
  }, [activeTab, metronome, project]);

  const handleStop = useCallback(() => {
    audioEngine.stopPlayback(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay]);

  const addInstrumentTrack = (type: InstrumentPluginType, label?: string) => {
    const id = `trk-${Date.now()}`;
    const color = TRACK_COLORS[project.tracks.length % TRACK_COLORS.length];
    const clipId = `clip-${Date.now()}`;
    const newTrack: Track = {
      id,
      name: label || type.toUpperCase(),
      kind: 'instrument',
      color,
      volume: 0.85,
      pan: 0,
      mute: false,
      solo: false,
      mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
      instrument: createDefaultInstrument(type),
      audioClips: [],
      clips: [
        {
          id: clipId,
          name: 'Патерн 1',
          startBar: 0,
          lengthBars: 2,
          notes: [],
        },
      ],
    };
    setProject((p) => ({ ...p, tracks: [...p.tracks, newTrack] }));
    setSelectedTrackId(id);
    setSelectedClipId(clipId);
    setEditingInstrumentTrackId(id);
  };

  const addMultiSamplerTrack = (inst: MultiInstrumentDef) => {
    const id = `trk-${Date.now()}`;
    const color = TRACK_COLORS[project.tracks.length % TRACK_COLORS.length];
    const clipId = `clip-${Date.now()}`;
    const newTrack: Track = {
      id,
      name: inst.name,
      kind: 'instrument',
      color,
      volume: 0.88,
      pan: 0,
      mute: false,
      solo: false,
      mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
      instrument: {
        type: 'multisampler',
        params: {
          instrumentId: inst.id,
          instrumentName: inst.name,
          filterCutoff: 14000,
          attack: 0.004,
          release: 0.14,
          gain: 1,
        },
      },
      audioClips: [],
      clips: [
        {
          id: clipId,
          name: 'Мелодія',
          startBar: 0,
          lengthBars: 2,
          notes: [],
        },
      ],
    };
    setProject((p) => ({ ...p, tracks: [...p.tracks, newTrack] }));
    setSelectedTrackId(id);
    setSelectedClipId(clipId);
    audioEngine.preloadMultiInstrument(inst.id);
  };

  const addSamplerTrack = (sound: { id: string; name: string; url: string }) => {
    const id = `trk-${Date.now()}`;
    const color = TRACK_COLORS[project.tracks.length % TRACK_COLORS.length];
    const clipId = `clip-${Date.now()}`;
    const newTrack: Track = {
      id,
      name: sound.name,
      kind: 'instrument',
      color,
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
      mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
      instrument: {
        type: 'sampler',
        params: {
          sampleId: sound.id,
          sampleName: sound.name,
          sampleUrl: sound.url,
          baseNote: 60,
          tuneSemitones: 0,
          gain: 1,
          reverse: false,
          trimStart: 0,
          trimEnd: 1,
          filterCutoff: 16000,
          attack: 0.002,
          release: 0.25,
        },
      },
      audioClips: [],
      clips: [
        {
          id: clipId,
          name: sound.name,
          startBar: 0,
          lengthBars: 2,
          notes: [],
        },
      ],
    };
    setProject((p) => ({ ...p, tracks: [...p.tracks, newTrack] }));
    setSelectedTrackId(id);
    setSelectedClipId(clipId);
    setActiveTab('song');
    void sampleCache.getOrLoad(sound.url, audioEngine.ensureContext());
  };

  const handleImportAudioFileTrack = async (file: File) => {
    try {
      const ctx = audioEngine.ensureContext();
      const raw = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(raw.slice(0));
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Аудіо запис';
      const sampleId = `custom-audio-${Date.now()}`;
      const url = `idb://voice/${sampleId}`;
      sampleCache.registerLocalBuffer(url, buffer, raw);

      setCustomSounds((prev) => [
        {
          id: sampleId,
          name: cleanName,
          url,
          durationSec: buffer.duration,
          isVoice: true,
        },
        ...prev,
      ]);

      const secPerBar = (60 / project.bpm) * project.beatsPerBar;
      const lengthBars = Math.max(0.5, Math.round((buffer.duration / secPerBar) * 4) / 4);
      const trkId = `trk-audio-${Date.now()}`;
      const clipId = `aclip-${Date.now()}`;
      const color = TRACK_COLORS[project.tracks.length % TRACK_COLORS.length];

      const newTrack: Track = {
        id: trkId,
        name: cleanName,
        kind: 'audio',
        color,
        volume: 0.95,
        pan: 0,
        mute: false,
        solo: false,
        mixerChannelId: project.mixerChannels[1]?.id ?? 'master',
        instrument: createDefaultInstrument('sampler'),
        clips: [],
        audioClips: [
          {
            id: clipId,
            name: cleanName,
            sampleId,
            sampleUrl: url,
            startBar: 0,
            lengthBars,
            gain: 1,
            pitchSemitones: 0,
          },
        ],
      };

      setProject((p) => ({
        ...p,
        totalBars: Math.max(p.totalBars, Math.ceil(lengthBars) + 2),
        tracks: [...p.tracks, newTrack],
      }));
      setSelectedTrackId(trkId);
      setActiveTab('song');
    } catch {
      // ignore invalid audio file
    }
  };

  const addSoundToBeatRow = (sound: { id: string; name: string; url: string }) => {
    setProject((p) => {
      const targetCh = p.mixerChannels[1]?.id ?? 'master';
      const newRow: BeatStepRow = {
        id: `row-${Date.now()}`,
        name: sound.name,
        sampleId: sound.id,
        sampleUrl: sound.url,
        pitch: 60,
        volume: 0.88,
        pan: 0,
        mute: false,
        mixerChannelId: targetCh,
        steps: Array.from({ length: 16 }, () => false),
        velocities: Array.from({ length: 16 }, () => 0.85),
      };

      if (p.beatPatterns.length === 0) {
        const patId = `pat-${Date.now()}`;
        return {
          ...p,
          activeBeatPatternId: patId,
          beatPatterns: [
            {
              id: patId,
              name: 'Біт 1',
              lengthSteps: 16,
              swing: 0,
              activeBars: [0, 1, 2, 3],
              rows: [newRow],
            },
          ],
        };
      }

      return {
        ...p,
        beatPatterns: p.beatPatterns.map((pat) => {
          if (pat.id !== p.activeBeatPatternId) return pat;
          return {
            ...pat,
            rows: [
              ...pat.rows,
              {
                ...newRow,
                steps: Array.from({ length: pat.lengthSteps }, () => false),
                velocities: Array.from({ length: pat.lengthSteps }, () => 0.85),
              },
            ],
          };
        }),
      };
    });
    setActiveTab('beat');
    void sampleCache.getOrLoad(sound.url, audioEngine.ensureContext());
  };

  const addBassTrackToSong = (
    name: string,
    instrument: InstrumentConfig,
    notes: MidiNote[]
  ) => {
    const id = `trk-bass-${Date.now()}`;
    const clipId = `clip-bass-${Date.now()}`;
    const color = '#22C55E';
    const newTrack: Track = {
      id,
      name,
      kind: 'instrument',
      color,
      volume: 0.92,
      pan: 0,
      mute: false,
      solo: false,
      mixerChannelId:
        project.mixerChannels.find((c) => c.id.includes('bass'))?.id ??
        project.mixerChannels[1]?.id ??
        'master',
      instrument,
      audioClips: [],
      clips: [
        {
          id: clipId,
          name: `${name} Патерн`,
          startBar: 0,
          lengthBars: 2,
          notes,
        },
      ],
    };
    setProject((p) => ({ ...p, tracks: [...p.tracks, newTrack] }));
    setSelectedTrackId(id);
    setSelectedClipId(clipId);
    setActiveTab('song');
    if (instrument.type === 'multisampler') {
      audioEngine.preloadMultiInstrument(instrument.params.instrumentId);
    } else if (instrument.type === 'sampler' && instrument.params.sampleUrl) {
      void sampleCache.getOrLoad(instrument.params.sampleUrl, audioEngine.ensureContext());
    }
  };

  const addBassToBeat = (
    name: string,
    instrument: InstrumentConfig | null,
    sampleUrl: string | null,
    pitch: number
  ) => {
    setProject((p) => {
      const targetCh =
        p.mixerChannels.find((c) => c.id.includes('bass'))?.id ??
        p.mixerChannels[1]?.id ??
        'master';
      const defaultSteps = Array.from({ length: 16 }, (_, i) => i === 0 || i === 6 || i === 10);
      const newRow: BeatStepRow = {
        id: `row-bass-${Date.now()}`,
        name,
        sampleUrl: sampleUrl ?? undefined,
        instrument: instrument ?? undefined,
        pitch,
        volume: 0.92,
        pan: 0,
        mute: false,
        mixerChannelId: targetCh,
        steps: defaultSteps,
        velocities: Array.from({ length: 16 }, () => 0.9),
      };

      if (p.beatPatterns.length === 0) {
        const patId = `pat-bass-${Date.now()}`;
        return {
          ...p,
          activeBeatPatternId: patId,
          beatPatterns: [
            {
              id: patId,
              name: 'Біт і Бас 1',
              lengthSteps: 16,
              swing: 0,
              activeBars: [0, 1, 2, 3],
              rows: [newRow],
            },
          ],
        };
      }

      return {
        ...p,
        beatPatterns: p.beatPatterns.map((pat) => {
          if (pat.id !== p.activeBeatPatternId) return pat;
          return {
            ...pat,
            rows: [
              ...pat.rows,
              {
                ...newRow,
                steps: Array.from(
                  { length: pat.lengthSteps },
                  (_, i) => defaultSteps[i % defaultSteps.length]
                ),
                velocities: Array.from({ length: pat.lengthSteps }, () => 0.9),
              },
            ],
          };
        }),
      };
    });
    setActiveTab('beat');
    if (sampleUrl) {
      void sampleCache.getOrLoad(sampleUrl, audioEngine.ensureContext());
    } else if (instrument?.type === 'multisampler') {
      audioEngine.preloadMultiInstrument(instrument.params.instrumentId);
    }
  };

  const addFxToChannel = (channelId: string, fxType: FxPluginType) => {
    const newFx = createDefaultFx(
      fxType,
      `fx-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
    );
    setProject((p) => ({
      ...p,
      mixerChannels: p.mixerChannels.map((ch) =>
        ch.id === channelId ? { ...ch, fxChain: [...ch.fxChain, newFx] } : ch
      ),
    }));
    setSelectedMixerChannelId(channelId);
    setActiveTab('mixer');
  };

  // Apply AI Producer actions (directly transforms project tracks, notes, beats & mixer)
  const handleApplyGeminiActions = (actions: GeminiMusicAction[]) => {
    setProject((prev) => {
      let next = structuredClone(prev);

      const normalizeNotes = (
        rawNotes: NonNullable<GeminiMusicAction['notes']>,
        prefix: string
      ) =>
        rawNotes.map((n, idx) => ({
          id: `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          pitch: Math.max(24, Math.min(96, Math.round(n.pitch))),
          startStep: Math.max(0, Number(n.startStep) || 0),
          durationSteps: Math.max(0.25, Number(n.durationSteps) || 1),
          velocity: Math.max(0.2, Math.min(1, Number(n.velocity ?? 0.84))),
        }));

      const buildAiInstrument = (
        instType?: InstrumentPluginType,
        multiId?: string
      ): InstrumentConfig => {
        const safeType = (instType || 'tripleosc') as InstrumentPluginType;
        if (safeType === 'multisampler' || multiId) {
          const found =
            ONLINE_MULTI_INSTRUMENTS.find((x) => x.id === multiId) ??
            ONLINE_MULTI_INSTRUMENTS[0];
          return {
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
        }
        return createDefaultInstrument(safeType);
      };

      for (const act of actions) {
        if (act.type === 'set_bpm') {
          if (typeof act.bpm === 'number') {
            next = { ...next, bpm: Math.max(40, Math.min(240, Math.round(act.bpm))) };
          }
          if (typeof act.swing === 'number') {
            next = {
              ...next,
              beatPatterns: next.beatPatterns.map((pat) =>
                pat.id === next.activeBeatPatternId
                  ? { ...pat, swing: Math.max(0, Math.min(0.45, act.swing!)) }
                  : pat
              ),
            };
          }
        } else if (act.type === 'update_track') {
          const targetTrack =
            next.tracks.find((t) => t.id === act.trackId) ??
            next.tracks.find((t) => t.id === selectedTrackId) ??
            next.tracks[0];
          if (targetTrack) {
            next = {
              ...next,
              tracks: next.tracks.map((t) => {
                if (t.id !== targetTrack.id) return t;
                let updatedInst = t.instrument;
                if (act.instrumentType || act.multiInstrumentId) {
                  updatedInst = buildAiInstrument(
                    act.instrumentType,
                    act.multiInstrumentId
                  );
                }
                if (typeof act.filterCutoff === 'number' && 'filterCutoff' in updatedInst.params) {
                  updatedInst = {
                    ...updatedInst,
                    params: {
                      ...updatedInst.params,
                      filterCutoff: Math.max(180, Math.min(18000, act.filterCutoff)),
                    },
                  } as InstrumentConfig;
                }
                if (typeof act.release === 'number' && 'release' in updatedInst.params) {
                  updatedInst = {
                    ...updatedInst,
                    params: {
                      ...updatedInst.params,
                      release: Math.max(0.05, Math.min(0.9, act.release)),
                    },
                  } as InstrumentConfig;
                }
                return {
                  ...t,
                  ...(act.trackName ? { name: act.trackName } : {}),
                  ...(typeof act.mute === 'boolean' ? { mute: act.mute } : {}),
                  ...(typeof act.volume === 'number'
                    ? { volume: Math.max(0.05, Math.min(1.4, act.volume)) }
                    : {}),
                  instrument: updatedInst,
                };
              }),
            };
          }
        } else if (act.type === 'replace_track_notes' && Array.isArray(act.notes)) {
          const targetTrack =
            next.tracks.find((t) => t.id === act.trackId) ??
            next.tracks.find((t) => t.id === selectedTrackId) ??
            next.tracks[0];
          if (targetTrack) {
            const notes = normalizeNotes(act.notes, 'ai-rep');
            next = {
              ...next,
              tracks: next.tracks.map((t) => {
                if (t.id !== targetTrack.id) return t;
                if (t.clips.length === 0) {
                  return {
                    ...t,
                    clips: [
                      {
                        id: `clip-ai-${Date.now()}`,
                        name: act.trackName || 'AI Патерн',
                        startBar: 0,
                        lengthBars: 4,
                        notes,
                      },
                    ],
                  };
                }
                const maxStep = notes.reduce(
                  (m, n) => Math.max(m, n.startStep + n.durationSteps),
                  16
                );
                const neededBars = Math.max(t.clips[0].lengthBars, Math.ceil(maxStep / 16));
                return {
                  ...t,
                  clips: t.clips.map((c, ci) =>
                    ci === 0 ? { ...c, lengthBars: neededBars, notes } : c
                  ),
                };
              }),
            };
          }
        } else if (act.type === 'remove_track' && act.trackId) {
          next = {
            ...next,
            tracks: next.tracks.filter((t) => t.id !== act.trackId),
          };
        } else if (act.type === 'add_track') {
          const id = `trk-ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const inst = buildAiInstrument(act.instrumentType, act.multiInstrumentId);
          const notes = normalizeNotes(act.notes || [], 'ai-n');
          const maxStep = notes.reduce(
            (m, n) => Math.max(m, n.startStep + n.durationSteps),
            16
          );
          const newTrack: Track = {
            id,
            name: act.trackName || 'ШІ Доріжка',
            kind: 'instrument',
            color: TRACK_COLORS[next.tracks.length % TRACK_COLORS.length],
            volume: typeof act.volume === 'number' ? Math.max(0.1, Math.min(1.3, act.volume)) : 0.88,
            pan: 0,
            mute: false,
            solo: false,
            mixerChannelId:
              next.mixerChannels.find((c) => c.id === act.mixerChannelId)?.id ??
              next.mixerChannels[1]?.id ??
              'master',
            instrument: inst,
            audioClips: [],
            clips: [
              {
                id: `clip-ai-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
                name: act.trackName || 'AI Патерн',
                startBar: 0,
                lengthBars: Math.max(2, Math.ceil(maxStep / 16)),
                notes,
              },
            ],
          };
          next = { ...next, tracks: [...next.tracks, newTrack] };
        } else if (act.type === 'add_notes_to_track' && Array.isArray(act.notes)) {
          const targetTrack =
            next.tracks.find((t) => t.id === act.trackId) ??
            next.tracks.find((t) => t.id === selectedTrackId) ??
            next.tracks[0];
          if (targetTrack) {
            const notes = normalizeNotes(act.notes, 'ai-add');
            next = {
              ...next,
              tracks: next.tracks.map((t) => {
                if (t.id !== targetTrack.id) return t;
                const firstClip = t.clips[0];
                if (!firstClip) {
                  return {
                    ...t,
                    clips: [
                      {
                        id: `clip-ai-${Date.now()}`,
                        name: 'AI Ноти',
                        startBar: 0,
                        lengthBars: 4,
                        notes,
                      },
                    ],
                  };
                }
                return {
                  ...t,
                  clips: t.clips.map((c, ci) =>
                    ci === 0 ? { ...c, notes: [...c.notes, ...notes] } : c
                  ),
                };
              }),
            };
          }
        } else if (act.type === 'update_beat_row' && Array.isArray(act.steps)) {
          const rIdx = Math.max(0, act.rowIndex ?? 0);
          next = {
            ...next,
            beatPatterns: next.beatPatterns.map((pat) => {
              if (pat.id !== next.activeBeatPatternId) return pat;
              return {
                ...pat,
                rows: pat.rows.map((r, i) =>
                  i === rIdx
                    ? {
                        ...r,
                        ...(typeof act.mute === 'boolean' ? { mute: act.mute } : {}),
                        ...(typeof act.volume === 'number'
                          ? { volume: Math.max(0.1, Math.min(1.3, act.volume)) }
                          : {}),
                        steps: Array.from(
                          { length: pat.lengthSteps },
                          (_, s) => Boolean(act.steps![s % act.steps!.length])
                        ),
                      }
                    : r
                ),
              };
            }),
          };
        } else if (act.type === 'add_fx' && act.fxType) {
          const chId =
            next.mixerChannels.find((c) => c.id === act.mixerChannelId)?.id ?? 'master';
          const newFx = createDefaultFx(
            act.fxType,
            `fx-ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
          );
          next = {
            ...next,
            mixerChannels: next.mixerChannels.map((c) =>
              c.id === chId ? { ...c, fxChain: [...c.fxChain, newFx] } : c
            ),
          };
        } else if (act.type === 'update_mixer_channel' && act.mixerChannelId) {
          next = {
            ...next,
            mixerChannels: next.mixerChannels.map((c) =>
              c.id === act.mixerChannelId
                ? {
                    ...c,
                    ...(typeof act.mute === 'boolean' ? { mute: act.mute } : {}),
                    ...(typeof act.volume === 'number'
                      ? { volume: Math.max(0.05, Math.min(1.3, act.volume)) }
                      : {}),
                    ...(typeof act.pan === 'number'
                      ? { pan: Math.max(-1, Math.min(1, act.pan)) }
                      : {}),
                  }
                : c
            ),
          };
        }
      }

      void audioEngine.preloadProjectSamples(next);
      return next;
    });
  };

  const saveToBrowserList = () => {
    const entry: SavedProjectMeta = {
      id: project.id,
      title: project.title,
      bpm: project.bpm,
      tracksCount: project.tracks.length,
      updatedAt: Date.now(),
      project,
    };
    setSavedProjects((prev) => {
      const filtered = prev.filter((x) => x.id !== project.id);
      return [entry, ...filtered].slice(0, 15);
    });
  };

  const handleSaveProjectJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title || 'project'}.lmms.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  const handleImportProjectFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as DawProject;
      if (parsed && Array.isArray(parsed.tracks)) {
        audioEngine.stopPlayback(true);
        setProject(parsed);
        setSelectedTrackId(parsed.tracks[0]?.id ?? null);
        setSelectedClipId(parsed.tracks[0]?.clips[0]?.id ?? null);
        setInMainMenu(false);
        void audioEngine.preloadProjectSamples(parsed);
      }
    } catch {
      // ignore invalid json
    }
  };

  const handleLoadPreset = (preset: 'lofi' | 'synthwave' | 'trap' | 'empty') => {
    audioEngine.stopPlayback(true);
    const next =
      preset === 'lofi'
        ? createStarterProject()
        : preset === 'synthwave'
        ? createSynthwaveTemplate()
        : preset === 'trap'
        ? createTrapTemplate()
        : createEmptyProject();
    setProject(next);
    setSelectedTrackId(next.tracks[0]?.id ?? null);
    setSelectedClipId(next.tracks[0]?.clips[0]?.id ?? null);
    setInMainMenu(false);
    void audioEngine.preloadProjectSamples(next);
  };

  const editingTrack =
    project.tracks.find((t) => t.id === editingInstrumentTrackId) ?? null;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0F1115] text-[#E6E9EF] overflow-hidden">
      {inMainMenu ? (
        <MainMenu
          currentProject={project}
          savedProjects={savedProjects}
          onContinueProject={() => setInMainMenu(false)}
          onSelectTemplate={handleLoadPreset}
          onOpenSavedProject={(proj) => {
            audioEngine.stopPlayback(true);
            setProject(proj);
            setSelectedTrackId(proj.tracks[0]?.id ?? null);
            setSelectedClipId(proj.tracks[0]?.clips[0]?.id ?? null);
            setInMainMenu(false);
            void audioEngine.preloadProjectSamples(proj);
          }}
          onDeleteSavedProject={(id) =>
            setSavedProjects((prev) => prev.filter((x) => x.id !== id))
          }
          onImportProjectFile={(f) => void handleImportProjectFile(f)}
          onOpenBassStudio={() => {
            setInMainMenu(false);
            setActiveTab('bass');
          }}
          onOpenVoiceStudio={() => {
            setInMainMenu(false);
            setActiveTab('voice');
          }}
          onOpenGemini={() => {
            setInMainMenu(false);
            setGeminiOpen(true);
          }}
          onOpenOnlineSongs={() => setOnlineOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <>
          <TopTransportBar
            project={project}
            activeTab={activeTab}
            metronome={metronome}
            optimization={optimization}
            geminiOpen={geminiOpen}
            onGoMainMenu={() => setInMainMenu(true)}
            onChangeTab={setActiveTab}
            onOpenMobileBrowser={() => setMobileBrowserOpen(true)}
            onTogglePlay={handleTogglePlay}
            onStop={handleStop}
            onToggleLoop={() =>
              setProject((p) => ({ ...p, loopEnabled: !p.loopEnabled }))
            }
            onToggleMetronome={() => setMetronome((v) => !v)}
            onToggleGemini={() => setGeminiOpen((v) => !v)}
            onUpdateProject={setProject}
            onOpenExport={() => setExportOpen(true)}
            onOpenOnlineSongs={() => setOnlineOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onSaveToBrowserList={saveToBrowserList}
            onSaveProjectFile={handleSaveProjectJson}
            onImportProjectFile={(f) => void handleImportProjectFile(f)}
          />

          <div className="flex-1 flex min-h-0 overflow-hidden">
            <SoundBrowser
              mobileOpen={mobileBrowserOpen}
              onCloseMobile={() => setMobileBrowserOpen(false)}
              onAddInstrumentTrack={addInstrumentTrack}
              onAddMultiSamplerTrack={addMultiSamplerTrack}
              onAddSamplerTrack={addSamplerTrack}
              onAddToBeatRow={addSoundToBeatRow}
              onAddFxToSelectedChannel={(fxType) =>
                addFxToChannel(selectedMixerChannelId, fxType)
              }
            />

            <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
              {activeTab === 'song' && (
                <SongEditor
                  project={project}
                  selectedTrackId={selectedTrackId}
                  onSelectTrack={setSelectedTrackId}
                  onOpenInstrumentEditor={(trackId) => setEditingInstrumentTrackId(trackId)}
                  onOpenClipInPianoRoll={(trackId, clipId) => {
                    setSelectedTrackId(trackId);
                    setSelectedClipId(clipId);
                    setActiveTab('piano');
                  }}
                  onOpenBeatEditor={(patId) => {
                    setProject((p) => ({ ...p, activeBeatPatternId: patId }));
                    setActiveTab('beat');
                  }}
                  onAddInstrumentTrack={addInstrumentTrack}
                  onImportAudioFileTrack={(file) => void handleImportAudioFileTrack(file)}
                  onUpdateProject={setProject}
                />
              )}

              {activeTab === 'beat' && (
                <BeatBasslineEditor
                  project={project}
                  onUpdateProject={setProject}
                />
              )}

              {activeTab === 'bass' && (
                <BassStudio
                  project={project}
                  onAddBassTrackToSong={addBassTrackToSong}
                  onAddBassToBeat={addBassToBeat}
                  onOpenInstrumentEditor={(trackId) => setEditingInstrumentTrackId(trackId)}
                />
              )}

              {activeTab === 'piano' && (
                <PianoRoll
                  project={project}
                  selectedTrackId={selectedTrackId}
                  selectedClipId={selectedClipId}
                  onSelectTrackAndClip={(tid, cid) => {
                    setSelectedTrackId(tid);
                    setSelectedClipId(cid);
                  }}
                  onOpenInstrumentEditor={(trackId) => setEditingInstrumentTrackId(trackId)}
                  onUpdateProject={setProject}
                />
              )}

              {activeTab === 'voice' && (
                <VoiceAudioEditor
                  project={project}
                  customSounds={customSounds}
                  onRegisterCustomSound={(entry) =>
                    setCustomSounds((prev) => [entry, ...prev])
                  }
                  onDeleteCustomSound={(id) =>
                    setCustomSounds((prev) => prev.filter((x) => x.id !== id))
                  }
                  onAddSamplerTrack={addSamplerTrack}
                  onAddToBeatRow={addSoundToBeatRow}
                  onOpenMixerChannel={(chId) => {
                    setSelectedMixerChannelId(chId);
                    setActiveTab('mixer');
                  }}
                />
              )}

              {activeTab === 'mixer' && (
                <MixerConsole
                  project={project}
                  selectedChannelId={selectedMixerChannelId}
                  onSelectChannel={setSelectedMixerChannelId}
                  onAddFxToChannel={addFxToChannel}
                  onUpdateProject={setProject}
                />
              )}
            </main>

            <GeminiProducerPanel
              open={geminiOpen}
              project={project}
              selectedTrackId={selectedTrackId}
              defaultProvider={studioSettings.defaultAiProvider}
              onClose={() => setGeminiOpen(false)}
              onApplyActions={handleApplyGeminiActions}
              onRestoreSnapshot={(snap) => {
                audioEngine.stopPlayback(true);
                setProject(snap);
                void audioEngine.preloadProjectSamples(snap);
              }}
            />
          </div>
        </>
      )}

      <InstrumentEditorModal
        track={editingTrack}
        onClose={() => setEditingInstrumentTrackId(null)}
        onUpdateInstrument={(trackId: string, instrument: InstrumentConfig, newName?: string) => {
          setProject((p) => ({
            ...p,
            tracks: p.tracks.map((t) =>
              t.id === trackId
                ? { ...t, instrument, ...(newName ? { name: newName } : {}) }
                : t
            ),
          }));
        }}
      />

      <ExportModal
        open={exportOpen}
        project={project}
        optimization={optimization}
        onClose={() => setExportOpen(false)}
        onSaveProjectJson={handleSaveProjectJson}
      />

      <SettingsModal
        open={settingsOpen}
        settings={studioSettings}
        optimization={optimization}
        onUpdateSettings={setStudioSettings}
        onClose={() => setSettingsOpen(false)}
      />

      <OnlineSongsHub
        open={onlineOpen}
        currentProject={project}
        defaultAuthorName={studioSettings.authorName}
        initialModerationLink={moderationLink}
        onClearModerationLink={() => setModerationLink(null)}
        onUpdateAuthorName={(name) =>
          setStudioSettings((s) => ({ ...s, authorName: name }))
        }
        onClose={() => setOnlineOpen(false)}
        onOpenProjectInStudio={(loadedProj) => {
          audioEngine.stopPlayback(true);
          setProject(loadedProj);
          setSelectedTrackId(loadedProj.tracks[0]?.id ?? null);
          setSelectedClipId(loadedProj.tracks[0]?.clips[0]?.id ?? null);
          setInMainMenu(false);
          setActiveTab('song');
          setOnlineOpen(false);
          void audioEngine.preloadProjectSamples(loadedProj);
        }}
      />
    </div>
  );
}
