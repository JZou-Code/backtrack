import type { Evidence } from '@backtrack/shared';
import { evidenceKey } from '../tools/index.ts';

// Run-scoped ids for evidence. The model never sees or writes a reference object: the context and
// every tool result show each reference as "e7: Death 4:28", and the answer cites ids. The harness
// maps the ids back, so an answer can cite only what this run showed, by construction.
export class CitationRegistry {
  readonly #byKey = new Map<string, string>();
  readonly #byId = new Map<string, Evidence>();

  // The id of a reference, the same id each time the same reference comes back.
  id(evidence: Evidence): string {
    const key = evidenceKey(evidence);
    const known = this.#byKey.get(key);
    if (known !== undefined) return known;
    const id = `e${this.#byId.size + 1}`;
    this.#byKey.set(key, id);
    this.#byId.set(id, evidence);
    return id;
  }

  // How the model sees a reference: its id and its chip label.
  cite(evidence: Evidence): string {
    return `${this.id(evidence)}: ${evidence.label}`;
  }

  has(id: string): boolean {
    return this.#byId.has(id);
  }

  // The references behind ids, and the ids that name none.
  resolve(ids: readonly string[]): { evidence: Evidence[]; unknown: string[] } {
    const evidence: Evidence[] = [];
    const unknown: string[] = [];
    for (const id of ids) {
      const found = this.#byId.get(id);
      if (found === undefined) unknown.push(id);
      else if (!evidence.includes(found)) evidence.push(found);
    }
    return { evidence, unknown };
  }

  get size(): number {
    return this.#byId.size;
  }

  // Every reference shown in the run, for the citation check.
  keys(): Set<string> {
    return new Set(this.#byKey.keys());
  }
}
