import React, { useState } from 'react';
import {
  canUseLocalRehearsal,
  isConnectConfigured,
  signInLocalRehearsal,
  signInWithConnect,
  type HodoiSession,
} from '../services/hodoiAuth';
import { flushActivityQueue } from '../services/activitySync';
import { SpinnerIcon } from './icons';

type Lang = 'en' | 'vi';

const strings: Record<Lang, Record<string, string>> = {
  en: {
    title: 'HODOI Dictation',
    subtitle: 'Practice dictation with your own local audio and subtitles.',
    signInIntro: 'Sign in to HODOI to continue. Your audio, subtitles, and vault folders stay on this computer.',
    consentLabel: 'I understand and agree to the data-collection notice below.',
    connectButton: 'Sign in with HODOI',
    localButton: 'Continue in local rehearsal (dev only, no sync)',
    connectNotConfigured: 'HODOI Connect is not configured. Set VITE_HODOI_CONNECT_ISSUER and VITE_HODOI_CONNECT_CLIENT_ID in .env.local.',
    privacyTitle: 'What HODOI receives',
    dataIntro: 'Only these fields are sent to HODOI for AI Coaching and future Challenges:',
    fieldDuration: 'Practice duration in seconds and blocks solved',
    fieldAccuracy: 'Accuracy % and error rate (WER for English, CER for Chinese)',
    fieldLanguage: 'Language and completion timestamp',
    fieldIds: 'Opaque event IDs and a one-way SHA-256 hash of the activity ID (never filenames or paths)',
    fieldAccount: 'Your HODOI account subject, so the session is linked to your account',
    stayLocalTitle: 'Stays 100% on your computer',
    stayLocalBody: 'Audio/video files, .srt subtitles, vault folder paths, filenames, and your typed answers or personal notes are never sent to HODOI.',
    queueNote: 'When signed in with HODOI Connect, events are sent only after you finish a session or press "Sync now". If you are offline, up to 500 events are kept on this device until the next sync. Local rehearsal never sends anything.',
    toggle: 'Tiếng Việt',
  },
  vi: {
    title: 'HODOI Dictation',
    subtitle: 'Luyện nghe chép chính tả bằng âm thanh và phụ đề trên máy của bạn.',
    signInIntro: 'Đăng nhập HODOI để tiếp tục. Âm thanh, phụ đề và thư mục vault của bạn luôn ở trên máy tính này.',
    consentLabel: 'Tôi đã hiểu và đồng ý với thông báo thu thập dữ liệu bên dưới.',
    connectButton: 'Đăng nhập với HODOI',
    localButton: 'Tiếp tục chế độ luyện cục bộ (chỉ cho phát triển, không đồng bộ)',
    connectNotConfigured: 'HODOI Connect chưa được cấu hình. Hãy đặt VITE_HODOI_CONNECT_ISSUER và VITE_HODOI_CONNECT_CLIENT_ID trong .env.local.',
    privacyTitle: 'Dữ liệu HODOI nhận được',
    dataIntro: 'Chỉ các trường sau được gửi đến HODOI để phục vụ AI Coaching và Challenges tương lai:',
    fieldDuration: 'Thời lượng luyện tập (giây) và số khối đã giải',
    fieldAccuracy: 'Độ chính xác % và tỷ lệ lỗi (WER cho tiếng Anh, CER cho tiếng Trung)',
    fieldLanguage: 'Ngôn ngữ và thời điểm hoàn thành',
    fieldIds: 'Mã sự kiện ngẫu nhiên và mã băm SHA-256 một chiều của mã hoạt động (không bao giờ gồm tên tệp hay đường dẫn)',
    fieldAccount: 'Mã tài khoản HODOI của bạn để gắn phiên luyện với tài khoản',
    stayLocalTitle: 'Luôn nằm 100% trên máy của bạn',
    stayLocalBody: 'Tệp âm thanh/video, phụ đề .srt, đường dẫn thư mục vault, tên tệp, nội dung bạn gõ và ghi chú cá nhân không bao giờ được gửi đến HODOI.',
    queueNote: 'Khi đăng nhập bằng HODOI Connect, dữ liệu chỉ được gửi sau khi bạn hoàn thành phiên luyện hoặc bấm "Đồng bộ ngay". Khi mất mạng, tối đa 500 sự kiện được giữ lại trên máy cho lần đồng bộ sau. Chế độ luyện cục bộ không gửi gì cả.',
    toggle: 'English',
  },
};

const PrivacyNotice: React.FC<{ lang: Lang }> = ({ lang }) => {
  const t = strings[lang];
  return (
    <div className="space-y-3 text-sm">
      <p className="text-brand-text-dim">{t.dataIntro}</p>
      <ul className="list-disc pl-5 space-y-1 text-brand-text">
        <li>{t.fieldDuration}</li>
        <li>{t.fieldAccuracy}</li>
        <li>{t.fieldLanguage}</li>
        <li>{t.fieldIds}</li>
        <li>{t.fieldAccount}</li>
      </ul>
      <div className="rounded-md border border-brand-success/40 bg-brand-success/10 p-3 text-brand-success">
        <p className="font-semibold">{t.stayLocalTitle}</p>
        <p className="mt-1">{t.stayLocalBody}</p>
      </div>
      <p className="text-brand-text-dim">{t.queueNote}</p>
    </div>
  );
};

interface HodoiGateProps {
  onSignedIn: (session: HodoiSession) => void;
}

const HodoiGate: React.FC<HodoiGateProps> = ({ onSignedIn }) => {
  const [lang, setLang] = useState<Lang>('en');
  const [consented, setConsented] = useState(false);
  const [loading, setLoading] = useState<'connect' | 'local' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = strings[lang];

  const handleConnect = async () => {
    if (!consented) return;
    setLoading('connect');
    setError(null);
    try {
      onSignedIn(await signInWithConnect());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'HODOI sign-in failed.');
    } finally {
      setLoading(null);
    }
  };

  const handleLocal = async () => {
    if (!consented) return;
    setLoading('local');
    setError(null);
    try {
      onSignedIn(await signInLocalRehearsal());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start local rehearsal.');
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="min-h-screen bg-brand-primary text-brand-text flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl bg-brand-secondary/70 rounded-xl shadow-2xl border border-white/10 p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">{t.title}</h1>
            <p className="mt-1 text-brand-text-dim">{t.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'vi' : 'en')}
            className="shrink-0 px-3 py-1.5 rounded-md border border-brand-accent/40 text-brand-accent hover:bg-brand-accent/10 text-sm"
          >
            {t.toggle}
          </button>
        </div>

        <p className="text-brand-text">{t.signInIntro}</p>

        <div className="rounded-lg bg-brand-primary/60 p-4 border border-brand-secondary space-y-3">
          <h2 className="text-lg font-bold text-white">{t.privacyTitle}</h2>
          <PrivacyNotice lang={lang} />
        </div>

        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={consented}
            onChange={(e) => setConsented(e.target.checked)}
            className="mt-1 h-4 w-4 accent-sky-400"
          />
          <span className="text-sm text-brand-text">{t.consentLabel}</span>
        </label>

        {error && (
          <div className="rounded-md border border-brand-error/50 bg-red-900/40 p-3 text-sm text-brand-error" role="alert">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={handleConnect}
            disabled={!consented || loading !== null}
            className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-brand-accent text-brand-primary font-bold rounded-md hover:bg-sky-400 transition-colors disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed"
          >
            {loading === 'connect' && <SpinnerIcon className="w-5 h-5" />}
            {t.connectButton}
          </button>
          {!isConnectConfigured() && (
            <p className="text-xs text-brand-text-dim text-center">{t.connectNotConfigured}</p>
          )}
          {canUseLocalRehearsal() && (
            <button
              type="button"
              onClick={handleLocal}
              disabled={!consented || loading !== null}
              className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-brand-secondary border border-gray-600 text-brand-text font-semibold rounded-md hover:border-brand-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading === 'local' && <SpinnerIcon className="w-5 h-5" />}
              {t.localButton}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface HodoiAccountBarProps {
  session: HodoiSession;
  pendingCount: number;
  onSynced: () => void;
  onSignOut: () => void;
}

export const HodoiAccountBar: React.FC<HodoiAccountBarProps> = ({
  session,
  pendingCount,
  onSynced,
  onSignOut,
}) => {
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);

  const handleSync = async () => {
    setSyncing(true);
    setStatus(null);
    try {
      const result = await flushActivityQueue(session);
      if (result.error) setStatus(`Sync failed: ${result.error}`);
      else setStatus(result.sent > 0 ? `Synced ${result.sent} event(s)` : 'Nothing new to sync');
      onSynced();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-brand-secondary/80 p-3 text-sm space-y-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-7 h-7 rounded-full bg-brand-accent/15 text-brand-accent flex items-center justify-center text-xs font-bold shrink-0">
          {session.displayName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-white truncate">{session.displayName}</p>
          <span className="rounded-full bg-brand-accent/15 px-1.5 py-0.5 text-[10px] text-brand-accent">
            {session.mode === 'connect' ? 'HODOI Connect' : 'Local rehearsal'}
          </span>
        </div>
      </div>
      {session.mode === 'connect' && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-brand-text-dim">{pendingCount} pending</span>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing || pendingCount === 0}
            className="px-2.5 py-1 rounded-md bg-brand-accent text-brand-primary text-xs font-semibold hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
          >
            {syncing ? 'Syncing...' : 'Sync'}
          </button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowPrivacy(true)}
          className="flex-1 px-2 py-1 rounded-md border border-white/10 text-xs text-brand-text-dim hover:text-white hover:border-white/20 transition-colors"
        >
          Privacy
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="flex-1 px-2 py-1 rounded-md border border-white/10 text-xs text-brand-text-dim hover:text-white hover:border-white/20 transition-colors"
        >
          Sign out
        </button>
      </div>
      {status && <p className="text-[11px] text-brand-text-dim">{status}</p>}

      {showPrivacy && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Privacy notice"
          onClick={() => setShowPrivacy(false)}
        >
          <div
            className="w-full max-w-xl rounded-xl bg-brand-secondary border border-white/10 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-bold text-white">Privacy notice</h2>
              <button
                type="button"
                onClick={() => setShowPrivacy(false)}
                className="px-3 py-1 rounded-md bg-brand-primary text-brand-text-dim hover:text-white"
              >
                Close
              </button>
            </div>
            <PrivacyNotice lang="en" />
          </div>
        </div>
      )}
    </div>
  );
};

export default HodoiGate;
