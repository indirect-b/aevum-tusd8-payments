import { Moon, Sun } from 'lucide-react';

/**
 * Theme toggle — round control, same style as the Sound toggle. Sun switches
 * to light, Moon to dark. Icon-only (crowded top bar); the aria-label states
 * the action. Choice is remembered, and the switch is a circular reveal
 * from the centre of the screen (see App.tsx toggleTheme).
 */
export function ThemeToggle({
  theme,
  onToggle,
}: {
  theme: 'dark' | 'light';
  onToggle: () => void;
}) {
  const light = theme === 'light';
  return (
    <button
      type="button"
      className="sound-toggle sound-toggle--icon-only theme-toggle"
      aria-pressed={light}
      aria-label={light ? 'Light mode — switch to dark' : 'Dark mode — switch to light'}
      onClick={onToggle}
    >
      <span className="theme-icon" aria-hidden="true">
        {light ? <Sun className="size-4" strokeWidth={2} /> : <Moon className="size-4" strokeWidth={2} />}
      </span>
    </button>
  );
}
