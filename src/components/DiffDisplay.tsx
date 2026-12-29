
import React from 'react';
import type { DiffSegment } from '../types';
import { DiffStatus } from '../types';

interface DiffDisplayProps {
  diff: DiffSegment[];
  compact?: boolean;
}

const DiffDisplay: React.FC<DiffDisplayProps> = ({ diff, compact = false }) => {
  return (
    <div className={compact
      ? 'text-xs sm:text-sm font-mono whitespace-pre-wrap break-words leading-snug'
      : 'p-4 bg-black/40 rounded-xl border border-white/[0.07] text-lg font-mono whitespace-pre-wrap break-words'
    }>
      {diff.map((segment, index) => {
        switch (segment.status) {
          case DiffStatus.Correct:
            return (
              <span key={index} className="text-brand-success">
                {segment.text}
              </span>
            );
          case DiffStatus.Extra:
            return (
              <span key={index} className="text-brand-error bg-rose-500/20 rounded-sm line-through">
                {segment.text}
              </span>
            );
          case DiffStatus.Missing:
             return (
              <span key={index} className="text-brand-text-dim bg-white/[0.08] rounded-sm">
                {segment.text}
              </span>
            );
          default:
            return null; // Should not happen with current diff logic
        }
      })}
    </div>
  );
};

export default DiffDisplay;
