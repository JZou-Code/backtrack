import { beforeEach, describe, expect, it } from 'vitest';
import { fixturePatchNotes } from '../test-support/index.ts';
import { flattenPatchNotes, type PatchNoteRow, type PatchRelease } from '../valve/index.ts';
import {
  UnknownPatchError,
  type ConstantsSnapshotRepository,
  type PatchRepository,
} from './repositories.ts';

export interface PatchRepositories {
  patches: PatchRepository;
  constants: ConstantsSnapshotRepository;
}

const T0 = new Date('2026-12-07T10:00:00Z');
const T1 = new Date('2026-12-07T10:05:00Z');

const RELEASES: PatchRelease[] = [
  { patchNumber: '7.42a', releasedAt: new Date(1795507200 * 1000) },
  { patchNumber: '7.41', releasedAt: new Date(1774335600 * 1000) },
  { patchNumber: '7.42', releasedAt: new Date(1794988800 * 1000) },
];

const rows742 = () => flattenPatchNotes(fixturePatchNotes());

// The behaviour every implementation must share. Run on the in-memory ones by npm test
// and on the knex ones by npm run test:db.
export function patchRepositoryContract(
  name: string,
  open: () => Promise<PatchRepositories>,
): void {
  describe(`${name} patches`, () => {
    let repos: PatchRepositories;

    beforeEach(async () => {
      repos = await open();
    });

    it('starts empty', async () => {
      expect(await repos.patches.list()).toEqual([]);
      expect(await repos.patches.listAll()).toEqual([]);
      expect(await repos.patches.get('7.42')).toBeNull();
    });

    it('inserts new patches, returns their numbers and lists them by release time', async () => {
      const inserted = await repos.patches.insertMissing(RELEASES);

      expect([...inserted].sort()).toEqual(['7.41', '7.42', '7.42a']);
      expect(await repos.patches.list()).toEqual([
        { patchNumber: '7.41', releasedAt: new Date(1774335600 * 1000) },
        { patchNumber: '7.42', releasedAt: new Date(1794988800 * 1000) },
        { patchNumber: '7.42a', releasedAt: new Date(1795507200 * 1000) },
      ]);
      expect(await repos.patches.get('7.42')).toEqual({
        patchNumber: '7.42',
        releasedAt: new Date(1794988800 * 1000),
        notesBlobKey: null,
        notesFetchedAt: null,
        notesStatus: null,
        constantsCapturedAt: null,
      });
    });

    it('inserts only the patches it does not have', async () => {
      await repos.patches.insertMissing(RELEASES.slice(0, 2));

      const inserted = await repos.patches.insertMissing([
        ...RELEASES,
        { patchNumber: '7.41', releasedAt: new Date(0) },
      ]);

      expect(inserted).toEqual(['7.42']);
      expect((await repos.patches.get('7.41'))?.releasedAt).toEqual(new Date(1774335600 * 1000));
      expect(await repos.patches.insertMissing([])).toEqual([]);
    });

    it('records loaded notes and reads them back in document order', async () => {
      await repos.patches.insertMissing(RELEASES);
      const rows = rows742();

      await repos.patches.recordNotes(
        '7.42',
        { status: 'loaded', blobKey: 'valve/patchnotes/7.42.json', rows },
        T0,
      );

      expect(await repos.patches.listNotes('7.42')).toEqual(rows);
      expect(await repos.patches.get('7.42')).toMatchObject({
        notesBlobKey: 'valve/patchnotes/7.42.json',
        notesFetchedAt: T0,
        notesStatus: 'loaded',
      });
    });

    it('reads stored notes with ids, for several patches, in document order', async () => {
      await repos.patches.insertMissing(RELEASES);
      const rows = rows742();
      const rowsA = rows.slice(0, 4).map((row) => ({ ...row, patchNumber: '7.42a' }));
      await repos.patches.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows }, T0);
      await repos.patches.recordNotes(
        '7.42a',
        { status: 'loaded', blobKey: 'b.json', rows: rowsA },
        T0,
      );

      const stored = await repos.patches.listStoredNotes(['7.42', '7.42a']);

      expect(stored.map(({ id: _id, ...row }) => row)).toEqual([...rows, ...rowsA]);
      const ids = stored.map((row) => row.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
      expect(await repos.patches.listStoredNotes(['7.41'])).toEqual([]);
    });

    it('reads only the stored notes of the heroes and items asked for', async () => {
      await repos.patches.insertMissing(RELEASES);
      const note = (entityType: 'item' | 'neutral_item', entityId: number): PatchNoteRow => ({
        patchNumber: '7.42',
        entityType,
        entityId,
        entityName: null,
        abilityId: null,
        kind: 'item',
        ordinal: 1,
        indentLevel: 1,
        note: `note on ${entityId}`,
        info: null,
        section: null,
        facet: null,
      });
      const item = note('item', 1);
      const neutral = note('neutral_item', 1584);
      const rows = [...rows742(), item, note('item', 2), neutral];
      await repos.patches.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows }, T0);

      const stored = await repos.patches.listStoredNotes(['7.42'], {
        heroIds: [2],
        itemIds: [1, 1584],
      });

      expect(stored.map(({ id: _id, ...row }) => row)).toEqual(
        rows.filter(
          (row) =>
            (row.entityType === 'hero' && row.entityId === 2) || row === item || row === neutral,
        ),
      );
      expect(await repos.patches.listStoredNotes(['7.42'], { heroIds: [], itemIds: [] })).toEqual(
        [],
      );
    });

    it('counts the notes of each patch', async () => {
      await repos.patches.insertMissing(RELEASES);
      const rows = rows742();
      await repos.patches.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows }, T0);
      await repos.patches.recordNotes('7.41', { status: 'not_found', blobKey: null }, T0);

      expect(await repos.patches.countNotes()).toEqual(new Map([['7.42', rows.length]]));
    });

    it('reads the notes of one entity', async () => {
      await repos.patches.insertMissing(RELEASES);
      const rows = rows742();
      await repos.patches.recordNotes('7.42', { status: 'loaded', blobKey: 'k.json', rows }, T0);

      const hero = await repos.patches.listNotes('7.42', { entityType: 'hero', entityId: 2 });

      expect(hero).toEqual(rows.filter((row) => row.entityType === 'hero' && row.entityId === 2));
      expect(hero.map((row) => row.ordinal)).toEqual([1, 2, 3, 4, 5]);
    });

    it('replaces the notes of a patch rather than adding to them', async () => {
      await repos.patches.insertMissing(RELEASES);
      const rows = rows742();
      await repos.patches.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows }, T0);

      await repos.patches.recordNotes(
        '7.42',
        { status: 'loaded', blobKey: 'b.json', rows: rows.slice(0, 3) },
        T1,
      );

      expect(await repos.patches.listNotes('7.42')).toEqual(rows.slice(0, 3));
      expect(await repos.patches.get('7.42')).toMatchObject({
        notesBlobKey: 'b.json',
        notesFetchedAt: T1,
      });
    });

    it('keeps the notes of other patches', async () => {
      await repos.patches.insertMissing(RELEASES);
      const rows = rows742();
      await repos.patches.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows }, T0);

      await repos.patches.recordNotes('7.41', { status: 'not_found', blobKey: null }, T1);

      expect(await repos.patches.listNotes('7.42')).toHaveLength(rows.length);
    });

    it('records a patch Valve has no notes for, with no rows and no blob', async () => {
      await repos.patches.insertMissing(RELEASES);

      await repos.patches.recordNotes('7.41', { status: 'not_found', blobKey: null }, T0);

      expect(await repos.patches.listNotes('7.41')).toEqual([]);
      expect(await repos.patches.get('7.41')).toMatchObject({
        notesBlobKey: null,
        notesFetchedAt: T0,
        notesStatus: 'not_found',
      });
    });

    it('keeps the blob key of a document that held no notes', async () => {
      await repos.patches.insertMissing(RELEASES);

      await repos.patches.recordNotes(
        '7.41',
        { status: 'not_found', blobKey: 'valve/patchnotes/7.41.json' },
        T0,
      );

      expect(await repos.patches.get('7.41')).toMatchObject({
        notesBlobKey: 'valve/patchnotes/7.41.json',
        notesStatus: 'not_found',
      });
    });

    it('reads back the section and facet of hero subsection notes', async () => {
      await repos.patches.insertMissing([
        { patchNumber: '7.36', releasedAt: new Date(1716361200 * 1000) },
      ]);
      const rows = flattenPatchNotes(fixturePatchNotes('patch-notes-7.36-facets.json'));

      await repos.patches.recordNotes('7.36', { status: 'loaded', blobKey: 'k.json', rows }, T0);

      const read = await repos.patches.listNotes('7.36', { entityType: 'hero', entityId: 1 });
      expect(read).toEqual(rows);
      expect(read.map((row) => row.facet)).toContain('antimage_mana_thirst');
    });

    it('refuses notes for a patch it does not have', async () => {
      await expect(
        repos.patches.recordNotes('7.99', { status: 'not_found', blobKey: null }, T0),
      ).rejects.toThrow(UnknownPatchError);
    });

    it('refuses note rows that belong to another patch, and changes nothing', async () => {
      await repos.patches.insertMissing(RELEASES);

      await expect(
        repos.patches.recordNotes(
          '7.41',
          { status: 'loaded', blobKey: 'k.json', rows: rows742() },
          T0,
        ),
      ).rejects.toThrow('every note row must belong to patch 7.41');
      expect((await repos.patches.get('7.41'))?.notesFetchedAt).toBeNull();
    });

    it('forgets which notes were fetched and keeps the rows', async () => {
      await repos.patches.insertMissing(RELEASES);
      const rows = rows742();
      await repos.patches.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows }, T0);
      await repos.patches.recordNotes('7.41', { status: 'not_found', blobKey: null }, T0);

      expect(await repos.patches.forgetNotes()).toBe(2);

      expect(await repos.patches.get('7.42')).toMatchObject({
        notesBlobKey: null,
        notesFetchedAt: null,
        notesStatus: null,
      });
      expect(await repos.patches.listNotes('7.42')).toHaveLength(rows.length);
      expect(await repos.patches.forgetNotes()).toBe(0);
    });

    it('marks the constants captured', async () => {
      await repos.patches.insertMissing(RELEASES);

      await repos.patches.markConstantsCaptured('7.42a', T1);

      expect((await repos.patches.get('7.42a'))?.constantsCapturedAt).toEqual(T1);
      await expect(repos.patches.markConstantsCaptured('7.99', T1)).rejects.toThrow(
        UnknownPatchError,
      );
    });
  });

  describe(`${name} constants snapshots`, () => {
    let repos: PatchRepositories;

    beforeEach(async () => {
      repos = await open();
      await repos.patches.insertMissing(RELEASES);
    });

    it('saves snapshots and lists them by resource for one patch', async () => {
      for (const resource of [
        'items',
        'heroes',
        'hero_abilities',
        'abilities',
        'ability_ids',
      ] as const) {
        await repos.constants.save({
          patchNumber: '7.42a',
          resource,
          blobKey: `opendota/constants/7.42a/${resource}.json`,
          capturedAt: T0,
        });
      }
      await repos.constants.save({
        patchNumber: '7.42',
        resource: 'heroes',
        blobKey: 'x.json',
        capturedAt: T0,
      });

      expect((await repos.constants.list('7.42a')).map((s) => s.resource)).toEqual([
        'abilities',
        'ability_ids',
        'hero_abilities',
        'heroes',
        'items',
      ]);
      expect(await repos.constants.list('7.41')).toEqual([]);
    });

    it('replaces the snapshot for the same patch and resource', async () => {
      await repos.constants.save({
        patchNumber: '7.42a',
        resource: 'heroes',
        blobKey: 'old.json',
        capturedAt: T0,
      });

      await repos.constants.save({
        patchNumber: '7.42a',
        resource: 'heroes',
        blobKey: 'new.json',
        capturedAt: T1,
      });

      expect(await repos.constants.list('7.42a')).toEqual([
        { patchNumber: '7.42a', resource: 'heroes', blobKey: 'new.json', capturedAt: T1 },
      ]);
    });

    it('keeps the commit a snapshot was read at', async () => {
      const commit = { sha: 'a'.repeat(40), committedAt: T1 };
      await repos.constants.save({
        patchNumber: '7.42',
        resource: 'ability_ids',
        blobKey: 'github/x.json',
        capturedAt: T0,
        commit,
      });

      expect(await repos.constants.list('7.42')).toEqual([
        {
          patchNumber: '7.42',
          resource: 'ability_ids',
          blobKey: 'github/x.json',
          capturedAt: T0,
          commit,
        },
      ]);
    });

    it('refuses a snapshot for a patch it does not have', async () => {
      await expect(
        repos.constants.save({
          patchNumber: '7.99',
          resource: 'heroes',
          blobKey: 'x.json',
          capturedAt: T0,
        }),
      ).rejects.toThrow(UnknownPatchError);
    });
  });
}
