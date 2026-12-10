import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';

export const ALLOWED_GENRES = [
  'Lo-Fi',
  'Synthwave',
  'Trap / 808',
  'EDM / House',
  'Hip-Hop',
  'Ambient',
  'Інше',
] as const;

export type SongStatus = 'pending' | 'approved' | 'rejected';

export interface StoredSongRecord {
  id: string;
  title: string;
  authorName: string;
  genre: string;
  bpm: number;
  tracksCount: number;
  totalBars: number;
  status: SongStatus;
  likesCount: number;
  likedBy: string[];
  projectData: Record<string, unknown>;
  createdAtMs: number;
  reviewedAtMs?: number;
  rejectReason?: string;
  reviewTokenHash: string;
}

interface CommunityStoreFile {
  secret: string;
  adminEmailOverride?: string;
  adminPassHash?: string;
  songs: StoredSongRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), '.lmms-data');
const STORE_PATH = path.join(DATA_DIR, 'community-store.json');

let storeCache: CommunityStoreFile | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function safeEqualStrings(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function loadStore(): Promise<CommunityStoreFile> {
  if (storeCache) return storeCache;
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
    const raw = await fs.promises.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<CommunityStoreFile>;
    storeCache = {
      secret:
        typeof parsed.secret === 'string' && parsed.secret.length >= 32
          ? parsed.secret
          : crypto.randomBytes(32).toString('hex'),
      adminEmailOverride:
        typeof parsed.adminEmailOverride === 'string' ? parsed.adminEmailOverride : undefined,
      adminPassHash:
        typeof parsed.adminPassHash === 'string' ? parsed.adminPassHash : undefined,
      songs: Array.isArray(parsed.songs) ? parsed.songs : [],
    };
    return storeCache;
  } catch {
    storeCache = {
      secret: crypto.randomBytes(32).toString('hex'),
      songs: [],
    };
    await saveStore(storeCache);
    return storeCache;
  }
}

export async function saveStore(data: CommunityStoreFile): Promise<void> {
  storeCache = data;
  writeQueue = writeQueue.then(async () => {
    await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
    const tmpPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.promises.rename(tmpPath, STORE_PATH);
  });
  return writeQueue;
}

export function getModerationSecret(store: CommunityStoreFile): string {
  return process.env.MODERATION_SECRET?.trim() || store.secret;
}

export function getAdminEmail(store: CommunityStoreFile): string {
  const envEmail = process.env.MODERATION_ADMIN_EMAIL?.trim() || '';
  if (isValidEmail(envEmail)) return envEmail;
  const saved = store.adminEmailOverride?.trim() || '';
  if (isValidEmail(saved)) return saved;
  return '';
}

export function isMailTransportConfigured(): boolean {
  if (process.env.RESEND_API_KEY?.trim()) return true;
  if (
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  ) {
    return true;
  }
  return false;
}

export function hasAdminPasswordConfigured(store: CommunityStoreFile): boolean {
  return Boolean(process.env.MODERATION_ADMIN_PASSWORD?.trim() || store.adminPassHash);
}

export function verifyAdminPassword(store: CommunityStoreFile, password: string): boolean {
  const envPass = process.env.MODERATION_ADMIN_PASSWORD?.trim();
  if (envPass) {
    return safeEqualStrings(password, envPass);
  }
  if (store.adminPassHash) {
    return verifyPasswordScrypt(password, store.adminPassHash);
  }
  return false;
}

export async function setupFirstAdminPassword(
  store: CommunityStoreFile,
  password: string,
  adminEmail?: string
): Promise<void> {
  if (hasAdminPasswordConfigured(store)) {
    throw new Error('Пароль модератора вже налаштовано');
  }
  store.adminPassHash = hashPasswordScrypt(password);
  if (adminEmail && isValidEmail(adminEmail)) {
    store.adminEmailOverride = adminEmail.trim();
  }
  await saveStore(store);
}

export function createAdminSessionToken(store: CommunityStoreFile): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'kibermiha',
      exp: Date.now() + 12 * 60 * 60 * 1000,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getModerationSecret(store))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(store: CommunityStoreFile, token: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', getModerationSecret(store))
    .update(payload)
    .digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'kibermiha' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function createReviewToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(24).toString('hex');
  return { raw, hash: sha256Hex(raw) };
}

export function verifySongReviewToken(song: StoredSongRecord, rawToken: string): boolean {
  if (!rawToken || rawToken.length < 16 || !song.reviewTokenHash) return false;
  return safeEqualStrings(sha256Hex(rawToken), song.reviewTokenHash);
}

export function validateProjectPayload(
  raw: unknown
): { ok: true; projectData: Record<string, unknown>; bpm: number; tracksCount: number; totalBars: number } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Некоректні дані проєкту' };
  }
  const pd = raw as Record<string, unknown>;
  const tracks = Array.isArray(pd.tracks) ? pd.tracks.slice(0, 32) : null;
  const beatPatterns = Array.isArray(pd.beatPatterns) ? pd.beatPatterns.slice(0, 16) : null;
  const mixerChannels = Array.isArray(pd.mixerChannels) ? pd.mixerChannels.slice(0, 16) : null;
  if (!tracks || !beatPatterns || !mixerChannels) {
    return { ok: false, error: 'У проєкті відсутні доріжки, біт або мікшер' };
  }

  const bpm = Math.max(40, Math.min(240, Math.round(Number(pd.bpm) || 120)));
  const totalBars = Math.max(1, Math.min(128, Math.round(Number(pd.totalBars) || 16)));

  const sanitized: Record<string, unknown> = {
    id: String(pd.id || `proj-${Date.now()}`).slice(0, 128),
    title: String(pd.title || 'Без назви').slice(0, 80),
    bpm,
    beatsPerBar: [3, 4, 6].includes(Number(pd.beatsPerBar)) ? Number(pd.beatsPerBar) : 4,
    totalBars,
    loopEnabled: Boolean(pd.loopEnabled),
    loopStartBar: Math.max(0, Math.min(128, Number(pd.loopStartBar) || 0)),
    loopEndBar: Math.max(0, Math.min(128, Number(pd.loopEndBar) || 4)),
    masterVolume: Math.max(0, Math.min(2, Number(pd.masterVolume) || 0.9)),
    activeBeatPatternId: String(pd.activeBeatPatternId || '').slice(0, 128),
    tracks,
    beatPatterns,
    mixerChannels,
  };

  const sizeBytes = Buffer.byteLength(JSON.stringify(sanitized), 'utf8');
  if (sizeBytes > 850_000) {
    return { ok: false, error: 'Проєкт перевищує 850 КБ. Приберіть зайві ноти.' };
  }

  return {
    ok: true,
    projectData: sanitized,
    bpm,
    tracksCount: tracks.length,
    totalBars,
  };
}

export async function sendModerationEmail(opts: {
  toEmail: string;
  song: StoredSongRecord;
  reviewUrl: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const { toEmail, song, reviewUrl } = opts;
  if (!isValidEmail(toEmail)) {
    return { sent: false, reason: 'Не вказано коректну пошту кіберміха' };
  }

  const subject = `[LMMS Web Studio] Трек на перевірку: "${song.title}" (${song.authorName})`;
  const textBody = [
    `Вітаємо, кіберміха!`,
    ``,
    `Користувач без реєстрації надіслав новий трек на перевірку перед публікацією онлайн:`,
    `• Назва: ${song.title}`,
    `• Нікнейм автора: ${song.authorName}`,
    `• Жанр: ${song.genre}`,
    `• Параметри: ${song.bpm} BPM · ${song.tracksCount} доріжок · ${song.totalBars} тактів`,
    ``,
    `Прослухати, перевірити та схвалити або відхилити трек:`,
    reviewUrl,
  ].join('\n');

  const htmlBody = `
    <div style="font-family:system-ui,-apple-system,sans-serif;background:#0F1115;color:#ECF0F5;padding:24px;border-radius:10px;max-width:560px">
      <h2 style="margin:0 0 12px;color:#34D399">Новий трек на перевірку для кіберміха</h2>
      <p style="color:#B5BFD4;line-height:1.5;margin:0 0 16px">
        Автор надіслав композицію у чергу модерації <strong>LMMS Web Studio</strong>. Трек не з’явиться онлайн, доки ви його не прослухаєте і не підтвердите публікацію.
      </p>
      <div style="background:#171B24;border:1px solid #2A3244;border-radius:8px;padding:14px;margin-bottom:18px;font-size:14px;line-height:1.6">
        <div><strong>Назва:</strong> ${escapeHtml(song.title)}</div>
        <div><strong>Нікнейм автора:</strong> ${escapeHtml(song.authorName)}</div>
        <div><strong>Жанр:</strong> ${escapeHtml(song.genre)}</div>
        <div><strong>Темп і структура:</strong> ${song.bpm} BPM · ${song.tracksCount} доріжок · ${song.totalBars} тактів</div>
      </div>
      <a href="${escapeHtml(reviewUrl)}" style="display:inline-block;background:#10B981;color:#08110D;font-weight:700;text-decoration:none;padding:12px 20px;border-radius:8px">
        Прослухати і перевірити трек
      </a>
      <p style="color:#6D778B;font-size:12px;margin-top:16px">
        Якщо кнопка не відкривається, скопіюйте посилання:<br/>
        <span style="color:#9AA3B5;word-break:break-all">${escapeHtml(reviewUrl)}</span>
      </p>
    </div>
  `;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const from = process.env.SMTP_FROM?.trim() || 'LMMS Web Studio <onboarding@resend.dev>';
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from,
          to: [toEmail],
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        return { sent: false, reason: `Resend HTTP ${resp.status}: ${body.slice(0, 120)}` };
      }
      return { sent: true };
    } catch (err) {
      return { sent: false, reason: err instanceof Error ? err.message : 'Resend error' };
    }
  }

  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure: port === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM?.trim() || smtpUser,
        to: toEmail,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return { sent: true };
    } catch (err) {
      return { sent: false, reason: err instanceof Error ? err.message : 'SMTP error' };
    }
  }

  return { sent: false, reason: 'Не налаштовано поштовий транспорт (RESEND_API_KEY або SMTP)' };
}
