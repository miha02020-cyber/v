import React, { useEffect, useState } from 'react';
import { Cpu, HardDrive, Settings, Sparkles, Trash2, Volume2, X } from 'lucide-react';
import { sampleCache } from '../audio/sampleCache';
import type {
  AiProviderId,
  OptimizationSettings,
  StudioSettings,
} from '../types/daw';

interface SettingsModalProps {
  open: boolean;
  settings: StudioSettings;
  optimization: OptimizationSettings;
  onUpdateSettings: (next: StudioSettings) => void;
  onClose: () => void;
}

const AI_OPTIONS: Array<{ id: AiProviderId; label: string }> = [
  { id: 'gemini-flash', label: 'Gemini 4 Flash (розумний + авто-резерв)' },
  { id: 'gemini-lite', label: 'Gemini 3.5 Lite (максимальна стабільність)' },
  { id: 'chatgpt', label: 'ChatGPT (GPT-4o mini)' },
  { id: 'qwen', label: 'Qwen 2.5 (Alibaba / Gwen)' },
  { id: 'claude', label: 'Claude 3.5 Sonnet (Anthropic)' },
  { id: 'deepseek', label: 'DeepSeek Chat' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  optimization,
  onUpdateSettings,
  onClose,
}) => {
  const [cacheStats, setCacheStats] = useState(() => sampleCache.getStats());
  const [clearedToast, setClearedToast] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCacheStats(sampleCache.getStats());
    return sampleCache.subscribe(() => {
      setCacheStats(sampleCache.getStats());
    });
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#14171D] border border-[#2A303D] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#222731] bg-[#171B23]">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Налаштування студії</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8F98AA] hover:text-white rounded"
            aria-label="Закрити налаштування"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {/* Author Nickname (No registration needed) */}
          <div className="space-y-1.5">
            <label className="block text-[#D5DCE8] font-medium">
              Ваш нікнейм (без реєстрації, для онлайн-треків)
            </label>
            <input
              type="text"
              maxLength={40}
              value={settings.authorName}
              onChange={(e) =>
                onUpdateSettings({ ...settings, authorName: e.target.value })
              }
              placeholder="Наприклад: DJ Тарас"
              className="w-full bg-[#0F1115] border border-[#2A313E] rounded px-3 py-2 text-xs text-white placeholder-[#687184] focus:outline-none focus:border-emerald-500/60"
            />
            <p className="text-[11px] text-[#7E8799]">
              Реєстрація та пошта не потрібні — просто впишіть свій нікнейм.
            </p>
          </div>

          {/* Default AI Provider */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[#D5DCE8] font-medium">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              Модель ШІ-продюсера за замовчуванням
            </label>
            <select
              value={settings.defaultAiProvider}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  defaultAiProvider: e.target.value as AiProviderId,
                })
              }
              className="w-full bg-[#0F1115] border border-[#2A313E] rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/60"
            >
              {AI_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#7E8799]">
              Gemini працює одразу. Щоб користуватися ChatGPT, Qwen, Claude чи DeepSeek,
              потрібно додати відповідний секрет у панелі проєкту Settings → Secrets.
            </p>
          </div>

          {/* Metronome Volume */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[#D5DCE8] font-medium">
                <Volume2 className="w-3.5 h-3.5 text-[#8F98AA]" />
                Гучність метронома
              </span>
              <span className="font-mono-tabular text-emerald-400">
                {Math.round(settings.metronomeVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.5}
              step={0.05}
              value={settings.metronomeVolume}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  metronomeVolume: Number(e.target.value),
                })
              }
              className="studio-slider w-full"
            />
          </div>

          {/* Internet Sample Cache */}
          <div className="p-3.5 bg-[#101318] border border-[#232833] rounded-lg flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[#E6E9EF] font-medium">
                <HardDrive className="w-3.5 h-3.5 text-sky-400" />
                Кеш інтернет-звуків
              </div>
              <div className="text-[11px] text-[#8F98AA] font-mono-tabular">
                У пам’яті: {cacheStats.count} семплів (~{cacheStats.approxMb} МБ)
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                await sampleCache.clearAll();
                setClearedToast(true);
                setTimeout(() => setClearedToast(false), 1800);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1C212A] hover:bg-red-500/15 hover:text-red-300 border border-[#2C3340] rounded text-[#CBD2DF] transition-colors shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {clearedToast ? 'Очищено' : 'Очистити кеш'}
            </button>
          </div>

          {/* Read-only Automatic Optimization Info */}
          <div className="p-3.5 bg-[#101318] border border-[#232833] rounded-lg space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[#E6E9EF] font-medium">
                <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                Автоматична оптимізація пристрою
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                  optimization.ecoMode
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                {optimization.ecoMode ? 'Еко-режим (авто)' : 'Стандарт (авто)'}
              </span>
            </div>
            <div className="text-[11px] text-[#8F98AA] font-mono-tabular">
              Максимум голосів: {optimization.maxVoices} · Аудіобуфер: {optimization.lookaheadMs} мс · Індикатори: {optimization.meterFps} FPS
            </div>
            <p className="text-[11px] text-[#6D778B]">
              Налаштовується автоматично під процесор, пам’ять і сенсорний екран вашого пристрою.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#222731] bg-[#171B23] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#0A0E0C] rounded"
          >
            Готово
          </button>
        </div>
      </div>
    </div>
  );
};
