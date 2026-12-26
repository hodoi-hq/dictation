
import React from 'react';
import type { DiffSegment } from '../types';
import { DiffStatus } from '../types';

interface DiffDisplayProps {
  diff: DiffSegment[];
}

const DiffDisplay: React.FC<DiffDisplayProps> = ({ diff }) => {
  return (
    <div className="p-4 bg-brand-primary rounded-md border border-brand-secondary text-lg font-mono whitespace-pre-wrap break-words">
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
              <span key={index} className="text-brand-error bg-red-900/50 line-through">
                {segment.text}
              </span>
            );
          case DiffStatus.Missing:
             return (
              <span key={index} className="text-brand-text-dim bg-gray-700/50 rounded-sm">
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
