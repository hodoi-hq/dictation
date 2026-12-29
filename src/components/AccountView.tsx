import React, { useState } from 'react';
import {
  canUseLocalRehearsal,
  isConnectConfigured,
  signInLocalRehearsal,
  signInWithConnect,
  type HodoiSession,
} from '../services/hodoiAuth';
import { flushActivityQueue } from '../services/activitySync';
import { SpinnerIcon, UserCircleIcon } from './icons';

type Lang = 'en' | 'vi';

const strings: Record<Lang, Record<string, string>> = {
  en: {
    title: 'HODOI Account',
    connected: 'Connected',
    guestBadge: 'Local Guest',
    toggle: 'Tiếng Việt',
    guestIntro: 'You are using HODOI Dictation locally — no sign-in required. Link a HODOI account anytime to sync privacy-safe aggregate study metrics for AI Coaching and future Challenges.',
    consentLabel: 'I understand and agree to the data-collection notice below.',
    connectButton: 'Sign in with HODOI',
    localButton: 'Continue in local rehearsal (dev only, no sync)',
    connectNotConfigured: 'HODOI Connect is not configured. Set VITE_HODOI_CONNECT_ISSUER and VITE_HODOI_CONNECT_CLIENT_ID in .env.local.',
    connectError: 'HODOI sign-in failed.',
    localError: 'Could not start local rehearsal.',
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
    linkedLabel: 'Linked',
    modeConnect: 'HODOI Connect',
    modeLocal: 'Local rehearsal',
    syncTitle: 'Activity sync',
    pendingEvents: 'pending events',
    syncNow: 'Sync now',
    syncing: 'Syncing...',
    nothingToSync: 'Nothing new to sync',
    synced: 'Synced',
    events: 'event(s)',
    syncFailed: 'Sync failed',
    signOut: 'Disconnect / Sign out',
  },
  vi: {
    title: 'Tài khoản HODOI',
    connected: 'Đã kết nối',
    guestBadge: 'Khách cục bộ',
    toggle: 'English',
    guestIntro: 'Bạn đang dùng HODOI Dictation ngay trên máy — không cần đăng nhập. Bạn có thể liên kết tài khoản HODOI bất cứ lúc nào để đồng bộ các chỉ số học tập tổng hợp an toàn riêng tư cho AI Coaching và Challenges tương lai.',
    consentLabel: 'Tôi đã hiểu và đồng ý với thông báo thu thập dữ liệu bên dưới.',
    connectButton: 'Đăng nhập với HODOI',
    localButton: 'Tiếp tục chế độ luyện cục bộ (chỉ cho phát triển, không đồng bộ)',
    connectNotConfigured: 'HODOI Connect chưa được cấu hình. Hãy đặt VITE_HODOI_CONNECT_ISSUER và VITE_HODOI_CONNECT_CLIENT_ID trong .env.local.',
    connectError: 'Đăng nhập HODOI thất bại.',
    localError: 'Không thể bắt đầu chế độ luyện cục bộ.',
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
    linkedLabel: 'Đã liên kết',
    modeConnect: 'HODOI Connect',
    modeLocal: 'Luyện cục bộ',
    syncTitle: 'Đồng bộ hoạt động',
    pendingEvents: 'sự kiện đang chờ',
    syncNow: 'Đồng bộ ngay',
    syncing: 'Đang đồng bộ...',
    nothingToSync: 'Không có gì mới để đồng bộ',
    synced: 'Đã đồng bộ',
    events: 'sự kiện',
    syncFailed: 'Đồng bộ thất bại',
    signOut: 'Ngắt kết nối / Đăng xuất',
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
      <div className="rounded-xl border border-brand-success/30 bg-brand-success/10 p-4 text-brand-success">
        <p className="font-semibold">{t.stayLocalTitle}</p>
        <p className="mt-1">{t.stayLocalBody}</p>
      </div>
      <p className="text-brand-text-dim">{t.queueNote}</p>
    </div>
  );
};

interface AccountViewProps {
  session: HodoiSession | null;
  pendingCount: number;
  onSignedIn: (session: HodoiSession) => void;
  onSynced: () => void;
  onSignOut: () => void;
}

const AccountView: React.FC<AccountViewProps> = ({
  session,
  pendingCount,
  onSignedIn,
  onSynced,
  onSignOut,
}) => {
  const [lang, setLang] = useState<Lang>('en');
  const [consented, setConsented] = useState(false);
  const [loading, setLoading] = useState<'connect' | 'local' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const t = strings[lang];

  const handleConnect = async () => {
    if (!consented) return;
    setLoading('connect');
    setError(null);
    try {
      onSignedIn(await signInWithConnect());
    } catch (err) {
      setError(err instanceof Error ? err.message : t.connectError);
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
      setError(err instanceof Error ? err.message : t.localError);
    } finally {
      setLoading(null);
    }
  };

  const handleSync = async () => {
    if (!session || session.mode !== 'connect') return;
    setSyncing(true);
    setSyncStatus(null);
    try {
      const result = await flushActivityQueue(session);
      if (result.error) setSyncStatus(`${t.syncFailed}: ${result.error}`);
      else setSyncStatus(result.sent > 0 ? `${t.synced} ${result.sent} ${t.events}` : t.nothingToSync);
      onSynced();
    } catch (err) {
      setSyncStatus(`${t.syncFailed}: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-white">
            <UserCircleIcon className="w-6 h-6" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">{t.title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
              session
                ? 'border-brand-success/30 bg-brand-success/15 text-brand-success'
                : 'border-white/[0.08] bg-white/[0.06] text-brand-text-dim'
            }`}
          >
            {session ? t.connected : t.guestBadge}
          </span>
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'vi' : 'en')}
            className="rounded-full border border-white/[0.08] bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.11] transition-colors"
          >
            {t.toggle}
          </button>
        </div>
      </header>

      {session ? (
        <div className="space-y-5">
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.04] p-6 sm:p-7 flex flex-wrap items-center gap-4">
            <div className="w-14 h-14 rounded-full bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-xl font-bold text-white shrink-0">
              {session.displayName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-bold text-white truncate">{session.displayName}</h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold ${
                    session.mode === 'connect'
                      ? 'border-brand-success/30 bg-brand-success/15 text-brand-success'
                      : 'border-white/[0.08] bg-white/[0.06] text-brand-text-dim'
                  }`}
                >
                  {session.mode === 'connect' ? t.modeConnect : t.modeLocal}
                </span>
                <span className="text-brand-text-dim">
                  {t.linkedLabel} {new Date(session.consentedAt).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US')}
                </span>
              </div>
            </div>
          </section>

          {session.mode === 'connect' && (
            <section className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-white">{t.syncTitle}</h2>
                <p className="mt-1 text-sm text-brand-text-dim">
                  <span className="font-semibold text-white tabular-nums">{pendingCount}</span> {t.pendingEvents}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {syncStatus && <span className="text-xs text-brand-text-dim">{syncStatus}</span>}
                <button
                  type="button"
                  onClick={handleSync}
                  disabled={syncing}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-black font-semibold text-sm hover:bg-neutral-200 transition-colors disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed"
                >
                  {syncing && <SpinnerIcon className="w-4 h-4" />}
                  {syncing ? t.syncing : t.syncNow}
                </button>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7 space-y-4">
            <h2 className="text-lg font-bold text-white">{t.privacyTitle}</h2>
            <PrivacyNotice lang={lang} />
          </section>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onSignOut}
              className="px-5 py-2.5 rounded-full border border-rose-500/25 bg-rose-500/10 text-sm font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
            >
              {t.signOut}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.04] p-6 sm:p-7">
            <p className="text-base leading-relaxed text-brand-text">{t.guestIntro}</p>
          </section>

          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7 space-y-4">
            <h2 className="text-lg font-bold text-white">{t.privacyTitle}</h2>
            <PrivacyNotice lang={lang} />
          </section>

          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.04] p-6 space-y-4">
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
              <div className="rounded-xl border border-brand-error/40 bg-rose-950/40 p-3 text-sm text-brand-error" role="alert">
                {error}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={handleConnect}
                disabled={!consented || loading !== null}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-white text-black font-semibold hover:bg-neutral-200 transition-colors disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed"
              >
                {loading === 'connect' && <SpinnerIcon className="w-5 h-5" />}
                {t.connectButton}
              </button>
              {canUseLocalRehearsal() && (
                <button
                  type="button"
                  onClick={handleLocal}
                  disabled={!consented || loading !== null}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-white/[0.06] border border-white/[0.08] text-white font-semibold hover:bg-white/[0.11] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {loading === 'local' && <SpinnerIcon className="w-5 h-5" />}
                  {t.localButton}
                </button>
              )}
            </div>
            {!isConnectConfigured() && (
              <p className="text-xs text-brand-text-dim">{t.connectNotConfigured}</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default AccountView;
