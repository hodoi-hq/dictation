import React, { useState, useRef, useCallback } from 'react';
import type { PracticeSet, PracticeItem, PracticeSubMode, DictationLanguage } from '../types';
import type { PracticeMode } from '../App';
import { parseInput } from '../services/parserService';
import { validateYouTubeUrl } from '../services/youtubeService';
import { mergeSrtsToPracticeItems, parseSrtToPracticeItems, parseEnglishSrtToPracticeItems } from '../services/srtParserService';
import { UploadIcon, MusicalNoteIcon, VideoCameraIcon } from './icons';

interface AuthorViewProps {
  onStartPractice: (set: PracticeSet, mediaUrl: string, mode: PracticeMode, subMode: PracticeSubMode, youtubeUrl: string) => void;
}

const AuthorView: React.FC<AuthorViewProps> = ({ onStartPractice }) => {
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('audio');
  const [subMode, setSubMode] = useState<PracticeSubMode>('dictation');
  const [scriptType, setScriptType] = useState<'txt' | 'srt'>('srt');
  const [language, setLanguage] = useState<DictationLanguage>('chinese');
  const [scriptText, setScriptText] = useState('');
  const [setName, setSetName] = useState('Dictation Practice');
  const [youtubeUrl, setYoutubeUrl] = useState(() => localStorage.getItem('motivationalYoutubeUrl') || '');
  const [youtubeValidation, setYoutubeValidation] = useState<{isValid: boolean, error?: string} | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [scriptFile, setScriptFile] = useState<File | null>(null);
  const [chineseSrtFile, setChineseSrtFile] = useState<File | null>(null);
  const [vietnameseSrtFile, setVietnameseSrtFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const resetFiles = () => {
    setAudioFile(null);
    setVideoFile(null);
    setScriptFile(null);
    setChineseSrtFile(null);
    setVietnameseSrtFile(null);
    setScriptText('');
    setError(null);
  };
  
  const handleSetPracticeMode = (mode: PracticeMode) => {
    setPracticeMode(mode);
    setSubMode('dictation');
    setScriptType('srt');
    resetFiles();
  };

  const handleSetLanguage = (lang: DictationLanguage) => {
    setLanguage(lang);
    resetFiles();
  };

  const readFileAsText = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => resolve(event.target?.result as string);
      reader.onerror = (error) => reject(error);
      reader.readAsText(file);
    });
  };
  
  const handleStartPractice = async () => {
    setError(null);
    setIsLoading(true);
    const mediaFile = practiceMode === 'audio' ? audioFile : videoFile;

    if (!mediaFile) {
      setError(`Please upload a ${practiceMode === 'audio' ? '.mp3 audio' : 'video'} file.`);
      setIsLoading(false);
      return;
    }

    try {
      let items: PracticeItem[];
      
      if (language === 'english') {
        // English mode: just parse the English SRT
        if (!scriptText) {
          throw new Error('Please provide the English SRT file.');
        }
        items = parseEnglishSrtToPracticeItems(scriptText);
      } else {
        // Chinese mode: existing logic
        if (practiceMode === 'video' && scriptType === 'srt') {
            if (!chineseSrtFile || !vietnameseSrtFile) {
                throw new Error('Please upload both Chinese and Vietnamese SRT files.');
            }
            const [chineseSrtText, vietnameseSrtText] = await Promise.all([
                readFileAsText(chineseSrtFile),
                readFileAsText(vietnameseSrtFile)
            ]);
            items = mergeSrtsToPracticeItems(chineseSrtText, vietnameseSrtText);
        } else {
            if (!scriptText) {
                throw new Error('Please provide the timed script.');
            }
            items = parseSrtToPracticeItems(scriptText);
        }
      }

      const mediaUrl = URL.createObjectURL(mediaFile);
      onStartPractice({ name: setName, items, language }, mediaUrl, practiceMode, subMode, youtubeUrl);

    // FIX: Removed stray underscore from catch block syntax.
    } catch (e: any) {
      setError((e as Error).message);
    } finally {
        setIsLoading(false);
    }
  };
  
  const handleAudioFileChange = (files: FileList | null) => {
    const file = files?.[0];
    if (file && file.type === 'audio/mpeg') {
      setAudioFile(file); setVideoFile(null); setError(null);
    } else if (file) { setError('Please select a valid MP3 file.'); }
  };
  
  const handleVideoFileChange = (files: FileList | null) => {
    const file = files?.[0];
    if (file && file.type.startsWith('video/')) {
        setVideoFile(file); setAudioFile(null); setError(null);
    } else if (file) { setError('Please select a valid video file (e.g., MP4, WebM).'); }
  };

  const handleScriptFileChange = (files: FileList | null) => {
    const file = files?.[0];
    if (file && (file.type === 'text/plain' || file.name.endsWith('.srt'))) {
        setScriptFile(file); setError(null);
        const reader = new FileReader();
        reader.onload = (e) => setScriptText(e.target?.result as string);
        reader.onerror = () => setError('Failed to read the script file.');
        reader.readAsText(file);
    } else if (file) { setError('Please select a valid .srt file for the script.'); }
  };

  const handleSrtFileChange = (files: FileList | null, lang: 'chinese' | 'vietnamese') => {
    const file = files?.[0];
    if (file && file.name.endsWith('.srt')) {
        if (lang === 'chinese') setChineseSrtFile(file);
        else setVietnameseSrtFile(file);
        setError(null);
    } else if (file) { setError('Please select a valid .srt file.'); }
  };

  const handleYoutubeUrlChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newUrl = e.target.value;
    setYoutubeUrl(newUrl);
    localStorage.setItem('motivationalYoutubeUrl', newUrl);
    
    // Validate YouTube URL
    if (newUrl.trim()) {
      const validation = validateYouTubeUrl(newUrl);
      setYoutubeValidation(validation);
    } else {
      setYoutubeValidation(null);
    }
  };

  const onDragOver = useCallback((e: React.DragEvent<HTMLLabelElement>) => e.preventDefault(), []);
  const createDropHandler = (handler: (files: FileList | null) => void) => (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    handler(e.dataTransfer.files);
  };
  
  const chinesePlaceholder = `00:01,577 --> 00:02,277
第一课
Dì yī kè
Bài 1

00:02,887 --> 00:05,407
周末你有什么打算？
Zhōumò nǐ yǒu shénme dǎsuàn?
Cuối tuần bạn có dự định gì?`;

  const englishPlaceholder = `1
00:00:07,867 --> 00:00:11,633
Hello, this is 6 Minute English
from BBC Learning English.

2
00:00:11,633 --> 00:00:13,500
I'm Georgie and I'm Neil.`;
  
  const scriptPlaceholder = language === 'english' ? englishPlaceholder : chinesePlaceholder;
  
  const mediaFile = practiceMode === 'audio' ? audioFile : videoFile;
  
  let isStartDisabled = isLoading || !mediaFile;
  if (language === 'chinese' && practiceMode === 'video' && scriptType === 'srt') {
    isStartDisabled = isStartDisabled || !chineseSrtFile || !vietnameseSrtFile;
  } else {
    isStartDisabled = isStartDisabled || !scriptText;
  }

  const renderScriptInput = () => {
    // Chinese video mode with separate SRT files
    const isChineseVideoSrtMode = language === 'chinese' && practiceMode === 'video' && scriptType === 'srt';
    
    if (isChineseVideoSrtMode) {
      return (
        <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1">
                <span className="font-semibold text-brand-text-dim block mb-2">Chinese Subtitles (.srt)</span>
                <label htmlFor="chinese-srt-upload" onDragOver={onDragOver} onDrop={createDropHandler(files => handleSrtFileChange(files, 'chinese'))} className="w-full h-28 flex flex-col justify-center items-center bg-brand-secondary border-2 border-dashed border-gray-600 rounded-md p-3 text-brand-text-dim hover:border-brand-accent hover:text-brand-accent transition-colors cursor-pointer">
                    <UploadIcon className="w-8 h-8 mb-2"/>
                    <span className="font-semibold text-brand-text text-center">{chineseSrtFile?.name ?? 'Click or drag & drop'}</span>
                </label>
                <input id="chinese-srt-upload" type="file" accept=".srt" onChange={(e) => handleSrtFileChange(e.target.files, 'chinese')} className="hidden"/>
            </div>
            <div className="flex-1">
                <span className="font-semibold text-brand-text-dim block mb-2">Vietnamese Subtitles (.srt)</span>
                <label htmlFor="vietnamese-srt-upload" onDragOver={onDragOver} onDrop={createDropHandler(files => handleSrtFileChange(files, 'vietnamese'))} className="w-full h-28 flex flex-col justify-center items-center bg-brand-secondary border-2 border-dashed border-gray-600 rounded-md p-3 text-brand-text-dim hover:border-brand-accent hover:text-brand-accent transition-colors cursor-pointer">
                    <UploadIcon className="w-8 h-8 mb-2"/>
                    <span className="font-semibold text-brand-text text-center">{vietnameseSrtFile?.name ?? 'Click or drag & drop'}</span>
                </label>
                <input id="vietnamese-srt-upload" type="file" accept=".srt" onChange={(e) => handleSrtFileChange(e.target.files, 'vietnamese')} className="hidden"/>
            </div>
        </div>
      );
    }

    // Single SRT file mode (for English or Chinese audio)
    const scriptLabel = language === 'english' ? 'English Subtitles (.srt)' : 'Timed Script (.srt)';
    
    return (
       <div className="flex-1 flex flex-col space-y-2">
            <div>
                <span className="font-semibold text-brand-text-dim block mb-2">{scriptLabel}</span>
                <label htmlFor="script-upload" onDragOver={onDragOver} onDrop={createDropHandler(handleScriptFileChange)} className="w-full h-28 flex flex-col justify-center items-center bg-brand-secondary border-2 border-dashed border-gray-600 rounded-md p-3 text-brand-text-dim hover:border-brand-accent hover:text-brand-accent transition-colors cursor-pointer">
                    <UploadIcon className="w-8 h-8 mb-2"/>
                    <span className="font-semibold text-brand-text text-center">{scriptFile ? scriptFile.name : 'Upload file or paste content below'}</span>
                </label>
                <input id="script-upload" type="file" accept=".srt,text/srt" onChange={(e) => handleScriptFileChange(e.target.files)} className="hidden"/>
            </div>
            <textarea value={scriptText} onChange={(e) => setScriptText(e.target.value)} placeholder={scriptPlaceholder} className="w-full grow bg-brand-secondary border border-gray-600 rounded-md p-3 text-brand-text placeholder-brand-text-dim focus:ring-2 focus:ring-brand-accent focus:outline-none resize-y font-mono" />
        </div>
    );
  };

  return (
    <div className="space-y-8">
      <div className="text-center">
        <h2 className="text-2xl font-bold text-white">Create a Dictation Practice</h2>
        <p className="text-brand-text-dim mt-1">Choose your practice mode, then upload your files to begin.</p>
      </div>
      
      {error && (
        <div className="bg-red-900/50 border border-brand-error text-brand-error p-3 rounded-md animate-fade-in">
          <p className="font-bold">Error</p>
          <p>{error}</p>
        </div>
      )}

      <div className="space-y-4">
        <label className="font-semibold text-brand-text-dim block">1. Select Language</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button onClick={() => handleSetLanguage('chinese')} className={`flex flex-col items-center justify-center text-center p-6 rounded-lg border-2 transition-all duration-200 ${language === 'chinese' ? 'bg-brand-accent/20 border-brand-accent text-white' : 'bg-brand-secondary border-gray-600 text-brand-text-dim hover:border-sky-500 hover:text-white'}`}>
                <span className="text-3xl mb-2">🇨🇳</span>
                <span className="font-bold text-lg">Chinese (Viet-Chi)</span>
            </button>
            <button onClick={() => handleSetLanguage('english')} className={`flex flex-col items-center justify-center text-center p-6 rounded-lg border-2 transition-all duration-200 ${language === 'english' ? 'bg-brand-accent/20 border-brand-accent text-white' : 'bg-brand-secondary border-gray-600 text-brand-text-dim hover:border-sky-500 hover:text-white'}`}>
                <span className="text-3xl mb-2">🇬🇧</span>
                <span className="font-bold text-lg">English</span>
            </button>
        </div>
      </div>

      <div className="space-y-4">
        <label className="font-semibold text-brand-text-dim block">2. Select Practice Mode</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button onClick={() => handleSetPracticeMode('audio')} className={`flex flex-col items-center justify-center text-center p-6 rounded-lg border-2 transition-all duration-200 ${practiceMode === 'audio' ? 'bg-brand-accent/20 border-brand-accent text-white' : 'bg-brand-secondary border-gray-600 text-brand-text-dim hover:border-sky-500 hover:text-white'}`}>
                <MusicalNoteIcon className="w-10 h-10 mb-2"/> <span className="font-bold text-lg">Audio Dictation</span>
            </button>
             <button onClick={() => handleSetPracticeMode('video')} className={`flex flex-col items-center justify-center text-center p-6 rounded-lg border-2 transition-all duration-200 ${practiceMode === 'video' ? 'bg-brand-accent/20 border-brand-accent text-white' : 'bg-brand-secondary border-gray-600 text-brand-text-dim hover:border-sky-500 hover:text-white'}`}>
                <VideoCameraIcon className="w-10 h-10 mb-2"/> <span className="font-bold text-lg">Video Dictation</span>
            </button>
        </div>
      </div>

      <div className="space-y-4">
        <label className="font-semibold text-brand-text-dim block">3. Set Details & Upload Files</label>
        <div className="bg-brand-secondary/50 p-6 rounded-lg space-y-6">
            <div className="flex flex-col lg:flex-row gap-8">
                <div className="flex-1 space-y-6">
                    <div>
                      <label htmlFor="set-name" className="font-semibold text-brand-text-dim block mb-2">Set Name</label>
                      <input id="set-name" type="text" value={setName} onChange={(e) => setSetName(e.target.value)} className="w-full bg-brand-secondary border border-gray-600 rounded-md p-3 text-brand-text placeholder-brand-text-dim focus:ring-2 focus:ring-brand-accent focus:outline-none"/>
                    </div>
                    <div>
                      <label htmlFor="youtube-url" className="font-semibold text-brand-text-dim block mb-2">
                        Motivational YouTube Video/Playlist (Optional)
                      </label>
                      <div className="space-y-2">
                        <input 
                          id="youtube-url" 
                          type="text" 
                          value={youtubeUrl} 
                          onChange={handleYoutubeUrlChange} 
                          placeholder="e.g., https://www.youtube.com/watch?v=... or playlist URL" 
                          className={`w-full bg-brand-secondary border rounded-md p-3 text-brand-text placeholder-brand-text-dim focus:ring-2 focus:outline-none transition-colors ${
                            youtubeValidation === null 
                              ? 'border-gray-600 focus:ring-brand-accent' 
                              : youtubeValidation.isValid 
                                ? 'border-green-500 focus:ring-green-500' 
                                : 'border-red-500 focus:ring-red-500'
                          }`}
                        />
                        {youtubeValidation && !youtubeValidation.isValid && (
                          <p className="text-red-400 text-sm flex items-center gap-1">
                            <span className="text-red-500">⚠</span>
                            {youtubeValidation.error}
                          </p>
                        )}
                        {youtubeValidation && youtubeValidation.isValid && (
                          <p className="text-green-400 text-sm flex items-center gap-1">
                            <span className="text-green-500">✓</span>
                            Valid YouTube video/playlist URL
                          </p>
                        )}
                        {youtubeUrl && !youtubeValidation && (
                          <p className="text-brand-text-dim text-sm">
                            💡 This video/playlist will play as motivation during practice
                          </p>
                        )}
                      </div>
                    </div>
                    {practiceMode === 'video' && (
                        <div>
                            <span className="font-semibold text-brand-text-dim block mb-2">Sub-Mode</span>
                             <div className="flex bg-brand-secondary rounded-lg p-1">
                                <button onClick={() => setSubMode('dictation')} className={`flex-1 p-2 rounded-md text-sm font-bold transition-colors ${subMode === 'dictation' ? 'bg-brand-accent text-brand-primary' : 'text-brand-text-dim hover:bg-brand-primary'}`}>Dictation</button>
                                <button onClick={() => setSubMode('chill')} className={`flex-1 p-2 rounded-md text-sm font-bold transition-colors ${subMode === 'chill' ? 'bg-brand-accent text-brand-primary' : 'text-brand-text-dim hover:bg-brand-primary'}`}>Chill & Learn</button>
                            </div>
                        </div>
                    )}
                    <div>
                      <span className="font-semibold text-brand-text-dim block mb-2">{practiceMode === 'audio' ? 'Audio File (.mp3)' : 'Video File'}</span>
                      <label htmlFor="media-upload" onDragOver={onDragOver} onDrop={createDropHandler(practiceMode === 'audio' ? handleAudioFileChange : handleVideoFileChange)} className="w-full h-40 flex flex-col justify-center items-center bg-brand-secondary border-2 border-dashed border-gray-600 rounded-md p-3 text-brand-text-dim hover:border-brand-accent hover:text-brand-accent transition-colors cursor-pointer">
                          <UploadIcon className="w-10 h-10 mb-2"/>
                          <span className="font-semibold text-brand-text text-center">{mediaFile ? mediaFile.name : 'Click to upload or drag & drop'}</span>
                      </label>
                      <input id="media-upload" type="file" accept={practiceMode === 'audio' ? '.mp3,audio/mpeg' : 'video/*'} onChange={(e) => practiceMode === 'audio' ? handleAudioFileChange(e.target.files) : handleVideoFileChange(e.target.files)} className="hidden"/>
                    </div>
                </div>
                 <div className="flex-1 space-y-6">
                    <div className="flex flex-col h-full">{renderScriptInput()}</div>
                </div>
            </div>
        </div>
      </div>
      
      <div className="flex justify-end pt-4">
        <button onClick={handleStartPractice} disabled={isStartDisabled} className="w-full sm:w-auto px-8 py-3 bg-brand-accent text-brand-primary font-bold rounded-md hover:bg-sky-400 transition-all transform hover:scale-105 disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed disabled:scale-100">
          {isLoading ? 'Processing...' : 'Start Practice'}
        </button>
      </div>
    </div>
  );
};

export default AuthorView;