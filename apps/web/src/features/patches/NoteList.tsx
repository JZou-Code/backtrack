import type { PatchNoteView } from '@backtrack/shared';
import type { ReactElement } from 'react';
import { noteBlocks } from './notes.ts';

// The notes about one hero, item or section, keeping Valve's subsections and indent levels.
export function NoteList({ notes }: { notes: readonly PatchNoteView[] }): ReactElement {
  return (
    <div className="note-list">
      {noteBlocks(notes).map((block) => (
        <div
          key={block.key}
          className={block.label === 'Ability' ? 'note-block note-block-ability' : 'note-block'}
        >
          {block.label === null ? null : (
            // An ability has no name to show, so its notes sit under a rule; the word stays for
            // screen readers.
            <p className={block.label === 'Ability' ? 'note-label visually-hidden' : 'note-label'}>
              {block.label}
            </p>
          )}
          <ul>
            {block.notes.map((note) => (
              <li
                key={note.id}
                data-evidence={`note-${note.id}`}
                className="note"
                style={{ marginLeft: `${(Math.max(1, note.indentLevel) - 1) * 1.25}rem` }}
              >
                {note.note}
                {note.info === null ? null : <span className="note-info">{note.info}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
