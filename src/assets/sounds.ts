// Create a single AudioContext to be reused.
// Using a global instance is better for performance and resource management.
let audioContext: AudioContext | null = null;

// Function to initialize AudioContext on user interaction.
// This is necessary because of browser autoplay policies.
const initializeAudioContext = () => {
  if (window.AudioContext || (window as any).webkitAudioContext) {
      if (!audioContext) {
        try {
            audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
        } catch(e) {
            console.error("Web Audio API could not be initialized.", e);
        }
      }
      // Resume the context if it's suspended.
      if (audioContext && audioContext.state === 'suspended') {
        audioContext.resume();
      }
  } else {
      console.warn("Web Audio API is not supported in this browser.");
  }
  return audioContext;
};

// A helper function to play a tone.
const playTone = (
    context: AudioContext,
    frequency: number,
    duration: number, // in seconds
    type: OscillatorType,
    volume: number,
    startTime: number = 0 // delay in seconds
) => {
    const oscillator = context.createOscillator();
    const gainNode = context.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(context.destination);

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, context.currentTime + startTime);
    
    gainNode.gain.setValueAtTime(volume, context.currentTime + startTime);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + startTime + duration - 0.01);

    oscillator.start(context.currentTime + startTime);
    oscillator.stop(context.currentTime + startTime + duration);
};

export const correctSoundOptions = {
  chime: {
    name: 'Chime',
    play: (context: AudioContext) => {
      playTone(context, 523.25, 0.1, 'sine', 0.4, 0); // C5
      playTone(context, 783.99, 0.15, 'sine', 0.4, 0.1); // G5
    },
  },
  ding: {
    name: 'Ding',
    play: (context: AudioContext) => {
      playTone(context, 1046.50, 0.2, 'triangle', 0.5); // C6
    },
  },
  arcade: {
    name: 'Arcade',
    play: (context: AudioContext) => {
      playTone(context, 440.00, 0.05, 'square', 0.3, 0); // A4
      playTone(context, 587.33, 0.05, 'square', 0.3, 0.05); // D5
      playTone(context, 880.00, 0.1, 'square', 0.3, 0.1); // A5
    },
  },
};

export const incorrectSoundOptions = {
  buzz: {
    name: 'Buzz',
    play: (context: AudioContext) => {
      playTone(context, 164.81, 0.2, 'sawtooth', 0.25); // E3
    },
  },
  miss: {
    name: 'Miss',
    play: (context: AudioContext) => {
      playTone(context, 261.63, 0.1, 'sine', 0.4, 0); // C4
      playTone(context, 220.00, 0.15, 'sine', 0.4, 0.1); // A3
    },
  },
  error: {
    name: 'Error',
    play: (context: AudioContext) => {
      playTone(context, 130.81, 0.25, 'square', 0.2); // C3
    },
  },
};

export type CorrectSoundName = keyof typeof correctSoundOptions;
export type IncorrectSoundName = keyof typeof incorrectSoundOptions;


export const playSound = (soundType: 'correct' | 'incorrect', soundName: string) => {
    const context = initializeAudioContext();
    if (!context) {
        return; // AudioContext not available or failed to initialize.
    }

    if (soundType === 'correct') {
      const sound = correctSoundOptions[soundName as CorrectSoundName];
      if (sound) sound.play(context);
    } else if (soundType === 'incorrect') {
      const sound = incorrectSoundOptions[soundName as IncorrectSoundName];
      if (sound) sound.play(context);
    }
};

// It's a best practice to initialize the audio context upon the first user interaction.
// We add event listeners that will be removed after the first interaction.
const initListener = () => {
    initializeAudioContext();
    window.removeEventListener('click', initListener);
    window.removeEventListener('keydown', initListener);
    window.removeEventListener('touchstart', initListener);
};

window.addEventListener('click', initListener, { once: true });
window.addEventListener('keydown', initListener, { once: true });
window.addEventListener('touchstart', initListener, { once: true });