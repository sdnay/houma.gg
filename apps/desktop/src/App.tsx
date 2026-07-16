import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import {
  Activity,
  BarChart3,
  ChevronRight,
  CircleAlert,
  CircleUserRound,
  Clock3,
  Coins,
  Crown,
  Database,
  Download,
  Eye,
  Flame,
  Gamepad2,
  Gauge,
  HandHeart,
  HeartPulse,
  Info,
  LayoutDashboard,
  ListOrdered,
  Maximize2,
  Minus,
  Route,
  RefreshCw,
  Save,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  Trophy,
  UserRoundCheck,
  Users,
  WandSparkles,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import {
  captureLiveAram,
  championAugmentGuide,
  checkForUpdate,
  connectedAccount,
  emptyAramProfile,
  listAramHistory,
  getDesktopPreferences,
  hasDesktopBridge,
  installUpdate,
  observeLiveAram,
  probeClient,
  previewOverlay,
  readChampSelect,
  recommendAramBuild,
  recommendAramStrategy,
  setAramPlaystyle,
  setOverlayEnabled,
  setOverlayShortcut,
  syncAramProfile,
  syncOverlay,
} from "./bridge";
import { loadChampionCatalog, type ChampionReference } from "./championCatalog";
import { championTier, type ChampionTierVerdict } from "./championTier";
import { augmentMechanic, augmentTier, groupAugmentsByRarity } from "./augmentTiers";
import { liveStrategySignature } from "./liveStrategySignature";
import type {
  AramAugment,
  AramPlaystyle,
  AramCombatStats,
  AramHistoryEntry,
  AramMatchParticipant,
  AramProfile,
  AppUpdateStatus,
  ChampSelectSnapshot,
  ClientProbe,
  CompletedAramMatch,
  ConnectedAccount,
  DesktopPreferences,
  LiveAramSnapshot,
  LiveStrategyRecommendation,
  LocalBuildRecommendation,
} from "./types";

const emptyProbe: ClientProbe = {
  state: "client_offline",
  phase: null,
  checkedAt: new Date(0).toISOString(),
  message: "Verification du client League local.",
};

export function App() {
  const [probe, setProbe] = useState<ClientProbe>(emptyProbe);
  const [account, setAccount] = useState<ConnectedAccount | null>(null);
  const [live, setLive] = useState<LiveAramSnapshot | null>(null);
  const [draft, setDraft] = useState<ChampSelectSnapshot | null>(null);
  const [observations, setObservations] = useState<readonly AramHistoryEntry[]>([]);
  const [profile, setProfile] = useState<AramProfile>(() => emptyAramProfile());
  const [champions, setChampions] = useState<ReadonlyMap<number, ChampionReference>>(() => new Map());
  const [build, setBuild] = useState<LocalBuildRecommendation | null>(null);
  const [augmentGuide, setAugmentGuide] = useState<readonly AramAugment[]>([]);
  const [strategy, setStrategy] = useState<LiveStrategyRecommendation | null>(null);
  const [preferences, setPreferences] = useState<DesktopPreferences>({ overlayShortcut: "Ctrl+Shift+H", overlayEnabled: true });
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus>({ state: "checking", currentVersion: "1.0.0-beta.2", latestVersion: null, notes: null, message: "Verification de la version." });
  const [updateBusy, setUpdateBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overlayAttachable, setOverlayAttachable] = useState(true);
  const previousLive = useRef(false);
  const accountLoaded = useRef(false);
  const clientWasReady = useRef(false);
  const recommendedChampion = useRef<string | null>(null);
  const recommendedContext = useRef<string | null>(null);

  const refreshProfile = useCallback(async () => {
    setProfileBusy(true);
    try {
      setProfile(await syncAramProfile());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La synchronisation du profil ARAM a echoue.");
    } finally {
      setProfileBusy(false);
    }
  }, []);

  const refreshLive = useCallback(async () => {
    try {
      const nextProbe = await probeClient();
      setProbe(nextProbe);
      const ready = nextProbe.state === "client_ready" || nextProbe.state === "in_game";
      if (ready && !clientWasReady.current) void refreshProfile();
      clientWasReady.current = ready;

      const [nextAccount, nextLive, nextDraft] = await Promise.all([
        accountLoaded.current ? Promise.resolve(undefined) : connectedAccount(),
        observeLiveAram(),
        readChampSelect(),
      ]);
      if (nextAccount !== undefined) {
        setAccount(nextAccount);
        accountLoaded.current = nextAccount !== null;
      }
      setLive(nextLive);
      setDraft(nextDraft);

      const shouldShowOverlay = nextLive !== null;
      // Reasserte l'overlay a chaque cycle : re-epingle le topmost periodiquement
      // et remonte la calabilite. overlayFit vaut null quand le jeu tourne en plein
      // ecran exclusif (overlay non calable) : on invite alors au mode Sans bordure.
      const overlayFit = await syncOverlay(shouldShowOverlay);
      setOverlayAttachable(overlayFit !== null);

      if (nextLive) {
        const recommendations: Promise<void>[] = [];
        if (recommendedChampion.current !== nextLive.championName) {
          recommendedChampion.current = nextLive.championName;
          recommendations.push(recommendAramBuild(nextLive.championName).then(setBuild));
        }
        const contextSignature = liveStrategySignature(nextLive);
        if (recommendedContext.current !== contextSignature) {
          recommendedContext.current = contextSignature;
          recommendations.push(recommendAramStrategy(nextLive).then(setStrategy));
        }
        await Promise.all(recommendations);
      } else {
        recommendedChampion.current = null;
        recommendedContext.current = null;
        setBuild(null);
        setStrategy(null);
      }

      if (previousLive.current && !shouldShowOverlay) {
        void refreshProfile();
        void listAramHistory().then(setObservations);
      }
      previousLive.current = shouldShowOverlay;
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La lecture du client local a echoue.");
    }
  }, [refreshProfile]);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      await refreshLive();
      if (!stopped) timer = window.setTimeout(() => void poll(), document.hidden ? 12_000 : 6_000);
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [refreshLive]);

  useEffect(() => {
    void refreshProfile();
    void listAramHistory().then(setObservations).catch(() => { setObservations([]); });
    void loadChampionCatalog().then(setChampions).catch(() => { setChampions(new Map()); });
    void getDesktopPreferences().then(setPreferences).catch(() => { /* Defaults stay active. */ });
    const updateTimer = window.setTimeout(() => {
      void checkForUpdate().then(setUpdateStatus).catch(() => { setUpdateStatus((current) => ({ ...current, state: "unavailable", message: "Verification des mises a jour indisponible." })); });
    }, 2_500);
    return () => { window.clearTimeout(updateTimer); };
  }, [refreshProfile]);

  const guideChampion = live?.championName ?? (profile.topChampionId ? champions.get(profile.topChampionId)?.name ?? null : null);
  useEffect(() => {
    if (!guideChampion) { setAugmentGuide([]); return; }
    let cancelled = false;
    void championAugmentGuide(guideChampion).then((guide) => { if (!cancelled) setAugmentGuide(guide); }).catch(() => { if (!cancelled) setAugmentGuide([]); });
    return () => { cancelled = true; };
  }, [guideChampion]);

  const capture = async () => {
    setBusy(true);
    try {
      const snapshot = await captureLiveAram();
      setLive(snapshot);
      setObservations(await listAramHistory());
      setBuild(await recommendAramBuild(snapshot.championName));
      setStrategy(await recommendAramStrategy(snapshot));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La capture ARAM a echoue.");
    } finally {
      setBusy(false);
    }
  };

  const openOverlayPreview = async () => {
    try {
      await previewOverlay();
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'apercu overlay n'a pas pu etre ouvert.");
    }
  };
  const changePlaystyle = async (style: AramPlaystyle) => {
    if (!live) return;
    try {
      await setAramPlaystyle(live.championName, style);
      recommendedContext.current = null;
      setStrategy(await recommendAramStrategy(live));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le style de jeu n'a pas pu etre enregistre.");
    }
  };
  const changeOverlayShortcut = async (shortcut: DesktopPreferences["overlayShortcut"]) => {
    try {
      setPreferences(await setOverlayShortcut(shortcut));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le raccourci overlay n'a pas pu etre enregistre.");
    }
  };
  const toggleOverlay = async () => {
    try {
      setPreferences(await setOverlayEnabled(!preferences.overlayEnabled));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'etat de l'overlay n'a pas pu etre modifie.");
    }
  };
  const refreshUpdate = async () => {
    setUpdateBusy(true);
    setUpdateStatus((current) => ({ ...current, state: "checking", message: "Verification de la version." }));
    try {
      setUpdateStatus(await checkForUpdate());
    } finally {
      setUpdateBusy(false);
    }
  };
  const applyUpdate = async () => {
    setUpdateBusy(true);
    setUpdateStatus((current) => ({ ...current, state: "installing", message: "Telechargement et verification de la signature." }));
    try {
      setUpdateStatus(await installUpdate());
    } catch (cause) {
      setUpdateStatus((current) => ({ ...current, state: "unavailable", message: cause instanceof Error ? cause.message : "La mise a jour a echoue." }));
    } finally {
      setUpdateBusy(false);
    }
  };
  const status = statusView(probe, live);

  return <div className="desktop-app-frame">
    <DesktopTitlebar updateStatus={updateStatus} />
    <div className="desktop-shell">
    <aside className="desktop-nav">
      <a className="desktop-brand" href="#overview" aria-label="Houma.gg profil ARAM">
        <span className="brand-mark"><img src="/assets/houma/houma-mark.png" alt="" /></span>
        <span><strong>HOUMA<span>.GG</span></strong><small>ARAM INTELLIGENCE</small></span>
      </a>
      <nav aria-label="Sections Houma.gg">
        <a className="desktop-nav__active" href="#overview" title="Apercu"><LayoutDashboard aria-hidden="true" />Apercu</a>
        <a href="#matches" title="Parties"><Swords aria-hidden="true" />Parties</a>
        <a href="#augments" title="Augments"><WandSparkles aria-hidden="true" />Augments</a>
        <a href="#live" title="Companion"><Activity aria-hidden="true" />Companion</a>
      </nav>
      <div className="desktop-policy"><ShieldCheck aria-hidden="true" /><span><strong>Lecture seule</strong><small>Sans injection ni automatisation</small></span></div>
      <a className="desktop-settings" href="#application" title="Application"><Settings aria-hidden="true" />Application</a>
    </aside>

    <main className="desktop-main">
      <header className="desktop-topbar">
        <div className={`desktop-connection desktop-connection--${status.tone}`}><status.icon aria-hidden="true" /><span><strong>{status.title}</strong><small>{status.detail}</small></span></div>
        {account ? <div className="desktop-account"><ProfileIcon account={account} /><span><strong>{account.gameName}{account.tagLine ? `#${account.tagLine}` : ""}</strong><small>Niveau {account.summonerLevel}</small></span></div> : null}
        <button type="button" title="Tout actualiser" disabled={profileBusy} onClick={() => void Promise.all([refreshLive(), refreshProfile()])}><RefreshCw className={profileBusy ? "is-spinning" : ""} aria-hidden="true" /></button>
      </header>
      {error ? <div className="desktop-error" role="alert"><CircleAlert aria-hidden="true" />{error}</div> : null}
      {live && preferences.overlayEnabled && !overlayAttachable ? <div className="desktop-hint" role="status"><Maximize2 aria-hidden="true" /><span><strong>League est en plein ecran exclusif</strong><small>Passe en Sans bordure (Parametres &gt; Video &gt; Mode d'affichage &gt; Sans bordure) pour afficher l'overlay Houma.gg par-dessus le jeu.</small></span></div> : null}

      <AramProfileView account={account} profile={profile} champions={champions} busy={profileBusy} build={build} />

      <section className="companion-workspace" id="live">
        <LivePanel live={live} probe={probe} busy={busy} onCapture={capture} onPreview={openOverlayPreview} />
        <DraftCapture snapshot={draft} champions={champions} />
        <BuildPanel build={build} live={live} observationCount={observations.length} />
        <StrategyPanel strategy={strategy} live={live} onPlaystyle={changePlaystyle} build={build} />
        <AugmentGuidePanel champion={guideChampion} guide={augmentGuide} />
        <ApplicationPanel preferences={preferences} updateStatus={updateStatus} busy={updateBusy} onShortcut={changeOverlayShortcut} onToggleOverlay={toggleOverlay} onCheckUpdate={refreshUpdate} onInstallUpdate={applyUpdate} />
      </section>

      <footer className="desktop-disclaimer" id="policy">Houma.gg is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.</footer>
    </main>
    </div>
  </div>;
}

function DesktopTitlebar({ updateStatus }: { readonly updateStatus: AppUpdateStatus }) {
  const nativeWindow = hasDesktopBridge() ? getCurrentWindow() : null;
  return <header className="desktop-titlebar" data-tauri-drag-region><span className="desktop-titlebar__brand" data-tauri-drag-region><img src="/assets/houma/houma-mark.png" alt="" /><strong>HOUMA.GG</strong><em>/ ARAM</em><small>BETA</small></span><span className={`desktop-titlebar__release desktop-titlebar__release--${updateStatus.state}`} data-tauri-drag-region><i />v{updateStatus.currentVersion}</span><span className="desktop-window-controls"><button type="button" title="Reduire" disabled={!nativeWindow} onClick={() => { void nativeWindow?.minimize(); }}><Minus aria-hidden="true" /></button><button type="button" title="Agrandir ou restaurer" disabled={!nativeWindow} onClick={() => { void nativeWindow?.toggleMaximize(); }}><Maximize2 aria-hidden="true" /></button><button type="button" className="desktop-window-close" title="Fermer Houma.gg" disabled={!nativeWindow} onClick={() => { void nativeWindow?.close(); }}><X aria-hidden="true" /></button></span></header>;
}

function ApplicationPanel({ preferences, updateStatus, busy, onShortcut, onToggleOverlay, onCheckUpdate, onInstallUpdate }: { readonly preferences: DesktopPreferences; readonly updateStatus: AppUpdateStatus; readonly busy: boolean; readonly onShortcut: (shortcut: DesktopPreferences["overlayShortcut"]) => Promise<void>; readonly onToggleOverlay: () => Promise<void>; readonly onCheckUpdate: () => Promise<void>; readonly onInstallUpdate: () => Promise<void> }) {
  return <section className="tool-panel application-panel" id="application"><header><div><span>APPLICATION</span><h2>Overlay et mises a jour</h2></div><Settings aria-hidden="true" /></header><div className="application-settings"><label><span><strong>Raccourci overlay</strong><small>Afficher ou masquer pendant une ARAM</small></span><select value={preferences.overlayShortcut} aria-label="Raccourci global de l'overlay" onChange={(event) => { void onShortcut(event.target.value as DesktopPreferences["overlayShortcut"]); }}><option>Ctrl+Shift+H</option><option>Alt+Shift+H</option><option>Ctrl+Alt+H</option><option>Alt+H</option></select></label><div className="application-setting"><span><strong>Overlay en jeu</strong><small>Lecture seule, transparent et sans capture ecran</small></span><button type="button" role="switch" aria-checked={preferences.overlayEnabled} className={`overlay-switch${preferences.overlayEnabled ? " is-active" : ""}`} title={preferences.overlayEnabled ? "Masquer l'overlay" : "Activer l'overlay"} onClick={() => { void onToggleOverlay(); }}><span /></button></div><div className="application-update"><span><strong>{updateStatus.state === "available" ? `Version ${updateStatus.latestVersion ?? "disponible"}` : updateStatus.state === "up_to_date" ? "Application a jour" : updateStatus.state === "installing" ? "Installation en cours" : "Canal beta"}</strong><small>{updateStatus.message}</small></span><div>{updateStatus.state === "available" ? <button type="button" disabled={busy} onClick={() => { void onInstallUpdate(); }}><Download aria-hidden="true" />Installer</button> : <button type="button" className="button-secondary" disabled={busy} onClick={() => { void onCheckUpdate(); }}><RefreshCw className={busy ? "is-spinning" : ""} aria-hidden="true" />Verifier</button>}</div></div></div></section>;
}

function AramProfileView({ account, profile, champions, busy, build }: { readonly account: ConnectedAccount | null; readonly profile: AramProfile; readonly champions: ReadonlyMap<number, ChampionReference>; readonly busy: boolean; readonly build: LocalBuildRecommendation | null }) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedParticipantKey, setSelectedParticipantKey] = useState<string | null>(null);
  const selected = selectedKey ? profile.recentMatches.find((match) => match.matchKey === selectedKey) ?? null : null;
  const selectedParticipant = selected
    ? selected.participants.find((participant) => participantKey(participant) === selectedParticipantKey)
      ?? selected.participants.find((participant) => participant.isLocal)
      ?? null
    : null;
  const losses = Math.max(0, profile.sampleGames - profile.wins);
  const topChampion = profile.topChampionId ? champions.get(profile.topChampionId) : undefined;
  const tierVerdict = championTier(build?.global ?? null);
  const tierChampionName = build?.championName ?? topChampion?.name;

  return <section className="aram-profile" id="overview">
    <header className="profile-commandbar">
      <div className="profile-identity">
        {account ? <ProfileIcon account={account} large /> : <span className="profile-icon profile-icon--large"><CircleUserRound aria-hidden="true" /></span>}
        <span><small>PROFIL ARAM</small><h1>{account ? `${account.gameName}${account.tagLine ? `#${account.tagLine}` : ""}` : "Profil local"}</h1><em>{profile.sampleGames} parties analysees</em></span>
        {tierVerdict.ranked ? <ChampionTierBadge verdict={tierVerdict} championName={tierChampionName} compact /> : null}
      </div>
      <div className="performance-strip">
        <PerformancePulse icon={Trophy} label="Victoires" value={formatPercent(profile.winRate)} detail={`${String(profile.wins)} V / ${String(losses)} D`} />
        <PerformancePulse icon={Target} label="KDA moyen" value={profile.averageKda.toFixed(2)} detail={`${profile.averageKills.toFixed(1)} / ${profile.averageDeaths.toFixed(1)} / ${profile.averageAssists.toFixed(1)}`} />
        <PerformancePulse icon={Zap} label="Degats / partie" value={compactNumber(profile.averageDamageToChampions)} detail="Champions" />
        <PerformancePulse icon={Sparkles} label="Champion favori" value={topChampion?.name ?? "-"} detail={topChampion ? "Echantillon recent" : "Historique insuffisant"} champion={topChampion} />
      </div>
      <ImpactGauge value={profile.sampleGames ? Math.round(profile.averageImpactScore) : null} label="Impact moyen" />
      <div className="profile-sync"><span className={`sync-dot sync-dot--${profile.syncState}`} /><span><strong>{busy ? "Synchronisation..." : profile.syncState === "synced" ? "Historique synchronise" : "Cache local"}</strong><small>{profile.syncedAt ? formatDate(profile.syncedAt) : profile.syncMessage}</small></span></div>
    </header>

    <div className="analysis-workspace">
      <section className="match-ledger" id="matches" aria-labelledby="match-history-title">
        <header className="section-heading"><div><span>HISTORIQUE LOCAL</span><h2 id="match-history-title">Dernieres parties</h2></div><span className="score-method" title={profile.caveats.join(" ")}><Info aria-hidden="true" />Impact descriptif / 100</span></header>
        {profile.recentMatches.length ? <div className="match-list">{profile.recentMatches.map((match) => <Fragment key={match.matchKey}>
          <MatchLedgerRow match={match} champions={champions} selected={selected?.matchKey === match.matchKey} onSelect={() => {
            if (selected?.matchKey === match.matchKey) {
              setSelectedKey(null);
              setSelectedParticipantKey(null);
              return;
            }
            setSelectedKey(match.matchKey);
            const local = match.participants.find((participant) => participant.isLocal);
            setSelectedParticipantKey(local ? participantKey(local) : null);
          }} />
          {selected?.matchKey === match.matchKey ? <MatchBreakdown match={match} champions={champions} selectedParticipantKey={selectedParticipant ? participantKey(selectedParticipant) : null} onSelectParticipant={setSelectedParticipantKey} /> : null}
        </Fragment>)}</div> : <div className="profile-empty"><Database aria-hidden="true" /><span><strong>Aucune partie ARAM synchronisee</strong><small>{profile.syncMessage}</small></span></div>}
      </section>
      <aside className="match-inspector" id="augments">
        <MatchInspector match={selected} participant={selectedParticipant} champions={champions} onClose={() => { setSelectedKey(null); setSelectedParticipantKey(null); }} />
        <FrequentPlayers profile={profile} champions={champions} />
      </aside>
    </div>
  </section>;
}

function PerformancePulse({ icon: Icon, label, value, detail, champion }: { readonly icon: typeof Trophy; readonly label: string; readonly value: string; readonly detail: string; readonly champion?: ChampionReference | undefined }) {
  return <div className="performance-pulse">{champion ? <ChampionPortrait reference={champion} compact /> : <Icon aria-hidden="true" />}<span><small>{label}</small><strong>{value}</strong><em>{detail}</em></span></div>;
}

function ImpactGauge({ value, label }: { readonly value: number | null; readonly label: string }) {
  const normalized = value ?? 0;
  return <div className="impact-gauge" style={{ "--impact": `${String(normalized * 3.6)}deg` } as CSSProperties}><span><strong>{value ?? "-"}</strong><small>{label}</small></span></div>;
}

function MatchLedgerRow({ match, champions, selected, onSelect }: { readonly match: CompletedAramMatch; readonly champions: ReadonlyMap<number, ChampionReference>; readonly selected: boolean; readonly onSelect: () => void }) {
  const champion = champions.get(match.championId);
  const local = match.participants.find((participant) => participant.isLocal);
  const isMvp = match.impactRank === 1;
  return <button type="button" className={`match-ledger-row match-ledger-row--${match.win ? "win" : "loss"}${selected ? " is-selected" : ""}${isMvp ? " is-mvp" : ""}`} aria-expanded={selected} onClick={onSelect}>
    <span className="result-rail" />
    <span className="match-result"><small>{formatRelativeDate(match.gameCreatedAt)}</small><strong>{match.win ? "VICTOIRE" : "DEFAITE"}</strong><em>{formatDuration(match.gameDurationSeconds)} / patch {match.patchVersion}</em></span>
    <span className="match-champion"><ChampionPortrait reference={champion} championId={match.championId} /><span><strong>{champion?.name ?? `Champion ${String(match.championId)}`}</strong><small>{local?.buildArchetype ?? "Archetype inconnu"}</small>{isMvp ? <em className="mvp-inline"><Crown aria-hidden="true" />MVP</em> : null}</span></span>
    <span className="match-kda"><strong>{match.kills} / <em>{match.deaths}</em> / {match.assists}</strong><small>{kda(match).toFixed(2)} KDA</small><em>{compactNumber(match.damagePerMinute)} DPM</em></span>
    <span className="match-loadout"><small>OBJETS</small><span>{match.itemIds.length ? match.itemIds.map((id, index) => <ItemIcon id={id} name={`Objet ${String(id)}`} key={`${String(id)}-${String(index)}`} />) : "-"}</span></span>
    <span className="match-augments"><small>AUGMENTS JOUES</small><span>{local?.augments.length ? local.augments.map((augment) => <AugmentIcon augment={augment} key={augment.id} />) : <em>ARAM classique</em>}</span></span>
    <span className="match-score"><ImpactGauge value={match.impactScore} label={match.impactRank > 0 ? `${ordinal(match.impactRank)} / ${String(match.participants.length)}` : "Impact"} /></span>
    <ChevronRight className="match-chevron" aria-hidden="true" />
  </button>;
}

function MatchBreakdown({ match, champions, selectedParticipantKey, onSelectParticipant }: { readonly match: CompletedAramMatch; readonly champions: ReadonlyMap<number, ChampionReference>; readonly selectedParticipantKey: string | null; readonly onSelectParticipant: (key: string) => void }) {
  const local = match.participants.find((participant) => participant.isLocal);
  const localTeamId = local?.teamId;
  const allies = match.participants.filter((participant) => participant.teamId === localTeamId);
  const opponents = match.participants.filter((participant) => participant.teamId !== localTeamId);
  const maximumDamage = Math.max(1, ...match.participants.map((participant) => participant.damageToChampions));
  return <div className="match-breakdown">
    <header><span><Info aria-hidden="true" />{match.contextComplete ? "10 joueurs analyses" : "Contexte d'equipe partiel"}</span><small>Le score Houma n'est pas une note de maitrise Riot.</small></header>
    {allies.length ? <MatchTeam title="Ton equipe" participants={allies} champions={champions} maximumDamage={maximumDamage} durationSeconds={match.gameDurationSeconds} win={match.win} selectedParticipantKey={selectedParticipantKey} onSelectParticipant={onSelectParticipant} /> : null}
    {opponents.length ? <MatchTeam title="Equipe adverse" participants={opponents} champions={champions} maximumDamage={maximumDamage} durationSeconds={match.gameDurationSeconds} win={!match.win} selectedParticipantKey={selectedParticipantKey} onSelectParticipant={onSelectParticipant} /> : null}
  </div>;
}

function MatchTeam({ title, participants, champions, maximumDamage, durationSeconds, win, selectedParticipantKey, onSelectParticipant }: { readonly title: string; readonly participants: readonly AramMatchParticipant[]; readonly champions: ReadonlyMap<number, ChampionReference>; readonly maximumDamage: number; readonly durationSeconds: number; readonly win: boolean; readonly selectedParticipantKey: string | null; readonly onSelectParticipant: (key: string) => void }) {
  const ordered = [...participants].sort((left, right) => left.impactRank - right.impactRank);
  return <section className={`match-team match-team--${win ? "win" : "loss"}`}>
    <header><strong>{win ? "VICTOIRE" : "DEFAITE"}</strong><span>{title}</span><small>{participants.reduce((sum, participant) => sum + participant.kills, 0)} eliminations</small></header>
    <div className="participant-table"><div className="participant-columns"><span>Joueur</span><span>Archetype</span><span>Objets</span><span>KDA</span><span>Degats</span><span>Durabilite</span><span>Utilite</span><span>Score</span></div>{ordered.map((participant, index) => <ParticipantRow participant={participant} champion={champions.get(participant.championId)} maximumDamage={maximumDamage} durationSeconds={durationSeconds} selected={participantKey(participant) === selectedParticipantKey} onSelect={() => { onSelectParticipant(participantKey(participant)); }} key={`${String(participant.teamId)}-${String(participant.championId)}-${String(index)}`} />)}</div>
  </section>;
}

function ParticipantRow({ participant, champion, maximumDamage, durationSeconds, selected, onSelect }: { readonly participant: AramMatchParticipant; readonly champion?: ChampionReference | undefined; readonly maximumDamage: number; readonly durationSeconds: number; readonly selected: boolean; readonly onSelect: () => void }) {
  const damageWidth = Math.max(4, Math.round(participant.damageToChampions / maximumDamage * 100));
  const defense = participant.combatStats.damageTaken + participant.combatStats.damageSelfMitigated;
  const utility = participant.combatStats.totalHeal + participant.combatStats.timeCcingOthers * 250;
  const detailsLabel = `Afficher les details de ${participant.displayName ?? (participant.isLocal ? "ton champion" : champion?.name ?? "ce joueur")}`;
  const minutes = Math.max(1, durationSeconds / 60);
  return <button type="button" className={`participant-row${participant.isLocal ? " participant-row--local" : ""}${participant.impactRank === 1 ? " participant-row--mvp" : ""}${selected ? " is-selected" : ""}`} aria-label={detailsLabel} aria-pressed={selected} title={detailsLabel} onClick={onSelect}>
    <span className="participant-player"><span className="participant-rank">{participant.impactRank === 1 ? <Crown aria-label="MVP" /> : ordinal(participant.impactRank)}</span><span className="participant-champion"><ChampionPortrait reference={champion} championId={participant.championId} compact /><small>{participant.level}</small></span><span><strong>{participant.displayName ?? (participant.isLocal ? "Toi" : "Joueur prive")}</strong><small>{participant.isLocal ? "Ton compte" : participant.isRiotFriend ? "Ami Riot" : `${(participant.minionsKilled / minutes).toFixed(1)} CS/min`}</small></span></span>
    <span className="participant-archetype"><Flame aria-hidden="true" /><span><strong>{participant.buildArchetype}</strong><small>{participant.augments.length} augments</small></span></span>
    <span className="participant-items">{participant.itemIds.map((id, index) => <ItemIcon id={id} name={`Objet ${String(id)}`} key={`${String(id)}-${String(index)}`} />)}</span>
    <span className="participant-kda"><strong>{participant.kills} / <em>{participant.deaths}</em> / {participant.assists}</strong><small>{((participant.kills + participant.assists) / Math.max(1, participant.deaths)).toFixed(2)} KDA</small></span>
    <StatBar value={participant.damageToChampions} maximum={maximumDamage} label={compactNumber(participant.damageToChampions)} detail={`${compactNumber(participant.damagePerMinute)}/min`} width={damageWidth} />
    <StatBar value={defense} maximum={Math.max(1, ...[defense, maximumDamage])} label={compactNumber(defense)} detail={`${String(participant.impactBreakdown.durability)}/100`} />
    <StatBar value={utility} maximum={Math.max(1, utility * 1.5)} label={compactNumber(utility)} detail={`${String(participant.impactBreakdown.utility)}/100`} />
    <span className="participant-score"><strong>{participant.impactScore}</strong><small>impact</small></span>
  </button>;
}

function StatBar({ value, maximum, label, detail, width }: { readonly value: number; readonly maximum: number; readonly label: string; readonly detail: string; readonly width?: number | undefined }) {
  const percentage = width ?? Math.max(4, Math.min(100, Math.round(value / Math.max(1, maximum) * 100)));
  return <span className="participant-statbar"><span><i style={{ width: `${String(percentage)}%` }} /></span><strong>{label}</strong><small>{detail}</small></span>;
}

function MatchInspector({ match, participant, champions, onClose }: { readonly match: CompletedAramMatch | null; readonly participant: AramMatchParticipant | null; readonly champions: ReadonlyMap<number, ChampionReference>; readonly onClose: () => void }) {
  if (!match) return <section className="inspector-empty"><Gauge aria-hidden="true" /><strong>Aucune partie selectionnee</strong></section>;
  const local = match.participants.find((entry) => entry.isLocal);
  if (!local || !participant) return null;
  const champion = champions.get(participant.championId);
  const participantWon = participant.teamId === local.teamId ? match.win : !match.win;
  const stats = participant.combatStats;
  return <section className="inspector-match">
    <header><ChampionPortrait reference={champion} championId={participant.championId} compact /><span><small>{participant.isLocal ? "TA PERFORMANCE" : "JOUEUR SELECTIONNE"}</small><strong>{participant.displayName ?? (participant.isLocal ? "Toi" : champion?.name ?? `Champion ${String(participant.championId)}`)}</strong><em>{champion?.name ?? `Champion ${String(participant.championId)}`} / {participant.buildArchetype}</em></span><span className={participantWon ? "inspector-result inspector-result--win" : "inspector-result"}>{participantWon ? "V" : "D"}</span><button type="button" className="inspector-close" title="Fermer les details" onClick={onClose}><X aria-hidden="true" /></button></header>
    <section className="inspector-section"><h3><WandSparkles aria-hidden="true" />Augments joues</h3>{participant.augments.length ? <div className="inspector-augments">{participant.augments.map((augment) => <InspectorAugment augment={augment} championName={champion?.name ?? "Champion"} key={augment.id} />)}</div> : <p className="inspector-note">Aucun augment enregistre pour ce joueur.</p>}</section>
    <section className="inspector-section"><h3><Activity aria-hidden="true" />Temps forts</h3><div className="highlight-stats"><HighlightStat icon={Flame} label="Degats champions" value={compactNumber(participant.damageToChampions)} /><HighlightStat icon={Shield} label="Degats absorbes" value={compactNumber(stats.damageTaken + stats.damageSelfMitigated)} /><HighlightStat icon={HandHeart} label="Soins" value={compactNumber(stats.totalHeal)} /><HighlightStat icon={Clock3} label="Controle" value={`${String(stats.timeCcingOthers)} s`} /></div></section>
    <details className="advanced-stats">
      <summary><BarChart3 aria-hidden="true" />Toutes les statistiques Riot<ChevronRight aria-hidden="true" /></summary>
      <CombatStatGrid stats={stats} participant={participant} />
    </details>
  </section>;
}

function InspectorAugment({ augment, championName }: { readonly augment: AramAugment; readonly championName: string }) {
  const tier = effectiveAugmentTier(augment);
  const title = augment.affinity
    ? `${String(augment.affinity.score)}/100 - confiance ${augment.affinity.confidence}. ${augment.affinity.reasons.join(" ")}`
    : "Affinite non evaluee sur ce snapshot";
  return <div><AugmentIcon augment={augment} large /><span><strong>{augment.name}</strong><small>{rarityLabel(augment.rarity)}</small>{augment.affinity ? <em>{augment.affinity.reasons[0] ?? "Affinite de kit contextuelle"}</em> : null}</span><span className={`augment-tier augment-tier--${tier.toLowerCase()}`} title={title}><strong>{tier}</strong><small>{augment.affinity ? championName : "A recalculer"}</small></span></div>;
}

function HighlightStat({ icon: Icon, label, value }: { readonly icon: typeof Flame; readonly label: string; readonly value: string }) {
  return <span><Icon aria-hidden="true" /><span><small>{label}</small><strong>{value}</strong></span></span>;
}

function CombatStatGrid({ stats, participant }: { readonly stats: AramCombatStats; readonly participant: AramMatchParticipant }) {
  const entries: readonly [string, string][] = [
    ["Degats totaux", compactNumber(stats.totalDamageDealt)], ["Physiques aux champions", compactNumber(stats.physicalDamageToChampions)], ["Magiques aux champions", compactNumber(stats.magicDamageToChampions)], ["Bruts aux champions", compactNumber(stats.trueDamageToChampions)],
    ["Degats subis", compactNumber(stats.damageTaken)], ["Physiques subis", compactNumber(stats.physicalDamageTaken)], ["Magiques subis", compactNumber(stats.magicDamageTaken)], ["Bruts subis", compactNumber(stats.trueDamageTaken)],
    ["Degats mitiges", compactNumber(stats.damageSelfMitigated)], ["Soins", compactNumber(stats.totalHeal)], ["Unites soignees", String(stats.totalUnitsHealed)], ["CC champions", `${String(stats.timeCcingOthers)} s`],
    ["CC total", `${String(stats.totalTimeCrowdControlDealt)} s`], ["Degats objectifs", compactNumber(stats.damageToObjectives)], ["Degats tourelles", compactNumber(stats.damageToTurrets)], ["Tourelles", String(stats.turretKills)],
    ["Inhibiteurs", String(stats.inhibitorKills)], ["Or gagne", compactNumber(participant.goldEarned)], ["Or depense", compactNumber(stats.goldSpent)], ["Sbires", String(participant.minionsKilled)],
    ["Neutres", String(stats.neutralMinionsKilled)], ["Plus gros critique", compactNumber(stats.largestCriticalStrike)], ["Serie max", String(stats.largestKillingSpree)], ["Series", String(stats.killingSprees)],
    ["Multi-kill max", String(stats.largestMultiKill)], ["Double / triple", `${String(stats.doubleKills)} / ${String(stats.tripleKills)}`], ["Quadra / penta", `${String(stats.quadraKills)} / ${String(stats.pentaKills)}`], ["Vie max", formatDuration(stats.longestTimeSpentLiving)],
    ["Vision", stats.visionScore.toFixed(1)], ["Balises posees", String(stats.wardsPlaced)], ["Balises detruites", String(stats.wardsKilled)], ["Participation", participant.killParticipation >= 0 ? formatPercent(participant.killParticipation) : "-"],
  ];
  return <div className="combat-stat-grid">{entries.map(([label, value]) => <span key={label}><small>{label}</small><strong>{value}</strong></span>)}</div>;
}

function FrequentPlayers({ profile, champions }: { readonly profile: AramProfile; readonly champions: ReadonlyMap<number, ChampionReference> }) {
  if (!profile.frequentTeammates.length) return null;
  return <section className="frequent-players" aria-labelledby="frequent-players-title">
    <header><h3><Users aria-hidden="true" /><span id="frequent-players-title">Amis frequents</span></h3><small>2 parties minimum</small></header>
    <div>{profile.frequentTeammates.map((teammate, index) => {
      const champion = champions.get(teammate.mostPlayedChampionId);
      return <div className="frequent-player" key={`${teammate.displayName ?? "private"}-${String(index)}`}>
        <span className="friend-profile-icon"><CircleUserRound aria-hidden="true" />{teammate.profileIconDataUrl ? <img src={teammate.profileIconDataUrl} alt={`Icone Riot de ${teammate.displayName ?? "cet ami"}`} /> : null}</span>
        <span><strong>{teammate.displayName ?? `Joueur recurrent ${String(index + 1)}`}</strong><small>{teammate.gamesTogether} parties / {formatPercent(teammate.winRate)}</small></span>
        {teammate.isRiotFriend ? <em title="Ami Riot"><UserRoundCheck aria-hidden="true" /></em> : null}
        {champion ? <ChampionPortrait reference={champion} compact /> : null}
      </div>;
    })}</div>
  </section>;
}

function LivePanel({ live, probe, busy, onCapture, onPreview }: { readonly live: LiveAramSnapshot | null; readonly probe: ClientProbe; readonly busy: boolean; readonly onCapture: () => Promise<void>; readonly onPreview: () => Promise<void> }) {
  return <section className="tool-panel live-panel"><header><div><span>COMPANION LOCAL</span><h2>{live ? `${live.championName} / ARAM en cours` : "En attente d'une ARAM"}</h2></div><div className="tool-actions"><button className="button-secondary" type="button" onClick={() => void onPreview()}><Eye aria-hidden="true" />Apercu overlay</button>{live ? <button type="button" disabled={busy} onClick={() => void onCapture()}><Save aria-hidden="true" />{busy ? "Sauvegarde" : "Enregistrer"}</button> : null}</div></header>{live ? <LiveGame snapshot={live} /> : <OfflineState probe={probe} />}</section>;
}

function DraftCapture({ snapshot, champions }: { readonly snapshot: ChampSelectSnapshot | null; readonly champions: ReadonlyMap<number, ChampionReference> }) {
  const observed = snapshot?.actions.filter((action) => action.state !== "pending") ?? [];
  return <section className="tool-panel draft-capture"><header><div><span>LECTURE SEULE</span><h2>Selection</h2></div><strong>{snapshot ? `${String(Math.ceil(snapshot.timeLeftMs / 1000))}s` : "Veille"}</strong></header>{snapshot ? <><div className="draft-phase"><small>{snapshot.phase}</small><strong>{observed.length} actions observees</strong></div><div className="draft-action-strip">{snapshot.actions.map((action) => <span className={`draft-action draft-action--${action.state}`} key={action.sequence}><small>{action.sequence}</small>{action.championId ? <ChampionPortrait reference={champions.get(action.championId)} championId={action.championId} compact /> : <ListOrdered aria-hidden="true" />}<strong>{action.actionType === "ban" ? "BAN" : "PICK"}</strong></span>)}</div></> : <div className="tool-empty"><ListOrdered aria-hidden="true" /><span><strong>Aucune selection active</strong><small>Surveillance locale en veille.</small></span></div>}</section>;
}

function NextItemCallout({ strategy, build, live }: { readonly strategy: LiveStrategyRecommendation; readonly build: LocalBuildRecommendation | null; readonly live: LiveAramSnapshot | null }) {
  const owned = new Set((live?.items ?? []).map((item) => item.id));
  const primary = strategy.options[0] ?? null;
  const nextCandidate = primary ? primary.itemCandidates.find((item) => !owned.has(item.id)) ?? primary.itemCandidates[0] ?? null : null;
  const reasons = primary ? primary.answers.filter((answer) => answer.trim().length > 0) : [];
  const global = build?.global ?? null;
  const personalItems = build?.state === "available" && build.itemIds.length > 0 && build.sampleGames >= 3 ? build.itemIds : [];
  const coreIds = global ? global.coreItems.map((item) => item.itemId) : personalItems;
  const nextCore = coreIds.find((id) => !owned.has(id)) ?? null;
  const coreSourceLabel = global ? "OBJETS DE COEUR / META ARAM" : personalItems.length ? "OBJETS DE COEUR / TON HISTORIQUE" : null;
  return <section className="next-item-callout" aria-label="Prochain objet contextuel">
    <header><span className="next-item-eyebrow"><Target aria-hidden="true" />PROCHAIN OBJET</span><small>{strategy.championName} / phase {strategy.phase}</small></header>
    {nextCandidate ? <div className="next-item-hero"><ItemIcon id={nextCandidate.id} name={nextCandidate.name} large /><div className="next-item-copy"><strong>{nextCandidate.name}</strong><p>{nextCandidate.reason}</p>{reasons.length ? <ul className="next-item-reasons">{reasons.slice(0, 3).map((reason) => <li key={reason}><ShieldCheck aria-hidden="true" />{reason}</li>)}</ul> : primary ? <ul className="next-item-reasons"><li key="plan"><Route aria-hidden="true" />{primary.reason}</li></ul> : null}</div></div> : <div className="next-item-empty"><Info aria-hidden="true" /><span>Aucun objet contextuel a mettre en avant pour l'instant.</span></div>}
    {coreIds.length && coreSourceLabel ? <div className="next-item-core"><small>{coreSourceLabel}</small><div className="next-item-core-strip">{coreIds.map((id) => <ItemIcon id={id} name={`Objet ${String(id)}`} key={id} owned={owned.has(id)} next={nextCore === id} />)}</div></div> : null}
    <footer className="next-item-note">Objets descriptifs (contexte + inventaires adverses visibles). Aucun ordre d'achat impose.</footer>
  </section>;
}

function ChampionTierBadge({ verdict, championName, compact = false }: { readonly verdict: ChampionTierVerdict; readonly championName?: string | undefined; readonly compact?: boolean }) {
  const tone = verdict.ranked ? verdict.tier.toLowerCase() : "unranked";
  const winRateText = verdict.winRate !== null ? `${String(Math.round(verdict.winRate * 100))}%` : "-";
  const title = verdict.ranked
    ? `${winRateText} de victoires ${championName ?? "champion"} sur ${String(verdict.sampleGames)} parties observees. ${verdict.caveat}`
    : verdict.caveat;
  return <div className={`champion-tier champion-tier--${tone}${compact ? " champion-tier--compact" : ""}`} title={title}><span className="champion-tier-badge" aria-hidden="true">{verdict.ranked ? verdict.tier : "?"}</span><span className="champion-tier-meta"><small>{championName ? `${championName} en ARAM` : "Champion en ARAM"}</small><strong>{verdict.label}</strong>{verdict.ranked ? <em>{winRateText} victoires / {compactNumber(verdict.sampleGames)} parties</em> : <em>Non classe / echantillon insuffisant</em>}</span></div>;
}

function BuildPanel({ build, live, observationCount }: { readonly build: LocalBuildRecommendation | null; readonly live: LiveAramSnapshot | null; readonly observationCount: number }) {
  const owned = new Set((live?.items ?? []).map((item) => item.id));
  const global = build?.global ?? null;
  const tierVerdict = championTier(global);
  const nextItem = live && global ? global.coreItems.find((item) => !owned.has(item.itemId)) ?? null : null;
  const personal = build?.state === "available" && build.itemIds.length > 0 && build.sampleGames >= 3 ? build : null;
  return <section className="tool-panel build-panel"><header><div><span>BUILD ARAM</span><h2>Objets recommandes</h2></div><Database aria-hidden="true" /></header>{global ? <div className="build-global">{tierVerdict.ranked ? <ChampionTierBadge verdict={tierVerdict} championName={build?.championName} /> : null}<div className="build-source"><span className="build-source-tag">META ARAM</span><small>Patch {global.patch}{global.championWinRate !== null ? ` / ${String(Math.round(global.championWinRate * 100))}% victoires champion` : ""}</small><span className="build-conf"><strong>{Math.round(global.confidence * 100)}%</strong><small>confiance</small></span></div><div className="build-items">{global.coreItems.map((item) => <ItemIcon id={item.itemId} name={`Objet ${String(item.itemId)} / ${String(Math.round(item.selectionRate * 100))}% des parties`} key={item.itemId} large owned={owned.has(item.itemId)} next={nextItem?.itemId === item.itemId} />)}</div>{nextItem ? <p className="build-next"><ChevronRight aria-hidden="true" />Prochain objet frequent : <strong>Objet {nextItem.itemId}</strong> ({Math.round(nextItem.selectionRate * 100)}% des parties)</p> : null}<p>{global.sampleGames} parties observees / frequence descriptive, sans ordre d'achat impose.</p></div> : null}{personal ? <div className="build-personal"><span className="build-source-tag build-source-tag--personal">TON HISTORIQUE</span><div className="build-items">{personal.itemIds.map((id) => <ItemIcon id={id} name={`Objet ${String(id)}`} key={id} owned={owned.has(id)} />)}</div><span className="build-conf"><strong>{personal.sampleGames}</strong><small>parties</small></span></div> : null}{!global && !personal ? <div className="tool-empty"><Database aria-hidden="true" /><span><strong>{live ? `Corpus global indisponible pour ${live.championName}` : "Aucun champion actif"}</strong><small>{observationCount}/3 observations perso, ou bundle corpus vide.</small></span></div> : null}</section>;
}

function AugmentGuidePanel({ champion, guide }: { readonly champion: string | null; readonly guide: readonly AramAugment[] }) {
  const groups = groupAugmentsByRarity(guide);
  return <section className="tool-panel augment-guide-panel"><header><div><span>TIER LIST AUGMENTS</span><h2>{champion ? `Affinite de kit ${champion}` : "Affinite de kit"}</h2></div><WandSparkles aria-hidden="true" /></header>{champion && groups.length ? <div className="augment-tierlist">{groups.map((group) => <section className={`augment-rarity-group augment-rarity-group--${group.rarity}`} key={group.rarity}><header><span className={`augment-rarity-dot augment-rarity-dot--${group.rarity}`} aria-hidden="true" /><strong>{rarityLabel(group.rarity)}</strong><small>{group.augments.length}</small></header><div className="augment-card-grid">{group.augments.map((augment) => { const tier = augmentTier(augment); return <article className={`augment-card augment-card--${tier === "N/E" ? "ne" : tier.toLowerCase()}`} key={augment.apiName} title={augment.affinity ? `Affinite ${String(augment.affinity.score)}/100 / confiance ${augment.affinity.confidence}` : "Affinite a recalculer"}><span className={`augment-card-tier augment-card-tier--${tier === "N/E" ? "ne" : tier.toLowerCase()}`}>{tier}</span><span className="augment-card-body"><AugmentIcon augment={augment} /><span><strong>{augment.name}</strong><small>{augmentMechanic(augment)}</small></span></span></article>; })}</div></section>)}</div> : <div className="tool-empty"><WandSparkles aria-hidden="true" /><span><strong>{champion ? "Catalogue d'affinite indisponible" : "Aucun champion actif"}</strong><small>{champion ? "Le guide d'affinite de kit se recharge des qu'une partie ou un profil est detecte." : "Selectionne une partie ou lance une ARAM pour afficher l'affinite de kit."}</small></span></div>}<footer className="augment-guide-note">Cartes triees par affinite mecanique de kit (OP/S/A/B/C/D). Jamais un taux de victoire d'augment ni une lecture de la partie en cours.</footer></section>;
}

function StrategyPanel({ strategy, live, onPlaystyle, build }: { readonly strategy: LiveStrategyRecommendation | null; readonly live: LiveAramSnapshot | null; readonly onPlaystyle: (style: AramPlaystyle) => Promise<void>; readonly build: LocalBuildRecommendation | null }) {
  return <section className="tool-panel strategy-panel"><header><div><span>DECISION EN DIRECT</span><h2>Plans contextuels</h2></div>{live ? <label className="playstyle-control"><span>Intention</span><select aria-label="Intention de jeu" value={strategy?.preferredStyle ?? "adaptive"} onChange={(event) => { void onPlaystyle(event.target.value as AramPlaystyle); }}><option value="adaptive">Adaptatif</option><option value="support">Support</option><option value="burst">Burst</option><option value="burn">Brulure</option><option value="carry">Carry</option><option value="frontline">Frontline</option></select></label> : <Route aria-hidden="true" />}</header>
    {!live ? <div className="tool-empty"><Route aria-hidden="true" /><span><strong>En attente du contexte de partie</strong><small>Les plans apparaitront avec la composition et les inventaires visibles.</small></span></div> : strategy ? <><div className="strategy-context"><span>Phase <strong>{strategy.phase}</strong></span><span>Confiance <strong>{Math.round(strategy.confidence * 100)}%</strong></span><span>Mise a jour <strong>contextuelle</strong></span></div><NextItemCallout strategy={strategy} build={build} live={live} />{strategy.skill ? <SkillRecommendationCard skill={strategy.skill} /> : null}<div className="strategy-plans-heading"><ListOrdered aria-hidden="true" /><span>Plans alternatifs par intention</span></div><div className="strategy-options">{strategy.options.map((option, index) => <article className={`strategy-card strategy-card--${option.style}`} key={option.style}><header><span className="strategy-rank">{index + 1}</span><span><small>{styleLabel(option.style)}</small><strong>{option.title}</strong></span><em>{option.score}</em></header><p>{option.reason}</p><div className="strategy-items">{option.itemCandidates.map((item) => <span title={`${item.name}. ${item.reason}`} key={item.id}><ItemIcon id={item.id} name={item.name} large /><small>{item.name}</small></span>)}</div><footer><span>{option.answers[0]}</span><small>{option.reconsiderWhen}</small></footer></article>)}</div></> : <div className="tool-empty"><RefreshCw className="is-spinning" aria-hidden="true" /><span><strong>Analyse du contexte</strong><small>Composition, objets et phase sont en cours de lecture.</small></span></div>}
  </section>;
}

function SkillRecommendationCard({ skill }: { readonly skill: NonNullable<LiveStrategyRecommendation["skill"]> }) {
  return <section className="skill-recommendation" aria-label="Prochaine competence recommandee"><span className="skill-key">{skillKeyLabel(skill.slot)}</span><span><small>{skill.availableNow ? "POINT DISPONIBLE" : "PROCHAIN NIVEAU"}</small><strong>{skill.displayName}</strong><em>Rang {skill.currentRank} vers {skill.nextRank}</em></span><p>{skill.reason}</p><span className="skill-sequence"><small>Suite</small><strong>{skill.sequence.map(skillKeyLabel).join("  ")}</strong>{skill.alternativeSlot ? <em>Alternative {skillKeyLabel(skill.alternativeSlot)}</em> : null}</span></section>;
}

function LiveGame({ snapshot }: { readonly snapshot: LiveAramSnapshot }) {
  return <div className="live-game"><ChampionPortraitByName name={snapshot.championName} /><div className="live-game-stats"><Metric icon={Gauge} label="Niveau" value={String(snapshot.level)} /><Metric icon={Coins} label="Or" value={compactNumber(snapshot.currentGold)} /><Metric icon={HeartPulse} label="Vie" value={`${String(Math.round(snapshot.healthPercent * 100))}%`} /><Metric icon={Swords} label="K / D / A" value={[snapshot.kills, snapshot.deaths, snapshot.assists].join(" / ")} /><Metric icon={Clock3} label="Temps" value={formatDuration(snapshot.gameTimeSeconds)} /></div><div className="live-teams"><TeamLine label="Allies" champions={snapshot.allies} /><TeamLine label="Adversaires" champions={snapshot.enemies} /></div><div className="live-items"><small>INVENTAIRE ACTUEL</small><span>{snapshot.items.length ? snapshot.items.map((item) => <ItemIcon key={item.id} id={item.id} name={item.name} large />) : "Aucun objet observe"}</span></div></div>;
}

function Metric({ icon: Icon, label, value }: { readonly icon: typeof Gauge; readonly label: string; readonly value: string }) { return <span><Icon aria-hidden="true" /><span><small>{label}</small><strong>{value}</strong></span></span>; }
function TeamLine({ label, champions }: { readonly label: string; readonly champions: readonly string[] }) { return <div><small>{label}</small><span>{champions.map((champion) => <ChampionPortraitByName key={champion} name={champion} compact />)}</span></div>; }
function OfflineState({ probe }: { readonly probe: ClientProbe }) { return <div className="tool-empty live-offline"><WifiOff aria-hidden="true" /><span><strong>{probe.message}</strong><small>Le profil reste disponible depuis le cache local.</small></span></div>; }

function AugmentIcon({ augment, large = false }: { readonly augment: AramAugment; readonly large?: boolean }) {
  return <span className={`augment-icon augment-icon--${augment.rarity}${large ? " augment-icon--large" : ""}`} title={`${augment.name} / ${rarityLabel(augment.rarity)}`}><Sparkles aria-hidden="true" />{augment.iconDataUrl ? <img src={augment.iconDataUrl} alt={augment.name} /> : null}</span>;
}
function ChampionPortrait({ reference, championId, compact = false }: { readonly reference?: ChampionReference | undefined; readonly championId?: number | undefined; readonly compact?: boolean }) { const name = reference?.name ?? `Champion ${String(championId ?? "")}`; return <span className={compact ? "champion-portrait champion-portrait--compact" : "champion-portrait"}><span>{reference?.name.slice(0, 2).toUpperCase() ?? championId ?? "?"}</span>{reference ? <img src={`/assets/ddragon/16.13.1/champion/${reference.dataDragonId}.png`} alt={name} onError={(event) => { event.currentTarget.hidden = true; }} /> : null}</span>; }
function ChampionPortraitByName({ name, compact = false }: { readonly name: string; readonly compact?: boolean }) { return <span className={compact ? "champion-portrait champion-portrait--compact" : "champion-portrait"}><span>{name.slice(0, 2).toUpperCase()}</span><img src={`/assets/ddragon/16.13.1/champion/${dataDragonName(name)}.png`} alt={name} onError={(event) => { event.currentTarget.hidden = true; }} /></span>; }
function ProfileIcon({ account, large = false }: { readonly account: ConnectedAccount; readonly large?: boolean }) { return <span className={large ? "profile-icon profile-icon--large" : "profile-icon"}><CircleUserRound aria-hidden="true" />{account.profileIconDataUrl ? <img src={account.profileIconDataUrl} alt="Icone de profil League" /> : null}</span>; }
function ItemIcon({ id, name, large = false, owned = false, next = false }: { readonly id: number; readonly name: string; readonly large?: boolean; readonly owned?: boolean; readonly next?: boolean }) { return <span className={`item-icon${large ? " item-icon--large" : ""}${owned ? " item-icon--owned" : ""}${next ? " item-icon--next" : ""}`} title={name}><span>{id}</span><img src={`/assets/ddragon/16.13.1/item/${String(id)}.png`} alt="" onError={(event) => { event.currentTarget.hidden = true; }} /></span>; }

function statusView(probe: ClientProbe, live: LiveAramSnapshot | null) { if (live) return { title: "ARAM detectee", detail: `Mis a jour ${formatTime(live.observedAt)}`, tone: "online", icon: Activity }; if (probe.state === "desktop_unavailable") return { title: "Bridge indisponible", detail: "Aucune donnee simulee", tone: "warning", icon: CircleAlert }; if (probe.state === "client_ready" || probe.state === "in_game") return { title: "Client League connecte", detail: probe.phase ?? "Pret", tone: "online", icon: Gamepad2 }; return { title: "Client League hors ligne", detail: "Mode cache local", tone: "offline", icon: WifiOff }; }
function kda(match: CompletedAramMatch) { return (match.kills + match.assists) / Math.max(1, match.deaths); }
function participantKey(participant: AramMatchParticipant) { return `${String(participant.teamId)}:${String(participant.championId)}`; }
function ordinal(rank: number) { return rank === 1 ? "1er" : `${String(rank)}e`; }
function rarityLabel(rarity: AramAugment["rarity"]) { return rarity === "prismatic" ? "Prismatique" : rarity === "gold" ? "Or" : rarity === "silver" ? "Argent" : "Rarite inconnue"; }
const dateFormatter = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const timeFormatter = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium" });
const relativeFormatter = new Intl.RelativeTimeFormat("fr-FR", { numeric: "auto" });
const numberFormatter = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, notation: "compact" });
function formatDate(value: string) { return dateFormatter.format(new Date(value)); }
function formatTime(value: string) { return timeFormatter.format(new Date(value)); }
function formatRelativeDate(value: string) { const delta = new Date(value).getTime() - Date.now(); const hours = Math.round(delta / 3_600_000); return Math.abs(hours) < 24 ? relativeFormatter.format(hours, "hour") : relativeFormatter.format(Math.round(hours / 24), "day"); }
function formatDuration(seconds: number) { return `${String(Math.floor(seconds / 60))}:${String(Math.max(0, Math.floor(seconds % 60))).padStart(2, "0")}`; }
function formatPercent(value: number) { return `${String(Math.round(value * 100))}%`; }
function compactNumber(value: number) { return numberFormatter.format(value); }
function dataDragonName(name: string) { const aliases: Readonly<Record<string, string>> = { "Kai'Sa": "Kaisa", "Kha'Zix": "Khazix", "LeBlanc": "Leblanc", "Wukong": "MonkeyKing", "Nunu & Willump": "Nunu", "Renata Glasc": "Renata" }; return aliases[name] ?? name.replaceAll(/[^A-Za-z0-9]/g, ""); }
function styleLabel(style: string) { const labels: Readonly<Record<string, string>> = { support: "SUPPORT", burst: "BURST", burn: "BRULURE", carry: "CARRY", frontline: "FRONTLINE" }; return labels[style] ?? style.toUpperCase(); }
function effectiveAugmentTier(augment: AramAugment) { return augment.affinity?.tier ?? "N/E"; }
function skillKeyLabel(slot: string) { return slot === "W" ? "W / Z" : slot; }
