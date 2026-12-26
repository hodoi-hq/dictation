export interface DailyActivity {
  practiceTime: number; // in seconds
  blocksSolved: number;
}

export interface ActivityData {
  [date: string]: DailyActivity;
}

const ACTIVITY_KEY = 'vcdt-activity-data';
const TOTAL_BLOCKS_KEY = 'vcdt-total-blocks-solved';

const getTodayDateString = (): string => {
  const now = new Date();
  // Use local timezone to avoid issues with UTC conversion
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getActivityData = (): ActivityData => {
  try {
    const data = localStorage.getItem(ACTIVITY_KEY);
    return data ? JSON.parse(data) : {};
  } catch (error) {
    console.error('Failed to parse activity data from localStorage', error);
    return {};
  }
};

export const getTotalBlocksSolved = (): number => {
  try {
    const total = localStorage.getItem(TOTAL_BLOCKS_KEY);
    return total ? parseInt(total, 10) : 0;
  } catch (error) {
    console.error('Failed to parse total blocks solved from localStorage', error);
    return 0;
  }
};

export const recordPracticeSession = (durationSeconds: number, blocksSolved: number) => {
  if (durationSeconds < 1 && blocksSolved === 0) return;

  const dateStr = getTodayDateString();
  const data = getActivityData();

  const todayData = data[dateStr] || { practiceTime: 0, blocksSolved: 0 };
  todayData.practiceTime += durationSeconds;
  todayData.blocksSolved += blocksSolved;
  data[dateStr] = todayData;


  try {
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(data));
  } catch (error) {
    console.error('Failed to save activity data to localStorage', error);
  }
};

export const incrementTotalBlocksSolved = (count: number) => {
  if (count <= 0) return;
  const currentTotal = getTotalBlocksSolved();
  try {
    localStorage.setItem(TOTAL_BLOCKS_KEY, String(currentTotal + count));
  } catch (error) {
    console.error('Failed to save total blocks solved to localStorage', error);
  }
};
