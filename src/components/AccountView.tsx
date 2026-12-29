import React, { useState } from 'react';
import {
  canUseLocalRehearsal,
  isConnectConfigured,
  signInLocalRehearsal,
  signInWithConnect,
  type HodoiSession,
} from '../services/hodoiAuth';
import { flushActivityQueue } from '../services/activitySync';
import { useI18n } from '../i18n';
import { SpinnerIcon, UserCircleIcon } from './icons';

const PrivacyNotice: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="space-y-3 text-sm">
      <p className="text-brand-text-dim">{t('account.dataIntro')}</p>
      <ul className="list-disc pl-5 space-y-1 text-brand-text">
        <li>{t('account.fieldDuration')}</li>
        <li>{t('account.fieldAccuracy')}</li>
        <li>{t('account.fieldLanguage')}</li>
        <li>{t('account.fieldIds')}</li>
        <li>{t('account.fieldAccount')}</li>
      </ul>
      <div className="rounded-xl border border-brand-success/30 bg-brand-success/10 p-4 text-brand-success">
        <p className="font-semibold">{t('account.stayLocalTitle')}</p>
        <p className="mt-1">{t('account.stayLocalBody')}</p>
      </div>
      <p className="text-brand-text-dim">{t('account.queueNote')}</p>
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
  const { lang, t } = useI18n();
  const [consented, setConsented] = useState(false);
  const [loading, setLoading] = useState<'connect' | 'local' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);

  const dateLocale = lang === 'vi' ? 'vi-VN' : lang === 'zh' ? 'zh-CN' : 'en-US';

  const handleConnect = async () => {
    if (!consented) return;
    setLoading('connect');
    setError(null);
    try {
      onSignedIn(await signInWithConnect());
    } catch (err) {
      setError(err instanceof Error ? err.message : t('account.connectError'));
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
      setError(err instanceof Error ? err.message : t('account.localError'));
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
      if (result.error) setSyncStatus(`${t('account.syncFailed')}: ${result.error}`);
      else {
        setSyncStatus(
          result.sent > 0
            ? `${t('account.synced')} ${result.sent} ${t('account.events')}`
            : t('account.nothingToSync')
        );
      }
      onSynced();
    } catch (err) {
      setSyncStatus(
        `${t('account.syncFailed')}: ${err instanceof Error ? err.message : t('account.unknownError')}`
      );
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
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">{t('account.title')}</h1>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
              session
                ? 'border-brand-success/30 bg-brand-success/15 text-brand-success'
                : 'border-white/[0.08] bg-white/[0.06] text-brand-text-dim'
            }`}
          >
            {session ? t('account.connectedBadge') : t('account.guestBadge')}
          </span>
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
                  {session.mode === 'connect' ? t('account.modeConnect') : t('account.modeLocal')}
                </span>
                <span className="text-brand-text-dim">
                  {t('account.linkedLabel')} {new Date(session.consentedAt).toLocaleDateString(dateLocale)}
                </span>
              </div>
            </div>
          </section>

          {session.mode === 'connect' && (
            <section className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-white">{t('account.syncTitle')}</h2>
                <p className="mt-1 text-sm text-brand-text-dim">
                  <span className="font-semibold text-white tabular-nums">{pendingCount}</span> {t('account.pendingEvents')}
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
                  {syncing ? t('account.syncing') : t('account.syncNow')}
                </button>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7 space-y-4">
            <h2 className="text-lg font-bold text-white">{t('account.privacyTitle')}</h2>
            <PrivacyNotice />
          </section>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onSignOut}
              className="px-5 py-2.5 rounded-full border border-rose-500/25 bg-rose-500/10 text-sm font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
            >
              {t('account.signOut')}
            </button>
          </div>
          <p className="text-right text-xs text-brand-text-dim">{t('account.signOutNote')}</p>
        </div>
      ) : (
        <div className="space-y-5">
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.04] p-6 sm:p-7">
            <p className="text-base leading-relaxed text-brand-text">{t('account.guestIntro')}</p>
          </section>

          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7 space-y-4">
            <h2 className="text-lg font-bold text-white">{t('account.privacyTitle')}</h2>
            <PrivacyNotice />
          </section>

          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.04] p-6 space-y-4">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={consented}
                onChange={(e) => setConsented(e.target.checked)}
                className="mt-1 h-4 w-4 accent-sky-400"
              />
              <span className="text-sm text-brand-text">{t('account.consentLabel')}</span>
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
                {t('account.signInHodoi')}
              </button>
              {canUseLocalRehearsal() && (
                <button
                  type="button"
                  onClick={handleLocal}
                  disabled={!consented || loading !== null}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-white/[0.06] border border-white/[0.08] text-white font-semibold hover:bg-white/[0.11] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {loading === 'local' && <SpinnerIcon className="w-5 h-5" />}
                  {t('account.devLocalRehearsal')}
                </button>
              )}
            </div>
            {!isConnectConfigured() && (
              <p className="text-xs text-brand-text-dim">{t('account.connectNotConfigured')}</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default AccountView;
