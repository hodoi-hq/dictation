
import React, { useState, useEffect } from 'react';
import { getActivityData } from '../services/activityService';
import type { ActivityData } from '../services/activityService';
import { TrophyIcon } from './icons';

// Use the same date formatting as the activity service
const getDateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const CatHeatmap: React.FC = () => {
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
        if (!timeInSeconds || timeInSeconds <= 0) return 'bg-brand-primary/50'; // No activity
        if (timeInSeconds < 3600) return 'bg-brand-accent/20';  // < 1h
        if (timeInSeconds < 7200) return 'bg-brand-accent/50';  // 1-2h
        if (timeInSeconds < 14400) return 'bg-brand-accent/80'; // 2-4h
        return 'bg-brand-accent';                               // 4h+
    };

    const formatTime = (seconds: number): string => {
        if (seconds < 60) return `${Math.floor(seconds)}s`;
        if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
        const hours = (seconds / 3600).toFixed(1);
        return `${hours.endsWith('.0') ? hours.slice(0, -2) : hours}h`;
    };

    return (
        <div className="bg-brand-secondary/50 p-4 sm:p-6 rounded-lg border border-gray-700">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4">
                <h3 className="text-xl font-bold text-white">Practice Activity</h3>
                <div className="flex items-center gap-2 mt-2 sm:mt-0 bg-brand-primary text-brand-accent px-3 py-1 rounded-full">
                    <TrophyIcon className="w-5 h-5" />
                    <span className="font-bold text-lg">{totalBlocks.toLocaleString()}</span>
                    <span className="text-sm text-brand-text-dim">Blocks Solved</span>
                </div>
            </div>
            
            <div className="flex flex-col items-center">
                <div className="grid grid-flow-col grid-rows-7 gap-px sm:gap-1">
                    {allDays.map((date, index) => {
                        if (!date) {
                            return <div key={`empty-${index}`} className="w-2 h-2 sm:w-3 md:w-4" />;
                        }
                        const dateString = getDateString(date);
                        const data = activityData[dateString];
                        const practiceTime = data?.practiceTime || 0;
                        const blocksSolved = data?.blocksSolved || 0;
                        const title = `${date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}\nPractice: ${formatTime(practiceTime)}\nSolved: ${blocksSolved} blocks`;
                        const isToday = date.getTime() === todayDateOnly.getTime();

                        return (
                            <div
                                key={dateString}
                                className={`w-2 h-2 sm:w-3 sm:h-3 md:w-4 md:h-4 rounded-sm ${getColorClass(practiceTime)} ${isToday ? 'ring-2 ring-sky-300 ring-offset-brand-secondary ring-offset-2' : ''}`}
                                title={title}
                            />
                        );
                    })}
                </div>
                <div className="flex justify-end items-center gap-x-4 gap-y-2 flex-wrap mt-4 text-xs text-brand-text-dim w-full">
                    <div className="flex items-center gap-1.5" title="Less than 1 hour of practice">
                        <div className="w-3 h-3 rounded-sm bg-brand-accent/20" />
                        <span>{'<1h'}</span>
                    </div>
                    <div className="flex items-center gap-1.5" title="1 to 2 hours of practice">
                        <div className="w-3 h-3 rounded-sm bg-brand-accent/50" />
                        <span>1h+</span>
                    </div>
                    <div className="flex items-center gap-1.5" title="2 to 4 hours of practice">
                        <div className="w-3 h-3 rounded-sm bg-brand-accent/80" />
                        <span>2h+</span>
                    </div>
                    <div className="flex items-center gap-1.5" title="Over 4 hours of practice">
                        <div className="w-3 h-3 rounded-sm bg-brand-accent" />
                        <span>4h+</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CatHeatmap;
