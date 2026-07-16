import { useCallback, useEffect, useRef, useState } from "react";

import { Activity, CircleAlert, Coins, Crown, Eye, GripHorizontal, Minus, Move, RotateCcw, Settings2, ShieldCheck, Sparkles, Swords, Target, WandSparkles, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { connectedAccount, fitOverlayToGame, getOverlayPreview, hideOverlayPreview, observeLiveAram, probeClient, recommendAramBuild, recommendAramStrategy } from "./bridge";
import { loadChampionCatalog, type ChampionReference } from "./championCatalog";
import { liveStrategySignature } from "./liveStrategySignature";
import { createDefaultOverlayLayout, loadOverlayLayout, moveOverlayModule, overlayModuleIds, overlayModuleSpecs, saveOverlayLayout, toggleOverlayModule, type OverlayLayout, type OverlayModuleId } from "./overlayLayout";
import type { AramAugment, ClientProbe, ConnectedAccount, LiveAramSnapshot, LiveStrategyRecommendation, LocalBuildRecommendation, OverlayPreview } from "./types";

const initialProbe: ClientProbe = { state: "client_offline", phase: null, checkedAt: new Date(0).toISOString(), message: "En attente de League." };
type OverlayMode = "hidden" | "preview" | "live";

export function OverlayApp({ initialPreview }: { readonly initialPreview: boolean }) {
  const [mode, setMode] = useState<OverlayMode>(initialPreview ? "preview" : "hidden");
  const [probe, setProbe] = useState(initialProbe);
  const [account, setAccount] = useState<ConnectedAccount | null>(null);
  const [live, setLive] = useState<LiveAramSnapshot | null>(null);
  const [preview, setPreview] = useState<OverlayPreview | null>(null);
  const [champions, setChampions] = useState<ReadonlyMap<number, ChampionReference>>(() => new Map());
  const [build, setBuild] = useState<LocalBuildRecommendation | null>(null);
  const [strategy, setStrategy] = useState<LiveStrategyRecommendation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layoutEditorOpen, setLayoutEditorOpen] = useState(false);
  const [layout, setLayout] = useState<OverlayLayout>(() => {
    const initialViewport = measureHudViewport(initialPreview);
    return loadOverlayLayout(undefined, initialViewport.logicalWidth, initialViewport.logicalHeight);
  });
  const accountLoaded = useRef(false);
  const recommendedChampion = useRef<string | null>(null);
  const recommendedContext = useRef<string | null>(null);
  const liveAvailable = useRef(false);
  const active = mode !== "hidden";
  const previewRequested = mode === "preview";
  const viewport = useHudViewport(previewRequested);

  useEffect(() => { saveOverlayLayout(layout); }, [layout]);

  const refresh = useCallback(async () => {
    try {
      const nextLive = await observeLiveAram();
      liveAvailable.current = nextLive !== null;
      setLive(nextLive);

      if (!accountLoaded.current) {
        const nextAccount = await connectedAccount();
        setAccount(nextAccount);
        accountLoaded.current = nextAccount !== null;
      }

      if (nextLive) {
        setProbe({ state: "in_game", phase: "InProgress", checkedAt: nextLive.observedAt, message: "ARAM locale active." });
        const recommendations: Promise<unknown>[] = [fitOverlayToGame()];
        if (recommendedChampion.current !== nextLive.championName) {
          recommendedChampion.current = nextLive.championName;
          recommendations.push(recommendAramBuild(nextLive.championName).then(setBuild));
        }
        const signature = liveStrategySignature(nextLive);
        if (recommendedContext.current !== signature) {
          recommendedContext.current = signature;
          recommendations.push(recommendAramStrategy(nextLive).then(setStrategy));
        }
        await Promise.all(recommendations);
      } else {
        setProbe(await probeClient());
        if (!previewRequested) {
          recommendedChampion.current = null;
          recommendedContext.current = null;
          setBuild(null);
          setStrategy(null);
        }
      }
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le bridge ARAM local a echoue.");
    }
  }, [previewRequested]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      await refresh();
      if (!stopped) timer = window.setTimeout(() => void poll(), liveAvailable.current ? 2_500 : 6_000);
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [active, refresh]);

  useEffect(() => {
    const changeMode = (event: Event) => {
      const nextMode = (event as CustomEvent<string>).detail;
      if (nextMode === "hidden" || nextMode === "preview" || nextMode === "live") setMode(nextMode);
    };
    window.addEventListener("houma-overlay-mode", changeMode);
    return () => { window.removeEventListener("houma-overlay-mode", changeMode); };
  }, []);

  useEffect(() => {
    if (!previewRequested) return;
    void Promise.all([getOverlayPreview(), loadChampionCatalog()]).then(async ([nextPreview, catalog]) => {
      setPreview(nextPreview);
      setChampions(catalog);
      const champion = nextPreview ? catalog.get(nextPreview.championId) : undefined;
      if (champion) {
        recommendedChampion.current = champion.name;
        setBuild(await recommendAramBuild(champion.name));
        const synthetic = previewSnapshot(nextPreview, catalog);
        setStrategy(synthetic ? await recommendAramStrategy(synthetic) : null);
      }
    }).catch(() => { setPreview(null); });
  }, [previewRequested]);

  const minimize = () => void getCurrentWindow().minimize();
  const close = () => {
    setMode("hidden");
    void hideOverlayPreview();
  };
  const showingPreview = !live && previewRequested;
  const stageStyle = {
    top: `${String(viewport.top)}px`,
    width: `${String(viewport.logicalWidth)}px`,
    height: `${String(viewport.logicalHeight)}px`,
    transform: `scale(${String(viewport.scale)})`,
  };

  return <main className={`aram-hud aram-hud--${mode}`}>
    {previewRequested ? <header className="hud-preview-toolbar" data-tauri-drag-region><span data-tauri-drag-region><GripHorizontal aria-hidden="true" />HOUMA.GG / APERCU OVERLAY</span><span><span className="hud-readonly"><ShieldCheck aria-hidden="true" />LECTURE SEULE</span><button type="button" title="Configurer les modules" aria-pressed={layoutEditorOpen} onClick={() => { setLayoutEditorOpen((value) => !value); }}><Settings2 aria-hidden="true" /></button><button type="button" title="Reduire l'apercu" onClick={minimize}><Minus aria-hidden="true" /></button><button type="button" title="Fermer l'apercu" onClick={close}><X aria-hidden="true" /></button></span></header> : null}
    {previewRequested && layoutEditorOpen ? <OverlayLayoutEditor layout={layout} onToggle={(id, enabled) => { setLayout((current) => toggleOverlayModule(current, id, enabled)); }} onReset={() => { setLayout(createDefaultOverlayLayout(viewport.logicalWidth)); }} /> : null}
    <div className="hud-scale-stage" data-hud-scale={viewport.scale.toFixed(4)} data-hud-width={Math.round(viewport.logicalWidth)} data-hud-height={Math.round(viewport.logicalHeight)} style={stageStyle}>
      <HudModule id="status" title="Etat" layout={layout} editable={previewRequested} scale={viewport.scale} viewport={viewport} onMove={(id, x, y) => { setLayout((current) => moveOverlayModule(current, id, x, y, viewport.logicalWidth, viewport.logicalHeight)); }}><div className={`hud-status hud-status--${live ? "online" : showingPreview ? "preview" : probe.state === "error" ? "error" : "idle"}`}>
        {live ? <Activity aria-hidden="true" /> : showingPreview ? <Eye aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
        <span><strong>{live ? "ARAM EN COURS" : showingPreview ? "MODE APERCU" : "EN ATTENTE"}</strong><small>{live ? formatTime(live.observedAt) : showingPreview ? "Derniere partie reelle" : probe.phase ?? probe.message}</small></span>
      </div></HudModule>
      {error ? <div className="hud-error"><CircleAlert aria-hidden="true" />{error}</div> : null}
      {live ? <LiveHud snapshot={live} build={build} strategy={strategy} account={account} moduleProps={{ layout, editable: false, scale: viewport.scale, viewport, onMove: () => undefined }} /> : showingPreview ? <PreviewHud preview={preview} champions={champions} build={build} strategy={strategy} account={account} moduleProps={{ layout, editable: true, scale: viewport.scale, viewport, onMove: (id, x, y) => { setLayout((current) => moveOverlayModule(current, id, x, y, viewport.logicalWidth, viewport.logicalHeight)); } }} /> : <WaitingHud />}
    </div>
  </main>;
}

type HudViewport = ReturnType<typeof measureHudViewport>;
interface HudModuleSharedProps { readonly layout: OverlayLayout; readonly editable: boolean; readonly scale: number; readonly viewport: HudViewport; readonly onMove: (id: OverlayModuleId, x: number, y: number) => void; }

function LiveHud({ snapshot, build, strategy, account, moduleProps }: { readonly snapshot: LiveAramSnapshot; readonly build: LocalBuildRecommendation | null; readonly strategy: LiveStrategyRecommendation | null; readonly account: ConnectedAccount | null; readonly moduleProps: HudModuleSharedProps }) {
  return <div className="hud-layout">
    <HudModule id="champion" title="Champion" {...moduleProps}><section className="hud-panel hud-champion-zone"><div className="hud-player-line">{account ? <ProfileIcon account={account} /> : null}<span><small>{account ? `${account.gameName}${account.tagLine ? `#${account.tagLine}` : ""}` : "ARAM MAYHEM"}</small><strong>{snapshot.championName}</strong><em>Niveau {snapshot.level}</em></span></div><div className="hud-vitals"><span><Coins aria-hidden="true" />{Math.round(snapshot.currentGold)}</span><span>{snapshot.kills} / {snapshot.deaths} / {snapshot.assists}</span><span>{Math.round(snapshot.healthPercent * 100)}% PV</span></div><div className="hud-current-items">{snapshot.items.map((item) => <ItemIcon id={item.id} key={item.id} />)}</div></section></HudModule>
    <HudModule id="teams" title="Compositions" {...moduleProps}><TeamRibbon allies={snapshot.allies} enemies={snapshot.enemies} /></HudModule>
    <HudModule id="build" title="Plans et objets" {...moduleProps}><BuildHud build={build} strategy={strategy} champion={snapshot.championName} ownedItemIds={snapshot.items.map((item) => item.id)} /></HudModule>
  </div>;
}

function PreviewHud({ preview, champions, build, strategy, account, moduleProps }: { readonly preview: OverlayPreview | null; readonly champions: ReadonlyMap<number, ChampionReference>; readonly build: LocalBuildRecommendation | null; readonly strategy: LiveStrategyRecommendation | null; readonly account: ConnectedAccount | null; readonly moduleProps: HudModuleSharedProps }) {
  if (!preview) return <WaitingHud preview />;
  const champion = champions.get(preview.championId);
  const isMvp = preview.impactRank === 1;
  return <div className="hud-layout hud-layout--preview">
    <HudModule id="champion" title="Champion" {...moduleProps}><section className={`hud-panel hud-champion-zone${isMvp ? " hud-champion-zone--mvp" : ""}`}>
      {isMvp ? <span className="hud-mvp-crown"><Crown aria-hidden="true" />MVP</span> : null}
      <div className="hud-player-line">{account ? <ProfileIcon account={account} /> : null}<ChampionPortrait reference={champion} /><span><small>PATCH {preview.patchVersion}</small><strong>{champion?.name ?? `Champion ${String(preview.championId)}`}</strong><em>{preview.buildArchetype}</em></span></div>
      <div className="hud-vitals"><span>{preview.kills} / {preview.deaths} / {preview.assists}</span><span>Impact {preview.impactScore}</span><span>{formatDate(preview.gameCreatedAt)}</span></div>
      <div className="hud-current-items">{preview.itemIds.map((id, index) => <ItemIcon id={id} key={`${String(id)}-${String(index)}`} />)}</div>
    </section></HudModule>
    <HudModule id="teams" title="Compositions" {...moduleProps}><TeamRibbon allyIds={preview.allyChampionIds} enemyIds={preview.enemyChampionIds} champions={champions} /></HudModule>
    <HudModule id="build" title="Plans et objets" {...moduleProps}><BuildHud build={build} strategy={strategy} champion={champion?.name ?? "Champion"} ownedItemIds={preview.itemIds} /></HudModule>
    <HudModule id="augments" title="Augments observes" {...moduleProps}><AugmentHistoryHud augments={preview.augments} isMvp={isMvp} /></HudModule>
    <HudModule id="cards" title="Tiers historiques" {...moduleProps}><AugmentChoiceRail augments={preview.augments.slice(0, 3)} /></HudModule>
  </div>;
}

function HudModule({ id, title, layout, editable, scale, viewport, onMove, children }: HudModuleSharedProps & { readonly id: OverlayModuleId; readonly title: string; readonly children: React.ReactNode }) {
  const drag = useRef<{ pointerId: number; clientX: number; clientY: number; x: number; y: number } | null>(null);
  const state = layout.modules[id];
  if (!state.enabled) return null;
  const spec = overlayModuleSpecs[id];
  const x = Math.min(Math.max(0, state.x), Math.max(0, viewport.logicalWidth - spec.width));
  const y = Math.min(Math.max(0, state.y), Math.max(0, viewport.logicalHeight - spec.height));
  return <div className={`hud-module hud-module--${id}${editable ? " is-editable" : ""}`} data-module-id={id} style={{ left: `${String(x)}px`, top: `${String(y)}px`, width: `${String(spec.width)}px` }}>
    {editable ? <button type="button" className="hud-module-handle" title={`Deplacer ${title}`} aria-label={`Deplacer ${title}`} onPointerDown={(event) => { drag.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, x, y }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { const current = drag.current; if (current?.pointerId !== event.pointerId) return; onMove(id, current.x + (event.clientX - current.clientX) / scale, current.y + (event.clientY - current.clientY) / scale); }} onPointerUp={(event) => { if (drag.current?.pointerId === event.pointerId) { drag.current = null; event.currentTarget.releasePointerCapture(event.pointerId); } }}><Move aria-hidden="true" /></button> : null}
    {children}
  </div>;
}

function OverlayLayoutEditor({ layout, onToggle, onReset }: { readonly layout: OverlayLayout; readonly onToggle: (id: OverlayModuleId, enabled: boolean) => void; readonly onReset: () => void }) {
  return <aside className="hud-layout-editor"><header><span><Settings2 aria-hidden="true" />MODULES</span><button type="button" onClick={onReset}><RotateCcw aria-hidden="true" />Reinitialiser</button></header><div>{overlayModuleIds.map((id) => <label key={id}><span>{overlayModuleSpecs[id].label}</span><input type="checkbox" checked={layout.modules[id].enabled} onChange={(event) => { onToggle(id, event.currentTarget.checked); }} /></label>)}</div><p>Deplace les blocs avec leur poignee. La disposition est conservee pour le mode jeu.</p></aside>;
}

function TeamRibbon({ allies = [], enemies = [], allyIds = [], enemyIds = [], champions = new Map() }: { readonly allies?: readonly string[]; readonly enemies?: readonly string[]; readonly allyIds?: readonly number[]; readonly enemyIds?: readonly number[]; readonly champions?: ReadonlyMap<number, ChampionReference> }) {
  return <section className="hud-team-zone"><div className="hud-team hud-team--ally"><small>ALLIES</small><span>{allies.map((name) => <ChampionPortrait name={name} compact key={name} />)}{allyIds.map((id, index) => <ChampionPortrait reference={champions.get(id)} compact key={`${String(id)}-${String(index)}`} />)}</span></div><strong>HOUMA.GG<small>ARAM MAYHEM</small></strong><div className="hud-team hud-team--enemy"><span>{enemies.map((name) => <ChampionPortrait name={name} compact key={name} />)}{enemyIds.map((id, index) => <ChampionPortrait reference={champions.get(id)} compact key={`${String(id)}-${String(index)}`} />)}</span><small>ENNEMIS</small></div></section>;
}

function BuildHud({ build, strategy, champion, ownedItemIds = [] }: { readonly build: LocalBuildRecommendation | null; readonly strategy: LiveStrategyRecommendation | null; readonly champion: string; readonly ownedItemIds?: readonly number[] }) {
  const owned = new Set(ownedItemIds);
  const global = build?.global ?? null;
  const nextItem = global ? global.coreItems.find((item) => !owned.has(item.itemId)) ?? null : null;
  const primary = strategy?.options[0] ?? null;
  const nextContextItem = primary ? primary.itemCandidates.find((item) => !owned.has(item.id)) ?? primary.itemCandidates[0] ?? null : null;
  const nextReason = primary ? primary.answers.find((answer) => answer.trim().length > 0) ?? primary.reason : null;
  return <section className="hud-panel hud-build-zone"><header><span><Swords aria-hidden="true" />PLANS ADAPTATIFS</span>{strategy ? <small>{strategy.phase} / {Math.round(strategy.confidence * 100)}%</small> : null}</header>{nextContextItem ? <div className="hud-next-item"><span className="hud-next-item-tag"><Target aria-hidden="true" />PROCHAIN OBJET</span><ItemIcon id={nextContextItem.id} large next /><span className="hud-next-item-copy"><strong>{nextContextItem.name}</strong>{nextReason ? <small>{nextReason}</small> : null}</span></div> : null}{strategy?.skill ? <div className="hud-skill"><span>{skillKeyLabel(strategy.skill.slot)}</span><span><small>{strategy.skill.availableNow ? "A MONTER MAINTENANT" : "PROCHAIN NIVEAU"}</small><strong>{strategy.skill.displayName}</strong></span><em>{strategy.skill.sequence.map(skillKeyLabel).join("  ")}</em></div> : null}{global ? <div className="hud-meta-build"><span className="hud-meta-tag">META ARAM</span><div className="hud-meta-items">{global.coreItems.map((item) => <ItemIcon id={item.itemId} key={item.itemId} owned={owned.has(item.itemId)} next={nextItem?.itemId === item.itemId} />)}</div>{nextItem ? <em>Prochain : objet {nextItem.itemId} ({Math.round(nextItem.selectionRate * 100)}%)</em> : null}</div> : null}{strategy ? <div className="hud-strategy-list">{strategy.options.map((option, index) => <article className={`hud-strategy hud-strategy--${option.style}`} key={option.style}><span className="hud-strategy-rank">{index + 1}</span><span><small>{styleLabel(option.style)}</small><strong>{option.title}</strong></span><div>{option.itemCandidates.slice(0, 3).map((item) => <ItemIcon id={item.id} key={item.id} />)}</div><em>{option.score}</em></article>)}</div> : <div className="hud-learning"><strong>Analyse du contexte</strong><small>En attente des inventaires visibles</small></div>}<footer className="hud-personal-evidence">{global ? `Meta ARAM patch ${global.patch} / ${String(global.sampleGames)} parties` : build?.state === "available" ? `${String(build.sampleGames)} parties ${champion} en reference locale` : `Historique ${champion} en apprentissage`}</footer></section>;
}

function AugmentHistoryHud({ augments, isMvp }: { readonly augments: readonly AramAugment[]; readonly isMvp: boolean }) {
  return <section className={`hud-panel hud-augment-zone${isMvp ? " hud-augment-zone--mvp" : ""}`}><header><span><WandSparkles aria-hidden="true" />AUGMENTS JOUES</span>{isMvp ? <small><Crown aria-hidden="true" />MATCH MVP</small> : null}</header>{augments.length ? <div>{augments.map((augment, index) => { const tier = effectiveAugmentTier(augment); return <article className={`hud-augment hud-augment--${augment.rarity}`} key={augment.id}><span className="hud-augment-order">{index + 1}</span><AugmentIcon augment={augment} /><span><strong>{augment.name}</strong><small>{rarityLabel(augment.rarity)}</small></span><em className={`hud-augment-tier hud-augment-tier--${tier.toLowerCase()}`}>{tier}</em></article>; })}</div> : <div className="hud-learning"><strong>ARAM classique</strong><small>Aucun augment enregistre</small></div>}</section>;
}

function AugmentChoiceRail({ augments }: { readonly augments: readonly AramAugment[] }) {
  if (augments.length < 3) return null;
  return <section className="hud-card-tier-rail" aria-label="Affinite historique des augments observes">{augments.map((augment, index) => { const tier = effectiveAugmentTier(augment); return <article className={`hud-card-tier hud-card-tier--${String(index + 1)} hud-card-tier--${tier.toLowerCase()}`} key={`${String(augment.id)}-${String(index)}`}><strong>{tier}</strong><span><small>{tier === "OP" ? "SYNERGIE EXCEPTIONNELLE" : "OBSERVE / CE CHAMPION"}</small><em>{augment.name}</em></span></article>; })}</section>;
}

function WaitingHud({ preview = false }: { readonly preview?: boolean }) { return <div className="hud-waiting"><Activity aria-hidden="true" /><strong>{preview ? "Aucune partie synchronisee" : "En attente d'une ARAM"}</strong><small>{preview ? "Synchronise le profil pour alimenter l'apercu." : "HOUMA.GG"}</small></div>; }
function ProfileIcon({ account }: { readonly account: ConnectedAccount }) { return <span className="hud-profile-icon"><span>{account.gameName.slice(0, 1)}</span>{account.profileIconDataUrl ? <img src={account.profileIconDataUrl} alt="Icone de profil League" /> : null}</span>; }
function ChampionPortrait({ name, reference, compact = false }: { readonly name?: string; readonly reference?: ChampionReference | undefined; readonly compact?: boolean }) { const displayName = reference?.name ?? name ?? "?"; const assetName = reference?.dataDragonId ?? dataDragonName(displayName); return <span className={compact ? "hud-portrait hud-portrait--compact" : "hud-portrait"}><span>{displayName.slice(0, 2).toUpperCase()}</span><img src={`/assets/ddragon/16.13.1/champion/${assetName}.png`} alt={displayName} onError={(event) => { event.currentTarget.hidden = true; }} /></span>; }
function ItemIcon({ id, large = false, owned = false, next = false }: { readonly id: number; readonly large?: boolean; readonly owned?: boolean; readonly next?: boolean }) { return <span className={`hud-item${large ? " hud-item--large" : ""}${owned ? " hud-item--owned" : ""}${next ? " hud-item--next" : ""}`} title={`Objet ${String(id)}`}><span>{id}</span><img src={`/assets/ddragon/16.13.1/item/${String(id)}.png`} alt={`Objet ${String(id)}`} onError={(event) => { event.currentTarget.hidden = true; }} /></span>; }
function AugmentIcon({ augment }: { readonly augment: AramAugment }) { return <span className={`hud-augment-icon hud-augment-icon--${augment.rarity}`}><Sparkles aria-hidden="true" />{augment.iconDataUrl ? <img src={augment.iconDataUrl} alt={augment.name} /> : null}</span>; }
const timeFormatter = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium" });
const dateFormatter = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit" });
function formatTime(value: string) { return timeFormatter.format(new Date(value)); }
function formatDate(value: string) { return dateFormatter.format(new Date(value)); }
function rarityLabel(rarity: AramAugment["rarity"]) { return rarity === "prismatic" ? "Prismatique" : rarity === "gold" ? "Or" : rarity === "silver" ? "Argent" : "Inconnue"; }
function dataDragonName(name: string) { const aliases: Readonly<Record<string, string>> = { "Kai'Sa": "Kaisa", "Kha'Zix": "Khazix", "LeBlanc": "Leblanc", "Wukong": "MonkeyKing", "Nunu & Willump": "Nunu", "Renata Glasc": "Renata" }; return aliases[name] ?? name.replaceAll(/[^A-Za-z0-9]/g, ""); }
function styleLabel(style: string) { const labels: Readonly<Record<string, string>> = { support: "SUPPORT", burst: "BURST", burn: "BRULURE", carry: "CARRY", frontline: "FRONTLINE" }; return labels[style] ?? style.toUpperCase(); }
function effectiveAugmentTier(augment: AramAugment) { return augment.affinity?.tier ?? "N/E"; }
function skillKeyLabel(slot: string) { return slot === "W" ? "W / Z" : slot; }
function previewSnapshot(preview: OverlayPreview | null, champions: ReadonlyMap<number, ChampionReference>): LiveAramSnapshot | null { if (!preview) return null; const champion = champions.get(preview.championId); if (!champion) return null; const allyParticipants = preview.allyChampionIds.map((id) => champions.get(id)).filter((entry): entry is ChampionReference => entry !== undefined).map((entry) => ({ championName: entry.name, isLocal: entry.championId === preview.championId, isAlly: true, level: 18, kills: 0, deaths: 0, assists: 0, itemIds: entry.championId === preview.championId ? preview.itemIds : [] })); const enemyParticipants = preview.enemyChampionIds.map((id) => champions.get(id)).filter((entry): entry is ChampionReference => entry !== undefined).map((entry) => ({ championName: entry.name, isLocal: false, isAlly: false, level: 18, kills: 0, deaths: 0, assists: 0, itemIds: [] as readonly number[] })); return { sessionKey: "overlay-preview", observedAt: preview.gameCreatedAt, gameTimeSeconds: 1_200, championName: champion.name, level: 18, currentGold: 0, healthPercent: 1, kills: preview.kills, deaths: preview.deaths, assists: preview.assists, items: preview.itemIds.map((id) => ({ id, name: `Objet ${String(id)}`, count: 1 })), allies: allyParticipants.filter((entry) => !entry.isLocal).map((entry) => entry.championName), enemies: enemyParticipants.map((entry) => entry.championName), abilities: [], participants: [...allyParticipants, ...enemyParticipants] }; }

const PREVIEW_TOOLBAR_HEIGHT = 44;

function useHudViewport(preview: boolean) {
  const measure = useCallback(() => measureHudViewport(preview), [preview]);
  const [viewport, setViewport] = useState(measure);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => { setViewport(measure()); });
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
    };
  }, [measure]);
  return viewport;
}

function measureHudViewport(preview: boolean) {
  const top = preview ? PREVIEW_TOOLBAR_HEIGHT : 0;
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight - top);
  const scale = Math.min(2, Math.max(0.5, Math.min(width / 1_920, height / 1_080)));
  return { top, scale, logicalWidth: width / scale, logicalHeight: height / scale };
}
