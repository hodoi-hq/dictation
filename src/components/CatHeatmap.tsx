import React, { useState, useEffect } from 'react';
import { getActivityData } from '../services/activityService';
import type { ActivityData } from '../services/activityService';
import { useI18n } from '../i18n';
import { TrophyIcon } from './icons';

// Use the same date formatting as the activity service
const getDateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const CatHeatmap: React.FC = () => {
    const { lang, t } = useI18n();
    const dateLocale = lang === 'vi' ? 'vi-VN' : lang === 'zh' ? 'zh-CN' : 'en-US';
    const [activityData, setActivityData] = useState<ActivityData>({});
    const [totalBlocks, setTotalBlocks] = useState(0);

    // Re-fetch data when the component is focused to ensure it's up-to-date.
    useEffect(() => {
        const fetchData = () => {
            const currentActivity = getActivityData();
            setActivityData(currentActivity);

            // Recalculate total blocks solved from the source of truth
            const newTotalBlocks = Object.values(currentActivity).reduce((sum, day) => sum + day.blocksSolved, 0);
            // Update both state and local storage to stay in sync
            localStorage.setItem('vcdt-total-blocks-solved', String(newTotalBlocks));
            setTotalBlocks(newTotalBlocks);
        };

        fetchData();

        // Refresh when window gains focus
        window.addEventListener('focus', fetchData);

        // Refresh when page becomes visible (handles tab switching)
        const handleVisibilityChange = () => {
            if (!document.hidden) {
                fetchData();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('focus', fetchData);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, []);

    const today = new Date();
    const todayDateOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    const daysToShow = 182; // Approx 6 months
    const dates = Array.from({ length: daysToShow }, (_, i) => {
        const date = new Date(today);
        date.setDate(today.getDate() - i);
        return new Date(date.getFullYear(), date.getMonth(), date.getDate());
    }).reverse();

    const firstDay = dates[0];
    // Adjust to ensure Monday is the first day of the week (0)
    const dayOfWeek = (firstDay.getDay() + 6) % 7;

    const emptyDays = Array(dayOfWeek).fill(null);
    const allDays = [...emptyDays, ...dates];

    const getColorClass = (timeInSeconds: number) => {
        if (!timeInSeconds || timeInSeconds <= 0) return 'bg-white/[0.05]'; // No activity
        if (timeInSeconds < 3600) return 'bg-sky-500/25';  // < 1h
        if (timeInSeconds < 7200) return 'bg-sky-400/55';  // 1-2h
        if (timeInSeconds < 14400) return 'bg-emerald-400/70'; // 2-4h
        return 'bg-emerald-400';                               // 4h+
    };

    const formatTime = (seconds: number): string => {
        if (seconds < 60) return `${Math.floor(seconds)}s`;
        if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
        const hours = (seconds / 3600).toFixed(1);
        return `${hours.endsWith('.0') ? hours.slice(0, -2) : hours}h`;
    };

    return (
        <div className="bg-[#0E0E12] p-4 rounded-2xl border border-white/[0.06] h-full">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                <h3 className="text-sm font-semibold text-white">{t('heatmap.title')}</h3>
                <div className="flex items-center gap-1.5 bg-white/[0.04] text-brand-accent px-2.5 py-1 rounded-full border border-white/[0.06]">
                    <TrophyIcon className="w-3.5 h-3.5" />
                    <span className="font-bold text-sm tabular-nums">{totalBlocks.toLocaleString()}</span>
                    <span className="text-[11px] text-brand-text-dim">{t('heatmap.blocksSolved')}</span>
                </div>
            </div>

            <div className="flex flex-col">
                <div className="overflow-x-auto pb-1">
                    <div className="grid grid-flow-col grid-rows-7 gap-1 min-w-max mx-auto">
                        {allDays.map((date, index) => {
                            if (!date) {
                                return <div key={`empty-${index}`} className="w-3 h-3 md:w-3.5 md:h-3.5" />;
                            }
                            const dateString = getDateString(date);
                            const data = activityData[dateString];
                            const practiceTime = data?.practiceTime || 0;
                            const blocksSolved = data?.blocksSolved || 0;
                            const title = `${date.toLocaleDateString(dateLocale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}\n${t('heatmap.tooltipPractice', { time: formatTime(practiceTime) })}\n${t('heatmap.tooltipSolved', { count: blocksSolved })}`;
                            const isToday = date.getTime() === todayDateOnly.getTime();

                            return (
                                <div
                                    key={dateString}
                                    className={`w-3 h-3 md:w-3.5 md:h-3.5 rounded-sm ${getColorClass(practiceTime)} ${isToday ? 'ring-2 ring-sky-300 ring-offset-[#0E0E12] ring-offset-2' : ''}`}
                                    title={title}
                                />
                            );
                        })}
                    </div>
                </div>
                <div className="flex justify-end items-center gap-x-3 gap-y-1 flex-wrap mt-3 text-[11px] text-brand-text-dim w-full">
                    <div className="flex items-center gap-1" title={t('heatmap.lessThan1hTitle')}>
                        <div className="w-2.5 h-2.5 rounded-sm bg-sky-500/25" />
                        <span>{'<1h'}</span>
                    </div>
                    <div className="flex items-center gap-1" title={t('heatmap.oneToTwoHoursTitle')}>
                        <div className="w-2.5 h-2.5 rounded-sm bg-sky-400/55" />
                        <span>1h+</span>
                    </div>
                    <div className="flex items-center gap-1" title={t('heatmap.twoToFourHoursTitle')}>
                        <div className="w-2.5 h-2.5 rounded-sm bg-emerald-400/70" />
                        <span>2h+</span>
                    </div>
                    <div className="flex items-center gap-1" title={t('heatmap.overFourHoursTitle')}>
                        <div className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />
                        <span>4h+</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CatHeatmap;
