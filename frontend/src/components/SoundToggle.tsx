/**
 * Sound toggle — a round control with a small equaliser mark. The bars breathe
 * while sound is on; the label always states the state. Choice is remembered.
 * Variants: "full" (top bar / dashboard header) and "rail" (slim left rail).
 */
export function SoundToggle({
  on,
  onToggle,
  variant = 'full',
}: {
  on: boolean;
  onToggle: () => void;
  variant?: 'full' | 'rail';
}) {
  const rail = variant === 'rail';
  return (
    <button
      type="button"
      className={rail ? 'sound-toggle sound-toggle--rail' : 'sound-toggle'}
      aria-pressed={on}
      aria-label={on ? 'Sound on — turn sound off' : 'Sound off — turn sound on'}
      onClick={onToggle}
    >
      <span className="sound-eq" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {rail ? (
        on ? 'On' : 'Off'
      ) : (
        <span className="hidden sm:inline">Sound {on ? 'on' : 'off'}</span>
      )}
    </button>
  );
}
