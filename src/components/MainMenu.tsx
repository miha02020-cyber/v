import React, { useRef } from 'react';
import {
  ArrowRight,
  AudioLines,
  FolderOpen,
  Globe,
  Mic,
  Music,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  Waves,
} from 'lucide-react';
import type { DawProject } from '../types/daw';

export interface SavedProjectMeta {
  id: string;
  title: string;
  bpm: number;
  tracksCount: number;
  updatedAt: number;
  project: DawProject;
}

interface MainMenuProps {
  currentProject: DawProject;
  savedProjects: SavedProjectMeta[];
  onContinueProject: () => void;
  onSelectTemplate: (template: 'lofi' | 'synthwave' | 'trap' | 'empty') => void;
  onOpenSavedProject: (proj: DawProject) => void;
  onDeleteSavedProject: (id: string) => void;
  onImportProjectFile: (file: File) => void;
  onOpenBassStudio: () => void;
  onOpenVoiceStudio: () => void;
  onOpenGemini: () => void;
  onOpenOnlineSongs: () => void;
  onOpenSettings: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  currentProject,
  savedProjects,
  onContinueProject,
  onSelectTemplate,
  onOpenSavedProject,
  onDeleteSavedProject,
  onImportProjectFile,
  onOpenBassStudio,
  onOpenVoiceStudio,
  onOpenGemini,
  onOpenOnlineSongs,
  onOpenSettings,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="h-screen w-screen bg-[#0F1115] text-[#E6E9EF] overflow-y-auto flex flex-col">
      {/* Top Studio Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-8 py-3.5 border-b border-[#222731] bg-[#13161C]/95 backdrop-blur">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
            <Music className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-bold tracking-tight text-white truncate">
              LMMS Web Studio
            </div>
            <div className="text-[11px] text-[#8F98AA] hidden sm:block">
              Студія створення музики у браузері
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenOnlineSongs}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium bg-[#1C212A] hover:bg-[#252B37] border border-[#2C3340] text-sky-300 rounded"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Онлайн-пісні</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium bg-[#1C212A] hover:bg-[#252B37] border border-[#2C3340] text-[#D5DCE8] rounded"
            title="Налаштування"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Налаштування</span>
          </button>

          <button
            type="button"
            onClick={onContinueProject}
            className="flex items-center gap-1.5 px-3 sm:px-4 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#0A0E0C] rounded"
          >
            У студію
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {/* Hero: Current Active Track */}
        <section className="p-5 sm:p-6 bg-[#14171D] border border-[#252A34] rounded-lg space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                Поточний проєкт
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-white break-words">
                {currentProject.title}
              </h1>
              <div className="text-xs text-[#9AA3B5] font-mono-tabular">
                {currentProject.bpm} BPM · {currentProject.tracks.length} доріжок ·{' '}
                {currentProject.totalBars} тактів
              </div>
            </div>

            <button
              type="button"
              onClick={onContinueProject}
              className="flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#0A0E0C] rounded shrink-0"
            >
              Продовжити роботу
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Clear Quick Studio Shortcuts */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-4 border-t border-[#202530]">
            <button
              type="button"
              onClick={onOpenBassStudio}
              className="flex items-center gap-2.5 p-3 bg-[#101318] hover:bg-[#191E28] border border-[#242A36] rounded text-left transition-colors"
            >
              <AudioLines className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">Бас-студія</div>
                <div className="text-[11px] text-[#7E8799] truncate">808, саб, грув</div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenVoiceStudio}
              className="flex items-center gap-2.5 p-3 bg-[#101318] hover:bg-[#191E28] border border-[#242A36] rounded text-left transition-colors"
            >
              <Mic className="w-4 h-4 text-red-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">Голос / MP3</div>
                <div className="text-[11px] text-[#7E8799] truncate">Запис та ефекти</div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenGemini}
              className="flex items-center gap-2.5 p-3 bg-[#101318] hover:bg-[#191E28] border border-[#242A36] rounded text-left transition-colors"
            >
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">ШІ-Продюсер</div>
                <div className="text-[11px] text-[#7E8799] truncate">Gemini / GPT / Qwen</div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenOnlineSongs}
              className="flex items-center gap-2.5 p-3 bg-[#101318] hover:bg-[#191E28] border border-[#242A36] rounded text-left transition-colors"
            >
              <Globe className="w-4 h-4 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">Онлайн-пісні</div>
                <div className="text-[11px] text-[#7E8799] truncate">Викласти і послухати</div>
              </div>
            </button>
          </div>
        </section>

        {/* Quick Start Templates */}
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Новий трек із шаблону</h2>
              <p className="text-xs text-[#7E8799]">
                Оберіть готовий стиль або почніть із чистого аркуша
              </p>
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#181C24] hover:bg-[#212733] border border-[#2A313E] rounded text-[#D5DCE8]"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Відкрити .lmms.json
            </button>
            <input
              ref={fileRef}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => onSelectTemplate('empty')}
              className="text-left p-4 bg-[#14171D] hover:bg-[#1A1E27] border border-[#252A34] hover:border-emerald-500/50 rounded-lg transition-colors space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Порожній трек</span>
                <Plus className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-xs text-[#8F98AA] leading-relaxed">
                Чистий старт: базові барабани + синтезатор (120 BPM).
              </p>
            </button>

            <button
              type="button"
              onClick={() => onSelectTemplate('lofi')}
              className="text-left p-4 bg-[#14171D] hover:bg-[#1A1E27] border border-[#252A34] hover:border-emerald-500/50 rounded-lg transition-colors space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Lo-Fi Київ</span>
                <Music className="w-4 h-4 text-amber-400" />
              </div>
              <p className="text-xs text-[#8F98AA] leading-relaxed">
                Живий рояль, м’який саб-бас та вінтажний біт (92 BPM).
              </p>
            </button>

            <button
              type="button"
              onClick={() => onSelectTemplate('synthwave')}
              className="text-left p-4 bg-[#14171D] hover:bg-[#1A1E27] border border-[#252A34] hover:border-emerald-500/50 rounded-lg transition-colors space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Synthwave Ніч</span>
                <Waves className="w-4 h-4 text-sky-400" />
              </div>
              <p className="text-xs text-[#8F98AA] leading-relaxed">
                Барабани 80-х, FM-арпеджіо та ретро пади (118 BPM).
              </p>
            </button>

            <button
              type="button"
              onClick={() => onSelectTemplate('trap')}
              className="text-left p-4 bg-[#14171D] hover:bg-[#1A1E27] border border-[#252A34] hover:border-emerald-500/50 rounded-lg transition-colors space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Trap / 808 Бас</span>
                <AudioLines className="w-4 h-4 text-purple-400" />
              </div>
              <p className="text-xs text-[#8F98AA] leading-relaxed">
                Потужна 808 басова лінія, хрусткий біт і темний синт (136 BPM).
              </p>
            </button>
          </div>
        </section>

        {/* Saved Browser Projects */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Збережені проєкти</h2>
          {savedProjects.length === 0 ? (
            <div className="p-5 bg-[#14171D] border border-[#252A34] rounded-lg text-xs text-[#7E8799]">
              Поки що немає збережених проєктів. Натисніть «Файл → Зберегти в головне меню» у
              студії або працюйте з поточним треком — він зберігається автоматично.
            </div>
          ) : (
            <div className="divide-y divide-[#202530] bg-[#14171D] border border-[#252A34] rounded-lg overflow-hidden">
              {savedProjects.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#191D26]"
                >
                  <button
                    type="button"
                    onClick={() => onOpenSavedProject(item.project)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="text-sm font-medium text-white truncate">{item.title}</div>
                    <div className="text-xs text-[#8F98AA] font-mono-tabular">
                      {item.bpm} BPM · {item.tracksCount} доріжок ·{' '}
                      {new Date(item.updatedAt).toLocaleString('uk-UA')}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenSavedProject(item.project)}
                      className="px-3 py-1.5 text-xs font-medium bg-[#222732] hover:bg-emerald-500 hover:text-black text-white rounded"
                    >
                      Відкрити
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedProject(item.id)}
                      className="p-1.5 text-[#7E8799] hover:text-red-400 rounded"
                      aria-label="Видалити збережений проєкт"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
