import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { listPatches, useApi } from '../../api/index.ts';
import { Help } from '../../components/index.ts';
import { Layout } from '../../Layout.tsx';
import { number, shortDate } from '../match/format.ts';
import { LoadProblem } from './LoadProblem.tsx';
import { versionGroups } from './notes.ts';

export function PatchListPage(): ReactElement {
  const loaded = useApi('patches', (options) => listPatches(options));
  return (
    <Layout>
      <section className="patch-index" aria-labelledby="patches-heading">
        <div className="help-row page-head">
          <h1 id="patches-heading">Patches</h1>
          <Help label="About this list">
            Every patch with notes since 7.08, newest first. A version starts with its base patch,
            such as 7.41, and goes on with the letter patches after it, 7.41a to 7.41f.
          </Help>
        </div>
        {loaded.status === 'ok' ? (
          <div className="versions">
            {versionGroups(loaded.data.patches).map((group) => (
              <section
                key={group.version}
                className="version"
                aria-labelledby={`v-${group.version}`}
              >
                <h2 id={`v-${group.version}`}>{group.version}</h2>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Patch</th>
                      <th scope="col">Released</th>
                      <th scope="col" className="num">
                        Notes
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.patches.map((patch) => (
                      <tr key={patch.patchNumber}>
                        <th scope="row">
                          <Link to={`/patches/${patch.patchNumber}`}>{patch.patchNumber}</Link>
                        </th>
                        <td>{shortDate(patch.releasedAt)}</td>
                        <td className="num">
                          {patch.notesStatus === 'not_found'
                            ? 'separate page'
                            : patch.notesStatus === null
                              ? 'not loaded'
                              : number(patch.noteCount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        ) : (
          <LoadProblem loaded={loaded} what="the patch list" />
        )}
      </section>
    </Layout>
  );
}
