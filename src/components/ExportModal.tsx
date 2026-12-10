import React, { useState } from 'react';
import { Download, FileAudio, FileVideo, Loader2, X } from 'lucide-react';
import { renderAndExportProject, type ExportFormat } from '../audio/OfflineExporter';
import type { DawProject, OptimizationSettings } from '../types/daw';

interface ExportModalProps {
  open: boolean;
  project: DawProject;
  optimization: OptimizationSettings;
  onClose: () => void;
  onSaveProjectJson: () => void;
}

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  desc: string;
  kind: 'audio' | 'video';
}> = [
  { id: 'mp3', label: 'MP3', desc: 'Універсальний аудіоформат (128–320 kbps)', kind: 'audio' },
  { id: 'mp4', label: 'MP4', desc: 'Відео 720p з хвилею звуку для YouTube/TikTok', kind: 'video' },
  { id: 'wav', label: 'WAV', desc: 'Студійна якість без втрат (PCM 16-bit)', kind: 'audio' },
  { id: 'ogg', label: 'OGG', desc: 'Компактний відкритий формат Vorbis', kind: 'audio' },
  { id: 'flac', label: 'FLAC', desc: 'Стиснення без втрат якості', kind: 'audio' },
  { id: 'm4a', label: 'M4A (AAC)', desc: 'Висока якість для Apple / Android', kind: 'audio' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  project,
  optimization,
  onClose,
  onSaveProjectJson,
}) => {
  const [format, setFormat] = useState<ExportFormat>('mp3');
  const [mp3Bitrate, setMp3Bitrate] = useState<128 | 192 | 320>(192);
  const [sampleRate, setSampleRate] = useState<44100 | 22050>(
    optimization.ecoMode ? 22050 : 44100
  );
  const [range, setRange] = useState<'full' | 'loop'>('full');
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const handleExport = async () => {
    setExporting(true);
    setError('');
    setProgress(0);
    setStage('Підготовка...');

    try {
      const { blob, filename } = await renderAndExportProject(project, {
        format,
        mp3Bitrate,
        sampleRate,
        range,
        ecoMode: optimization.ecoMode,
        onProgress: (pct, text) => {
          setProgress(pct);
          setStage(text);
        },
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося експортувати файл');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-lg bg-[#15181F] border border-[#2C3340] rounded-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 bg-[#1A1E27] border-b border-[#262C37]">
          <div>
            <h2 className="text-sm font-semibold text-white">Експорт музики</h2>
            <p className="text-xs text-[#8F98AA]">
              Швидкий офлайн-рендеринг без навантаження реального часу
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="p-1.5 text-[#8F98AA] hover:text-white rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Format Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {FORMAT_OPTIONS.map((opt) => {
              const Icon = opt.kind === 'video' ? FileVideo : FileAudio;
              const active = format === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFormat(opt.id)}
                  className={`p-2.5 text-left rounded border transition-colors ${
                    active
                      ? 'bg-emerald-500/15 border-emerald-400 text-white'
                      : 'bg-[#101318] border-[#252A34] text-[#CBD2DF] hover:border-[#394252]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Icon className="w-3.5 h-3.5 text-emerald-400" />
                    {opt.label}
                  </div>
                  <div className="mt-1 text-[10px] text-[#8F98AA] leading-tight">{opt.desc}</div>
                </button>
              );
            })}
          </div>

          {/* Options */}
          <div className="grid grid-cols-2 gap-3 p-3 bg-[#101318] border border-[#242934] rounded">
            <div>
              <label className="block text-[11px] text-[#8F98AA] mb-1">Діапазон</label>
              <select
                value={range}
                onChange={(e) => setRange(e.target.value as 'full' | 'loop')}
                className="w-full bg-[#191D25] border border-[#2B3240] rounded px-2 py-1.5 text-xs text-white"
              >
                <option value="full">Уся пісня ({project.totalBars} тактів)</option>
                <option value="loop">
                  Тільки петля ({project.loopStartBar + 1}–{project.loopEndBar})
                </option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#8F98AA] mb-1">Частота дискретизації</label>
              <select
                value={sampleRate}
                onChange={(e) => setSampleRate(Number(e.target.value) as 44100 | 22050)}
                className="w-full bg-[#191D25] border border-[#2B3240] rounded px-2 py-1.5 text-xs text-white"
              >
                <option value={44100}>44100 Hz (Стандарт)</option>
                <option value={22050}>22050 Hz (Швидко для слабких ПК)</option>
              </select>
            </div>

            {format === 'mp3' && (
              <div className="col-span-2">
                <label className="block text-[11px] text-[#8F98AA] mb-1">Бітрейт MP3</label>
                <div className="flex gap-2">
                  {([128, 192, 320] as const).map((kbps) => (
                    <button
                      key={kbps}
                      type="button"
                      onClick={() => setMp3Bitrate(kbps)}
                      className={`flex-1 py-1 text-xs font-mono-tabular rounded border ${
                        mp3Bitrate === kbps
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-[#191D25] text-[#8F98AA] border-[#282E3A]'
                      }`}
                    >
                      {kbps} kbps
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {exporting && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#CBD2DF]">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  {stage}
                </span>
                <span className="font-mono-tabular">{progress}%</span>
              </div>
              <div className="w-full h-2 bg-[#0B0D11] rounded overflow-hidden">
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded p-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#242934]">
            <button
              type="button"
              onClick={onSaveProjectJson}
              className="px-3 py-2 text-xs font-medium text-[#CBD2DF] hover:text-white bg-[#1D222B] hover:bg-[#252C38] rounded"
            >
              Зберегти проєкт (.json)
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport()}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-[#0A0E0C] rounded"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? 'Експорт...' : `Завантажити .${format.toUpperCase()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
