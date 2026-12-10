import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import {
  ALLOWED_GENRES,
  createAdminSessionToken,
  createReviewToken,
  getAdminEmail,
  hasAdminPasswordConfigured,
  isMailTransportConfigured,
  isValidEmail,
  loadStore,
  saveStore,
  sendModerationEmail,
  setupFirstAdminPassword,
  validateProjectPayload,
  verifyAdminPassword,
  verifyAdminSessionToken,
  verifySongReviewToken,
  type StoredSongRecord,
} from './src/server/moderationStore';

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

type AiProviderId =
  | 'gemini-flash'
  | 'gemini-lite'
  | 'chatgpt'
  | 'qwen'
  | 'claude'
  | 'deepseek';

interface AiActionPayload {
  reply?: unknown;
  actions?: unknown;
}

const AI_SYSTEM_INSTRUCTION = `Ти — провідний музичний продюсер, аранжувальник і звукорежисер у веб-студії LMMS Web Studio.
Відповідай українською мовою живо, конкретно й по суті. ЗАБОРОНЕНО відповідати шаблонними заготовленими фразами на кшталт "спробуйте додати ефекти" або "можу допомогти, скажіть що саме" без розбору реального треку!

Ти ОТРИМУЄШ повний стан поточного проєкту в projectSummary:
- bpm, totalBars, masterVolume, selectedTrackId
- tracks: кожна доріжка має id, name, volume, mute, solo, mixerChannelId, instrument (type, multiInstrumentId, filterCutoff, release) та clips з реальними нотами (pitch, noteName, startStep, durationSteps, velocity)
- activeBeatPattern: swing і rows (index, name, volume, mute, activeSteps — які кроки 0..15 увімкнені)
- mixerChannels: id, name, volume, mute, solo, fx

ГОЛОВНІ ПРАВИЛА:
1. ЗАВЖДИ спочатку вникай у реальний вміст projectSummary: називай реальні назви доріжок, BPM, тональність/ноти, перевіряй чи не заглушені доріжки/канали (mute: true або низький volume), чи не порожній біт, чи є бас і гармонія.
2. Коли користувач просить "поміняй трек", "покращ", "пофікси", "підбери краще", "зроби гарно", або будь-яке покращення музики — ТИ ЗОБОВ'ЯЗАНИЙ САМ повернути конкретний набір узгоджених дій у масиві actions (зазвичай 2–5 дій разом), щоб трек одразу став звучати значно краще, гармонійніше й чистіше!
3. Якщо в проєкті є проблема (наприклад, доріжка mute: true, слабкий бас, монотонні ноти, занадто довгий release > 0.25, або порожній біт) — прямо виправляй її через дії!
4. Якщо доріжка вже має ноти й треба її покращити/переробити — використовуй "replace_track_notes" з точним trackId (або "update_track" щоб змінити тембр/гучність/зняти mute), а не плодь зайві копії!

Доступні типи дій (actions):
- "set_bpm": змінити темп bpm (40..240) та/або свінг activeBeatPattern swing (0..0.4).
- "update_track": змінити існуючу доріжку за trackId: mute (boolean), volume (0..1.3), trackName, instrumentType, multiInstrumentId, filterCutoff (200..18000), release (0.06..0.6).
- "replace_track_notes": ПОВНІСТЮ замінити ноти першого кліпу існуючої доріжки trackId на кращу/гармонійнішу партію notes.
- "add_notes_to_track": додати ноти notes до існуючої доріжки trackId.
- "add_track": додати нову гармонійно узгоджену доріжку (trackName, instrumentType, multiInstrumentId?, mixerChannelId?, notes).
- "remove_track": видалити порожню/зайву доріжку за trackId.
- "update_beat_row": оновити ритм каналу біта за rowIndex (0=бочка, 1=малий, 2=хет, 3=клеп/перкусія), передаючи steps (рівно 16 boolean), та за потреби volume / mute.
- "add_fx": додати ефект fxType ("eq3", "compressor", "delay", "reverb", "chorus", "distortion", "filter", "bitcrusher") на mixerChannelId ("master" або id каналу з projectSummary).
- "update_mixer_channel": налаштувати канал мікшера за mixerChannelId (volume 0..1.3, mute false/true, pan -1..1).

Доступні instrumentType: "tripleosc", "fmsynth", "organic", "kicker", "bitinvader", "multisampler".
Для multisampler вказуй multiInstrumentId з: "piano", "bass-electric", "guitar-acoustic", "guitar-electric", "violin", "cello", "flute", "saxophone", "trumpet", "organ", "harp", "xylophone".
Для notes: pitch (MIDI 30..84; бас 33..52, акорди 48..67, мелодія 60..79), startStep (0..31, можна дробові напр. 0.5), durationSteps (0.5..16), velocity (0.45..1.0).

НІКОЛИ не залишай "actions": [], якщо ти пишеш у reply що щось змінив, додав чи виправив! Обов'язково дублюй кожну зміну реальним об'єктом у "actions".
Приклад структури:
{
  "reply": "У темпі 110 BPM доріжка Рояль (trk-1) була заглушена, а біт мав лише 2 удари. Я зняв mute з Рояля, оновив мелодію в ля-мінорі, додав 808 бас і компресор на Master.",
  "actions": [
    { "type": "update_track", "label": "Знято mute з Рояля і налаштовано гучність", "trackId": "trk-1", "mute": false, "volume": 0.9, "release": 0.14 },
    { "type": "replace_track_notes", "label": "Оновлено мелодію Рояля", "trackId": "trk-1", "notes": [{"pitch": 57, "startStep": 0, "durationSteps": 2, "velocity": 0.85}, {"pitch": 60, "startStep": 2, "durationSteps": 2, "velocity": 0.85}, {"pitch": 64, "startStep": 4, "durationSteps": 4, "velocity": 0.9}] },
    { "type": "add_track", "label": "Додано 808 Саб-Бас", "trackName": "808 Бас", "instrumentType": "kicker", "notes": [{"pitch": 33, "startStep": 0, "durationSteps": 4, "velocity": 0.95}, {"pitch": 36, "startStep": 8, "durationSteps": 4, "velocity": 0.9}] },
    { "type": "update_beat_row", "label": "Прокачано бочку (Kick)", "rowIndex": 0, "steps": [true,false,false,false,true,false,false,false,true,false,true,false,true,false,false,false] },
    { "type": "add_fx", "label": "Додано Compressor на Master", "mixerChannelId": "master", "fxType": "compressor" }
  ]
}`;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientAiError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timed out|timeout/i.test(
    raw
  );
}

function formatUkrainianAiError(err: unknown, providerLabel: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(raw)) {
    return `Сервери ${providerLabel} зараз тимчасово перевантажені. Спробуйте ще раз або виберіть Gemini Lite.`;
  }
  if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(raw)) {
    return `Перевищено ліміт запитів до ${providerLabel}. Зачекайте кілька секунд або оберіть іншу модель.`;
  }
  if (/401|403|API_KEY_INVALID|invalid_api_key|authentication/i.test(raw)) {
    return `Ключ доступу для ${providerLabel} недійсний. Перевірте налаштування секретів.`;
  }
  // Never dump raw JSON strings to UI
  if (raw.trim().startsWith('{')) {
    return `Не вдалося отримати відповідь від ${providerLabel}. Спробуйте ще раз або перемкніть модель.`;
  }
  return raw || `Помилка з'єднання з ${providerLabel}.`;
}

function parseJsonAiResponse(rawText: string): { reply: string; actions: unknown[] } {
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  try {
    const parsed = JSON.parse(cleaned) as AiActionPayload;
    return {
      reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply : 'Готово!',
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    };
  } catch {
    return {
      reply: rawText.trim() || 'Готово!',
      actions: [],
    };
  }
}

function sanitizeAndValidateActions(rawActions: unknown[]): {
  valid: Record<string, unknown>[];
  issues: string[];
} {
  const valid: Record<string, unknown>[] = [];
  const issues: string[] = [];

  for (const item of rawActions) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    const t = String(a.type || '');

    if (t === 'set_bpm') {
      if (typeof a.bpm === 'number' || typeof a.swing === 'number') {
        valid.push(a);
      } else {
        issues.push('set_bpm без bpm/swing');
      }
    } else if (t === 'update_track') {
      if (
        typeof a.mute === 'boolean' ||
        typeof a.volume === 'number' ||
        typeof a.release === 'number' ||
        typeof a.filterCutoff === 'number' ||
        typeof a.instrumentType === 'string' ||
        typeof a.multiInstrumentId === 'string'
      ) {
        valid.push(a);
      } else {
        issues.push('update_track без mute/volume/release/instrumentType');
      }
    } else if (t === 'replace_track_notes' || t === 'add_notes_to_track') {
      if (Array.isArray(a.notes) && a.notes.length > 0) {
        valid.push(a);
      } else {
        issues.push(`${t} без масиву notes`);
      }
    } else if (t === 'add_track') {
      if (Array.isArray(a.notes) && a.notes.length > 0) {
        valid.push(a);
      } else {
        issues.push('add_track без масиву notes');
      }
    } else if (t === 'remove_track') {
      if (typeof a.trackId === 'string' && a.trackId) {
        valid.push(a);
      }
    } else if (t === 'update_beat_row') {
      if (Array.isArray(a.steps) && a.steps.length > 0) {
        valid.push(a);
      } else {
        issues.push('update_beat_row без масиву steps');
      }
    } else if (t === 'add_fx') {
      if (typeof a.fxType === 'string' && a.fxType) {
        valid.push(a);
      } else {
        issues.push('add_fx без fxType');
      }
    } else if (t === 'update_mixer_channel') {
      if (
        typeof a.mixerChannelId === 'string' &&
        (typeof a.mute === 'boolean' || typeof a.volume === 'number' || typeof a.pan === 'number')
      ) {
        valid.push(a);
      } else {
        issues.push('update_mixer_channel без mute/volume/pan');
      }
    }
  }

  return { valid, issues };
}

function wantsProjectModification(userPrompt: string): boolean {
  return /поміня|змін|покращ|фікс|виправ|дода|перероб|підбер|зроб|налашту|бас|біт|мелод|ефект|інструмент|крут|ритм|акорд/i.test(
    userPrompt
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

async function callGeminiWithFallback(
  preferLite: boolean,
  contents: Array<{ role: string; parts: Array<{ text: string }> }>,
  requireActions: boolean
): Promise<{ reply: string; actions: unknown[]; usedModel: string }> {
  const invokeModel = async (
    model: string,
    payloadContents: Array<{ role: string; parts: Array<{ text: string }> }>,
    timeoutMs: number
  ) => {
    const response = await withTimeout(
      ai.models.generateContent({
        model,
        contents: payloadContents,
        config: {
          systemInstruction: AI_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
        },
      }),
      timeoutMs,
      model
    );
    return parseJsonAiResponse(response.text ?? '{}');
  };

  const runOnModel = async (model: string, timeoutMs: number) => {
    let parsed = await invokeModel(model, contents, timeoutMs);
    let check = sanitizeAndValidateActions(parsed.actions);

    if (requireActions && (check.valid.length === 0 || check.issues.length > 0)) {
      const problemDesc =
        check.issues.length > 0
          ? `У твоїх діях бракувало полів: ${check.issues.join(', ')}.`
          : 'Масив "actions" повернувся порожнім ([]).';
      const followUp = [
        ...contents,
        {
          role: 'model',
          parts: [{ text: JSON.stringify(parsed) }],
        },
        {
          role: 'user',
          parts: [
            {
              text: `${problemDesc} Обов'язково поверни валідний JSON з тими самими змінами, де у кожної дії є ВСІ поля (для replace_track_notes і add_track обов'язковий масив notes на 6–12 нот; для add_fx обов'язковий fxType; для update_track — mute, volume, release; для update_beat_row — масив steps з 16 boolean)!`,
            },
          ],
        },
      ];
      parsed = await invokeModel(model, followUp, timeoutMs);
      check = sanitizeAndValidateActions(parsed.actions);
    }

    return {
      reply: parsed.reply,
      actions: check.valid,
      usedModel: model,
    };
  };

  const tryWithRetry = async (model: string, retries: number, timeoutMs: number) => {
    let lastErr: unknown;
    for (let i = 0; i <= retries; i++) {
      try {
        return await runOnModel(model, timeoutMs);
      } catch (err) {
        lastErr = err;
        if (!isTransientAiError(err) || i === retries) throw err;
        await sleep(300 * (i + 1));
      }
    }
    throw lastErr;
  };

  if (preferLite) {
    return await tryWithRetry('gemini-3.5-flash-lite', 2, 20000);
  }

  try {
    return await tryWithRetry('gemini-4-hydrogen', 0, 12000);
  } catch (err) {
    if (!isTransientAiError(err)) {
      throw err;
    }
    // Immediate automatic failover to Gemini 3.5 Flash Lite with retry resilience
    return await tryWithRetry('gemini-3.5-flash-lite', 2, 20000);
  }
}

async function callOpenAiCompatible(opts: {
  endpoint: string;
  apiKey: string;
  model: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  userPrompt: string;
}): Promise<{ reply: string; actions: unknown[]; usedModel: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const messages = [
      { role: 'system', content: AI_SYSTEM_INSTRUCTION },
      ...opts.history.slice(-8).map((h) => ({
        role: h.role === 'model' ? 'assistant' : 'user',
        content: h.text,
      })),
      { role: 'user', content: opts.userPrompt },
    ];

    const resp = await fetch(opts.endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages,
        temperature: 0.7,
        response_format: { type: 'json_object' },
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };

    if (!resp.ok) {
      throw new Error(data.error?.message || `HTTP ${resp.status}`);
    }

    const content = data.choices?.[0]?.message?.content || '{}';
    const parsed = parseJsonAiResponse(content);
    const check = sanitizeAndValidateActions(parsed.actions);
    return {
      reply: parsed.reply,
      actions: check.valid,
      usedModel: opts.model,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropicClaude(opts: {
  apiKey: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  userPrompt: string;
}): Promise<{ reply: string; actions: unknown[]; usedModel: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  const model = 'claude-3-5-sonnet-latest';
  try {
    const messages = [
      ...opts.history.slice(-8).map((h) => ({
        role: h.role === 'model' ? 'assistant' : 'user',
        content: h.text,
      })),
      { role: 'user', content: opts.userPrompt },
    ];

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': opts.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        system: AI_SYSTEM_INSTRUCTION,
        messages,
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      content?: Array<{ type?: string; text?: string }>;
      error?: { message?: string };
    };

    if (!resp.ok) {
      throw new Error(data.error?.message || `HTTP ${resp.status}`);
    }

    const textBlock = data.content?.find((c) => c.type === 'text')?.text || '{}';
    const parsed = parseJsonAiResponse(textBlock);
    const check = sanitizeAndValidateActions(parsed.actions);
    return {
      reply: parsed.reply,
      actions: check.valid,
      usedModel: model,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/ai/providers', (_req, res) => {
    res.json({
      providers: [
        {
          id: 'gemini-flash',
          label: 'Gemini 4 Flash',
          subtitle: 'Розумний + авто-резерв',
          configured: Boolean(process.env.GEMINI_API_KEY),
        },
        {
          id: 'gemini-lite',
          label: 'Gemini 3.5 Lite',
          subtitle: 'Швидкий і стабільний',
          configured: Boolean(process.env.GEMINI_API_KEY),
        },
        {
          id: 'chatgpt',
          label: 'ChatGPT (GPT-4o mini)',
          subtitle: 'OpenAI',
          configured: Boolean(process.env.OPENAI_API_KEY),
        },
        {
          id: 'qwen',
          label: 'Qwen 2.5 (Alibaba)',
          subtitle: 'Qwen / Gwen',
          configured: Boolean(process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY),
        },
        {
          id: 'claude',
          label: 'Claude 3.5 Sonnet',
          subtitle: 'Anthropic',
          configured: Boolean(process.env.ANTHROPIC_API_KEY),
        },
        {
          id: 'deepseek',
          label: 'DeepSeek Chat',
          subtitle: 'DeepSeek',
          configured: Boolean(process.env.DEEPSEEK_API_KEY),
        },
      ],
    });
  });

  const handleAiChat: express.RequestHandler = async (req, res) => {
    const { provider = 'gemini-flash', message, history, projectSummary } = req.body as {
      provider?: AiProviderId;
      message?: string;
      history?: Array<{ role: 'user' | 'model'; text: string }>;
      projectSummary?: unknown;
    };

    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'Порожнє повідомлення' });
      return;
    }

    const cleanHistory = Array.isArray(history)
      ? history.slice(-8).map((h) => ({
          role: (h.role === 'model' ? 'model' : 'user') as 'user' | 'model',
          text: String(h.text || ''),
        }))
      : [];

    const userPrompt = `Поточний стан проєкту:\n${JSON.stringify(projectSummary ?? {})}\n\nЗапит користувача: ${message}`;

    const providerLabels: Record<AiProviderId, string> = {
      'gemini-flash': 'Gemini 4 Flash',
      'gemini-lite': 'Gemini 3.5 Lite',
      chatgpt: 'ChatGPT (OpenAI)',
      qwen: 'Qwen',
      claude: 'Claude (Anthropic)',
      deepseek: 'DeepSeek',
    };

    try {
      if (provider === 'gemini-flash' || provider === 'gemini-lite') {
        if (!process.env.GEMINI_API_KEY) {
          res.status(503).json({
            error: 'GEMINI_API_KEY не налаштовано. Додайте ключ у Settings → Secrets.',
          });
          return;
        }
        const contents = [
          ...cleanHistory.map((h) => ({
            role: h.role,
            parts: [{ text: h.text }],
          })),
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ];
        const result = await callGeminiWithFallback(
          provider === 'gemini-lite',
          contents,
          wantsProjectModification(message)
        );
        res.json(result);
        return;
      }

      if (provider === 'chatgpt') {
        const key = process.env.OPENAI_API_KEY;
        if (!key) {
          res.status(503).json({
            error:
              'ChatGPT ще не підключено: додайте секрет OPENAI_API_KEY у Settings → Secrets. Зараз можете вибрати Gemini — він уже працює!',
          });
          return;
        }
        const result = await callOpenAiCompatible({
          endpoint: 'https://api.openai.com/v1/chat/completions',
          apiKey: key,
          model: 'gpt-4o-mini',
          history: cleanHistory,
          userPrompt,
        });
        res.json(result);
        return;
      }

      if (provider === 'qwen') {
        const key = process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY;
        if (!key) {
          res.status(503).json({
            error:
              'Qwen ще не підключено: додайте секрет QWEN_API_KEY у Settings → Secrets. Зараз можете вибрати Gemini — він уже працює!',
          });
          return;
        }
        const result = await callOpenAiCompatible({
          endpoint:
            process.env.QWEN_BASE_URL ||
            'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
          apiKey: key,
          model: 'qwen-plus',
          history: cleanHistory,
          userPrompt,
        });
        res.json(result);
        return;
      }

      if (provider === 'deepseek') {
        const key = process.env.DEEPSEEK_API_KEY;
        if (!key) {
          res.status(503).json({
            error:
              'DeepSeek ще не підключено: додайте секрет DEEPSEEK_API_KEY у Settings → Secrets. Зараз можете вибрати Gemini — він уже працює!',
          });
          return;
        }
        const result = await callOpenAiCompatible({
          endpoint: 'https://api.deepseek.com/chat/completions',
          apiKey: key,
          model: 'deepseek-chat',
          history: cleanHistory,
          userPrompt,
        });
        res.json(result);
        return;
      }

      if (provider === 'claude') {
        const key = process.env.ANTHROPIC_API_KEY;
        if (!key) {
          res.status(503).json({
            error:
              'Claude ще не підключено: додайте секрет ANTHROPIC_API_KEY у Settings → Secrets. Зараз можете вибрати Gemini — він уже працює!',
          });
          return;
        }
        const result = await callAnthropicClaude({
          apiKey: key,
          history: cleanHistory,
          userPrompt,
        });
        res.json(result);
        return;
      }

      res.status(400).json({ error: 'Невідома модель ШІ.' });
    } catch (err) {
      const label = providerLabels[provider] || 'ШІ';
      res.status(500).json({ error: formatUkrainianAiError(err, label) });
    }
  };

  app.post('/api/ai/chat', express.json({ limit: '1mb' }), handleAiChat);
  app.post('/api/gemini/chat', express.json({ limit: '1mb' }), handleAiChat);

  // --- Community Songs & Moderation ("кіберміха") without User Registration ---
  const submitRateMap = new Map<string, number[]>();

  const toPublicSongView = (song: StoredSongRecord, clientId = '') => ({
    id: song.id,
    title: song.title,
    authorName: song.authorName,
    genre: song.genre,
    bpm: song.bpm,
    tracksCount: song.tracksCount,
    totalBars: song.totalBars,
    likesCount: song.likesCount,
    liked: clientId ? song.likedBy.includes(clientId) : false,
    projectData: song.projectData,
    createdAtMs: song.createdAtMs,
    status: song.status,
  });

  app.get('/api/songs/public', async (req, res) => {
    try {
      const store = await loadStore();
      const clientId = typeof req.query.clientId === 'string' ? req.query.clientId.slice(0, 80) : '';
      const approved = store.songs
        .filter((s) => s.status === 'approved')
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 80)
        .map((s) => toPublicSongView(s, clientId));
      res.json({ songs: approved });
    } catch {
      res.status(500).json({ error: 'Не вдалося завантажити онлайн-пісні' });
    }
  });

  app.post('/api/songs/:id/like', express.json({ limit: '16kb' }), async (req, res) => {
    const songId = String(req.params.id || '').slice(0, 80);
    const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(clientId)) {
      res.status(400).json({ error: 'Некоректний ідентифікатор клієнта' });
      return;
    }
    const store = await loadStore();
    const song = store.songs.find((s) => s.id === songId && s.status === 'approved');
    if (!song) {
      res.status(404).json({ error: 'Трек не знайдено' });
      return;
    }
    const idx = song.likedBy.indexOf(clientId);
    let liked = false;
    if (idx >= 0) {
      song.likedBy.splice(idx, 1);
      song.likesCount = Math.max(0, song.likedBy.length);
      liked = false;
    } else {
      song.likedBy.push(clientId);
      song.likesCount = song.likedBy.length;
      liked = true;
    }
    await saveStore(store);
    res.json({ ok: true, liked, likesCount: song.likesCount });
  });

  app.post('/api/moderation/submit', express.json({ limit: '1mb' }), async (req, res) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const recent = (submitRateMap.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (recent.length >= 10) {
      res.status(429).json({ error: 'Забагато відправок за останні 10 хвилин. Спробуйте трохи пізніше.' });
      return;
    }
    recent.push(now);
    submitRateMap.set(ip, recent);

    const { title, authorName, genre, projectData } = req.body as {
      title?: unknown;
      authorName?: unknown;
      genre?: unknown;
      projectData?: unknown;
    };

    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 80) : '';
    const cleanAuthor = typeof authorName === 'string' ? authorName.trim().slice(0, 50) : '';
    const cleanGenre =
      typeof genre === 'string' && (ALLOWED_GENRES as readonly string[]).includes(genre)
        ? genre
        : 'Інше';

    if (cleanTitle.length < 1) {
      res.status(400).json({ error: 'Вкажіть назву пісні' });
      return;
    }
    if (cleanAuthor.length < 1) {
      res.status(400).json({ error: 'Вкажіть ваш нікнейм (можна в налаштуваннях)' });
      return;
    }

    const validated = validateProjectPayload(projectData);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const store = await loadStore();
    const { raw: rawReviewToken, hash: reviewTokenHash } = createReviewToken();
    const songId = `song_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const newRecord: StoredSongRecord = {
      id: songId,
      title: cleanTitle,
      authorName: cleanAuthor,
      genre: cleanGenre,
      bpm: validated.bpm,
      tracksCount: validated.tracksCount,
      totalBars: validated.totalBars,
      status: 'pending',
      likesCount: 0,
      likedBy: [],
      projectData: { ...validated.projectData, title: cleanTitle },
      createdAtMs: now,
      reviewTokenHash,
    };

    store.songs.unshift(newRecord);
    if (store.songs.length > 300) {
      store.songs = store.songs.slice(0, 300);
    }
    await saveStore(store);

    const hostHeader = req.get('host') || `localhost:${PORT}`;
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${hostHeader}`).replace(/\/+$/, '');
    const reviewUrl = `${baseUrl}/?moderate=${encodeURIComponent(songId)}&token=${encodeURIComponent(
      rawReviewToken
    )}`;

    const adminEmail = getAdminEmail(store);
    let emailResult: { sent: boolean; reason?: string } = { sent: false };
    if (adminEmail) {
      emailResult = await sendModerationEmail({
        toEmail: adminEmail,
        song: newRecord,
        reviewUrl,
      });
    }

    res.json({
      ok: true,
      id: songId,
      status: 'pending',
      emailSent: emailResult.sent,
      adminEmailConfigured: Boolean(adminEmail),
      mailTransportConfigured: isMailTransportConfigured(),
      emailNotice: emailResult.sent
        ? 'Лист на перевірку надіслано на пошту кіберміха.'
        : emailResult.reason || 'Трек збережено в черзі модерації кіберміха.',
    });
  });

  app.get('/api/moderation/status', async (req, res) => {
    const store = await loadStore();
    const adminToken = String(req.headers['x-admin-token'] || '');
    const isAdmin = verifyAdminSessionToken(store, adminToken);
    const adminEmail = getAdminEmail(store);
    const maskedEmail = adminEmail
      ? adminEmail.replace(/^(.{2})(.*)(@.*)$/, (_m, a, b, c) => `${a}${'*'.repeat(Math.min(5, b.length))}${c}`)
      : '';

    res.json({
      isAdmin,
      hasAdminPassword: hasAdminPasswordConfigured(store),
      adminEmailConfigured: Boolean(adminEmail),
      maskedAdminEmail: maskedEmail,
      adminEmail: isAdmin ? adminEmail : undefined,
      mailTransportConfigured: isMailTransportConfigured(),
      pendingCount: store.songs.filter((s) => s.status === 'pending').length,
    });
  });

  app.post('/api/moderation/login', express.json({ limit: '16kb' }), async (req, res) => {
    const { password, adminEmail, setupFirst } = req.body as {
      password?: unknown;
      adminEmail?: unknown;
      setupFirst?: unknown;
    };
    const pass = typeof password === 'string' ? password.trim() : '';
    if (pass.length < 4 || pass.length > 128) {
      res.status(400).json({ error: 'Пароль модератора має бути від 4 символів' });
      return;
    }

    const store = await loadStore();
    if (!hasAdminPasswordConfigured(store)) {
      if (!setupFirst) {
        res.status(400).json({ error: 'Спочатку задайте пароль модератора кіберміха' });
        return;
      }
      const emailStr = typeof adminEmail === 'string' ? adminEmail.trim() : '';
      await setupFirstAdminPassword(store, pass, emailStr || undefined);
      const token = createAdminSessionToken(store);
      res.json({ ok: true, adminToken: token });
      return;
    }

    if (!verifyAdminPassword(store, pass)) {
      res.status(401).json({ error: 'Невірний пароль модератора' });
      return;
    }

    const token = createAdminSessionToken(store);
    res.json({ ok: true, adminToken: token });
  });

  app.post('/api/moderation/config', express.json({ limit: '16kb' }), async (req, res) => {
    const store = await loadStore();
    const adminToken = String(req.headers['x-admin-token'] || '');
    if (!verifyAdminSessionToken(store, adminToken)) {
      res.status(401).json({ error: 'Потрібна авторизація модератора' });
      return;
    }
    const emailStr = typeof req.body?.adminEmail === 'string' ? req.body.adminEmail.trim() : '';
    if (!isValidEmail(emailStr)) {
      res.status(400).json({ error: 'Вкажіть коректну адресу електронної пошти' });
      return;
    }
    store.adminEmailOverride = emailStr;
    await saveStore(store);
    res.json({ ok: true, adminEmail: getAdminEmail(store) });
  });

  app.get('/api/moderation/pending', async (req, res) => {
    const store = await loadStore();
    const adminToken = String(req.headers['x-admin-token'] || '');
    if (!verifyAdminSessionToken(store, adminToken)) {
      res.status(401).json({ error: 'Потрібна авторизація модератора кіберміха' });
      return;
    }
    const pending = store.songs
      .filter((s) => s.status === 'pending')
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((s) => toPublicSongView(s));
    const recentApproved = store.songs
      .filter((s) => s.status === 'approved')
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 30)
      .map((s) => toPublicSongView(s));
    res.json({ pending, recentApproved });
  });

  app.get('/api/moderation/inspect', async (req, res) => {
    const songId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const adminToken = String(req.headers['x-admin-token'] || '');
    const store = await loadStore();
    const song = store.songs.find((s) => s.id === songId);
    if (!song) {
      res.status(404).json({ error: 'Заявку на публікацію не знайдено' });
      return;
    }
    const isAdmin = verifyAdminSessionToken(store, adminToken);
    if (!isAdmin && !verifySongReviewToken(song, token)) {
      res.status(403).json({ error: 'Недійсне посилання перевірки' });
      return;
    }
    res.json({
      song: {
        ...toPublicSongView(song),
        rejectReason: song.rejectReason,
      },
    });
  });

  app.post('/api/moderation/decision', express.json({ limit: '16kb' }), async (req, res) => {
    const { id, token, decision, reason } = req.body as {
      id?: unknown;
      token?: unknown;
      decision?: unknown;
      reason?: unknown;
    };
    const songId = typeof id === 'string' ? id.trim() : '';
    const rawToken = typeof token === 'string' ? token.trim() : '';
    const adminToken = String(req.headers['x-admin-token'] || '');

    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Невірне рішення модерації' });
      return;
    }

    const store = await loadStore();
    const song = store.songs.find((s) => s.id === songId);
    if (!song) {
      res.status(404).json({ error: 'Трек не знайдено' });
      return;
    }

    const isAdmin = verifyAdminSessionToken(store, adminToken);
    if (!isAdmin && !verifySongReviewToken(song, rawToken)) {
      res.status(403).json({ error: 'Недостатньо прав або застарілий токен перевірки' });
      return;
    }

    song.status = decision === 'approve' ? 'approved' : 'rejected';
    song.reviewedAtMs = Date.now();
    song.rejectReason =
      decision === 'reject' && typeof reason === 'string' ? reason.trim().slice(0, 200) : undefined;
    await saveStore(store);

    res.json({ ok: true, id: song.id, status: song.status });
  });

  app.delete('/api/moderation/song/:id', async (req, res) => {
    const store = await loadStore();
    const adminToken = String(req.headers['x-admin-token'] || '');
    if (!verifyAdminSessionToken(store, adminToken)) {
      res.status(401).json({ error: 'Потрібна авторизація модератора' });
      return;
    }
    const songId = String(req.params.id || '').trim();
    const before = store.songs.length;
    store.songs = store.songs.filter((s) => s.id !== songId);
    if (store.songs.length === before) {
      res.status(404).json({ error: 'Трек не знайдено' });
      return;
    }
    await saveStore(store);
    res.json({ ok: true });
  });

  // Safe proxy for user-provided custom audio URLs that lack CORS headers
  app.get('/api/proxy-audio', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL' });
      return;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ error: 'Only HTTP/HTTPS URLs are supported' });
      return;
    }

    // Block localhost/private IP ranges
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      res.status(403).json({ error: 'Private network URLs are not allowed' });
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const upstream = await fetch(parsed.toString(), { signal: controller.signal });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Upstream returned ${upstream.status}` });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > 25 * 1024 * 1024) {
        res.status(413).json({ error: 'Audio file exceeds 25 MB limit' });
        return;
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.byteLength > 25 * 1024 * 1024) {
        res.status(413).json({ error: 'Audio file exceeds 25 MB limit' });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch audio';
      res.status(502).json({ error: message });
    }
  });

  // Server-side ffmpeg transcoding for MP4 (with studio visualization video), OGG, FLAC, M4A
  // Keeps weak laptop CPUs from freezing during video/audio encoding
  app.post(
    '/api/export-media',
    express.raw({ type: ['audio/wav', 'application/octet-stream'], limit: '150mb' }),
    async (req, res) => {
      const format = String(req.query.format || 'mp4').toLowerCase();
      const titleRaw = String(req.query.title || 'LMMS Track').slice(0, 60);
      const safeTitle = titleRaw.replace(/[^\p{L}\p{N}\s._-]/gu, '').trim() || 'LMMS Track';
      const bpm = Math.max(40, Math.min(240, Number(req.query.bpm) || 120));

      if (!['mp4', 'ogg', 'flac', 'm4a'].includes(format)) {
        res.status(400).json({ error: 'Unsupported export format' });
        return;
      }

      const wavBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (wavBuffer.byteLength < 44) {
        res.status(400).json({ error: 'Invalid WAV payload' });
        return;
      }

      const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'lmms-export-'));
      const inputWav = path.join(tmpDir, 'input.wav');
      const outputFile = path.join(tmpDir, `output.${format}`);

      try {
        await fs.promises.writeFile(inputWav, wavBuffer);

        if (format === 'mp4') {
          // Generate crisp 1280x720 MP4 with live audio waveform/spectrum & studio dark slate backdrop
          const filterComplex = [
            `color=c=#0F1115:s=1280x720:r=24[bg]`,
            `[0:a]showwaves=s=1120x260:mode=cline:colors=#22C55E|#16A34A:rate=24:scale=sqrt[waves]`,
            `[bg][waves]overlay=(W-w)/2:(H-h)/2+40,format=yuv420p[v]`,
          ].join(';');

          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-i',
              inputWav,
              '-filter_complex',
              filterComplex,
              '-map',
              '[v]',
              '-map',
              '0:a',
              '-c:v',
              'libx264',
              '-preset',
              'ultrafast',
              '-crf',
              '23',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-movflags',
              '+faststart',
              '-metadata',
              `title=${safeTitle}`,
              '-metadata',
              `comment=LMMS Web Studio (${bpm} BPM)`,
              '-shortest',
              outputFile,
            ],
            { timeout: 120000 }
          );
          res.setHeader('Content-Type', 'video/mp4');
        } else if (format === 'ogg') {
          await execFileAsync(
            'ffmpeg',
            ['-y', '-i', inputWav, '-c:a', 'libvorbis', '-q:a', '6', outputFile],
            { timeout: 60000 }
          );
          res.setHeader('Content-Type', 'audio/ogg');
        } else if (format === 'flac') {
          await execFileAsync(
            'ffmpeg',
            ['-y', '-i', inputWav, '-c:a', 'flac', '-compression_level', '5', outputFile],
            { timeout: 60000 }
          );
          res.setHeader('Content-Type', 'audio/flac');
        } else if (format === 'm4a') {
          await execFileAsync(
            'ffmpeg',
            ['-y', '-i', inputWav, '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', outputFile],
            { timeout: 60000 }
          );
          res.setHeader('Content-Type', 'audio/mp4');
        }

        const outBuffer = await fs.promises.readFile(outputFile);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(safeTitle)}.${format}"`
        );
        res.send(outBuffer);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Transcode failed';
        res.status(500).json({ error: message });
      } finally {
        await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  );

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LMMS Web Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
