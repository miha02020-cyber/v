import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where, type Timestamp } from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FolderOpen,
  Globe,
  Heart,
  Loader2,
  Lock,
  Mail,
  Music,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { db } from '../firebase';
import type { DawProject } from '../types/daw';

const GENRES = [
  'Lo-Fi',
  'Synthwave',
  'Trap / 808',
  'EDM / House',
  'Hip-Hop',
  'Ambient',
  'Інше',
] as const;

type GenreType = (typeof GENRES)[number];

interface PublicSongRecord {
  id: string;
  source: 'community' | 'legacy_firestore';
  title: string;
  authorName: string;
  genre: string;
  bpm: number;
  tracksCount: number;
  totalBars: number;
  likesCount: number;
  liked?: boolean;
  projectData: DawProject;
  createdAtMs: number;
  status?: 'pending' | 'approved' | 'rejected';
}

interface ModerationStatusInfo {
  isAdmin: boolean;
  hasAdminPassword: boolean;
  adminEmailConfigured: boolean;
  maskedAdminEmail: string;
  adminEmail?: string;
  mailTransportConfigured: boolean;
  pendingCount: number;
}

export interface ModerationLinkRequest {
  id: string;
  token: string;
}

interface OnlineSongsHubProps {
  open: boolean;
  currentProject: DawProject;
  defaultAuthorName: string;
  initialModerationLink?: ModerationLinkRequest | null;
  onClearModerationLink?: () => void;
  onUpdateAuthorName: (name: string) => void;
  onClose: () => void;
  onOpenProjectInStudio: (project: DawProject) => void;
}

const CLIENT_ID_KEY = 'lmms-anon-client-id-v1';
const ADMIN_SESSION_KEY = 'lmms-kibermiha-session-v1';

function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const fresh = `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CLIENT_ID_KEY, fresh);
    return fresh;
  } catch {
    return `anon_${Date.now().toString(36)}`;
  }
}

function stripUndefinedDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return val;
}

function sanitizeProjectForPublish(
  project: DawProject,
  cleanTitle: string
): { projectData: DawProject; hadLocalAudio: boolean } {
  let hadLocalAudio = false;

  const cleanTracks = project.tracks.slice(0, 32).map((trk) => {
    const filteredAudioClips = (trk.audioClips || []).filter((ac) => {
      if (ac.sampleUrl.startsWith('idb://') || ac.sampleUrl.startsWith('blob:')) {
        hadLocalAudio = true;
        return false;
      }
      return true;
    });

    let cleanInstrument = trk.instrument;
    if (
      cleanInstrument.type === 'sampler' &&
      (cleanInstrument.params.sampleUrl.startsWith('idb://') ||
        cleanInstrument.params.sampleUrl.startsWith('blob:'))
    ) {
      hadLocalAudio = true;
      cleanInstrument = {
        ...cleanInstrument,
        params: {
          ...cleanInstrument.params,
          sampleUrl: '',
        },
      };
    }

    return stripUndefinedDeep({
      ...trk,
      instrument: cleanInstrument,
      audioClips: filteredAudioClips,
    });
  });

  const cleanPatterns = project.beatPatterns.slice(0, 16).map((pat) =>
    stripUndefinedDeep({
      ...pat,
      rows: pat.rows.map((r) => {
        const isLocalSample =
          r.sampleUrl && (r.sampleUrl.startsWith('idb://') || r.sampleUrl.startsWith('blob:'));
        if (isLocalSample) hadLocalAudio = true;
        return {
          ...r,
          sampleUrl: isLocalSample ? '' : r.sampleUrl,
        };
      }),
    })
  );

  const projectData: DawProject = stripUndefinedDeep({
    id: (project.id || `proj-${Date.now()}`).slice(0, 128),
    title: cleanTitle,
    bpm: Math.max(40, Math.min(240, Math.round(project.bpm || 120))),
    beatsPerBar: ([3, 4, 6].includes(project.beatsPerBar) ? project.beatsPerBar : 4) as 3 | 4 | 6,
    totalBars: Math.max(1, Math.min(128, Math.round(project.totalBars || 16))),
    loopEnabled: Boolean(project.loopEnabled),
    loopStartBar: Math.max(0, Math.min(128, Number(project.loopStartBar) || 0)),
    loopEndBar: Math.max(0, Math.min(128, Number(project.loopEndBar) || 4)),
    masterVolume: Math.max(0, Math.min(2, Number(project.masterVolume) || 0.9)),
    activeBeatPatternId: String(project.activeBeatPatternId || '').slice(0, 128),
    tracks: cleanTracks,
    beatPatterns: cleanPatterns,
    mixerChannels: project.mixerChannels.slice(0, 16),
  });

  return { projectData, hadLocalAudio };
}

export const OnlineSongsHub: React.FC<OnlineSongsHubProps> = ({
  open,
  currentProject,
  defaultAuthorName,
  initialModerationLink,
  onClearModerationLink,
  onUpdateAuthorName,
  onClose,
  onOpenProjectInStudio,
}) => {
  const clientId = useMemo(() => getOrCreateClientId(), []);
  const [tab, setTab] = useState<'browse' | 'publish' | 'moderation'>('browse');
  const [songs, setSongs] = useState<PublicSongRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [genreFilter, setGenreFilter] = useState<string>('Всі');
  const [playingSongId, setPlayingSongId] = useState<string | null>(null);
  const [busyLikeId, setBusyLikeId] = useState<string | null>(null);

  // Submit form state (No registration!)
  const [pubTitle, setPubTitle] = useState(currentProject.title);
  const [pubAuthor, setPubAuthor] = useState(defaultAuthorName);
  const [pubGenre, setPubGenre] = useState<GenreType>('Lo-Fi');
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{
    notice: string;
    emailSent: boolean;
    adminEmailConfigured: boolean;
  } | null>(null);

  // Moderation ("кіберміха") state
  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [modStatus, setModStatus] = useState<ModerationStatusInfo | null>(null);
  const [loginPassword, setLoginPassword] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [pendingList, setPendingList] = useState<PublicSongRecord[]>([]);
  const [approvedModList, setApprovedModList] = useState<PublicSongRecord[]>([]);
  const [inspectSong, setInspectSong] = useState<PublicSongRecord | null>(null);
  const [modEmailEdit, setModEmailEdit] = useState('');
  const [modBusyId, setModBusyId] = useState<string | null>(null);
  const [modToast, setModToast] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPubTitle(currentProject.title.slice(0, 80));
      setPubAuthor((defaultAuthorName || 'Анонімний продюсер').slice(0, 50));
      setSubmitResult(null);
      setErrorMsg(null);
      if (initialModerationLink) {
        setTab('moderation');
      }
    } else if (playingSongId) {
      audioEngine.stopPlayback(true);
      setPlayingSongId(null);
    }
  }, [open, currentProject.title, defaultAuthorName, initialModerationLink]);

  const fetchSongs = useCallback(async () => {
    setLoadingList(true);
    setErrorMsg(null);
    const merged: PublicSongRecord[] = [];
    const seenIds = new Set<string>();

    try {
      const resp = await fetch(`/api/songs/public?clientId=${encodeURIComponent(clientId)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { songs?: Array<Omit<PublicSongRecord, 'source'>> };
        for (const s of data.songs || []) {
          seenIds.add(s.id);
          merged.push({ ...s, source: 'community' });
        }
      }
    } catch {
      // ignore backend transient error and still attempt Firestore read
    }

    // Read-only merge of legacy public songs in Firestore (no login required)
    try {
      const q = query(
        collection(db, 'published_songs'),
        where('visibility', '==', 'public'),
        limit(30)
      );
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        if (seenIds.has(d.id)) return;
        const data = d.data() as Record<string, unknown>;
        const ts = data.createdAt as Timestamp | undefined;
        merged.push({
          id: d.id,
          source: 'legacy_firestore',
          title: String(data.title || 'Без назви'),
          authorName: String(data.authorName || 'Продюсер'),
          genre: String(data.genre || 'Інше'),
          bpm: Number(data.bpm || 120),
          tracksCount: Number(data.tracksCount || 0),
          totalBars: Number(data.totalBars || 16),
          likesCount: Number(data.likesCount || 0),
          projectData: data.projectData as DawProject,
          createdAtMs: ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0,
        });
      });
    } catch {
      // Firestore offline/unavailable is non-fatal
    }

    merged.sort((a, b) => b.createdAtMs - a.createdAtMs);
    setSongs(merged);
    setLoadingList(false);
  }, [clientId]);

  const fetchModerationStatusAndQueue = useCallback(
    async (tok = adminToken) => {
      try {
        const statusResp = await fetch('/api/moderation/status', {
          headers: tok ? { 'x-admin-token': tok } : {},
        });
        if (statusResp.ok) {
          const st = (await statusResp.json()) as ModerationStatusInfo;
          setModStatus(st);
          if (st.adminEmail) {
            setModEmailEdit(st.adminEmail);
          }
          if (st.isAdmin && tok) {
            const pendResp = await fetch('/api/moderation/pending', {
              headers: { 'x-admin-token': tok },
            });
            if (pendResp.ok) {
              const qData = (await pendResp.json()) as {
                pending?: Array<Omit<PublicSongRecord, 'source'>>;
                recentApproved?: Array<Omit<PublicSongRecord, 'source'>>;
              };
              setPendingList((qData.pending || []).map((s) => ({ ...s, source: 'community' })));
              setApprovedModList(
                (qData.recentApproved || []).map((s) => ({ ...s, source: 'community' }))
              );
            }
          } else if (!st.isAdmin && tok) {
            setAdminToken('');
            try {
              sessionStorage.removeItem(ADMIN_SESSION_KEY);
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // ignore
      }
    },
    [adminToken]
  );

  // If opened from a ?moderate=...&token=... link in email to кіберміха, load that song immediately
  useEffect(() => {
    if (!open || !initialModerationLink) return;
    let active = true;
    (async () => {
      try {
        const resp = await fetch(
          `/api/moderation/inspect?id=${encodeURIComponent(
            initialModerationLink.id
          )}&token=${encodeURIComponent(initialModerationLink.token)}`
        );
        const data = (await resp.json()) as {
          song?: Omit<PublicSongRecord, 'source'>;
          error?: string;
        };
        if (!active) return;
        if (!resp.ok || !data.song) {
          setErrorMsg(data.error || 'Не вдалося відкрити трек за посиланням перевірки.');
          return;
        }
        setInspectSong({ ...data.song, source: 'community' });
      } catch {
        if (active) setErrorMsg('Помилка завантаження заявки на модерацію.');
      }
    })();
    return () => {
      active = false;
    };
  }, [open, initialModerationLink]);

  useEffect(() => {
    if (open) {
      void fetchSongs();
      void fetchModerationStatusAndQueue();
    }
  }, [open, fetchSongs, fetchModerationStatusAndQueue]);

  const hasLocalAudioInProject = useMemo(() => {
    return currentProject.tracks.some(
      (t) =>
        (t.instrument.type === 'sampler' &&
          (t.instrument.params.sampleUrl.startsWith('idb://') ||
            t.instrument.params.sampleUrl.startsWith('blob:'))) ||
        t.audioClips.some(
          (ac) => ac.sampleUrl.startsWith('idb://') || ac.sampleUrl.startsWith('blob:')
        )
    );
  }, [currentProject]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return songs.filter((s) => {
      if (genreFilter !== 'Всі' && s.genre !== genreFilter) return false;
      if (
        q &&
        !s.title.toLowerCase().includes(q) &&
        !s.authorName.toLowerCase().includes(q) &&
        !s.genre.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [songs, searchQuery, genreFilter]);

  if (!open) return null;

  const handlePreviewSong = async (song: PublicSongRecord) => {
    if (playingSongId === song.id) {
      audioEngine.stopPlayback(true);
      setPlayingSongId(null);
      return;
    }
    audioEngine.stopPlayback(true);
    setPlayingSongId(song.id);
    await audioEngine.startPlayback(song.projectData, 'song', false, 0);
  };

  const handleToggleLike = async (song: PublicSongRecord) => {
    if (song.source !== 'community' || busyLikeId) return;
    setBusyLikeId(song.id);
    try {
      const resp = await fetch(`/api/songs/${encodeURIComponent(song.id)}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { liked: boolean; likesCount: number };
        setSongs((prev) =>
          prev.map((s) =>
            s.id === song.id ? { ...s, liked: data.liked, likesCount: data.likesCount } : s
          )
        );
      }
    } finally {
      setBusyLikeId(null);
    }
  };

  const handleSubmitForModeration = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = pubTitle.trim().slice(0, 80) || 'Мій трек';
    const cleanAuthor = pubAuthor.trim().slice(0, 50);
    if (!cleanAuthor) {
      setErrorMsg('Вкажіть ваш нікнейм (його також можна змінити в Налаштуваннях).');
      return;
    }

    onUpdateAuthorName(cleanAuthor);
    setSubmitting(true);
    setErrorMsg(null);
    setSubmitResult(null);

    const { projectData } = sanitizeProjectForPublish(currentProject, cleanTitle);
    const payloadBytes = new Blob([JSON.stringify(projectData)]).size;
    if (payloadBytes > 850_000) {
      setSubmitting(false);
      setErrorMsg('Проєкт занадто великий для надсилання (>850 КБ). Приберіть зайві ноти.');
      return;
    }

    try {
      const resp = await fetch('/api/moderation/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cleanTitle,
          authorName: cleanAuthor,
          genre: pubGenre,
          projectData,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        emailSent?: boolean;
        adminEmailConfigured?: boolean;
        emailNotice?: string;
      };
      if (!resp.ok || !data.ok) {
        setErrorMsg(data.error || 'Не вдалося надіслати трек на перевірку.');
        return;
      }
      setSubmitResult({
        notice: data.emailNotice || 'Трек передано на перевірку кібермісі.',
        emailSent: Boolean(data.emailSent),
        adminEmailConfigured: Boolean(data.adminEmailConfigured),
      });
      void fetchModerationStatusAndQueue();
    } catch {
      setErrorMsg('Помилка з’єднання з сервером.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginPassword.trim()) return;
    setAuthBusy(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/moderation/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: loginPassword,
          adminEmail: setupEmail.trim() || undefined,
          setupFirst: !modStatus?.hasAdminPassword,
        }),
      });
      const data = (await resp.json()) as { adminToken?: string; error?: string };
      if (!resp.ok || !data.adminToken) {
        setErrorMsg(data.error || 'Помилка входу модератора.');
        return;
      }
      setAdminToken(data.adminToken);
      setLoginPassword('');
      try {
        sessionStorage.setItem(ADMIN_SESSION_KEY, data.adminToken);
      } catch {
        // ignore
      }
      await fetchModerationStatusAndQueue(data.adminToken);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleModerationDecision = async (
    songId: string,
    decision: 'approve' | 'reject',
    overrideToken?: string
  ) => {
    setModBusyId(songId);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/moderation/decision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(adminToken ? { 'x-admin-token': adminToken } : {}),
        },
        body: JSON.stringify({
          id: songId,
          token: overrideToken,
          decision,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        setErrorMsg(data.error || 'Не вдалося виконати дію модерації.');
        return;
      }

      if (playingSongId === songId) {
        audioEngine.stopPlayback(true);
        setPlayingSongId(null);
      }
      if (inspectSong?.id === songId) {
        setInspectSong(null);
        onClearModerationLink?.();
      }

      setModToast(
        decision === 'approve'
          ? 'Трек схвалено і викладено в онлайн!'
          : 'Заявку відхилено.'
      );
      setTimeout(() => setModToast(null), 3000);
      await fetchSongs();
      await fetchModerationStatusAndQueue();
    } finally {
      setModBusyId(null);
    }
  };

  const handleSaveAdminEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const resp = await fetch('/api/moderation/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({ adminEmail: modEmailEdit.trim() }),
    });
    const data = (await resp.json()) as { ok?: boolean; error?: string };
    if (!resp.ok || !data.ok) {
      setErrorMsg(data.error || 'Не вдалося зберегти пошту.');
      return;
    }
    setModToast('Пошту кіберміха збережено!');
    setTimeout(() => setModToast(null), 2500);
    await fetchModerationStatusAndQueue();
  };

  const handleAdminDeleteSong = async (songId: string) => {
    if (!adminToken) return;
    setModBusyId(songId);
    try {
      const resp = await fetch(`/api/moderation/song/${encodeURIComponent(songId)}`, {
        method: 'DELETE',
        headers: { 'x-admin-token': adminToken },
      });
      if (resp.ok) {
        await fetchSongs();
        await fetchModerationStatusAndQueue();
      }
    } finally {
      setModBusyId(null);
    }
  };

  const renderSongReviewCard = (song: PublicSongRecord, tokenForSingle?: string) => {
    const isPlayingThis = playingSongId === song.id;
    return (
      <div
        key={song.id}
        className="p-4 bg-[#101318] border border-[#2A3344] rounded-lg space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">{song.title}</div>
            <div className="text-xs text-[#9AA3B5]">
              Нікнейм автора: <span className="text-emerald-300 font-medium">{song.authorName}</span>
            </div>
          </div>
          <span className="px-2.5 py-0.5 text-[11px] bg-[#1B2029] border border-[#2B3240] text-sky-300 rounded shrink-0">
            {song.genre}
          </span>
        </div>

        <div className="text-xs text-[#7E8799] font-mono-tabular">
          {song.bpm} BPM · {song.tracksCount} доріжок · {song.totalBars} тактів
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E2430]">
          <button
            type="button"
            onClick={() => void handlePreviewSong(song)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded ${
              isPlayingThis
                ? 'bg-emerald-500 text-[#0A0E0C]'
                : 'bg-[#1D222B] hover:bg-[#272D39] text-white border border-[#2D3442]'
            }`}
          >
            {isPlayingThis ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                Стоп
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                Прослухати
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              audioEngine.stopPlayback(true);
              setPlayingSongId(null);
              onOpenProjectInStudio(song.projectData);
              onClose();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1C212A] hover:bg-[#252D3B] border border-[#2C3340] text-[#D5DCE8] rounded"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Відкрити у студії
          </button>

          <div className="flex-1" />

          <button
            type="button"
            disabled={modBusyId === song.id}
            onClick={() => void handleModerationDecision(song.id, 'approve', tokenForSingle)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-[#08110D] rounded"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Схвалити і викласти
          </button>

          <button
            type="button"
            disabled={modBusyId === song.id}
            onClick={() => void handleModerationDecision(song.id, 'reject', tokenForSingle)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-300 rounded"
          >
            <XCircle className="w-3.5 h-3.5" />
            Відхилити
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl bg-[#14171D] border border-[#2A303D] rounded-lg shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-[#222731] bg-[#171B23]">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Онлайн-спільнота пісень</h2>
            <span className="hidden sm:inline text-[11px] text-[#8F98AA]">
              · Без реєстрації (нікнейм у налаштуваннях)
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              onClearModerationLink?.();
              onClose();
            }}
            className="p-1 text-[#8F98AA] hover:text-white rounded"
            aria-label="Закрити онлайн-спільноту"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-[#202530] bg-[#12151B]">
          <div className="flex flex-wrap items-center gap-1.5 bg-[#0F1115] p-1 rounded border border-[#232833]">
            <button
              type="button"
              onClick={() => setTab('browse')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                tab === 'browse' ? 'bg-[#222732] text-white' : 'text-[#8F98AA] hover:text-white'
              }`}
            >
              <Music className="w-3.5 h-3.5" />
              Слухати пісні
            </button>
            <button
              type="button"
              onClick={() => setTab('publish')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                tab === 'publish'
                  ? 'bg-emerald-500 text-[#0A0E0C] font-semibold'
                  : 'text-[#8F98AA] hover:text-white'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Викласти трек
            </button>
            <button
              type="button"
              onClick={() => setTab('moderation')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                tab === 'moderation'
                  ? 'bg-amber-500 text-[#0A0E0C] font-semibold'
                  : 'text-[#8F98AA] hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Модерація кіберміха
              {modStatus && modStatus.pendingCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] rounded bg-black/25 font-mono-tabular">
                  {modStatus.pendingCount}
                </span>
              )}
            </button>
          </div>

          {tab === 'browse' && (
            <button
              type="button"
              onClick={() => void fetchSongs()}
              disabled={loadingList}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#1C212A] hover:bg-[#252B37] border border-[#2C3340] text-[#D5DCE8] rounded"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Оновити</span>
            </button>
          )}
        </div>

        {/* Banners */}
        {errorMsg && (
          <div className="mx-4 sm:mx-5 mt-3 p-2.5 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {modToast && (
          <div className="mx-4 sm:mx-5 mt-3 p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded text-xs text-emerald-200 flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{modToast}</span>
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {tab === 'browse' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#6D778B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Пошук за назвою або нікнеймом..."
                    className="w-full bg-[#0F1115] border border-[#2A313E] rounded pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#687184] focus:outline-none focus:border-emerald-500/60"
                  />
                </div>
                <select
                  value={genreFilter}
                  onChange={(e) => setGenreFilter(e.target.value)}
                  className="bg-[#0F1115] border border-[#2A313E] rounded px-3 py-1.5 text-xs text-white focus:outline-none"
                >
                  <option value="Всі">Усі жанри</option>
                  {GENRES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              {loadingList ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#8F98AA]">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  Завантаження перевірених треків...
                </div>
              ) : filteredSongs.length === 0 ? (
                <div className="p-8 bg-[#101318] border border-[#232833] rounded-lg text-center space-y-2.5">
                  <div className="text-sm font-medium text-white">Поки що немає схвалених пісень</div>
                  <p className="text-xs text-[#8F98AA]">
                    Надішліть свій трек на перевірку — після прослуховування модератором кіберміхою він з’явиться тут!
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('publish')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#0A0E0C] rounded"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    Викласти трек
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredSongs.map((song) => {
                    const isPlayingThis = playingSongId === song.id;
                    const isLiked = Boolean(song.liked);
                    return (
                      <div
                        key={song.id}
                        className="p-4 bg-[#101318] border border-[#242934] hover:border-[#343C4C] rounded-lg flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">
                              {song.title}
                            </div>
                            <div className="text-xs text-[#8F98AA] truncate">
                              Автор: {song.authorName}
                            </div>
                          </div>
                          <span className="px-2 py-0.5 text-[11px] bg-[#1B2029] border border-[#2B3240] text-sky-300 rounded shrink-0">
                            {song.genre}
                          </span>
                        </div>

                        <div className="text-[11px] text-[#7E8799] font-mono-tabular">
                          {song.bpm} BPM · {song.tracksCount} доріжок · {song.totalBars} тактів
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1D222C]">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handlePreviewSong(song)}
                              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded ${
                                isPlayingThis
                                  ? 'bg-emerald-500 text-[#0A0E0C]'
                                  : 'bg-[#1D222B] hover:bg-[#272D39] text-white border border-[#2D3442]'
                              }`}
                            >
                              {isPlayingThis ? (
                                <>
                                  <Square className="w-3 h-3 fill-current" />
                                  Стоп
                                </>
                              ) : (
                                <>
                                  <Play className="w-3 h-3 fill-current" />
                                  Слухати
                                </>
                              )}
                            </button>

                            {song.source === 'community' && (
                              <button
                                type="button"
                                disabled={busyLikeId === song.id}
                                onClick={() => void handleToggleLike(song)}
                                className={`flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border transition-colors ${
                                  isLiked
                                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                    : 'bg-[#181C24] hover:bg-[#222733] text-[#CBD2DF] border-[#2A313E]'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                                <span className="font-mono-tabular">{song.likesCount}</span>
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              audioEngine.stopPlayback(true);
                              setPlayingSongId(null);
                              onOpenProjectInStudio(song.projectData);
                              onClose();
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#1C212A] hover:bg-emerald-500 hover:text-black border border-[#2C3340] text-emerald-300 rounded transition-colors"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            У студію
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'publish' && (
            <form onSubmit={handleSubmitForModeration} className="max-w-lg mx-auto space-y-4 text-xs">
              <div className="p-3.5 bg-[#101318] border border-sky-500/30 rounded-lg space-y-1">
                <div className="font-semibold text-sky-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  Без реєстрації · Перевірка перед публікацією
                </div>
                <p className="text-[#9AA3B5] leading-relaxed">
                  Впишіть ваш нікнейм і надішліть трек. Перед появою онлайн повідомлення прийде на пошту{' '}
                  <strong className="text-white">кіберміха</strong>, щоб він міг прослухати й підтвердити пісню.
                </p>
              </div>

              {hasLocalAudioInProject && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded text-amber-200 leading-relaxed">
                  У треку є локальні записи з мікрофона або диска. Інструменти, біт, бас і
                  інтернет-звуки збережуться повністю, а локальні файли пристрою не передаватимуться.
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block font-medium text-[#D5DCE8]">Назва пісні</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={pubTitle}
                  onChange={(e) => setPubTitle(e.target.value)}
                  className="w-full bg-[#0F1115] border border-[#2A313E] rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/60"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-medium text-[#D5DCE8]">
                    Ваш нікнейм (зберігається в Налаштуваннях)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={pubAuthor}
                    onChange={(e) => setPubAuthor(e.target.value)}
                    placeholder="Наприклад: DJ Тарас"
                    className="w-full bg-[#0F1115] border border-[#2A313E] rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-medium text-[#D5DCE8]">Жанр</label>
                  <select
                    value={pubGenre}
                    onChange={(e) => setPubGenre(e.target.value as GenreType)}
                    className="w-full bg-[#0F1115] border border-[#2A313E] rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/60"
                  >
                    {GENRES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-3 bg-[#101318] border border-[#232833] rounded text-[#9AA3B5] font-mono-tabular">
                Трек: {currentProject.bpm} BPM · {currentProject.tracks.length} доріжок ·{' '}
                {currentProject.totalBars} тактів
              </div>

              {submitResult && (
                <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/35 rounded-lg space-y-1.5 text-emerald-200">
                  <div className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Трек надіслано на перевірку!
                  </div>
                  <div className="text-[11px] leading-relaxed">{submitResult.notice}</div>
                  {!submitResult.emailSent && (
                    <div className="text-[11px] text-amber-300">
                      Щоб листи автоматично приходили на пошту кіберміха, вкажіть його повний email у кабінеті «Модерація» та додайте ключ пошти (RESEND_API_KEY або SMTP) у Secrets.
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-[#0A0E0C] rounded"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Надсилання на перевірку...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-4 h-4" />
                    Надіслати на перевірку кібермісі
                  </>
                )}
              </button>
            </form>
          )}

          {tab === 'moderation' && (
            <div className="space-y-4 text-xs">
              {/* Direct Email Review Link View */}
              {inspectSong && initialModerationLink && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-amber-300 font-semibold">
                    <Mail className="w-4 h-4" />
                    Перевірка треку за посиланням із листа для кіберміха
                  </div>
                  {renderSongReviewCard(inspectSong, initialModerationLink.token)}
                </div>
              )}

              {/* Moderator Cabinet Login or Queue */}
              {!modStatus?.isAdmin ? (
                <form
                  onSubmit={handleAdminAuth}
                  className="max-w-md mx-auto p-4 bg-[#101318] border border-[#262E3E] rounded-lg space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Lock className="w-4 h-4 text-amber-400" />
                    {modStatus?.hasAdminPassword
                      ? 'Вхід у кабінет перевірки кіберміха'
                      : 'Перше налаштування модерації кіберміха'}
                  </div>
                  <p className="text-[#8F98AA] leading-relaxed">
                    {modStatus?.hasAdminPassword
                      ? 'Введіть пароль модератора, щоб прослуховувати нові заявки та схвалювати треки в онлайн.'
                      : 'Задайте пароль модератора та пошту кіберміха (куди надходитимуть сповіщення про нові треки).'}
                  </p>

                  {!modStatus?.hasAdminPassword && (
                    <div className="space-y-1">
                      <label className="block text-[#D5DCE8] font-medium">
                        Повна пошта кіберміха (для листів)
                      </label>
                      <input
                        type="email"
                        value={setupEmail}
                        onChange={(e) => setSetupEmail(e.target.value)}
                        placeholder="kibermiha@gmail.com"
                        className="w-full bg-[#0B0E14] border border-[#2A313E] rounded px-3 py-2 text-xs text-white"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="block text-[#D5DCE8] font-medium">
                      {modStatus?.hasAdminPassword ? 'Пароль модератора' : 'Придумайте пароль модератора'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Мінімум 4 символи"
                      className="w-full bg-[#0B0E14] border border-[#2A313E] rounded px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full py-2 font-semibold bg-amber-500 hover:bg-amber-400 text-[#0A0E0C] rounded"
                  >
                    {authBusy ? 'Перевірка...' : 'Відкрити чергу перевірки'}
                  </button>
                </form>
              ) : (
                <div className="space-y-5">
                  {/* Admin Email & Transport Status */}
                  <div className="p-3.5 bg-[#101318] border border-[#262E3E] rounded-lg space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white flex items-center gap-1.5">
                        <Mail className="w-4 h-4 text-emerald-400" />
                        Пошта сповіщень для кіберміха
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          modStatus.mailTransportConfigured && modStatus.adminEmailConfigured
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        {modStatus.mailTransportConfigured && modStatus.adminEmailConfigured
                          ? 'Авто-листи увімкнено'
                          : 'Очікує поштовий ключ у Secrets (RESEND_API_KEY або SMTP)'}
                      </span>
                    </div>

                    <form onSubmit={handleSaveAdminEmail} className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        required
                        value={modEmailEdit}
                        onChange={(e) => setModEmailEdit(e.target.value)}
                        placeholder="Введіть повну пошту кіберміха (наприклад, ...@gmail.com)"
                        className="flex-1 bg-[#0B0E14] border border-[#2A313E] rounded px-3 py-1.5 text-xs text-white"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 bg-[#1E2534] hover:bg-[#2A3449] border border-[#323D52] text-white font-medium rounded shrink-0"
                      >
                        Зберегти email
                      </button>
                    </form>
                  </div>

                  {/* Pending Queue */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                      Очікують на прослуховування та перевірку ({pendingList.length})
                    </h3>
                    {pendingList.length === 0 ? (
                      <div className="p-6 bg-[#101318] border border-[#232833] rounded-lg text-center text-[#8F98AA]">
                        Черга модерації порожня. Нові надіслані треки з’являться тут і на пошті.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {pendingList.map((song) => renderSongReviewCard(song))}
                      </div>
                    )}
                  </div>

                  {/* Approved List management */}
                  {approvedModList.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8F98AA]">
                        Останні схвалені треки ({approvedModList.length})
                      </h3>
                      <div className="space-y-1.5">
                        {approvedModList.map((song) => (
                          <div
                            key={song.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 bg-[#101318] border border-[#222834] rounded"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-medium text-white">{song.title}</span>
                              <span className="text-[#8F98AA]"> — {song.authorName}</span>
                            </div>
                            <button
                              type="button"
                              disabled={modBusyId === song.id}
                              onClick={() => void handleAdminDeleteSong(song.id)}
                              className="p-1 text-[#7E8799] hover:text-red-400"
                              title="Видалити з онлайну"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
