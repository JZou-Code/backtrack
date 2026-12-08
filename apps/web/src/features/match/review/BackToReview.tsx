import { useEffect, type ReactElement } from 'react';

// After a chip jump, a button fixed at the bottom of the screen goes back to the chip. Escape does
// the same. It goes away once used, or when the next jump replaces it.
export function BackToReview({
  chipId,
  onBack,
}: {
  chipId: string | null;
  onBack: () => void;
}): ReactElement | null {
  useEffect(() => {
    if (chipId === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chipId, onBack]);
  if (chipId === null) return null;
  return (
    <button type="button" className="back-to-review" onClick={onBack}>
      Back to the review
      <span className="back-key" aria-hidden="true">
        Esc
      </span>
    </button>
  );
}

// Scrolls the chip back into view and focuses it.
export function returnToChip(chipId: string, reduced: boolean): void {
  const chip = document.getElementById(chipId);
  if (chip === null) return;
  chip.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  chip.focus({ preventScroll: true });
}
