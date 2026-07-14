export interface ChampionReference {
  readonly championId: number;
  readonly name: string;
  readonly dataDragonId: string;
}

interface DataDragonChampion {
  readonly id?: unknown;
  readonly key?: unknown;
  readonly name?: unknown;
}

interface DataDragonPayload {
  readonly data?: Readonly<Record<string, DataDragonChampion>>;
}

let catalogPromise: Promise<ReadonlyMap<number, ChampionReference>> | null = null;

export function loadChampionCatalog(): Promise<ReadonlyMap<number, ChampionReference>> {
  catalogPromise ??= fetch("/assets/ddragon/16.13.1/data/en_US/champion.json")
    .then(async (response) => {
      if (!response.ok) throw new Error(`Champion catalog returned ${String(response.status)}`);
      return response.json() as Promise<DataDragonPayload>;
    })
    .then((payload) => {
      const references = new Map<number, ChampionReference>();
      for (const [dataDragonId, raw] of Object.entries(payload.data ?? {})) {
        const championId = Number(raw.key);
        if (!Number.isInteger(championId) || championId <= 0 || typeof raw.name !== "string") continue;
        references.set(championId, { championId, name: raw.name, dataDragonId: typeof raw.id === "string" ? raw.id : dataDragonId });
      }
      return references;
    });
  return catalogPromise;
}
