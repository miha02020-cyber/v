import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Cpu,
  Download,
  FolderOpen,
  Globe,
  Home,
  Layers,
  Library,
  Mic,
  Music2,
  Piano,
  Play,
  Repeat,
  Save,
  Settings,
  Sliders,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { useIsPlaying } from '../hooks/usePlaybackStep';
import type { DawProject, OptimizationSettings, WorkspaceTab } from '../types/daw';

interface TopTransportBarProps {
  project: DawProject;
  activeTab: WorkspaceTab;
  metronome: boolean;
  optimization: OptimizationSettings;
  geminiOpen: boolean;
  onGoMainMenu: () => void;
  onChangeTab: (tab: WorkspaceTab) => void;
  onOpenMobileBrowser: () => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  onToggleGemini: () => void;
  onUpdateProject: (updater: (p: DawProject) => DawProject) => void;
  onOpenExport: () => void;
  onOpenOnlineSongs: () => void;
  onOpenSettings: () => void;
  onSaveToBrowserList: () => void;
  onSaveProjectFile: () => void;
  onImportProjectFile: (file: File) => void;
}

const TransportClock: React.FC<{ bpm: number; stepsPerBar: number }> = ({
  bpm,
  stepsPerBar,
}) => {
  const posRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const updateDom = (step: number) => {
      if (posRef.current) {
        const bar = Math.floor(step / stepsPerBar) + 1;
        const beat = Math.floor((step % stepsPerBar) / 4) + 1;
        const sixteenth = (step % 4) + 1;
        posRef.current.textContent = `${String(bar).padStart(3, '0')}:${String(beat).padStart(2, '0')}:${String(sixteenth).padStart(2, '0')}`;
      }
      if (timeRef.current) {
        const totalSec = (step * 60) / bpm / 4;
        const mins = Math.floor(totalSec / 60);
        const secs = (totalSec % 60).toFixed(1).padStart(4, '0');
        timeRef.current.textContent = `${String(mins).padStart(2, '0')}:${secs}`;
      }
    };
    updateDom(audioEngine.getCurrentStep());
    return audioEngine.subscribeStep((step) => updateDom(step));
  }, [bpm, stepsPerBar]);

  return (
    <div className="flex items-center gap-1.5 bg-[#0B0D11] border border-[#242934] rounded px-2 sm:px-3 py-1 font-mono-tabular">
      <span ref={posRef} className="text-xs sm:text-sm font-semibold text-emerald-400">
        001:01:01
      </span>
      <span className="hidden sm:inline text-[#3C4454]" aria-hidden="true">/</span>
      <span ref={timeRef} className="hidden sm:inline text-xs text-[#8F98AA]">
        00:00.0
      </span>
    </div>
  );
};

const MasterPeakMeter: React.FC<{ isPlaying: boolean; optimization: OptimizationSettings }> = ({
  isPlaying,
  optimization,
}) => {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!isPlaying) {
      if (bar) {
        bar.style.transform = 'scaleX(0)';
      }
      return;
    }
    const fps = optimization.ecoMode ? 12 : Math.min(24, optimization.meterFps);
    const intervalMs = Math.round(1000 / fps);
    const id = window.setInterval(() => {
      if (document.hidden || !barRef.current) return;
      const peak = audioEngine.getPeakLevel();
      const ratio = Math.min(1, peak * 1.15);
      barRef.current.style.transform = `scaleX(${ratio.toFixed(3)})`;
      barRef.current.style.backgroundColor =
        peak > 0.88 ? '#EF4444' : peak > 0.65 ? '#F59E0B' : '#10B981';
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, optimization.ecoMode, optimization.meterFps]);

  return (
    <div className="w-20 h-2 bg-[#0B0D11] border border-[#242934] rounded overflow-hidden">
      <div
        ref={barRef}
        className="h-full w-full origin-left bg-emerald-500 will-change-transform"
        style={{ transform: 'scaleX(0)' }}
      />
    </div>
  );
};

const VoicesCounter: React.FC<{ maxVoices: number }> = ({ maxVoices }) => {
  const countRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let last = -1;
    const update = (count: number) => {
      if (count === last || !countRef.current) return;
      last = count;
      countRef.current.textContent = `Голоси: ${count}/${maxVoices}`;
    };
    update(0);
    return audioEngine.subscribeVoices(update);
  }, [maxVoices]);

  return (
    <div className="hidden xl:flex items-center gap-2 text-xs text-[#8F98AA] font-mono-tabular">
      <Cpu className="w-3.5 h-3.5 text-[#6D778B]" />
      <span ref={countRef}>Голоси: 0/{maxVoices}</span>
    </div>
  );
};

export const TopTransportBar: React.FC<TopTransportBarProps> = ({
  project,
  activeTab,
  metronome,
  optimization,
  geminiOpen,
  onGoMainMenu,
  onChangeTab,
  onOpenMobileBrowser,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onToggleMetronome,
  onToggleGemini,
  onUpdateProject,
  onOpenExport,
  onOpenOnlineSongs,
  onOpenSettings,
  onSaveToBrowserList,
  onSaveProjectFile,
  onImportProjectFile,
}) => {
  const isPlaying = useIsPlaying();
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stepsPerBar = project.beatsPerBar === 3 ? 12 : project.beatsPerBar === 6 ? 12 : 16;

  const studioTabs = [
    { id: 'song', label: 'Пісня', icon: Layers },
    { id: 'beat', label: 'Біт і Бас', icon: Music2 },
    { id: 'bass', label: 'Бас', icon: AudioLines },
    { id: 'piano', label: 'Піано-ролл', icon: Piano },
    { id: 'voice', label: 'Голос', icon: Mic },
    { id: 'mixer', label: 'Мікшер', icon: Sliders },
  ] as const;

  return (
    <header className="shrink-0 bg-[#12161F] border-b border-[#252E3E] select-none">
      {/* Row 1: Brand/Menu + Desktop Tabs + Primary Actions */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 min-h-[52px] py-1.5 border-b border-[#1D2432]">
        {/* Left: Menu + Project Name + File */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onGoMainMenu}
            title="Повернутися у головне меню"
            className="flex items-center gap-1.5 px-3 py-2 text-xs sm:text-[13px] font-semibold bg-[#1B212E] hover:bg-[#252D3D] border border-[#303A4D] text-[#EFF3FA] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Home className="w-4 h-4 text-emerald-400" />
            <span className="hidden sm:inline">Меню</span>
          </button>

          <input
            type="text"
            value={project.title}
            onChange={(e) =>
              onUpdateProject((p) => ({ ...p, title: e.target.value }))
            }
            aria-label="Назва проєкту"
            className="hidden sm:block bg-[#0D1017] text-[13px] font-semibold text-white focus:outline-none border border-[#242C3B] focus:border-emerald-500/60 rounded-md px-2.5 py-1.5 w-32 md:w-44 truncate"
          />

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-[#A9B2C3] hover:text-white bg-[#1C2028] hover:bg-[#232833] border border-[#2B313D] rounded whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Файл</span>
            </button>
            {menuOpen && (
              <div
                className="absolute left-0 top-full mt-1 w-56 bg-[#181B22] border border-[#2C3340] rounded-lg shadow-xl py-1 z-50"
                onMouseLeave={() => setMenuOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSaveToBrowserList();
                    setSavedToast(true);
                    setTimeout(() => setSavedToast(false), 1800);
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs text-emerald-400 hover:bg-[#232833]"
                >
                  <Save className="w-3.5 h-3.5" />
                  Зберегти в головне меню
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSaveProjectFile();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs text-[#D5DCE8] hover:bg-[#232833]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Завантажити файл (.lmms.json)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    fileInputRef.current?.click();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs text-[#D5DCE8] hover:bg-[#232833]"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Відкрити файл (.json)
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportProjectFile(file);
                e.target.value = '';
              }}
            />
          </div>

          {/* Mobile & Tablet Sound Library Trigger */}
          <button
            type="button"
            onClick={onOpenMobileBrowser}
            className="lg:hidden flex items-center gap-1 px-2 py-1.5 text-xs font-medium bg-[#1C2029] hover:bg-[#252B37] border border-[#2D3442] text-emerald-300 rounded whitespace-nowrap shrink-0"
          >
            <Library className="w-3.5 h-3.5" />
            Звуки
          </button>

          {savedToast && (
            <span className="text-[11px] text-emerald-400 whitespace-nowrap">Збережено</span>
          )}
        </div>

        {/* Center (Desktop xl+): Workspace Tabs */}
        <nav className="hidden xl:flex items-center gap-1 bg-[#0B0E14] p-1 rounded-md border border-[#242C3B]">
          {studioTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-emerald-500 text-[#09100C]'
                    : 'text-[#A0AAC0] hover:text-white hover:bg-[#19202D]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Right: Online + Settings + AI + Export CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenOnlineSongs}
            title="Онлайн-пісні спільноти"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs sm:text-[13px] font-semibold bg-[#1B212E] hover:bg-[#252D3D] border border-[#303A4D] text-sky-300 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="w-4 h-4" />
            <span className="hidden md:inline">Онлайн</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Налаштування студії"
            className="p-2 text-[#B5BFD4] hover:text-white bg-[#1B212E] hover:bg-[#252D3D] border border-[#303A4D] rounded-md transition-colors shrink-0"
            aria-label="Налаштування"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleGemini}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs sm:text-[13px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              geminiOpen
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                : 'bg-[#1B212E] text-[#E6ECF7] hover:text-white border-[#303A4D]'
            }`}
          >
            <Sparkles className="w-4 h-4 text-emerald-400" />
            ШІ
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            className="flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs sm:text-[13px] font-bold text-[#09100C] bg-emerald-500 hover:bg-emerald-400 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Експорт
          </button>
        </div>
      </div>

      {/* Mobile / Tablet Scrollable Tabs Row (shown below xl) */}
      <nav className="xl:hidden flex items-center gap-1.5 px-3 py-1.5 bg-[#0D1017] border-b border-[#1D2432] overflow-x-auto no-scrollbar">
        {studioTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs sm:text-[13px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-emerald-500 text-[#09100C]'
                  : 'bg-[#151A24] text-[#A0AAC0] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Transport Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-4 py-2 bg-[#10141C]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            title="Пуск / Пауза (Space)"
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-[13px] font-bold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              isPlaying
                ? 'bg-emerald-500 text-[#09100C] border-emerald-400'
                : 'bg-[#1D2432] text-white hover:bg-[#273042] border-[#323D52]'
            }`}
          >
            <Play className="w-4 h-4 fill-current" />
            {isPlaying ? 'Грає' : 'Старт'}
          </button>

          <button
            type="button"
            onClick={onStop}
            title="Стоп"
            className="flex items-center gap-1.5 px-3 py-2 text-xs sm:text-[13px] font-medium bg-[#1D2432] text-[#D5DDEC] hover:text-white hover:bg-[#273042] border border-[#323D52] rounded-md whitespace-nowrap shrink-0"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span className="hidden sm:inline">Стоп</span>
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs sm:text-[13px] font-medium rounded-md border whitespace-nowrap shrink-0 ${
              project.loopEnabled
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/45'
                : 'bg-[#1D2432] text-[#98A3B8] hover:text-white border-[#323D52]'
            }`}
          >
            <Repeat className="w-4 h-4" />
            <span className="hidden sm:inline">Петля</span>
          </button>

          <button
            type="button"
            onClick={onToggleMetronome}
            className={`px-3 py-2 text-xs sm:text-[13px] font-medium rounded-md border whitespace-nowrap shrink-0 ${
              metronome
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/45'
                : 'bg-[#1D2432] text-[#98A3B8] hover:text-white border-[#323D52]'
            }`}
          >
            Метр.
          </button>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <TransportClock bpm={project.bpm} stepsPerBar={stepsPerBar} />

          <div className="flex items-center gap-1 bg-[#191D25] border border-[#282E3A] rounded px-2 py-0.5">
            <span className="text-[10px] sm:text-[11px] text-[#8F98AA]">BPM</span>
            <input
              type="number"
              min={40}
              max={240}
              value={project.bpm}
              onChange={(e) => {
                const val = Math.max(40, Math.min(240, Number(e.target.value) || 120));
                onUpdateProject((p) => ({ ...p, bpm: val }));
              }}
              className="w-10 sm:w-12 bg-transparent text-xs font-mono-tabular font-semibold text-white text-center focus:outline-none"
            />
          </div>

          <select
            value={project.beatsPerBar}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                beatsPerBar: Number(e.target.value) as 4 | 3 | 6,
              }))
            }
            aria-label="Розмір такту"
            className="hidden sm:block bg-[#191D25] border border-[#282E3A] rounded px-2 py-1 text-xs font-mono-tabular text-[#D5DCE8] focus:outline-none"
          >
            <option value={4}>4/4</option>
            <option value={3}>3/4</option>
            <option value={6}>6/8</option>
          </select>
        </div>

        <div className="hidden md:flex items-center gap-4">
          <VoicesCounter
            maxVoices={
              optimization.ecoMode
                ? Math.max(24, optimization.maxVoices)
                : Math.max(36, optimization.maxVoices)
            }
          />

          <div className="flex items-center gap-2">
            <Volume2 className="w-3.5 h-3.5 text-[#8F98AA]" />
            <input
              type="range"
              min={0}
              max={1.3}
              step={0.01}
              value={project.masterVolume}
              onChange={(e) =>
                onUpdateProject((p) => ({ ...p, masterVolume: Number(e.target.value) }))
              }
              className="studio-slider w-20"
              aria-label="Загальна гучність"
            />
            <MasterPeakMeter isPlaying={isPlaying} optimization={optimization} />
          </div>
        </div>
      </div>
    </header>
  );
};
