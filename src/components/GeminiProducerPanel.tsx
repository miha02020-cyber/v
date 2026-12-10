import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, RotateCcw, Send, Sparkles, Wand2, X } from 'lucide-react';
import type {
  AiProviderId,
  DawProject,
  FxPluginType,
  InstrumentPluginType,
} from '../types/daw';

export interface GeminiMusicAction {
  type:
    | 'set_bpm'
    | 'add_track'
    | 'replace_track_notes'
    | 'add_notes_to_track'
    | 'update_track'
    | 'remove_track'
    | 'update_beat_row'
    | 'add_fx'
    | 'update_mixer_channel';
  label: string;
  bpm?: number;
  swing?: number;
  trackId?: string;
  trackName?: string;
  instrumentType?: InstrumentPluginType;
  multiInstrumentId?: string;
  mixerChannelId?: string;
  volume?: number;
  pan?: number;
  mute?: boolean;
  filterCutoff?: number;
  release?: number;
  fxType?: FxPluginType;
  rowIndex?: number;
  steps?: boolean[];
  notes?: Array<{
    pitch: number;
    startStep: number;
    durationSteps: number;
    velocity?: number;
  }>;
}

interface ProviderInfo {
  id: AiProviderId;
  label: string;
  subtitle: string;
  configured: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  providerLabel?: string;
  isError?: boolean;
  actions?: GeminiMusicAction[];
  applied?: boolean;
  reverted?: boolean;
  snapshotBefore?: DawProject;
}

interface GeminiProducerPanelProps {
  open: boolean;
  project: DawProject;
  selectedTrackId?: string | null;
  defaultProvider?: AiProviderId;
  onClose: () => void;
  onApplyActions: (actions: GeminiMusicAction[]) => void;
  onRestoreSnapshot?: (snapshot: DawProject) => void;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function midiToName(midi: number): string {
  const n = NOTE_NAMES[((midi % 12) + 12) % 12];
  const oct = Math.floor(midi / 12) - 1;
  return `${n}${oct}`;
}

const FALLBACK_PROVIDERS: ProviderInfo[] = [
  { id: 'gemini-flash', label: 'Gemini 4 Flash', subtitle: 'Авто-резерв Lite', configured: true },
  { id: 'gemini-lite', label: 'Gemini 3.5 Lite', subtitle: 'Швидкий і стабільний', configured: true },
  { id: 'chatgpt', label: 'ChatGPT (GPT-4o mini)', subtitle: 'OpenAI', configured: false },
  { id: 'qwen', label: 'Qwen 2.5 (Alibaba)', subtitle: 'Qwen / Gwen', configured: false },
  { id: 'claude', label: 'Claude 3.5 Sonnet', subtitle: 'Anthropic', configured: false },
  { id: 'deepseek', label: 'DeepSeek Chat', subtitle: 'DeepSeek', configured: false },
];

const QUICK_PROMPTS = [
  {
    label: 'Пофікси баланс і звучання',
    prompt:
      'Проаналізуй усі доріжки, мікшер та ноти в моєму проєкті. Виправ заглушені або тихі канали, підкоригуй довжину нот і додай потрібні ефекти, щоб трек зазвучав чисто і щільно.',
  },
  {
    label: 'Перероби мелодію + акорди',
    prompt:
      'Подивись на мої поточні доріжки й тональність, перероби основну мелодію на більш музичну й цікаву та додай гармонійні акорди в тон.',
  },
  {
    label: 'Зроби качовий біт і 808 бас',
    prompt:
      'Онови барабанні кроки в активному біті (бочка, малий, хет) під мій BPM і підбери або онови глибокий качовий бас у гармонії з треком.',
  },
  {
    label: 'Підбери інші інструменти',
    prompt:
      'Підбери кращі живі або синтезаторні інструменти для моїх поточних доріжок і злегка онови аранжування, щоб музика звучала професійно.',
  },
];

export const GeminiProducerPanel: React.FC<GeminiProducerPanelProps> = ({
  open,
  project,
  selectedTrackId = null,
  defaultProvider = 'gemini-flash',
  onClose,
  onApplyActions,
  onRestoreSnapshot,
}) => {
  const [providers, setProviders] = useState<ProviderInfo[]>(FALLBACK_PROVIDERS);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(defaultProvider);
  const [autoApply, setAutoApply] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      text: 'Привіт! Я бачу всі твої ноти, доріжки, біт і мікшер. Натисни кнопку нижче або напиши своїми словами — я сам проаналізую трек і одразу внесу зміни в музику!',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedProvider(defaultProvider);
  }, [defaultProvider]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/ai/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { providers?: ProviderInfo[] } | null) => {
        if (active && data && Array.isArray(data.providers) && data.providers.length > 0) {
          setProviders(data.providers);
        }
      })
      .catch(() => {
        // keep defaults
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const activeProviderMeta =
    providers.find((p) => p.id === selectedProvider) ?? providers[0];

  const buildFullProjectSummary = () => {
    const activeBeat =
      project.beatPatterns.find((b) => b.id === project.activeBeatPatternId) ??
      project.beatPatterns[0];

    return {
      title: project.title,
      bpm: project.bpm,
      beatsPerBar: project.beatsPerBar,
      totalBars: project.totalBars,
      masterVolume: project.masterVolume,
      selectedTrackId,
      tracks: project.tracks.map((t) => ({
        id: t.id,
        name: t.name,
        kind: t.kind,
        volume: Number(t.volume.toFixed(2)),
        mute: t.mute,
        solo: t.solo,
        mixerChannelId: t.mixerChannelId,
        instrument: {
          type: t.instrument.type,
          multiInstrumentId:
            t.instrument.type === 'multisampler' ? t.instrument.params.instrumentId : undefined,
          filterCutoff:
            'filterCutoff' in t.instrument.params ? t.instrument.params.filterCutoff : undefined,
          release: 'release' in t.instrument.params ? t.instrument.params.release : undefined,
        },
        clips: t.clips.map((c) => ({
          id: c.id,
          name: c.name,
          startBar: c.startBar,
          lengthBars: c.lengthBars,
          notes: c.notes.slice(0, 64).map((n) => ({
            pitch: n.pitch,
            note: midiToName(n.pitch),
            startStep: n.startStep,
            durationSteps: n.durationSteps,
            velocity: Number(n.velocity.toFixed(2)),
          })),
        })),
      })),
      activeBeatPattern: activeBeat
        ? {
            id: activeBeat.id,
            name: activeBeat.name,
            lengthSteps: activeBeat.lengthSteps,
            swing: Number(activeBeat.swing.toFixed(2)),
            rows: activeBeat.rows.map((r, i) => ({
              index: i,
              name: r.name,
              volume: Number(r.volume.toFixed(2)),
              mute: r.mute,
              activeSteps: r.steps
                .map((on, idx) => (on ? idx : -1))
                .filter((idx) => idx >= 0),
            })),
          }
        : null,
      mixerChannels: project.mixerChannels.map((c) => ({
        id: c.id,
        name: c.name,
        volume: Number(c.volume.toFixed(2)),
        mute: c.mute,
        solo: c.solo,
        pan: c.pan,
        fx: c.fxChain.map((f) => ({ type: f.type, enabled: f.enabled })),
      })),
    };
  };

  const sendMessage = async (
    textToSend: string,
    overrideProvider?: AiProviderId,
    displayPrompt?: string
  ) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const providerToUse = overrideProvider ?? selectedProvider;
    const providerLabel =
      providers.find((p) => p.id === providerToUse)?.label ?? 'ШІ-Продюсер';

    // Snapshot project before AI runs so Undo works cleanly!
    const snapshotBefore = structuredClone(project);

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: displayPrompt || trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: providerToUse,
          message: trimmed,
          history: nextHistory
            .filter((m) => m.id !== 'welcome' && !m.isError)
            .map((m) => ({ role: m.role, text: m.text })),
          projectSummary: buildFullProjectSummary(),
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        reply?: string;
        actions?: GeminiMusicAction[];
        usedModel?: string;
        error?: string;
      };

      if (!resp.ok) {
        throw new Error(data.error || `Помилка сервера (${resp.status})`);
      }

      let displayProvider = providerLabel;
      if (
        providerToUse === 'gemini-flash' &&
        data.usedModel === 'gemini-3.5-flash-lite'
      ) {
        displayProvider = 'Gemini 3.5 Lite (резерв)';
      }

      const actions = Array.isArray(data.actions) ? data.actions : [];
      let didAutoApply = false;
      if (autoApply && actions.length > 0) {
        onApplyActions(actions);
        didAutoApply = true;
      }

      const aiMsg: ChatMessage = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: data.reply || 'Готово!',
        providerLabel: displayProvider,
        actions,
        applied: didAutoApply,
        snapshotBefore: actions.length > 0 ? snapshotBefore : undefined,
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Помилка з’єднання з сервером ШІ';
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          isError: true,
          providerLabel,
          text: errMsg,
        },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => {
        listRef.current?.scrollTo({
          top: listRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }, 60);
    }
  };

  const handleAutoImproveClick = () => {
    void sendMessage(
      'Уважно вивчи весь мій поточний проєкт: усі ноти в доріжках, назви інструментів, темп BPM, біт і канали мікшера. Повністю проаналізуй, чого треку не вистачає або що звучить слабо, і САМ одразу зміни й покращ трек: онови існуючі доріжки або ноти, підбери гармонійні акорди/бас/біт, зніми зайві mute/виправ баланс гучності та додай потрібні FX. Напиши коротко українською, що саме ти помітив у треку і які конкретні зміни вніс.',
      undefined,
      'Так, проаналізуй і поміняй мій трек сам!'
    );
  };

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/60 z-40 lg:hidden"
      />
      <aside className="fixed inset-y-0 right-0 z-50 w-full max-w-md lg:static lg:z-auto lg:w-96 lg:max-w-none shrink-0 bg-[#12161F] border-l border-[#252E3E] flex flex-col h-full shadow-2xl lg:shadow-none">
        {/* Header + Model Switcher */}
        <div className="px-3.5 py-3 border-b border-[#222936] bg-[#161B26] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              ШІ-Продюсер
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAutoApply((v) => !v)}
                title="Якщо увімкнено — ШІ одразу змінює ваш трек без додаткових кліків"
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                  autoApply
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                    : 'bg-[#1D2330] text-[#9AA3B5] border-[#2E3748]'
                }`}
              >
                {autoApply ? 'Авто-зміни: УВІМК' : 'Авто-зміни: ВИМК'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[#8F98AA] hover:text-white rounded-md"
                aria-label="Закрити панель ШІ"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <select
            value={selectedProvider}
            onChange={(e) => setSelectedProvider(e.target.value as AiProviderId)}
            aria-label="Модель ШІ"
            className="w-full bg-[#0B0E14] border border-[#2E384A] rounded-md px-3 py-2 text-xs font-medium text-white focus:outline-none focus:border-emerald-500/60"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} {p.configured ? '· Готово' : '· Потрібен секрет'}
              </option>
            ))}
          </select>

          {!activeProviderMeta.configured && (
            <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-md px-2.5 py-1.5 leading-snug">
              Для {activeProviderMeta.label} потрібен ключ у Settings → Secrets. Gemini вже працює прямо зараз!
            </div>
          )}
        </div>

        {/* One-Click "Want me to fix & transform your track?" Hero Card */}
        <div className="p-3 bg-[#10141C] border-b border-[#222936] space-y-2.5">
          <div className="p-3 rounded-lg bg-[#161D2A] border border-emerald-500/35 space-y-2">
            <div className="text-xs font-semibold text-white">
              Ви хочете, щоб я сам поміняв і покращив трек?
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={handleAutoImproveClick}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs sm:text-[13px] font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-[#07100B] rounded-md transition-colors"
            >
              <Wand2 className="w-4 h-4" />
              Так, проаналізуй і поміняй трек!
            </button>
          </div>

          {/* Focused Quick Prompts */}
          <div className="grid grid-cols-2 gap-1.5">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.label}
                type="button"
                disabled={loading}
                onClick={() => void sendMessage(qp.prompt, undefined, qp.label)}
                className="text-left px-2.5 py-2 text-[11px] font-medium bg-[#1A202B] hover:bg-[#232B3A] border border-[#2B3446] text-[#D7DFEC] rounded-md transition-colors leading-snug"
              >
                {qp.label}
              </button>
            ))}
          </div>
        </div>

        {/* Messages */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-3.5 space-y-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`p-3 rounded-lg text-xs sm:text-[13px] leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#212938] text-white ml-6'
                  : m.isError
                  ? 'bg-red-500/10 border border-red-500/30 text-red-200 mr-2'
                  : 'bg-[#0D1017] border border-[#252E3E] text-[#E2E6F0] mr-2'
              }`}
            >
              {m.providerLabel && (
                <div className="text-[11px] font-medium text-[#7D879B] mb-1">
                  {m.providerLabel}
                </div>
              )}
              <div className="whitespace-pre-wrap">{m.text}</div>

              {m.isError && selectedProvider !== 'gemini-lite' && (
                <button
                  type="button"
                  onClick={() => setSelectedProvider('gemini-lite')}
                  className="mt-2.5 px-3 py-1.5 text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-md"
                >
                  Перемкнути на Gemini Lite
                </button>
              )}

              {m.actions && m.actions.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-[#222936] space-y-1.5">
                  {m.actions.map((act, idx) => (
                    <div key={idx} className="text-xs text-emerald-300">
                      • {act.label}
                    </div>
                  ))}
                  <div className="flex items-center gap-2 pt-1.5">
                    {!m.applied && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyActions(m.actions!);
                          setMessages((prev) =>
                            prev.map((msg) =>
                              msg.id === m.id
                                ? { ...msg, applied: true, reverted: false }
                                : msg
                            )
                          );
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#07100B] rounded-md"
                      >
                        <Check className="w-4 h-4" />
                        Застосувати до музики
                      </button>
                    )}
                    {m.applied && (
                      <div className="flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 rounded-md">
                        <Check className="w-4 h-4" />
                        Зміни вже в треку
                      </div>
                    )}
                    {m.applied && m.snapshotBefore && onRestoreSnapshot && !m.reverted && (
                      <button
                        type="button"
                        onClick={() => {
                          onRestoreSnapshot(m.snapshotBefore!);
                          setMessages((prev) =>
                            prev.map((msg) =>
                              msg.id === m.id
                                ? { ...msg, applied: false, reverted: true }
                                : msg
                            )
                          );
                        }}
                        title="Повернути як було до змін ШІ"
                        className="flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-[#1C222E] hover:bg-[#252E3E] border border-[#2F3A4E] text-[#CBD4E2] rounded-md"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Скасувати
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-[#9AA3B5] px-1">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              {activeProviderMeta.label} вникає у ноти й змінює трек...
            </div>
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-3 border-t border-[#222936] flex gap-2 bg-[#141923]"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Напиши ${activeProviderMeta.label.split(' ')[0]} що змінити в треку...`}
            className="flex-1 min-w-0 bg-[#0B0E14] border border-[#2E384A] rounded-md px-3 py-2 text-xs sm:text-[13px] text-white placeholder-[#687184] focus:outline-none focus:border-emerald-500/60"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black rounded-md"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </aside>
    </>
  );
};
