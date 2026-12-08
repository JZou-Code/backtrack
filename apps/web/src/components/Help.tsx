import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';

export interface HelpProps {
  // Names the button for a screen reader, such as "About the scoreboard".
  label: string;
  children: ReactNode;
}

// A question mark beside a heading that shows a note while the pointer or the keyboard focus is
// on it, or after a tap on a touch screen. Escape closes it, and so does a tap anywhere else. The
// note opens under the heading row: whatever holds the button is its positioned box.
export function Help({ label, children }: HelpProps): ReactElement {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <span
      className="help"
      ref={root}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="help-button"
        aria-label={label}
        aria-describedby={id}
        // A touch screen has no hover, so a tap opens the note as well.
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        ?
      </button>
      <span role="tooltip" id={id} className="help-note" hidden={!open}>
        {children}
      </span>
    </span>
  );
}

// A heading with its help beside it, on one row that the note opens under.
export function HelpHeading({
  level,
  id,
  title,
  help,
  label,
}: {
  level: 2 | 3;
  id?: string;
  title: ReactNode;
  help: ReactNode;
  label: string;
}): ReactElement {
  const Tag = level === 2 ? 'h2' : 'h3';
  return (
    <div className={level === 2 ? 'section-head help-row' : 'help-row'}>
      <Tag id={id}>{title}</Tag>
      <Help label={label}>{help}</Help>
    </div>
  );
}
