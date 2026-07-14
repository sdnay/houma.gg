import { championPortraitPath } from "../../config/dataDragon";

interface ChampionTokenProps {
  readonly champion?: string | undefined;
  readonly muted?: boolean;
}

const championColors: Record<string, string> = {
  Ahri: "#d9a4a8",
  Aurora: "#9f8fc7",
  Jinx: "#5aa6b8",
  "Kai'Sa": "#9670b4",
  Nautilus: "#7b8f98",
  Orianna: "#bba869",
  Rell: "#88735f",
  Rumble: "#a9724d",
  Vi: "#b3657b",
  Wukong: "#a98752",
};

function initials(champion: string): string {
  return champion
    .split(/\s|'/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function ChampionToken({ champion, muted = false }: ChampionTokenProps) {
  if (!champion) {
    return <span className="champion-token champion-token--empty" aria-hidden="true">?</span>;
  }

  return (
    <span
      className={muted ? "champion-token champion-token--muted" : "champion-token"}
      style={{ "--champion-color": championColors[champion] ?? "#7f8b91" } as React.CSSProperties}
      aria-hidden="true"
    >
      <span className="champion-token__fallback">{initials(champion)}</span>
      <img
        className="champion-token__image"
        src={championPortraitPath(champion)}
        alt=""
        width="120"
        height="120"
        decoding="async"
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
    </span>
  );
}
