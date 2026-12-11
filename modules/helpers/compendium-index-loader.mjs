/** An absent or untyped base index still needs a full Foundry request. */
export function packMayContain(pack, matches) {
  if (!pack.index?.size) return true;
  for (const entry of pack.index.values()) {
    if (!entry.type || matches(entry)) return true;
  }
  return false;
}

/** Coordinate index requests across every window using the same pack. */
export class CompendiumIndexLoader {
  constructor(concurrency = 4) {
    this.concurrency = concurrency;
    this.active = 0;
    this.queue = [];
    this.packs = new WeakMap();
  }

  index(pack, fields) {
    let state = this.packs.get(pack);
    if (!state) {
      state = {fields: new Set(), running: null, next: null};
      this.packs.set(pack, state);
    }
    if (state.running && fields.every(field => state.running.fields.has(field))) return state.running.promise;
    if (state.next) {
      for (const field of fields) state.next.fields.add(field);
      return state.next.promise;
    }

    state.next = {...Promise.withResolvers(), fields: new Set(fields)};
    if (!state.running) this._enqueue(pack, state);
    return state.next.promise;
  }

  _enqueue(pack, state) {
    this.queue.push(() => this._read(pack, state));
    this._drain();
  }

  _drain() {
    while (this.active < this.concurrency && this.queue.length) {
      const read = this.queue.shift();
      this.active++;
      // Collect other fields requested in the same turn before dispatching.
      Promise.resolve().then(read).finally(() => {
        this.active--;
        this._drain();
      });
    }
  }

  async _read(pack, state) {
    const request = state.running = state.next;
    state.next = null;
    // Foundry v14 remembers the fields of the latest successful getIndex call.
    // Ask for their union so switching windows can reuse Foundry’s live index.
    for (const field of state.fields) request.fields.add(field);
    try {
      const index = await pack.getIndex({fields: [...request.fields]});
      state.fields = request.fields;
      request.resolve(index);
    } catch (error) {
      request.reject(error);
    } finally {
      state.running = null;
      if (state.next) this._enqueue(pack, state);
    }
  }

  load(packs, fields) {
    return Promise.all(Array.from(packs, async pack => {
      try {
        return {pack, index: await this.index(pack, fields)};
      } catch {
        return {pack, index: []};
      }
    }));
  }
}
export const compendiumIndexLoader = new CompendiumIndexLoader();
