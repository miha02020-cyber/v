import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  FileAudio,
  Link2,
  Loader2,
  Plus,
  Search,
  Sliders,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { sampleCache } from '../audio/sampleCache';
import { ONLINE_MULTI_INSTRUMENTS, ONLINE_SOUNDS } from '../data/onlineSounds';
import { FX_PLUGIN_META, INSTRUMENT_PLUGIN_META } from '../data/pluginPresets';
import type {
  FxPluginType,
  InstrumentPluginType,
  MultiInstrumentDef,
  OnlineSoundItem,
} from '../types/daw';

interface SoundBrowserProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onAddInstrumentTrack: (type: InstrumentPluginType, label?: string) => void;
  onAddMultiSamplerTrack: (inst: MultiInstrumentDef) => void;
  onAddSamplerTrack: (sound: { id: string; name: string; url: string }) => void;
  onAddToBeatRow: (sound: { id: string; name: string; url: string }) => void;
  onAddFxToSelectedChannel: (fxType: FxPluginType) => void;
}

type BrowserTab = 'online' | 'instruments' | 'fx' | 'custom';

export const SoundBrowser: React.FC<SoundBrowserProps> = ({
  mobileOpen = false,
  onCloseMobile,
  onAddInstrumentTrack,
  onAddMultiSamplerTrack,
  onAddSamplerTrack,
  onAddToBeatRow,
  onAddFxToSelectedChannel,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<BrowserTab>('online');
  const [category, setCategory] = useState<'all' | 'multi' | 'bass' | 'drums' | 'synth' | 'loops' | 'fx' | 'ir'>('all');
  const [query, setQuery] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customName, setCustomName] = useState('');
  const [customError, setCustomError] = useState('');
  const [customSounds, setCustomSounds] = useState<OnlineSoundItem[]>([]);
  const [, setCacheTick] = useState(0);
  const localFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return sampleCache.subscribe(() => setCacheTick((t) => t + 1));
  }, []);

  const filteredSounds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ONLINE_SOUNDS.filter((s) => {
      if (category !== 'all' && category !== 'multi' && s.category !== category) return false;
      if (category === 'multi') return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.subcategory.toLowerCase().includes(q) ||
        s.tags.some((t) => t.includes(q))
      );
    });
  }, [category, query]);

  const filteredMulti = useMemo(() => {
    if (category !== 'all' && category !== 'multi') return [];
    const q = query.trim().toLowerCase();
    if (!q) return ONLINE_MULTI_INSTRUMENTS;
    return ONLINE_MULTI_INSTRUMENTS.filter(
      (m) => m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
    );
  }, [category, query]);

  const handlePreviewSound = async (url: string) => {
    await audioEngine.previewUrl(url);
  };

  const handlePreviewMulti = async (inst: MultiInstrumentDef) => {
    const middle = inst.notes[Math.floor(inst.notes.length / 2)] || inst.notes[0];
    await audioEngine.previewUrl(`${inst.baseUrl}/${middle}.mp3`);
  };

  const handleAddCustomUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomError('');
    const trimmed = customUrl.trim();
    if (!trimmed) return;
    try {
      new URL(trimmed);
    } catch {
      setCustomError('Введіть коректне URL-посилання (https://...)');
      return;
    }

    const ctx = audioEngine.getContext();
    const buf = await sampleCache.getOrLoad(trimmed, ctx);
    if (!buf) {
      setCustomError('Не вдалося завантажити або декодувати аудіо за цим посиланням.');
      return;
    }

    const item: OnlineSoundItem = {
      id: `custom-${Date.now()}`,
      name: customName.trim() || trimmed.split('/').pop() || 'Онлайн-звук',
      category: 'synth',
      subcategory: 'Мої онлайн-звуки',
      url: trimmed,
      tags: ['custom'],
    };
    setCustomSounds((prev) => [item, ...prev]);
    setCustomUrl('');
    setCustomName('');
  };

  const handleUploadLocalFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const ctx = audioEngine.getContext();
    for (const file of Array.from(files)) {
      try {
        const arr = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        const virtualUrl = `local://${Date.now()}-${file.name}`;
        sampleCache.registerLocalBuffer(virtualUrl, decoded, arr);
        const item: OnlineSoundItem = {
          id: `local-${Date.now()}-${Math.random()}`,
          name: file.name.replace(/\.[^/.]+$/, ''),
          category: 'synth',
          subcategory: 'Локальні файли',
          url: virtualUrl,
          tags: ['local'],
        };
        setCustomSounds((prev) => [item, ...prev]);
      } catch {
        setCustomError(`Файл ${file.name} не підтримується.`);
      }
    }
  };

  if (collapsed && !mobileOpen) {
    return (
      <aside className="hidden lg:flex w-10 shrink-0 bg-[#14171D] border-r border-[#252A34] flex-col items-center py-3">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Розгорнути бібліотеку звуків та плагінів"
          className="p-1.5 text-[#9AA3B5] hover:text-white hover:bg-[#202530] rounded"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </aside>
    );
  }

  return (
    <>
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
        />
      )}
      <aside
        className={`${
          mobileOpen
            ? 'fixed inset-y-0 left-0 z-50 flex w-[88vw] max-w-[360px] shadow-2xl'
            : 'hidden lg:flex w-80 shrink-0'
        } bg-[#12161F] border-r border-[#252D3D] flex-col h-full overflow-hidden`}
      >
      {/* Header + Collapse */}
      <div className="flex items-center justify-between px-3.5 py-3 border-b border-[#222936]">
        <span className="text-[13px] font-semibold text-white">Бібліотека і Плагіни</span>
        <div className="flex items-center gap-1">
          {mobileOpen && onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden p-2 text-[#8F98AA] hover:text-white rounded-md"
              aria-label="Закрити бібліотеку"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Згорнути панель"
            className="hidden lg:block p-1.5 text-[#8F98AA] hover:text-white rounded-md"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Browser Tabs */}
      <div className="grid grid-cols-4 gap-1.5 p-2 bg-[#0B0E14] border-b border-[#222936]">
        {(
          [
            { id: 'online', label: 'Звуки' },
            { id: 'instruments', label: 'Синти' },
            { id: 'fx', label: 'FX' },
            { id: 'custom', label: 'Свої' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-2 text-xs font-semibold rounded-md transition-colors ${
              tab === t.id
                ? 'bg-[#212836] text-white'
                : 'text-[#8F98AA] hover:text-[#D5DCE8]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab: Online Downloaded Sounds */}
      {tab === 'online' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 space-y-2.5 border-b border-[#222936]">
            <div className="relative">
              <Search className="w-4 h-4 text-[#707A8E] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Пошук звуків з мережі..."
                className="w-full bg-[#0B0E14] border border-[#2A3343] rounded-md pl-9 pr-3 py-2 text-[13px] text-white placeholder-[#687184] focus:outline-none focus:border-emerald-500/60"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'Всі' },
                  { id: 'bass', label: 'Бас' },
                  { id: 'multi', label: 'Інструменти' },
                  { id: 'drums', label: 'Ударні' },
                  { id: 'synth', label: 'Семпли' },
                  { id: 'loops', label: 'Лупи' },
                  { id: 'fx', label: 'SFX' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    category === c.id
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-[#191E28] text-[#949EB1] border-[#273040] hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#1D2330]">
            {/* Multi-sampled online chromatic instruments */}
            {filteredMulti.length > 0 && (
              <div className="py-1">
                <div className="px-3.5 py-2 text-xs font-semibold text-[#9AA3B5] flex items-center gap-1.5">
                  <CloudDownload className="w-4 h-4 text-emerald-400" />
                  Мультисемпловані інструменти (CDN)
                </div>
                {filteredMulti.map((inst) => (
                  <div
                    key={inst.id}
                    className="group flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-[46px] hover:bg-[#1A202B]"
                  >
                    <button
                      type="button"
                      onClick={() => void handlePreviewMulti(inst)}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                      title="Прослухати інструмент"
                    >
                      <Volume2 className="w-4 h-4 text-[#758096] group-hover:text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#E8ECF4] truncate">{inst.name}</div>
                        <div className="text-[11px] text-[#7D879B]">{inst.category} · {inst.notes.length} нот</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onAddMultiSamplerTrack(inst);
                        onCloseMobile?.();
                      }}
                      title="Додати як доріжку (без авто-звуку)"
                      className="px-3 py-1.5 text-xs font-semibold bg-[#222938] hover:bg-emerald-500 hover:text-[#0A0E0C] text-[#D7DFEC] rounded-md transition-colors shrink-0"
                    >
                      + Трек
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* One-shots, Drum Kits, Loops, FX */}
            {filteredSounds.slice(0, 260).map((sound) => {
              const cached = sampleCache.hasCached(sound.url);
              const loading = sampleCache.isLoading(sound.url);
              return (
                <div
                  key={sound.id}
                  className="group flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-[46px] hover:bg-[#1A202B]"
                >
                  <button
                    type="button"
                    onClick={() => void handlePreviewSound(sound.url)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                    title="Завантажити і прослухати з інтернету"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                    ) : (
                      <Volume2
                        className={`w-4 h-4 shrink-0 ${
                          cached ? 'text-emerald-400' : 'text-[#6D778B] group-hover:text-white'
                        }`}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-[13px] text-[#E2E6F0] truncate">{sound.name}</div>
                      <div className="text-[11px] text-[#7D879B] truncate">
                        {sound.subcategory} {cached ? '· У кеші' : '· Інтернет'}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onAddToBeatRow(sound);
                        onCloseMobile?.();
                      }}
                      title="Додати в Біт-секвенсер"
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#1F2532] hover:bg-amber-500 hover:text-black text-[#CBD4E2] rounded-md"
                    >
                      + Біт
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onAddSamplerTrack(sound);
                        onCloseMobile?.();
                      }}
                      title="Додати як семплер-трек"
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#1F2532] hover:bg-emerald-500 hover:text-black text-[#CBD4E2] rounded-md"
                    >
                      + Трек
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab: Instrument Plugins */}
      {tab === 'instruments' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          <p className="text-xs text-[#8F98AA] px-1">
            Натисніть на синтезатор або семплер, щоб додати нову доріжку:
          </p>
          {INSTRUMENT_PLUGIN_META.map((plug) => (
            <button
              key={plug.type}
              type="button"
              onClick={() => {
                onAddInstrumentTrack(plug.type, plug.name);
                onCloseMobile?.();
              }}
              className="w-full text-left p-3.5 bg-[#181D27] hover:bg-[#202735] border border-[#273040] hover:border-emerald-500/40 rounded-lg transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  {plug.name}
                </span>
                <span className="text-[11px] text-[#8F98AA]">CPU: {plug.cpuWeight}</span>
              </div>
              <p className="mt-1.5 text-xs text-[#8F98AA] leading-relaxed">{plug.shortDesc}</p>
            </button>
          ))}
        </div>
      )}

      {/* Tab: FX Plugins */}
      {tab === 'fx' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          <p className="text-xs text-[#8F98AA] px-1">
            Додає ефект на активний канал мікшера (або Master):
          </p>
          {FX_PLUGIN_META.map((fx) => (
            <button
              key={fx.type}
              type="button"
              onClick={() => {
                onAddFxToSelectedChannel(fx.type);
                onCloseMobile?.();
              }}
              className="w-full text-left p-3.5 bg-[#181D27] hover:bg-[#202735] border border-[#273040] hover:border-emerald-500/40 rounded-lg transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-amber-400" />
                  {fx.name}
                </span>
                <Plus className="w-4 h-4 text-[#8F98AA]" />
              </div>
              <p className="mt-1.5 text-xs text-[#8F98AA] leading-relaxed">{fx.shortDesc}</p>
            </button>
          ))}
        </div>
      )}

      {/* Tab: Custom URL or Local Audio Files */}
      {tab === 'custom' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <form onSubmit={handleAddCustomUrl} className="space-y-2">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-emerald-400" />
              Завантажити звук за URL
            </div>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Назва (необов’язково)"
              className="w-full bg-[#0F1115] border border-[#282E3A] rounded px-2.5 py-1.5 text-xs text-white placeholder-[#687184] focus:outline-none"
            />
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://.../sound.mp3 або .wav"
              className="w-full bg-[#0F1115] border border-[#282E3A] rounded px-2.5 py-1.5 text-xs text-white placeholder-[#687184] focus:outline-none"
            />
            {customError && <p className="text-[11px] text-red-400">{customError}</p>}
            <button
              type="submit"
              className="w-full py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#0A0E0C] rounded"
            >
              Завантажити і додати
            </button>
          </form>

          <div className="border-t border-[#222731] pt-3 space-y-2">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
              <FileAudio className="w-3.5 h-3.5 text-amber-400" />
              Або відкрити з диска (MP3 / WAV / OGG)
            </div>
            <button
              type="button"
              onClick={() => localFileRef.current?.click()}
              className="w-full py-2 text-xs font-medium bg-[#1C2029] hover:bg-[#242936] border border-[#2D3442] text-[#E6E9EF] rounded"
            >
              Обрати аудіофайли з ноутбука
            </button>
            <input
              ref={localFileRef}
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={(e) => void handleUploadLocalFiles(e.target.files)}
            />
          </div>

          {customSounds.length > 0 && (
            <div className="border-t border-[#222731] pt-3 space-y-1">
              <div className="text-[11px] font-semibold text-[#8F98AA]">Додані вами</div>
              {customSounds.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-1 py-1.5 px-2 bg-[#181C24] rounded border border-[#252B36]"
                >
                  <button
                    type="button"
                    onClick={() => void handlePreviewSound(s.url)}
                    className="text-xs text-white truncate text-left flex-1 hover:text-emerald-300"
                  >
                    {s.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddToBeatRow(s)}
                    className="px-1.5 py-0.5 text-[10px] bg-[#242A36] text-[#D5DCE8] hover:bg-amber-500 hover:text-black rounded"
                  >
                    + Біт
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddSamplerTrack(s)}
                    className="px-1.5 py-0.5 text-[10px] bg-[#242A36] text-[#D5DCE8] hover:bg-emerald-500 hover:text-black rounded"
                  >
                    + Трек
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </aside>
    </>
  );
};
