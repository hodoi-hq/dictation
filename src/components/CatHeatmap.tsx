import React, { useState, useEffect } from 'react';
import { getActivityData } from '../services/activityService';
import type { ActivityData } from '../services/activityService';
import { useI18n } from '../i18n';
import { TrophyIcon } from './icons';

interface CatHeatmapProps {
  weeks?: number;
}

const getDateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const CatHeatmap: React.FC<CatHeatmapProps> = ({ weeks = 26 }) => {
  const { lang, t } = useI18n();
  const dateLocale = lang === 'vi' ? 'vi-VN' : lang === 'zh' ? 'zh-CN' : 'en-US';
  const [activityData, setActivityData] = useState<ActivityData>({});
  const [totalBlocks, setTotalBlocks] = useState(0);

  useEffect(() => {
    const fetchData = () => {
      const currentActivity = getActivityData();
      setActivityData(currentActivity);
      const newTotalBlocks = Object.values(currentActivity).reduce((sum, day) => sum + day.blocksSolved, 0);
      const nextTotalStr = String(newTotalBlocks);
      try {
        if (localStorage.getItem('vcdt-total-blocks-solved') !== nextTotalStr) {
          localStorage.setItem('vcdt-total-blocks-solved', nextTotalStr);
        }
      } catch {
        // Ignore storage failures in restricted contexts.
      }
      setTotalBlocks(newTotalBlocks);
    };

    fetchData();
    window.addEventListener('focus', fetchData);
    const handleVisibilityChange = () => {
      if (!document.hidden) fetchData();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', fetchData);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const today = new Date();
  const todayDateOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const daysToShow = Math.max(7, weeks * 7);

  const dates = Array.from({ length: daysToShow }, (_, i) => {
    const date = new Date(today);
    date.setDate(today.getDate() - i);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }).reverse();

  const firstDay = dates[0];
  const dayOfWeek = (firstDay.getDay() + 6) % 7;
  const emptyDays = Array(dayOfWeek).fill(null);
  const allDays = [...emptyDays, ...dates];
  const totalCols = Math.ceil(allDays.length / 7);

  const getColorClass = (timeInSeconds: number) => {
    if (!timeInSeconds || timeInSeconds <= 0) return 'hm-empty';
    if (timeInSeconds < 3600) return 'bg-brand-accent/25';
    if (timeInSeconds < 7200) return 'bg-brand-accent/50';
    if (timeInSeconds < 14400) return 'bg-brand-accent/75';
    return 'bg-brand-accent shadow-[0_0_8px_rgba(235,84,50,0.35)]';
  };

  const formatTime = (seconds: number): string => {
    if (seconds < 60) return `${Math.floor(seconds)}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
    const hours = (seconds / 3600).toFixed(1);
    return `${hours.endsWith('.0') ? hours.slice(0, -2) : hours}h`;
  };

  return (
    <div className="glass-card rounded-2xl p-4 sm:p-5 h-full flex flex-col justify-between">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <h3 className="text-sm font-semibold text-brand-text">{t('heatmap.title')}</h3>
        <div className="flex items-baseline gap-1.5 glass-well px-3 py-1 rounded-full">
          <TrophyIcon className="w-3.5 h-3.5 text-brand-accent self-center" />
          <span className="font-sans text-base font-bold tracking-tight text-brand-accent leading-none tabular-nums">
            {totalBlocks.toLocaleString()}
          </span>
          <span className="text-[11px] text-brand-text-dim">{t('heatmap.blocksSolved')}</span>
        </div>
      </div>

      <div className="w-full">
        <div
          className="grid w-full"
          style={{
            gridTemplateColumns: `repeat(${totalCols}, minmax(0, 1fr))`,
            gridTemplateRows: 'repeat(7, auto)',
            gridAutoFlow: 'column',
            gap: weeks >= 40 ? '4px' : '4.5px',
          }}
        >
          {allDays.map((date, index) => {
            if (!date) {
              return <div key={`empty-${index}`} className="w-full aspect-square" />;
            }
            const dateString = getDateString(date);
            const data = activityData[dateString];
            const practiceTime = data?.practiceTime || 0;
            const blocksSolved = data?.blocksSolved || 0;
            const title = `${date.toLocaleDateString(dateLocale, {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}\n${t('heatmap.tooltipPractice', { time: formatTime(practiceTime) })}\n${t('heatmap.tooltipSolved', { count: blocksSolved })}`;
            const isToday = date.getTime() === todayDateOnly.getTime();

            return (
              <div
                key={dateString}
                className={`w-full aspect-square rounded-[3.5px] transition-transform duration-150 hover:scale-125 hover:z-10 ${getColorClass(practiceTime)} ${
                  isToday ? 'ring-1.5 ring-brand-text ring-offset-1 ring-offset-brand-secondary' : ''
                }`}
                title={title}
              />
            );
          })}
        </div>
      </div>

      <div className="flex justify-end items-center gap-x-3 gap-y-1 flex-wrap mt-3 text-[11px] text-brand-text-dim w-full">
        <div className="flex items-center gap-1" title={t('heatmap.lessThan1hTitle')}>
          <div className="w-2.5 h-2.5 rounded-[3px] bg-brand-accent/25" />
          <span>{'<1h'}</span>
        </div>
        <div className="flex items-center gap-1" title={t('heatmap.oneToTwoHoursTitle')}>
          <div className="w-2.5 h-2.5 rounded-[3px] bg-brand-accent/50" />
          <span>1h+</span>
        </div>
        <div className="flex items-center gap-1" title={t('heatmap.twoToFourHoursTitle')}>
          <div className="w-2.5 h-2.5 rounded-[3px] bg-brand-accent/75" />
          <span>2h+</span>
        </div>
        <div className="flex items-center gap-1" title={t('heatmap.overFourHoursTitle')}>
          <div className="w-2.5 h-2.5 rounded-[3px] bg-brand-accent" />
          <span>4h+</span>
        </div>
      </div>
    </div>
  );
};

export default CatHeatmap;
