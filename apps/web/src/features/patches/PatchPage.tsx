import type { PatchPage as PatchPageData } from '@dota-postgame/shared';
import type { ReactElement } from 'react';
import { Link, useParams } from 'react-router';
import { getPatch, listPatches, useApi } from '../../api/index.ts';
import { Layout } from '../../Layout.tsx';
import { number, shortDate } from '../match/format.ts';
import { GameImage, initials } from '../match/GameImage.tsx';
import { LoadProblem } from './LoadProblem.tsx';
import { NoteList } from './NoteList.tsx';
import { ENTITY_SECTIONS, groupByEntity, noNotesReason, type EntityGroup } from './notes.ts';

function entityTitle(group: EntityGroup): string {
  if (group.entityName !== null) return group.entityName;
  if (group.entityType === 'hero') return `Hero ${group.entityId ?? ''}`.trim();
  if (group.entityType === 'general') return 'General';
  return `Item ${group.entityId ?? ''}`.trim();
}

function EntityImage({ group, images }: { group: EntityGroup; images: PatchPageData['images'] }) {
  const title = entityTitle(group);
  if (group.entityType === 'hero' && group.entityId !== null) {
    return (
      <GameImage
        src={images.heroes[String(group.entityId)]?.portrait}
        alt=""
        width={64}
        height={36}
        fallback={initials(title)}
      />
    );
  }
  if (group.entityKey !== null) {
    return (
      <GameImage
        src={images.items[group.entityKey]}
        alt=""
        width={33}
        height={24}
        fallback={initials(title)}
      />
    );
  }
  return null;
}

function Notes({ data }: { data: PatchPageData }): ReactElement {
  const groups = groupByEntity(data.notes);
  const sections = ENTITY_SECTIONS.map((section) => ({
    ...section,
    groups: groups.filter((group) => group.entityType === section.type),
  })).filter((section) => section.groups.length > 0);
  return (
    <>
      <nav className="patch-nav" aria-label="Sections of this patch">
        {sections.map((section) => (
          <a key={section.type} href={`#${section.type}`}>
            {section.title} <span className="count">{section.groups.length}</span>
          </a>
        ))}
      </nav>
      {sections.map((section) => (
        <section
          key={section.type}
          className="section patch-section"
          aria-labelledby={section.type}
        >
          <h2 id={section.type}>{section.title}</h2>
          <div
            className={section.type === 'general' ? 'entity-list entity-list-wide' : 'entity-list'}
          >
            {section.groups.map((group) => (
              <article key={group.key} className="entity" aria-label={entityTitle(group)}>
                <h3 className="entity-head">
                  <EntityImage group={group} images={data.images} />
                  <span>{entityTitle(group)}</span>
                </h3>
                <NoteList notes={group.notes} />
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

export function PatchPage(): ReactElement {
  const { patchNumber = '' } = useParams();
  const loaded = useApi(`patch:${patchNumber}`, (options) => getPatch(patchNumber, options));
  const list = useApi('patches', (options) => listPatches(options));
  const version = loaded.status === 'ok' ? loaded.data.patch.version : null;
  const siblings =
    list.status === 'ok' && version !== null
      ? list.data.patches.filter((patch) => patch.version === version).reverse()
      : [];
  return (
    <Layout>
      <article className="patch-page" aria-labelledby="patch-heading">
        <p className="crumb">
          <Link to="/patches">All patches</Link>
        </p>
        <h1 id="patch-heading">Patch {patchNumber}</h1>
        {loaded.status === 'ok' ? (
          <>
            <dl className="match-facts patch-facts">
              <div>
                <dt>Released</dt>
                <dd>{shortDate(loaded.data.patch.releasedAt)}</dd>
              </div>
              <div>
                <dt>Notes</dt>
                <dd>{number(loaded.data.patch.noteCount)}</dd>
              </div>
              <div>
                <dt>Version</dt>
                <dd>{loaded.data.patch.version}</dd>
              </div>
            </dl>
            {siblings.length > 1 ? (
              <nav className="siblings" aria-label={`Patches of version ${version ?? ''}`}>
                {siblings.map((patch) =>
                  patch.patchNumber === patchNumber ? (
                    <span key={patch.patchNumber} aria-current="page">
                      {patch.patchNumber}
                    </span>
                  ) : (
                    <Link key={patch.patchNumber} to={`/patches/${patch.patchNumber}`}>
                      {patch.patchNumber}
                    </Link>
                  ),
                )}
              </nav>
            ) : null}
            {loaded.data.notes.length === 0 ? (
              <section className="notice">
                <h2>No notes for this patch</h2>
                <p>{noNotesReason(loaded.data.patch)}</p>
              </section>
            ) : (
              <Notes data={loaded.data} />
            )}
          </>
        ) : (
          <LoadProblem loaded={loaded} what={`patch ${patchNumber}`} />
        )}
      </article>
    </Layout>
  );
}
