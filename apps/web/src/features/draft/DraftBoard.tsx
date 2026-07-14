import { Check, Clock3 } from "lucide-react";

import type { DraftSlot, Side } from "@lol/domain";

import { ChampionToken } from "./ChampionToken";

interface TeamColumnProps {
  readonly team: string;
  readonly side: Side;
  readonly slots: readonly DraftSlot[];
}

function TeamColumn({ team, side, slots }: TeamColumnProps) {
  return (
    <section className={`team-column team-column--${side}`} aria-label={`${team} ${side} side`}>
      <div className="team-heading">
        <span>{side.toUpperCase()} SIDE</span>
        <strong>{team}</strong>
      </div>
      <div className="pick-list">
        {slots.map((slot) => (
          <div className={`pick-slot pick-slot--${slot.status}`} key={slot.index}>
            <span className="pick-slot__index">{slot.index}</span>
            <ChampionToken champion={slot.champion} />
            <span className="pick-slot__identity">
              <strong>{slot.champion ?? (slot.status === "active" ? "Picking..." : "Next")}</strong>
              <small>{slot.role}</small>
            </span>
            {slot.status === "locked" ? <Check className="pick-slot__state" aria-label="Locked" /> : null}
            {slot.status === "active" ? <span className="pick-slot__timer">0:48</span> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

function BanList({ side, champions }: { readonly side: Side; readonly champions: readonly string[] }) {
  return (
    <div className={`ban-list ban-list--${side}`}>
      <span className="ban-list__label">BANS</span>
      <div className="ban-list__items">
        {champions.map((champion) => (
          <span className="ban-item" key={champion}>
            <span className="ban-item__portrait"><ChampionToken champion={champion} muted /></span>
            {champion}
          </span>
        ))}
      </div>
    </div>
  );
}

interface DraftBoardProps {
  readonly blueTeam: string;
  readonly redTeam: string;
  readonly blueSlots: readonly DraftSlot[];
  readonly redSlots: readonly DraftSlot[];
  readonly blueBans: readonly string[];
  readonly redBans: readonly string[];
  readonly patch: string;
}

export function DraftBoard({
  blueTeam,
  redTeam,
  blueSlots,
  redSlots,
  blueBans,
  redBans,
  patch,
}: DraftBoardProps) {
  return (
    <div className="draft-board">
      <div className="draft-board__teams">
        <TeamColumn team={blueTeam} side="blue" slots={blueSlots} />
        <div className="turn-indicator" aria-label="Red side pick 3, 48 seconds remaining">
          <span className="turn-indicator__score">0 <i /> 0</span>
          <strong>PICK 3</strong>
          <span className="turn-indicator__side">RED SIDE</span>
          <span className="turn-indicator__time"><Clock3 aria-hidden="true" />0:48</span>
          <small>Patch {patch}</small>
        </div>
        <TeamColumn team={redTeam} side="red" slots={redSlots} />
      </div>
      <div className="draft-board__bans">
        <BanList side="blue" champions={blueBans} />
        <BanList side="red" champions={redBans} />
      </div>
    </div>
  );
}
