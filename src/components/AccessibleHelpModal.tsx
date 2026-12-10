import React from 'react';
import { Accessibility, Contrast, Keyboard, Volume2, VolumeX, X } from 'lucide-react';
import { AudioCueKind, playAudioCue } from '../engine/phase9Engine';

interface AccessibleHelpModalProps {
  open: boolean;
  audioCuesEnabled: boolean;
  highContrastEnabled: boolean;
  onClose: () => void;
  onToggleAudioCues: () => void;
  onToggleHighContrast: () => void;
}

const KEYBOARD_LANDMARKS = [
  { chord: 'Ctrl + Shift + P', action: 'Open Command Palette (Full keyboard command access)' },
  { chord: 'Ctrl + P', action: 'Quick Open files, :line, @symbol, #workspace-symbol' },
  { chord: 'Alt + F1', action: 'Open Accessible Help & Screen Reader Guide' },
  { chord: 'Ctrl + B / Ctrl + Alt + B', action: 'Toggle Primary Sidebar / Secondary Sidebar' },
  { chord: 'Ctrl + `', action: 'Focus Integrated Terminal / Bottom Panel' },
  { chord: 'Ctrl + K Z', action: 'Toggle Zen Mode (Press Esc Esc to exit)' },
  { chord: 'F8 / Shift + F8', action: 'Jump to Next / Previous Diagnostic with Audio Cue' },
  { chord: 'F5 / F10 / F11', action: 'Run Active File / Start Debug (DAP) / Step Over / Step Into' },
  { chord: 'Ctrl + Shift + B', action: 'Run Default Build Task (tasks.json)' },
];

export const AccessibleHelpModal: React.FC<AccessibleHelpModalProps> = ({
  open,
  audioCuesEnabled,
  highContrastEnabled,
  onClose,
  onToggleAudioCues,
  onToggleHighContrast,
}) => {
  if (!open) return null;

  const testCue = (kind: AudioCueKind) => {
    playAudioCue(kind);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Accessible Help and Screen Reader Navigation Guide"
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col border border-neutral-400 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] text-neutral-900 dark:text-neutral-100">
        <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Accessibility className="w-4 h-4" />
            <div>
              <h2 className="text-sm font-semibold tracking-tight">Accessible Help (Alt+F1)</h2>
              <p className="text-[11px] text-neutral-500">
                AccessKit (Windows UIA / Linux AT-SPI) + ARIA live landmarks + Monochrome High Contrast + Web Audio Cues
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Accessible Help"
            className="p-1 border border-transparent hover:border-neutral-400 dark:hover:border-neutral-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Quick Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 border border-neutral-300 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {audioCuesEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-neutral-500" />}
                <div>
                  <div className="text-xs font-medium">Audio Cues</div>
                  <div className="text-[10px] text-neutral-500">Subtle tones on errors, save, breakpoints, tasks</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleAudioCues}
                className={`px-2.5 py-1 border text-[11px] font-mono ${
                  audioCuesEnabled
                    ? 'border-neutral-900 dark:border-neutral-100 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black'
                    : 'border-neutral-400 dark:border-neutral-700'
                }`}
              >
                {audioCuesEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="p-3 border border-neutral-300 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Contrast className="w-4 h-4" />
                <div>
                  <div className="text-xs font-medium">High Contrast Mode</div>
                  <div className="text-[10px] text-neutral-500">Pure black/white hairline monochrome boost</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleHighContrast}
                className={`px-2.5 py-1 border text-[11px] font-mono ${
                  highContrastEnabled
                    ? 'border-neutral-900 dark:border-neutral-100 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black'
                    : 'border-neutral-400 dark:border-neutral-700'
                }`}
              >
                {highContrastEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Audio Cue Sampler */}
          <div className="p-3 border border-neutral-300 dark:border-neutral-800 space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-medium">
              Preview Audio Cues (Local Web Audio Synthesizer)
            </div>
            <div className="flex flex-wrap gap-2">
              {(['error', 'warning', 'breakpoint', 'taskDone', 'save'] as AudioCueKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => testCue(kind)}
                  className="px-2.5 py-1 border border-neutral-300 dark:border-neutral-700 text-[11px] font-mono hover:bg-neutral-100 dark:hover:bg-neutral-900"
                >
                  ▶ {kind}
                </button>
              ))}
            </div>
          </div>

          {/* Full Keyboard Navigation Table */}
          <div className="border border-neutral-300 dark:border-neutral-800">
            <div className="px-3 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium">
              <Keyboard className="w-3.5 h-3.5" /> Full Keyboard Navigation &amp; Screen Reader Landmarks
            </div>
            <div className="divide-y divide-neutral-200 dark:divide-neutral-900">
              {KEYBOARD_LANDMARKS.map((item) => (
                <div key={item.chord} className="px-3 py-2 flex items-center justify-between gap-4 text-xs">
                  <span className="text-neutral-700 dark:text-neutral-300">{item.action}</span>
                  <kbd className="px-2 py-0.5 border border-neutral-300 dark:border-neutral-700 font-mono text-[10px] shrink-0">
                    {item.chord}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
