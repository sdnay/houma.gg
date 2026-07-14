import { useDeferredValue, useMemo, useState } from "react";

import { Database, RefreshCw, Search } from "lucide-react";

import {
  officialChampionPortraitPath,
  type ChampionReference,
  type ReferenceSession,
} from "../../api/reference";
import { useChampionCatalog } from "./useChampionCatalog";

const championClasses = ["All", "Fighter", "Tank", "Mage", "Assassin", "Marksman", "Support"] as const;
type ChampionClass = typeof championClasses[number];

interface ChampionDirectoryProps {
  readonly session: ReferenceSession | null;
}

export default function ChampionDirectory({ session }: ChampionDirectoryProps) {
  const { data, error, isLoading, mutate } = useChampionCatalog(session);
  const [search, setSearch] = useState("");
  const [championClass, setChampionClass] = useState<ChampionClass>("All");
  const deferredSearch = useDeferredValue(search.trim().toLocaleLowerCase("en"));
  const champions = useMemo(() => {
    const available = data?.champions ?? [];
    return available.filter((champion) => {
      const matchesClass = championClass === "All" || champion.tags.includes(championClass);
      const matchesSearch = deferredSearch.length === 0
        || champion.name.toLocaleLowerCase("en").includes(deferredSearch)
        || champion.title.toLocaleLowerCase("en").includes(deferredSearch);
      return matchesClass && matchesSearch;
    });
  }, [championClass, data?.champions, deferredSearch]);

  return (
    <main className="champion-directory">
      <header className="champion-directory__header">
        <div>
          <h1>Champions</h1>
          <p>Patch {data?.version ?? "16.13.1"} · en_US</p>
        </div>
        <div className="champion-directory__provenance">
          <Database aria-hidden="true" />
          <span>{data?.source === "platform" ? "Platform registry" : "Riot Data Dragon"}</span>
          <strong>{data?.champions.length ?? 0}</strong>
        </div>
      </header>

      <div className="champion-directory__toolbar">
        <label className="champion-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Search champions</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search champions"
          />
        </label>
        <div className="champion-class-filter" role="group" aria-label="Champion class">
          {championClasses.map((value) => (
            <button
              className={value === championClass ? "champion-class-filter__item champion-class-filter__item--active" : "champion-class-filter__item"}
              key={value}
              type="button"
              aria-pressed={value === championClass}
              onClick={() => setChampionClass(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <span className="champion-directory__result-count" aria-live="polite">
          {champions.length} shown
        </span>
      </div>

      <section className="champion-directory__body" aria-label="Champion catalog">
        {isLoading ? <ChampionSkeletons /> : null}
        {error ? (
          <div className="champion-directory__state" role="alert">
            <strong>Champion data unavailable</strong>
            <button type="button" onClick={() => void mutate()}>
              <RefreshCw aria-hidden="true" /> Retry
            </button>
          </div>
        ) : null}
        {!isLoading && !error && champions.length === 0 ? (
          <div className="champion-directory__state">
            <strong>No champions match these filters</strong>
          </div>
        ) : null}
        {!isLoading && !error && champions.length > 0 ? (
          <div className="champion-grid">
            {champions.map((champion, index) => (
              <ChampionCard
                champion={champion}
                eager={index < 24}
                key={champion.championId}
              />
            ))}
          </div>
        ) : null}
      </section>
    </main>
  );
}

function ChampionCard({
  champion,
  eager,
}: {
  readonly champion: ChampionReference;
  readonly eager: boolean;
}) {
  return (
    <article className="champion-card">
      <span className="champion-card__portrait">
        <span aria-hidden="true">{champion.name.slice(0, 2).toUpperCase()}</span>
        <img
          src={officialChampionPortraitPath(champion)}
          alt=""
          width="120"
          height="120"
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={(event) => { event.currentTarget.hidden = true; }}
        />
      </span>
      <span className="champion-card__content">
        <strong>{champion.name}</strong>
        <span>{champion.title}</span>
        <small>{champion.tags.join(" · ")}</small>
      </span>
    </article>
  );
}

function ChampionSkeletons() {
  return (
    <div className="champion-grid" aria-label="Loading champions">
      {Array.from({ length: 18 }, (_, index) => (
        <span className="champion-card champion-card--skeleton" key={index} aria-hidden="true">
          <span className="champion-card__portrait" />
          <span className="champion-card__content"><i /><i /><i /></span>
        </span>
      ))}
    </div>
  );
}
