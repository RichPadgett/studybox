import type { AdminSession, LogEntry, Participant, RecorderButtonState, Recording, RecordingAssetKind, StudyBoxSettings, StudyBoxSnapshot, TranscriptDocument, TranscriptSearchResult, ZoomButtonState, ZoomDeviceAuthorization } from "@studybox/shared";
import {
  Activity,
  ArrowLeft,
  AudioLines,
  CalendarClock,
  CloudUpload,
  ClipboardList,
  Copy,
  Crown,
  Disc3,
  Download,
  ExternalLink,
  Eye,
  Gauge,
  Library,
  Mic,
  MonitorDot,
  Network,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Save,
  ShieldCheck,
  Settings,
  Square,
  Users
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ApiError, connectWifi, getWifiStatus, createLibraryShare, downloadRecordingAsset, getLibraryPublicationStatus, getLibraryPage, getPublicLibraryAudio, getPublicLibraryDocument, getPublicLibraryShare, getPublicLibraryShareAudio, getSnapshot, getTranscript, getTranscriptAudio, loginAdmin, pollZoomDeviceToken, postAction, publishLibraryRecording, refreshZoomToken, requestMeetingJoin, saveLibraryTitle, saveSettings, scanWifiNetworks, searchPublicLibrary, searchTranscriptLibrary, setAdminToken, setDashboardViewerId, startZoomDeviceAuthorization, validateAdminSession } from "./api.js";

const primaryNavItems = [
  { id: "dashboard", label: "Dashboard", icon: Gauge },
  { id: "meeting",   label: "Meeting",   icon: Users },
  { id: "podcast",   label: "Podcast",   icon: Mic },
] as const;

const systemNavItems = [
  { id: "audio",       label: "Audio",       icon: AudioLines },
  { id: "recordings",  label: "Recordings",  icon: Disc3 },
  { id: "library",     label: "AI Library",  icon: Library },
  { id: "backup",      label: "Backup",      icon: CloudUpload },
  { id: "settings",    label: "Settings",    icon: Settings },
  { id: "diagnostics", label: "Diagnostics", icon: Activity },
  { id: "logs",        label: "Logs",        icon: ClipboardList },
  { id: "network",     label: "Network",     icon: Network },
] as const;

const allNavItems = [...primaryNavItems, ...systemNavItems];
type NavId = (typeof allNavItems)[number]["id"];
const systemNavIds = systemNavItems.map((i) => i.id) as readonly string[];

const adminSessionStorageKey    = "studybox.adminSession";
const publicJoinStorageKey      = "studybox.publicJoin";
const dashboardViewerStorageKey = "studybox.dashboardViewerId";

export function App() {
  const [snapshot, setSnapshot]     = useState<StudyBoxSnapshot>();
  const [activeNav, setActiveNav]   = useState<NavId>(() => "dashboard");
  const [systemOpen, setSystemOpen] = useState(false);
  const [error, setError]           = useState<string>();
  const [saving, setSaving]         = useState(false);
  const [pendingAction, setPendingAction] = useState<string>();
  const [adminSession, setAdminSession] = useState<AdminSession>();
  const adminUnlocked = isAdminSessionActive(adminSession);
  const isAdminRoute = window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/");
  const shareToken = getLibraryShareToken();
  const publicLibraryRoute = window.location.pathname === "/library" || window.location.pathname.startsWith("/library/");
  const setupRoute = window.location.pathname === "/setup";

  function navigate(id: NavId) {
    setActiveNav(id);
    if (systemNavIds.includes(id)) setSystemOpen(true);
  }

  useEffect(() => {
    if (!isAdminRoute) { setDashboardViewerId(undefined); return; }
    setDashboardViewerId(readOrCreateDashboardViewerId());
    return () => setDashboardViewerId(undefined);
  }, [isAdminRoute]);

  async function refresh() {
    try { setSnapshot(await getSnapshot()); setError(undefined); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to reach StudyBox API"); }
  }

  async function run(path: string, body?: unknown) {
    if (!adminUnlocked) { setError("Enter the admin PIN before using StudyBox controls."); return; }
    if (pendingAction) return;
    setPendingAction(path);
    try { setSnapshot(await postAction(path, body)); setError(undefined); }
    catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Command failed");
    } finally { setPendingAction(undefined); }
  }

  async function persistSettings(settings: StudyBoxSettings) {
    if (!adminUnlocked) { setError("Enter the admin PIN before saving settings."); return; }
    setSaving(true);
    try { await saveSettings(settings); await refresh(); }
    catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Settings save failed");
    } finally { setSaving(false); }
  }

  async function unlockAdmin(pin: string) {
    try {
      const session = await loginAdmin(pin);
      setAdminToken(session.token);
      setAdminSession(session);
      window.localStorage.setItem(adminSessionStorageKey, JSON.stringify(session));
      setError(undefined);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Admin unlock failed"); }
  }

  function lockAdmin() {
    setAdminSession(undefined);
    setAdminToken(undefined);
    window.localStorage.removeItem(adminSessionStorageKey);
  }

  useEffect(() => {
    const stored = readStoredAdminSession();
    if (stored) {
      setAdminToken(stored.token);
      void validateAdminSession()
        .then((session) => { setAdminSession(session); window.localStorage.setItem(adminSessionStorageKey, JSON.stringify(session)); })
        .catch(() => lockAdmin());
    }
  }, []);

  useEffect(() => {
    if (shareToken || setupRoute) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => window.clearInterval(timer);
  }, [shareToken]);

  if (shareToken) return <PublicLibraryShare token={shareToken} />;

  if (setupRoute) return <WifiSetupPage />;

  if (!snapshot) {
    return (
      <main className="loading">
        <MonitorDot size={28} />
        <span>{error ?? "Connecting to StudyBox..."}</span>
      </main>
    );
  }

  if (publicLibraryRoute) return <PublicLibraryPage snapshot={snapshot} />;

  if (!isAdminRoute) return <PublicJoinPage snapshot={snapshot} error={error} />;

  const pageTitle = allNavItems.find((i) => i.id === activeNav)?.label ?? "Dashboard";

  return (
    <div className="appShell">
      {/* ── Sidebar ── */}
      <aside className="sidebar">
        <div className="sidebarBrand">
          <img className="sidebarArtwork" src="/assets/church-of-the-word.png" alt="Church of the Word" />
          <div className="sidebarWordmark">
            <strong>STUDYBOX</strong>
            <span>Church of the Word</span>
          </div>
        </div>
        <div className="sidebarRule" />

        <div className="sidebarNav">
          {primaryNavItems.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} className={`sidebarNavItem${activeNav === item.id ? " active" : ""}`} onClick={() => navigate(item.id)}><Icon size={16} /><span>{item.label}</span></button>;
          })}

          <button className="sidebarSystemToggle" onClick={() => setSystemOpen((v) => !v)}>
            <span>System</span>
            <span>{systemOpen ? "▲" : "▼"}</span>
          </button>

          {systemOpen && (
            <div className="sidebarSystemItems">
              {systemNavItems.map((item) => {
                const Icon = item.icon;
                return <button key={item.id} className={`sidebarNavItem${activeNav === item.id ? " active" : ""}`} onClick={() => navigate(item.id)}><Icon size={16} /><span>{item.label}</span></button>;
              })}
            </div>
          )}
        </div>

        <div className="sidebarFooter">
          <div className="sidebarHwBadge">
            <img className="sidebarPiLogo" src="/raspberry-pi-logo-transparent-hd-png-download-3841307694.png" alt="Raspberry Pi" />
            <span>Raspberry Pi 5 · DJI Mic</span>
          </div>
          <div className="sidebarHwLine">StudyBox control surface</div>
          <div className="sidebarHwSub">built for Church of the Word</div>
        </div>
      </aside>

      {/* ── Main ── */}
      <div className="main">
        {/* Header */}
        <div className="topbar">
          <div className="topbarTitle">
            <div className="topbarEyebrow">Church of the Word</div>
            <h1>{pageTitle === "Dashboard" ? "StudyBox Dashboard" : pageTitle}</h1>
            <p>{activeNav === "library" ? "Read and share archived transcripts" : statusCopy(snapshot)}</p>
          </div>
          <div className="topbarActions">
            <AudioReadiness podcast={snapshot.podcast} />
            <ViewerPresence presence={snapshot.presence} />
            <AdminUnlock session={adminSession} unlock={unlockAdmin} lock={lockAdmin} />
            <StatusPill status={snapshot.systemStatus} />
          </div>
        </div>

        {error ? <div className="errorBanner">{error}</div> : null}
        {pendingAction ? <div className="commandPending"><RefreshCw size={16} className="spin" /> {commandCopy(pendingAction)}</div> : null}

        {/* Content */}
        <div className={`contentLayout${systemNavIds.includes(activeNav) ? " contentLayoutLibrary" : ""}`}>
          <div className="primaryPane">
            {activeNav === "dashboard"   && <Dashboard   snapshot={snapshot} run={run} pendingAction={pendingAction} />}
            {activeNav === "meeting"     && <Meeting     snapshot={snapshot} run={run} pendingAction={pendingAction} />}
            {activeNav === "podcast"     && <Podcast     snapshot={snapshot} run={run} pendingAction={pendingAction} />}
            {activeNav === "audio"       && <Audio       snapshot={snapshot} run={run} adminUnlocked={adminUnlocked} />}
            {activeNav === "recordings"  && <Recordings  snapshot={snapshot} adminUnlocked={adminUnlocked} setError={setError} lockAdmin={lockAdmin} />}
            {activeNav === "library"     && <TranscriptLibrary snapshot={snapshot} adminUnlocked={adminUnlocked} setError={setError} lockAdmin={lockAdmin} />}
            {activeNav === "backup"      && <BackupView  snapshot={snapshot} run={run} adminUnlocked={adminUnlocked} />}
            {activeNav === "settings"    && <SettingsView snapshot={snapshot} saving={saving} save={persistSettings} adminUnlocked={adminUnlocked} lockAdmin={lockAdmin} />}
            {activeNav === "diagnostics" && <Diagnostics snapshot={snapshot} />}
            {activeNav === "logs"        && <Logs        logs={snapshot.logs} />}
            {activeNav === "network"     && <NetworkView snapshot={snapshot} adminUnlocked={adminUnlocked} setError={setError} lockAdmin={lockAdmin} />}
          </div>

          {!systemNavIds.includes(activeNav) && <aside className="appliancePane">
            <OledPanel snapshot={snapshot} run={run} pendingAction={pendingAction} />
            <LedPanel snapshot={snapshot} />
          </aside>}
        </div>
      </div>
    </div>
  );
}

// ── Public join page ──────────────────────────────────────────────────────────

function PublicJoinPage({ snapshot, error }: { snapshot: StudyBoxSnapshot; error?: string }) {
  const joinUrl = getZoomJoinUrl(snapshot);
  const zoomHostConnected = isZoomHostConnected(snapshot);
  const recordingLive = snapshot.podcast.status === "recording" || snapshot.podcast.status === "paused";
  const recordingStatus = snapshot.podcast.status === "waitingForAudio"
    ? "Waiting for audio"
    : recordingLive ? "Recording active" : "Podcast idle";
  const [displayName, setDisplayName] = useState("");
  const [participant, setParticipant] = useState<Participant | undefined>(() => readStoredPublicParticipant());
  const [joining, setJoining]         = useState(false);
  const [joinError, setJoinError]     = useState<string>();

  // While the StudyBox-Setup hotspot is open there is no meeting to join; anyone
  // landing here (bare IP, captive sheet) is setting up Wi-Fi, so take them there.
  useEffect(() => {
    getWifiStatus()
      .then((status) => { if (status.mode === "setup") window.location.replace("/setup"); })
      .catch(() => { /* status unavailable: stay on the join page */ });
  }, []);

  const syncedLobbyParticipant = participant ? snapshot.meeting.lobbyRequests.find((i) => i.id === participant.id) : undefined;
  const zoomWaitingParticipant = participant ? snapshot.meeting.waitingRoom.find((i) => i.id === participant.id) : undefined;
  const admittedParticipant    = participant ? snapshot.meeting.participants.find((i) => i.id === participant.id) : undefined;
  const lobbyParticipant       = syncedLobbyParticipant || (!zoomWaitingParticipant && !admittedParticipant ? participant : undefined);
  const activeRequest          = Boolean(lobbyParticipant || zoomWaitingParticipant || admittedParticipant);
  const roomReady              = snapshot.systemStatus === "ready" || zoomHostConnected;

  async function submitJoinRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setJoining(true);
    setJoinError(undefined);
    try {
      const p = await requestMeetingJoin(displayName);
      setParticipant(p);
      setDisplayName("");
      window.localStorage.setItem(publicJoinStorageKey, JSON.stringify(p));
    } catch (caught) {
      setJoinError(caught instanceof Error ? caught.message : "Unable to enter StudyBox room");
    } finally { setJoining(false); }
  }

  return (
    <main className="publicPage" style={{ position: "relative" }}>
      <div className="publicInner">
        {/* Hero */}
        <div className="publicHero">
          <img className="heroArtwork" src="/assets/church-of-the-word.png" alt="Church of the Word" />
          <div className="heroEyebrow">Church of the Word</div>
          <h1>Weekly &amp; Appointed Assembly's</h1>

          <div className={`heroRoomReady${roomReady ? "" : " offline"}`}>
            <span className={`heroRoomDot${roomReady ? "" : " offline"}`} />
            {zoomHostConnected ? "Host Connected" : "Room Ready"}
          </div>

          <div className="heroSchedule">
            {snapshot.settings.schedule.dayOfWeek} · {snapshot.settings.schedule.time}
          </div>

          {(lobbyParticipant || admittedParticipant) && joinUrl ? (
            <a className="joinButton" href={joinUrl} target="_blank" rel="noreferrer">↗ Join Bible Study</a>
          ) : zoomWaitingParticipant ? (
            <div className="waitingCard"><Users size={18} /><span>{zoomWaitingParticipant.displayName} — waiting in Zoom</span></div>
          ) : lobbyParticipant || admittedParticipant ? (
            <button className="joinButton disabled" disabled>↗ Join Link Not Set</button>
          ) : (
            <form className="joinRequestForm" onSubmit={(e) => void submitJoinRequest(e)}>
              <input aria-label="Your name" placeholder="Your name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              <button disabled={joining || displayName.trim().length === 0}>{joining ? "Entering…" : "Enter Room"}</button>
            </form>
          )}

          <div className="heroHelper">
            {activeRequest
              ? admittedParticipant ? "You've joined the Zoom meeting."
              : zoomWaitingParticipant ? "You're in the Zoom waiting room. The host will admit you shortly."
              : "Open Zoom and wait for the room assistant to admit you."
              : "Join the weekly Bible study. You'll enter the waiting room until the StudyBox host admits you."}
          </div>

          {(joinError || error) && (
            <div className="heroError errorBanner">{joinError ?? error}</div>
          )}
        </div>

        {/* Status row — below hero, on light background */}
        <div className="heroStatusRow">
          <span className="statusDot">
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#2E9E5B", display: "inline-block" }} />
            Room ready
          </span>
          <span className="sep" />
          <span>{snapshot.meeting.participants.length} online</span>
          <span className="sep" />
          <span>{recordingStatus}</span>
          <span className="sep" />
          <span style={{ color: "rgba(23,24,15,0.35)" }}>{snapshot.settings.schedule.timezone}</span>
        </div>

        <div className="publicFooter">StudyBox · powered for Church of the Word</div>
      </div>
    </main>
  );
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

function Dashboard({ snapshot, run, pendingAction }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; pendingAction?: string }) {
  const recordingActive = isRecordingActive(snapshot);
  const meetingPath = snapshot.meeting.status === "live" ? "/api/meeting/end" : "/api/meeting/start";
  return (
    <div className="stack">
      <div className="metricGrid">
        <Metric label="Meeting"      value={snapshot.meeting.status}                        detail={`${snapshot.meeting.participants.length} participants`} gray={snapshot.meeting.status === "idle"} />
        <Metric label="Zoom Waiting" value={snapshot.meeting.waitingRoom.length.toString()} detail={`${snapshot.meeting.lobbyRequests.length} lobby · ${snapshot.meeting.raisedHands.length} raised hands`} />
        <Metric label="Podcast"      value={snapshot.podcast.status}                        detail={formatDuration(snapshot.podcast.elapsedSeconds)} gray={snapshot.podcast.status === "idle"} />
        <Metric label="Next Meeting" value={snapshot.settings.schedule.dayOfWeek}          detail={snapshot.settings.schedule.time} accent />
      </div>
      <MobileControlBar snapshot={snapshot} run={run} pendingAction={pendingAction} />
      <div className="toolbar">
        <button className="command" onClick={() => run(meetingPath)} disabled={Boolean(pendingAction)}>
          👥 {pendingAction === meetingPath ? "Processing…" : meetingPrimaryAction(snapshot)}
        </button>
        <PodcastButtons snapshot={snapshot} run={run} recordingActive={recordingActive} pendingAction={pendingAction} />
      </div>
      <Meeting snapshot={snapshot} run={run} compact pendingAction={pendingAction} />
    </div>
  );
}

function MobileControlBar({ snapshot, run, pendingAction }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; pendingAction?: string }) {
  const meetingLive = snapshot.meeting.status === "live";
  const recordingActive = isRecordingActive(snapshot);
  const paused = snapshot.podcast.status === "paused";
  const waitingForAudio = snapshot.podcast.status === "waitingForAudio";
  const meetingPath = meetingLive ? "/api/meeting/end" : "/api/meeting/start";
  const recordingPath = !recordingActive
    ? "/api/podcast/start"
    : paused
    ? "/api/podcast/resume"
    : "/api/podcast/pause";
  const meetingLabel = meetingLive ? "End Zoom" : "Start Zoom";
  const recordingLabel = !recordingActive ? "Start Recording" : paused ? "Resume Recording" : "Pause Recording";

  function confirmAndRun(path: string, message: string) {
    if (window.confirm(message)) void run(path);
  }

  return (
    <section className="mobileControlBar" aria-label="Mobile controls">
      <div className="mobileControlHeader">
        <div>
          <span className="mobileControlEyebrow">Operator controls</span>
          <strong>StudyBox now</strong>
        </div>
        <span className={`mobileControlStatus${meetingLive ? " live" : ""}`}><span />{meetingLive ? "Live" : "Ready"}</span>
      </div>
      <div className="mobileControlGrid">
        <button
          className={`mobileControlButton zoom${meetingLive ? " active" : ""}`}
          onClick={() => meetingLive ? confirmAndRun(meetingPath, "End the Zoom meeting?") : void run(meetingPath)}
          disabled={Boolean(pendingAction)}
        >
          <span className="mobileControlIcon"><Users size={22} /></span>
          <span><b>{pendingAction === meetingPath ? "Working…" : meetingLabel}</b><small>{meetingLive ? `${snapshot.meeting.participants.length} participants` : "Open the meeting room"}</small></span>
        </button>
        <button
          className={`mobileControlButton recording${recordingActive ? " active" : ""}`}
          onClick={() => void run(recordingPath)}
          disabled={Boolean(pendingAction) || waitingForAudio}
        >
          <span className="mobileControlIcon">{paused ? <Play size={22} /> : recordingActive ? <Pause size={22} /> : <Disc3 size={22} />}</span>
          <span><b>{pendingAction === recordingPath ? "Working…" : waitingForAudio ? "Waiting for audio" : recordingLabel}</b><small>{recordingActive ? formatDuration(snapshot.podcast.elapsedSeconds) : "Capture the study audio"}</small></span>
        </button>
      </div>
      {recordingActive && (
        <button className="mobileFinishButton" onClick={() => confirmAndRun("/api/podcast/stop", "Finish and save this recording?")} disabled={Boolean(pendingAction)}>
          <Square size={16} /> {pendingAction === "/api/podcast/stop" ? "Saving recording…" : "Finish recording"}
        </button>
      )}
    </section>
  );
}

// ── Meeting ───────────────────────────────────────────────────────────────────

function Meeting({ snapshot, run, compact = false, pendingAction }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; compact?: boolean; pendingAction?: string }) {
  const activeSpeaker = snapshot.meeting.activeSpeaker;
  const moderationConnected = snapshot.zoom.mode === "runner" && snapshot.zoom.runnerAvailable;
  const meetingPath = snapshot.meeting.status === "live" ? "/api/meeting/end" : "/api/meeting/start";
  return (
    <div className="stack">
      <div className="metricGrid compactMetrics">
        <Metric label="Entry"            value="Automatic" detail="No waiting room" green />
        <Metric label="Participant Audio" value="Muted" detail="Muted on entry" />
        <Metric label="Screen Sharing"   value="Automatic" detail="Participants may share" green />
        <Metric label="Remote Speaker"   value={activeSpeaker?.displayName ?? "None"} detail={moderationConnected ? (activeSpeaker ? (activeSpeaker.includedInPodcast ? "included in podcast" : "room audio only") : "participant audio remains muted") : "Zoom sync pending"} />
      </div>
      {!moderationConnected && <p className="inlineNotice">Zoom participant sync is not connected yet. The native runner still applies automatic entry, mute, and screen-sharing policies when the meeting starts.</p>}
      {activeSpeaker && (
        <div className="toolbar">
          <button className="command" onClick={() => run(`/api/meeting/participants/${activeSpeaker.id}/podcast-inclusion`, { included: !activeSpeaker.includedInPodcast })}>
            <Radio size={16} /> {activeSpeaker.includedInPodcast ? "Exclude from Podcast" : "Include in Podcast"}
          </button>
          <button className="command outline" onClick={() => run(`/api/meeting/participants/${activeSpeaker.id}/mute`)}>
            <Mic size={16} /> Mute {activeSpeaker.displayName}
          </button>
        </div>
      )}
      {!compact && (
        <div className="toolbar">
          <button className="command" onClick={() => run(meetingPath)} disabled={Boolean(pendingAction)}>
            👥 {pendingAction === meetingPath ? "Processing…" : meetingPrimaryAction(snapshot)}
          </button>
        </div>
      )}
      <div className="twoColumn">
        <Panel title="Participants" sm>
          <EmptyList empty={moderationConnected ? "No participants" : "Participant sync not connected"}>
            {snapshot.meeting.participants.map((p) => (
              <ListRow key={p.id}>
                <span>{p.displayName}</span>
                {p.status === "raised-hand" ? (
                  <span className="inlineActions">
                    <small style={{ color: "rgba(23,24,15,0.5)", fontSize: 12 }}>raised hand · remains muted</small>
                    <button className="inlineButton secondary" onClick={() => run(`/api/meeting/raised-hands/${p.id}/dismiss`)}>Clear</button>
                  </span>
                ) : (
                  <span className="inlineActions">
                    <small style={{ color: "rgba(23,24,15,0.5)", fontSize: 12 }}>{p.role === "host" ? "host" : (p.audioState ?? "joined")}{p.includedInPodcast ? " · podcast" : ""}</small>
                    {p.role !== "host" && <button className="inlineButton secondary" onClick={() => run(`/api/meeting/participants/${p.id}/host`)}><Crown size={13} /> Host</button>}
                  </span>
                )}
              </ListRow>
            ))}
          </EmptyList>
        </Panel>
        <Panel title="StudyBox Lobby" sm>
          <EmptyList empty="No web join requests">
            {snapshot.meeting.lobbyRequests.map((p) => (
              <ListRow key={p.id}><span>{p.displayName}</span><small style={{ color: "rgba(23,24,15,0.5)", fontSize: 12 }}>sent to Zoom join link</small></ListRow>
            ))}
          </EmptyList>
        </Panel>
      </div>
    </div>
  );
}

// ── Podcast ───────────────────────────────────────────────────────────────────

function Podcast({ snapshot, run, pendingAction }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; pendingAction?: string }) {
  const recordingActive = isRecordingActive(snapshot);
  return (
    <div className="stack">
      <div className="recordingSurface">
        <div>{snapshot.podcast.status === "waitingForAudio" ? "WAITING FOR AUDIO" : snapshot.podcast.status.toUpperCase()}</div>
        <div className="timer">{formatDuration(snapshot.podcast.elapsedSeconds)}</div>
      </div>
      <div className="toolbar">
        <PodcastButtons snapshot={snapshot} run={run} recordingActive={recordingActive} pendingAction={pendingAction} />
      </div>
    </div>
  );
}

function PodcastButtons({ snapshot, run, recordingActive, pendingAction }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; recordingActive: boolean; pendingAction?: string }) {
  const waitingForAudio = snapshot.podcast.status === "waitingForAudio";
  const paused          = snapshot.podcast.status === "paused";
  const partial         = snapshot.podcast.status === "error" && Boolean(snapshot.podcast.activeRecording);
  return (
    <>
      <button className="command outline" onClick={() => run("/api/podcast/start")} disabled={recordingActive || Boolean(pendingAction)}>
        ▶ {pendingAction === "/api/podcast/start" ? "Processing…" : snapshot.podcast.status === "error" ? "Retry Recording" : "Start Recording"}
      </button>
      <button className={`command${recordingActive && !waitingForAudio ? "" : " disabled"}`} onClick={() => run(paused ? "/api/podcast/resume" : "/api/podcast/pause")} disabled={!recordingActive || waitingForAudio || Boolean(pendingAction)}>
        ⏸ {pendingAction === (paused ? "/api/podcast/resume" : "/api/podcast/pause") ? "Processing…" : waitingForAudio ? "Waiting for Audio" : paused ? "Resume Recording" : "Pause Recording"}
      </button>
      <button className={`command${recordingActive ? "" : " disabled"}`} onClick={() => run("/api/podcast/stop")} disabled={!recordingActive || Boolean(pendingAction)}>
        ◻ {pendingAction === "/api/podcast/stop" ? "Processing…" : partial ? "Save Partial" : "Finish Recording"}
      </button>
    </>
  );
}

// ── Audio ─────────────────────────────────────────────────────────────────────

function Audio({ snapshot, run, adminUnlocked }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; adminUnlocked: boolean }) {
  const routingAvailable = snapshot.hardware.audio.mode === "mock" || snapshot.hardware.audio.health === "ready";
  if (!routingAvailable) {
    return (
      <div className="stack">
        <Panel title="Audio Routing">
          <p className="inlineNotice">Audio routing controls are not implemented on the Pi yet. StudyBox recording uses the connected DJI receiver directly.</p>
          <p className="mutedText">Volume, monitor, device-selection, and level-meter controls are hidden until connected to the real audio system.</p>
        </Panel>
        <Panel title="DJI Recording Input">
          <div className="metricGrid compactMetrics">
            <Metric label="Status"         value={snapshot.podcast.audioReady ? "Connected" : "Not connected"} detail={snapshot.podcast.audioLastEvent ?? "No status reported"} />
            <Metric label="Capture Device" value={snapshot.podcast.audioCaptureDevice ?? "Unknown"} detail={snapshot.podcast.audioLastCheckedAt ? `Checked ${new Date(snapshot.podcast.audioLastCheckedAt).toLocaleTimeString()}` : "Not checked yet"} />
          </div>
        </Panel>
      </div>
    );
  }
  return (
    <div className="stack">
      <Panel title="Device Routing">
        <div className="formGrid">
          <label>Teacher Mic
            <select value={snapshot.hardware.audio.selectedTeacherInputDeviceId} disabled={!adminUnlocked} onChange={(e) => run("/api/audio/teacher-input", { deviceId: e.target.value })}>
              {snapshot.hardware.audio.inputDevices.map((d) => <option key={d.id} value={d.id}>{d.label}{d.connected ? "" : " (Disconnected)"}</option>)}
            </select>
          </label>
          <label>Audience Mic
            <select value={snapshot.hardware.audio.selectedAudienceInputDeviceId} disabled={!adminUnlocked} onChange={(e) => run("/api/audio/audience-input", { deviceId: e.target.value })}>
              {snapshot.hardware.audio.inputDevices.map((d) => <option key={d.id} value={d.id}>{d.label}{d.connected ? "" : " (Disconnected)"}</option>)}
            </select>
          </label>
          <label>Room Speaker
            <select value={snapshot.hardware.audio.selectedSpeakerOutputDeviceId} disabled={!adminUnlocked} onChange={(e) => run("/api/audio/speaker-output", { deviceId: e.target.value })}>
              {snapshot.hardware.audio.outputDevices.map((d) => <option key={d.id} value={d.id}>{d.label}{d.connected ? "" : " (Disconnected)"}</option>)}
            </select>
          </label>
        </div>
      </Panel>
      <Panel title="Input">
        <div className="formGrid">
          <label>Gain<div className="fieldDisplay">{snapshot.settings.audio.gain}%</div></label>
          <label>Monitor<div className="fieldDisplay">{snapshot.settings.audio.monitorEnabled ? "Enabled" : "Disabled"}</div></label>
          <label>Audio Service<div className="fieldDisplay">{snapshot.hardware.audio.lastEvent ?? "Ready"}</div></label>
        </div>
      </Panel>
      <Panel title="Level">
        <div className="levelMeter"><span style={{ width: `${snapshot.hardware.audio.mixedLevelPercent}%` }} /></div>
      </Panel>
      <Panel title="Hardware Routes">
        <div className="stack" style={{ gap: 10 }}>
          {snapshot.hardware.audio.devices.length === 0
            ? <div style={{ background: "#F7F6F1", borderRadius: 8, padding: "14px 16px", color: "rgba(23,24,15,0.4)", fontSize: 13 }}>No audio routes</div>
            : snapshot.hardware.audio.devices.map((d) => (
              <div key={d.id} className="hwRouteRow">
                <div>
                  <div className="name">{d.label}</div>
                  <div className={`status ${d.connected ? "connected" : "disconnected"}`}>{d.role} · {d.connected ? "connected" : "disconnected"}</div>
                  {d.includedInPodcast !== undefined && <div style={{ color: "rgba(23,24,15,0.45)", fontSize: 12, fontWeight: 600 }}>{d.includedInPodcast ? "included in podcast mix" : "excluded from podcast mix"}</div>}
                </div>
                {d.levelPercent !== undefined && <div className="level">{d.levelPercent}%</div>}
              </div>
            ))}
        </div>
      </Panel>
    </div>
  );
}

// ── Recordings ────────────────────────────────────────────────────────────────

function Recordings({ snapshot, adminUnlocked, setError, lockAdmin }: { snapshot: StudyBoxSnapshot; adminUnlocked: boolean; setError: (e?: string) => void; lockAdmin: () => void }) {
  async function download(id: string, kind: RecordingAssetKind) {
    if (!adminUnlocked) { setError("Enter the admin PIN before downloading recordings."); return; }
    try { await downloadRecordingAsset(id, kind); setError(undefined); }
    catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Recording download failed");
    }
  }
  return (
    <div className="panel">
      <h2>Recordings</h2>
      <div className="stack" style={{ gap: 10 }}>
        {snapshot.podcast.recordings.length === 0
          ? <div style={{ background: "#F7F6F1", borderRadius: 8, padding: "14px 16px", color: "rgba(23,24,15,0.4)", fontSize: 13 }}>No recordings</div>
          : snapshot.podcast.recordings.map((rec) => {
            const audioAsset = getRecordingAsset(rec, "audio");
            const zoomAsset  = getRecordingAsset(rec, "zoom");
            const audioAvail = audioAsset?.status === "available";
            const zoomAvail  = zoomAsset?.status === "available";
            return (
              <div key={rec.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, background: "#F7F6F1", borderRadius: 8, padding: "14px 16px" }}>
                <div>
                  <div style={{ color: "#17180F", fontWeight: 700, fontSize: 14 }}>{rec.title}</div>
                  <div style={{ color: "rgba(23,24,15,0.5)", fontSize: 12 }}>{formatDuration(rec.durationSeconds)} · {formatBytes(rec.sizeBytes)}{rec.expiresAt ? ` · available until ${formatDateTime(rec.expiresAt)}` : ""}</div>
                </div>
                <div className="recordingDownloads">
                  <button className={`recordingDownBtn${audioAvail ? "" : " disabled"}`} onClick={() => void download(rec.id, "audio")} disabled={!adminUnlocked || !audioAvail}>
                    ⭳ Audio
                  </button>
                  <button className={`recordingDownBtn${zoomAvail ? "" : " disabled"}`} onClick={() => void download(rec.id, "zoom")} disabled={!adminUnlocked || !zoomAvail}>
                    ⭳ {zoomAvail ? "Zoom" : "Zoom pending"}
                  </button>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}

// ── AI transcript library ────────────────────────────────────────────────────

function TranscriptLibrary({ snapshot, adminUnlocked, setError, lockAdmin }: { snapshot: StudyBoxSnapshot; adminUnlocked: boolean; setError: (e?: string) => void; lockAdmin: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TranscriptSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [selected, setSelected] = useState<{ document: TranscriptDocument; fullText?: string; recording?: Recording }>();
  const [loadingDocument, setLoadingDocument] = useState(false);
  const [page, setPage] = useState(0);
  const [pageData, setPageData] = useState<{ total: number; documents: TranscriptDocument[] }>();
  const [pageLoading, setPageLoading] = useState(false);
  const newestUpdate = snapshot.library.documents[0]?.updatedAt;

  useEffect(() => {
    if (!adminUnlocked) { setPageData(undefined); return; }
    let cancelled = false;
    setPageLoading(true);
    getLibraryPage(page * LIBRARY_PAGE_SIZE, LIBRARY_PAGE_SIZE)
      .then((result) => { if (!cancelled) setPageData({ total: result.total, documents: result.documents }); })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : "Could not load the library page"); })
      .finally(() => { if (!cancelled) setPageLoading(false); });
    return () => { cancelled = true; };
  }, [page, adminUnlocked, newestUpdate]);

  async function openDocument(recordingId: string) {
    if (!adminUnlocked) { setError("Enter the admin PIN before opening a transcript."); return; }
    setSelectedId(recordingId);
    setLoadingDocument(true);
    try {
      const entry = await getTranscript(recordingId);
      setSelected({
        ...entry,
        document: { ...entry.document, title: transcriptDisplayTitle(entry.document, snapshot.podcast.recordings) },
        recording: snapshot.podcast.recordings.find((recording) => recording.id === entry.document.recordingId)
      });
      setError(undefined);
    } catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Transcript could not be opened");
    } finally { setLoadingDocument(false); }
  }

  async function search() {
    if (!adminUnlocked) { setError("Enter the admin PIN before searching the transcript library."); return; }
    if (!query.trim()) { setResults([]); return; }
    setSearching(true);
    try {
      setResults(await searchTranscriptLibrary(query.trim()));
      setError(undefined);
    } catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Transcript search failed");
    } finally { setSearching(false); }
  }

  if (selectedId && loadingDocument) {
    return <div className="readerLoading">Opening transcript...</div>;
  }

  if (selected) {
    return <TranscriptReader entry={selected} onBack={() => { setSelected(undefined); setSelectedId(undefined); }} adminUnlocked={adminUnlocked} setError={setError} lockAdmin={lockAdmin} />;
  }

  return (
    <div className="stack">
      <div className="metricGrid">
        <Metric label="Documents" value={String(pageData?.total ?? snapshot.library.documents.length)} detail="archived transcripts" />
      </div>
      <Panel title="Search Bible Studies">
        <form onSubmit={(event) => { event.preventDefault(); void search(); }} style={{ display: "flex", gap: 10 }}>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search transcripts, topics, or Scripture" style={{ flex: 1 }} />
          <button className="command" type="submit" disabled={searching || !adminUnlocked}>{searching ? "Searching..." : "Search"}</button>
        </form>
      </Panel>
      {results.length > 0 && <Panel title={`${results.length} matches`}>
        <div className="stack" style={{ gap: 10 }}>
          {results.map((result, index) => (
              <button key={`${result.recordingId}-${result.timestampSeconds}-${index}`} className="librarySearchResult" onClick={() => void openDocument(result.recordingId)}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontWeight: 700 }}><span>{result.recordingTitle}</span><span>{result.timestampLabel}</span></div>
                {result.scripture && <div style={{ color: "#A87800", fontSize: 12, fontWeight: 700, marginTop: 4 }}>{result.scripture}</div>}
                <div style={{ marginTop: 6, lineHeight: 1.5 }}>{result.snippet}</div>
              </button>
            ))}
        </div>
      </Panel>}
      <Panel title={pageData ? "Transcripts" : "Recent transcripts"}>
        <div className="libraryRecentList">
          {(() => {
            const docs = pageData ? pageData.documents : sortTranscriptDocuments(snapshot.library.documents, snapshot.podcast.recordings).slice(0, 20);
            if (docs.length === 0) return <div className="mutedText">{pageLoading ? "Loading..." : "No transcripts have been archived yet."}</div>;
            return docs.map((document) => (
              <button key={document.recordingId} className="libraryRecentItem" onClick={() => void openDocument(document.recordingId)}>
                <span>{transcriptDisplayTitle(document, snapshot.podcast.recordings)}</span>
                <span>{document.recordedAt ? formatReaderDate(document.recordedAt) : `${document.chunkCount ?? document.chunks.length} sections`}</span>
              </button>
            ));
          })()}
        </div>
        {pageData
          ? <LibraryPager page={page} total={pageData.total} loading={pageLoading} onPage={setPage} />
          : <div className="mutedText" style={{ marginTop: 10 }}>Enter the admin PIN to browse older transcripts.</div>}
      </Panel>
    </div>
  );
}

const LIBRARY_PAGE_SIZE = 25;

function LibraryPager({ page, total, loading, onPage }: { page: number; total: number; loading: boolean; onPage: (page: number) => void }) {
  const pages = Math.max(Math.ceil(total / LIBRARY_PAGE_SIZE), 1);
  const [jump, setJump] = useState("");
  const first = total === 0 ? 0 : page * LIBRARY_PAGE_SIZE + 1;
  const last = Math.min((page + 1) * LIBRARY_PAGE_SIZE, total);
  const go = (next: number) => onPage(Math.min(Math.max(next, 0), pages - 1));
  return (
    <div className="libraryPager" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 12 }}>
      <button className="command" type="button" onClick={() => go(0)} disabled={page === 0 || loading}>« Newest</button>
      <button className="command" type="button" onClick={() => go(page - 1)} disabled={page === 0 || loading}>‹ Newer</button>
      <span className="mutedText">{first}–{last} of {total} · page {page + 1} of {pages}</span>
      <button className="command" type="button" onClick={() => go(page + 1)} disabled={page >= pages - 1 || loading}>Older ›</button>
      <button className="command" type="button" onClick={() => go(pages - 1)} disabled={page >= pages - 1 || loading}>Oldest »</button>
      <form style={{ display: "flex", gap: 6 }} onSubmit={(event) => { event.preventDefault(); const n = Number(jump); if (Number.isFinite(n) && n >= 1) go(Math.floor(n) - 1); setJump(""); }}>
        <input value={jump} onChange={(event) => setJump(event.target.value)} inputMode="numeric" placeholder="Go to page" style={{ width: 90 }} />
        <button className="command" type="submit" disabled={loading}>Go</button>
      </form>
    </div>
  );
}

function transcriptDisplayTitle(document: TranscriptDocument, recordings: StudyBoxSnapshot["podcast"]["recordings"]): string {
  const recording = recordings.find((candidate) => candidate.id === document.recordingId);
  const candidates = [document.title, recording?.title, recording?.downloadFileName, document.sourceFileName];
  const title = candidates.find((candidate) => candidate && isUsableTranscriptTitle(candidate));
  return title ?? `Bible study recording - ${formatReaderDate(document.createdAt)}`;
}

function sortTranscriptDocuments(
  documents: TranscriptDocument[],
  recordings: StudyBoxSnapshot["podcast"]["recordings"]
): TranscriptDocument[] {
  const recordingStartedAt = new Map(recordings.map((recording) => [recording.id, recording.startedAt]));
  return [...documents].sort((a, b) => {
    const aDate = Date.parse(recordingStartedAt.get(a.recordingId) ?? a.recordedAt ?? a.createdAt);
    const bDate = Date.parse(recordingStartedAt.get(b.recordingId) ?? b.recordedAt ?? b.createdAt);
    return bDate - aDate || b.recordingId.localeCompare(a.recordingId);
  });
}

function transcriptChunkLabel(document: TranscriptDocument, chunk: TranscriptDocument["chunks"][number]): string {
  const marker = [...document.markers]
    .filter((candidate) => candidate.timestampSeconds <= chunk.startSeconds)
    .sort((a, b) => b.timestampSeconds - a.timestampSeconds)[0];
  return marker?.label || `Section ${chunk.index + 1}`;
}

function transcriptTitle(document: TranscriptDocument): string {
  const candidates = [document.title, document.sourceFileName];
  return candidates.find((candidate) => candidate && isUsableTranscriptTitle(candidate)) ?? `Bible study recording - ${formatReaderDate(document.createdAt)}`;
}

function isUsableTranscriptTitle(value: string): boolean {
  return !looksLikeOpaqueId(value) && !/^bible study recording(?:\s*-\s*\d{4}-\d{2}-\d{2})?$/i.test(value.trim());
}

function looksLikeOpaqueId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(value) || /^[a-z0-9]{20,}$/i.test(value) || /^\d+-44100-\d+-[a-f0-9]+(?:\.[a-z0-9]+)?$/i.test(value);
}

function getLibraryShareToken(): string | undefined {
  const match = window.location.pathname.match(/^\/share\/([^/]+)\/?$/);
  return match?.[1];
}

function PublicLibraryPage({ snapshot }: { snapshot: StudyBoxSnapshot }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TranscriptSearchResult[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [searching, setSearching] = useState(false);
  const [page, setPage] = useState(0);
  const [pageData, setPageData] = useState<{ total: number; documents: TranscriptDocument[] }>();
  const [pageLoading, setPageLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPageLoading(true);
    getLibraryPage(page * LIBRARY_PAGE_SIZE, LIBRARY_PAGE_SIZE, true)
      .then((result) => { if (!cancelled) setPageData({ total: result.total, documents: result.documents }); })
      .catch(() => { if (!cancelled) setPageData(undefined); })
      .finally(() => { if (!cancelled) setPageLoading(false); });
    return () => { cancelled = true; };
  }, [page]);

  async function search() {
    if (!query.trim()) { setResults([]); return; }
    setSearching(true);
    try { setResults(await searchPublicLibrary(query.trim())); }
    finally { setSearching(false); }
  }

  if (selectedId) return <PublicLibraryDocument recordingId={selectedId} recording={snapshot.podcast.recordings.find((candidate) => candidate.id === selectedId)} onBack={() => setSelectedId(undefined)} />;

  return (
    <main className="publicLibraryPage">
      <div className="publicLibraryHeader">
        <a className="readerBack" href="/">← Church of the Word</a>
        <div className="readerKicker">StudyBox public library</div>
        <h1>Study transcripts</h1>
        <p>Read archived Church of the Word Bible studies and search across their transcripts.</p>
      </div>
      <form className="publicLibrarySearch" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search transcripts or Scripture" aria-label="Search transcripts" />
        <button type="submit" disabled={searching}>{searching ? "Searching..." : "Search"}</button>
      </form>
      {results.length > 0 && <section className="publicLibraryResults"><div className="readerSectionLabel">Search results</div>{results.map((result, index) => { const document = snapshot.library.documents.find((candidate) => candidate.recordingId === result.recordingId); const resultTitle = isUsableTranscriptTitle(result.recordingTitle) ? result.recordingTitle : undefined; return <button className="publicLibraryItem" key={`${result.recordingId}-${index}`} onClick={() => setSelectedId(result.recordingId)}><strong>{document ? transcriptDisplayTitle(document, snapshot.podcast.recordings) : resultTitle ?? "Study transcript"}</strong><span>{result.timestampLabel}</span><p>{result.snippet}</p></button>; })}</section>}
      <section className="publicLibraryResults"><div className="readerSectionLabel">{pageData ? "Studies" : "Recent studies"}</div>{(pageData ? pageData.documents : snapshot.library.documents).length === 0 ? <p className="mutedText">{pageLoading ? "Loading..." : "No transcripts are available yet."}</p> : (pageData ? pageData.documents : sortTranscriptDocuments(snapshot.library.documents, snapshot.podcast.recordings)).map((document) => <button className="publicLibraryItem" key={document.recordingId} onClick={() => setSelectedId(document.recordingId)}><strong>{transcriptDisplayTitle(document, snapshot.podcast.recordings)}</strong><span>{document.recordedAt ? formatReaderDate(document.recordedAt) : `${document.chunkCount ?? document.chunks.length} timed sections`}</span><p>{document.description ?? "Open transcript"}</p></button>)}{pageData && <LibraryPager page={page} total={pageData.total} loading={pageLoading} onPage={setPage} />}</section>
    </main>
  );
}

function PublicLibraryDocument({ recordingId, recording, onBack }: { recordingId: string; recording?: Recording; onBack: () => void }) {
  const [entry, setEntry] = useState<{ document: TranscriptDocument; fullText?: string }>();
  const [error, setError] = useState<string>();
  const [activeChunk, setActiveChunk] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string>();
  const [audioLoading, setAudioLoading] = useState(false);
  useEffect(() => { void getPublicLibraryDocument(recordingId).then(setEntry).catch((caught) => setError(caught instanceof Error ? caught.message : "Transcript could not be opened")); }, [recordingId]);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  if (error) return <main className="loading"><span>{error}</span></main>;
  if (!entry) return <main className="loading"><MonitorDot size={28} /><span>Opening transcript...</span></main>;
  const { document, fullText } = entry;
  const sections = parseTranscript(fullText ?? "");
  async function playChunk(index: number) {
    setActiveChunk(index); setAudioLoading(true);
    try { const nextUrl = await getPublicLibraryAudio(recordingId, index); setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return nextUrl; }); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Audio could not be loaded"); }
    finally { setAudioLoading(false); }
  }
  return <main className="publicSharePage"><article className="transcriptReader publicShareReader"><div className="readerToolbar"><button className="readerBack" onClick={onBack}><ArrowLeft size={16} /> Library</button><span className="readerKicker">Public transcript</span></div><header className="readerHeader"><div className="readerKicker">Church of the Word</div><h2>{transcriptTitle(document)}</h2><div className="readerSubheading">Bible study recording</div><p>{document.description ?? "No description available."}</p><div className="readerMeta"><span>{document.chunks.length} timed sections</span><span>Updated {formatReaderDate(document.updatedAt)}</span></div>{recording && <div className="readerAssetActions"><a className="readerDownload" href={`/api/library/public/${encodeURIComponent(recordingId)}/assets/audio/download`} download>Download audio</a>{recording.assets?.some((asset) => asset.kind === "zoom" && (asset.status === "available" || asset.archiveProvider === "s3")) && <a className="readerDownload" href={`/api/library/public/${encodeURIComponent(recordingId)}/assets/zoom/download`} download>Download Zoom</a>}</div>}</header><section className="readerAudio"><div className="readerSectionLabel">Audio map</div>{audioUrl ? <audio className="readerPlayer" controls src={audioUrl} autoFocus /> : <div className="readerAudioEmpty">Select a section to listen.</div>}<div className="audioMap">{document.chunks.map((chunk) => <div className={`audioMapItem${activeChunk === chunk.index ? " active" : ""}`} key={chunk.index}><button onClick={() => void playChunk(chunk.index)}><span className="audioMapTime">{formatReaderTimestamp(chunk.startSeconds)}</span><span>{audioLoading && activeChunk === chunk.index ? "Loading..." : transcriptChunkLabel(document, chunk)}</span></button><a className="audioDownload" href={`/api/library/public/${encodeURIComponent(recordingId)}/audio/${chunk.index}`} download={`section-${chunk.index + 1}.m4a`} aria-label={`Download section ${chunk.index + 1}`}><Download size={15} /></a></div>)}</div></section><section className="readerTranscript"><div className="readerSectionLabel">Full transcript</div>{sections.length === 0 ? <p className="mutedText">Transcript text is not available.</p> : sections.map((section, index) => <div className="transcriptSection" key={`${section.timestamp}-${index}`}><span className="transcriptTimestamp">{section.timestamp}</span><p>{section.text}</p></div>)}</section></article></main>;
}

function PublicLibraryShare({ token }: { token: string }) {
  const [entry, setEntry] = useState<{ document: TranscriptDocument; fullText?: string; hasZoom?: boolean }>();
  const [error, setError] = useState<string>();
  const [activeChunk, setActiveChunk] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string>();
  const [audioLoading, setAudioLoading] = useState(false);
  const [timestampsCopied, setTimestampsCopied] = useState(false);
  const [timestampCopyError, setTimestampCopyError] = useState(false);

  useEffect(() => {
    void getPublicLibraryShare(token)
      .then(setEntry)
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Shared transcript could not be loaded"));
  }, [token]);

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);

  if (error) return <main className="loading"><span>{error}</span></main>;
  if (!entry) return <main className="loading"><MonitorDot size={28} /><span>Opening shared transcript...</span></main>;

  const { document, fullText } = entry;
  const transcriptSections = parseTranscript(fullText ?? "");
  const spotifyTimestamps = formatSpotifyTimestamps(document);
  const audioPath = (chunkIndex: number) => `/api/library/share/${encodeURIComponent(token)}/audio/${chunkIndex}`;

  async function playChunk(chunkIndex: number) {
    setActiveChunk(chunkIndex);
    setAudioLoading(true);
    try {
      const nextUrl = await getPublicLibraryShareAudio(token, chunkIndex);
      setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return nextUrl; });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Audio could not be loaded");
    } finally { setAudioLoading(false); }
  }

  async function copyTimestamps() {
    try {
      await navigator.clipboard.writeText(spotifyTimestamps);
      setTimestampsCopied(true);
      setTimestampCopyError(false);
      window.setTimeout(() => setTimestampsCopied(false), 2000);
    } catch {
      setTimestampCopyError(true);
    }
  }

  return (
    <main className="publicSharePage">
      <article className="transcriptReader publicShareReader">
        <div className="readerToolbar">
          <span className="readerKicker">StudyBox shared transcript</span>
        </div>
        <header className="readerHeader">
          <div className="readerKicker">Church of the Word</div>
          <h2>{transcriptTitle(document)}</h2>
          <div className="readerSubheading">Bible study recording</div>
          <p>{document.description ?? "No description available."}</p>
          <div className="readerMeta"><span>{document.chunks.length} timed sections</span><span>{document.recordedAt ? `Recorded ${formatReaderDate(document.recordedAt)}` : `Updated ${formatReaderDate(document.updatedAt)}`}</span></div>
          <div className="readerAssetActions">
            <a className="readerDownload" href={`/api/library/share/${encodeURIComponent(token)}/assets/audio/download`} download><Download size={15} /> Download full audio</a>
            {entry.hasZoom && <a className="readerDownload" href={`/api/library/share/${encodeURIComponent(token)}/assets/zoom/download`} download><Download size={15} /> Download Zoom video</a>}
            <a className="readerDownload" href={`/api/library/share/${encodeURIComponent(token)}`} download={`${transcriptTitle(document)}.json`}>Download transcript data</a>
          </div>
        </header>
        <section className="shareTimestamps" aria-labelledby="share-timestamps-heading">
          <div className="shareTimestampsHeader">
            <div>
              <div className="readerSectionLabel" id="share-timestamps-heading">Spotify timestamps</div>
              <p>Copy these minute markers into the Spotify episode description.</p>
            </div>
            <button className="shareTimestampsCopy" onClick={() => void copyTimestamps()} disabled={!spotifyTimestamps}>
              <Copy size={15} /> {timestampsCopied ? "Copied" : "Copy timestamps"}
            </button>
          </div>
          <textarea className="shareTimestampsText" readOnly value={spotifyTimestamps} aria-label="Spotify timestamp text" />
          {timestampCopyError && <p className="shareTimestampsError">Automatic copy was unavailable. Select the text above and copy it manually.</p>}
        </section>
        <section className="readerAudio" aria-label="Audio map">
          <div className="readerSectionLabel">Audio map</div>
          {audioUrl ? <audio className="readerPlayer" controls src={audioUrl} autoFocus /> : <div className="readerAudioEmpty">Select a section to listen.</div>}
          <div className="audioMap">
            {document.chunks.map((chunk) => (
              <div className={`audioMapItem${activeChunk === chunk.index ? " active" : ""}`} key={chunk.index}>
                <button onClick={() => void playChunk(chunk.index)}><span className="audioMapTime">{formatReaderTimestamp(chunk.startSeconds)}</span><span>{audioLoading && activeChunk === chunk.index ? "Loading..." : transcriptChunkLabel(document, chunk)}</span></button>
                <a className="audioDownload" href={audioPath(chunk.index)} download={`section-${chunk.index + 1}.m4a`} aria-label={`Download section ${chunk.index + 1}`}><Download size={15} /></a>
              </div>
            ))}
          </div>
        </section>
        <section className="readerTranscript">
          <div className="readerSectionLabel">Full transcript</div>
          {transcriptSections.length === 0 ? <p className="mutedText">Transcript text is not available.</p> : transcriptSections.map((section, index) => <div className="transcriptSection" key={`${section.timestamp}-${index}`}><span className="transcriptTimestamp">{section.timestamp}</span><p>{section.text}</p></div>)}
        </section>
      </article>
    </main>
  );
}

function formatSpotifyTimestamps(document: TranscriptDocument): string {
  const markers = document.markers.length > 0
    ? document.markers.map((marker) => ({
        timestampSeconds: marker.timestampSeconds,
        label: `${marker.label}${marker.scripture ? ` — ${marker.scripture}` : ""}`
      }))
    : document.chunks.map((chunk) => ({
        timestampSeconds: chunk.startSeconds,
        label: transcriptChunkLabel(document, chunk)
      }));

  return markers
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds)
    .map((marker) => `${formatReaderTimestamp(marker.timestampSeconds)} ${marker.label}`)
    .join("\n");
}

function TranscriptReader({ entry, onBack, adminUnlocked, setError, lockAdmin }: { entry: { document: TranscriptDocument; fullText?: string; recording?: Recording }; onBack: () => void; adminUnlocked: boolean; setError: (e?: string) => void; lockAdmin: () => void }) {
  const { document, fullText, recording } = entry;
  const [activeChunk, setActiveChunk] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string>();
  const [audioLoading, setAudioLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState<string>();
  const [sharing, setSharing] = useState(false);
  const [title, setTitle] = useState(document.title ?? recording?.title ?? "");
  const [savingTitle, setSavingTitle] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publicationStatus, setPublicationStatus] = useState<"idle" | "publishing" | "published" | "failed">("idle");
  const [publicationError, setPublicationError] = useState<string>();
  const transcriptSections = parseTranscript(fullText ?? "");

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refreshPublicationStatus() {
      if (!adminUnlocked) return;
      try {
        const next = await getLibraryPublicationStatus(document.recordingId);
        if (!active) return;
        setPublicationStatus(next.status);
        setPublicationError(next.error);
        if (next.status === "publishing") timer = setTimeout(() => void refreshPublicationStatus(), 3000);
      } catch { /* The reader remains usable if the status endpoint is temporarily unavailable. */ }
    }
    void refreshPublicationStatus();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [adminUnlocked, document.recordingId]);

  async function playChunk(chunkIndex: number) {
    if (!adminUnlocked) { setError("Enter the admin PIN before playing transcript audio."); return; }
    setActiveChunk(chunkIndex);
    setAudioLoading(true);
    try {
      const nextUrl = await getTranscriptAudio(document.recordingId, chunkIndex);
      setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return nextUrl; });
      setError(undefined);
    } catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Audio could not be loaded");
    } finally { setAudioLoading(false); }
  }

  async function shareTranscript() {
    if (!adminUnlocked) { setError("Enter the admin PIN before sharing a transcript."); return; }
    setSharing(true);
    try {
      const share = await createLibraryShare(document.recordingId);
      const url = new URL(share.url, "https://studybox.enochscalendar.com").toString();
      setShareUrl(url);
      await navigator.clipboard?.writeText(url);
      setError(undefined);
    } catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Transcript could not be shared");
    } finally { setSharing(false); }
  }

  async function downloadAsset(kind: RecordingAssetKind) {
    if (!adminUnlocked) { setError("Enter the admin PIN before downloading recordings."); return; }
    try { await downloadRecordingAsset(document.recordingId, kind); setError(undefined); }
    catch (caught) { if (isAdminAuthError(caught)) lockAdmin(); setError(caught instanceof Error ? caught.message : "Recording download failed"); }
  }

  async function saveTitle() {
    if (!adminUnlocked) { setError("Enter the admin PIN before editing the title."); return; }
    setSavingTitle(true);
    try {
      await saveLibraryTitle(document.recordingId, title);
      document.title = title.trim().replace(/\s+/g, " ");
      if (recording) recording.title = document.title;
      setTitle(document.title);
      setPublicationStatus("idle");
      setPublicationError(undefined);
      setError(undefined);
    } catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Title could not be saved");
    } finally { setSavingTitle(false); }
  }

  async function publishRecording() {
    if (!adminUnlocked) { setError("Enter the admin PIN before publishing a transcript."); return; }
    if (!title.trim()) { setError("Set the teaching title before publishing."); return; }
    setPublishing(true);
    try {
      const result = await publishLibraryRecording(document.recordingId);
      setPublicationStatus(result.status);
      setPublicationError(undefined);
      setError(undefined);
    } catch (caught) {
      if (isAdminAuthError(caught)) lockAdmin();
      setError(caught instanceof Error ? caught.message : "Public publication could not be started");
    } finally { setPublishing(false); }
  }

  return (
    <article className="transcriptReader">
      <div className="readerToolbar">
        <button className="readerBack" onClick={onBack}><ArrowLeft size={16} /> Library</button>
        <span className="readerStatus">{document.status === "completed" ? "Indexed transcript" : document.status}</span>
        <button className="readerShare" onClick={() => void shareTranscript()} disabled={sharing}>{sharing ? "Creating link..." : "Share / Check Out"}</button>
      </div>
      {shareUrl && <div className="shareNotice">Share link copied: <a href={shareUrl}>{shareUrl}</a></div>}
      <header className="readerHeader">
        <div className="readerKicker">StudyBox transcript</div>
        <div className="readerTitleEditor">
          <input aria-label="Teaching title" maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} />
          <button className="readerDownload" onClick={() => void saveTitle()} disabled={savingTitle || !title.trim()}><Save size={15} /> {savingTitle ? "Saving..." : "Save title"}</button>
          <button className="readerDownload" onClick={() => void publishRecording()} disabled={publishing || publicationStatus === "publishing" || publicationStatus === "published" || !title.trim()}><CloudUpload size={15} /> {publicationStatus === "published" ? "Published" : publicationStatus === "publishing" || publishing ? "Publishing..." : publicationStatus === "failed" ? "Retry publish" : "Publish public"}</button>
        </div>
        {publicationStatus === "failed" && <div className="shareNotice">Public publication failed{publicationError ? `: ${publicationError}` : "."} Fix the issue, then retry.</div>}
        {publicationStatus === "published" && <div className="shareNotice">Published to the public library.</div>}
        <div className="readerSubheading">Bible study recording</div>
        <p>{document.description ?? "No description available."}</p>
        <div className="readerMeta"><span>{document.chunks.length} timed sections</span><span>{document.recordedAt ? `Recorded ${formatReaderDate(document.recordedAt)}` : `Updated ${formatReaderDate(document.updatedAt)}`}</span></div>
        {recording && <div className="readerAssetActions"><button className="readerDownload" onClick={() => void downloadAsset("audio")}>Download audio</button>{recording.assets?.some((asset) => asset.kind === "zoom" && (asset.status === "available" || asset.archiveProvider === "s3")) && <button className="readerDownload" onClick={() => void downloadAsset("zoom")}>Download Zoom</button>}</div>}
      </header>
      <section className="readerAudio" aria-label="Audio map">
        <div className="readerSectionLabel">Audio map</div>
        {audioUrl ? <audio className="readerPlayer" controls src={audioUrl} autoFocus /> : <div className="readerAudioEmpty">Select a section to load its audio.</div>}
        <div className="audioMap">
          {document.chunks.map((chunk) => (
            <button key={chunk.index} className={`audioMapItem${activeChunk === chunk.index ? " active" : ""}`} onClick={() => void playChunk(chunk.index)}>
              <span className="audioMapTime">{formatReaderTimestamp(chunk.startSeconds)}</span>
              <span>{audioLoading && activeChunk === chunk.index ? "Loading..." : transcriptChunkLabel(document, chunk)}</span>
            </button>
          ))}
        </div>
        {document.markers.length > 0 && <div className="readerMarkers"><div className="readerSectionLabel">Study markers</div>{document.markers.map((marker) => <button key={`${marker.timestampSeconds}-${marker.label}`} onClick={() => void playChunk(Math.floor(marker.timestampSeconds / 600))}><span>{formatReaderTimestamp(marker.timestampSeconds)}</span>{marker.label}{marker.scripture ? ` · ${marker.scripture}` : ""}</button>)}</div>}
      </section>
      <section className="readerTranscript">
        <div className="readerSectionLabel">Full transcript</div>
        {transcriptSections.length === 0
          ? <p className="mutedText">Transcript text is not available.</p>
          : transcriptSections.map((section, index) => <div className="transcriptSection" key={`${section.timestamp}-${index}`} id={`transcript-${index}`}><button className="transcriptTimestamp" onClick={() => void playChunk(index)}>{section.timestamp}</button><p>{section.text}</p></div>)}
      </section>
    </article>
  );
}

function parseTranscript(text: string): Array<{ timestamp: string; text: string }> {
  return text.split(/\n(?=\[\d{1,2}:\d{2}(?::\d{2})?\])/).map((part) => {
    const match = part.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)]\s*([\s\S]*)$/);
    return match ? { timestamp: match[1], text: match[2].trim() } : undefined;
  }).filter((section): section is { timestamp: string; text: string } => Boolean(section));
}

function formatReaderTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}` : `${minutes}:${String(secs).padStart(2, "0")}`;
}

function formatReaderDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "unknown" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// ── Backup ────────────────────────────────────────────────────────────────────

function BackupView({ snapshot }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; adminUnlocked: boolean }) {
  const activeBackup = snapshot.backup.bundles.find((b) => b.id === snapshot.backup.activeBundleId);
  return (
    <div className="stack">
      <div className="metricGrid">
        <Metric label="Archive"  value="Pi local"                                  detail="local bundles" />
        <Metric label="Pending"  value={snapshot.backup.pendingCount.toString()}   detail="awaiting approval" />
        <Metric label="Retained" value={snapshot.backup.bundles.length.toString()} detail="bundles on Pi" />
        <Metric label="Public"   value="Manual"                                    detail="publish after title" />
        <Metric label="Zoom cloud" value={snapshot.cloudRecording.processing + snapshot.cloudRecording.pending > 0 ? "Processing" : snapshot.cloudRecording.failed > 0 ? "Failed" : "Clear"} detail={`${snapshot.cloudRecording.completed} archived`} />
      </div>
      {activeBackup && (
        <Panel title="Current Upload">
          <div className="backupProgress">
            <span>{activeBackup.stage ?? activeBackup.status}</span>
            <strong>{Math.round(activeBackup.progressPercent ?? 0)}%</strong>
            <small>{activeBackup.recordingTitle}</small>
          </div>
        </Panel>
      )}
      <div className="mutedText">Local bundles stay on the StudyBox. Public publication is started from the transcript reader after the teaching title is approved.</div>
      <Panel title="Session Bundles">
        <div className="stack" style={{ gap: 10 }}>
          {snapshot.backup.bundles.length === 0
            ? <div style={{ background: "#F7F6F1", borderRadius: 8, padding: "14px 16px", color: "rgba(23,24,15,0.4)", fontSize: 13 }}>No bundles yet</div>
            : snapshot.backup.bundles.map((b) => (
              <div key={b.id} style={{ background: "#F7F6F1", borderRadius: 8, padding: "14px 16px" }}>
                <div style={{ color: "#17180F", fontWeight: 700, fontSize: 13.5 }}>{b.recordingTitle}</div>
                <div style={{ color: "rgba(23,24,15,0.5)", fontSize: 12 }}>{b.fileName} · local archive · {b.stage ?? b.status}</div>
                <div style={{ color: "rgba(23,24,15,0.35)", fontSize: 11.5, marginTop: 2 }}>{new Date(b.createdAt).toLocaleString()} · {b.logEntryCount} log entries</div>
                {b.progressPercent !== undefined && b.status !== "uploaded" && <div style={{ color: "rgba(23,24,15,0.5)", fontSize: 12 }}>{Math.round(b.progressPercent)}% complete</div>}
                {b.error && <div style={{ color: "#D64545", fontWeight: 700, fontSize: 12 }}>{b.error}</div>}
              </div>
            ))}
        </div>
      </Panel>
    </div>
  );
}

// ── Settings ──────────────────────────────────────────────────────────────────

function SettingsView({ snapshot, saving, save, adminUnlocked, lockAdmin }: { snapshot: StudyBoxSnapshot; saving: boolean; save: (s: StudyBoxSettings) => Promise<void>; adminUnlocked: boolean; lockAdmin: () => void }) {
  const [draft, setDraft] = useState(snapshot.settings);
  const [dirty, setDirty] = useState(false);
  const [deviceAuth, setDeviceAuth] = useState<ZoomDeviceAuthorization>();
  const [authMsg, setAuthMsg] = useState<string>();

  useEffect(() => { if (!dirty) setDraft(snapshot.settings); }, [dirty, snapshot.settings]);
  function update(s: StudyBoxSettings) { setDirty(true); setDraft(s); }
  async function saveDraft() { await save(draft); setDirty(false); }

  async function startDeviceAuth() {
    try { setAuthMsg(undefined); setDeviceAuth(await startZoomDeviceAuthorization()); }
    catch (e) { if (isAdminAuthError(e)) lockAdmin(); setAuthMsg(e instanceof Error ? e.message : "Unable to start Zoom authorization"); }
  }
  async function pollAuth() {
    if (!deviceAuth) return;
    try { const s = await pollZoomDeviceToken(deviceAuth.deviceCode); setAuthMsg(s.authorized ? "Zoom account authorized" : "Authorization pending"); }
    catch (e) { if (isAdminAuthError(e)) lockAdmin(); setAuthMsg(e instanceof Error ? e.message : "Unable to poll Zoom authorization"); }
  }
  async function refreshAuth() {
    try { const s = await refreshZoomToken(); setAuthMsg(s.authorized ? "Zoom token refreshed" : "Zoom authorization expired"); }
    catch (e) { if (isAdminAuthError(e)) lockAdmin(); setAuthMsg(e instanceof Error ? e.message : "Unable to refresh Zoom authorization"); }
  }

  return (
    <div className="stack">
      <Panel title="Schedule">
        <div className="formGrid">
          <label>Day<select value={draft.schedule.dayOfWeek} onChange={(e) => update({ ...draft, schedule: { ...draft.schedule, dayOfWeek: e.target.value as StudyBoxSettings["schedule"]["dayOfWeek"] } })}>
            {(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const).map((day) => <option key={day} value={day}>{day}</option>)}
          </select></label>
          <label>Time<input type="time" value={draft.schedule.time} onChange={(e) => update({ ...draft, schedule: { ...draft.schedule, time: e.target.value } })} /></label>
          <label>Timezone<input value={draft.schedule.timezone} onChange={(e) => update({ ...draft, schedule: { ...draft.schedule, timezone: e.target.value } })} /></label>
        </div>
      </Panel>
      <Panel title="Recording mode">
        <label className="toggleRow">
          <input type="checkbox" checked={draft.testMode} onChange={(e) => update({ ...draft, testMode: e.target.checked })} />
          <span><strong>Test mode</strong><small>Keep test audio and Zoom files local (no S3, backups or library) and send nothing to the church calendar, so no one is notified. If a test meeting is set below, StudyBox uses it instead of the real one.</small></span>
        </label>
        <div className="formGrid" style={{ marginTop: 12 }}>
          <label>Test meeting number<input value={draft.zoom.testMeetingNumber ?? ""} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, testMeetingNumber: e.target.value } })} /></label>
          <label>Test passcode<input value={draft.zoom.testPasscode ?? ""} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, testPasscode: e.target.value } })} /></label>
          <label>Test join URL<input value={draft.zoom.testJoinUrl ?? ""} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, testJoinUrl: e.target.value } })} /></label>
        </div>
        {draft.testMode && <p className="mutedText" style={{ marginTop: 8 }}>{draft.zoom.testMeetingNumber?.trim() ? "Test mode is ON: using the test meeting; the calendar hears nothing." : "Test mode is ON: no test meeting set, so StudyBox would start the REAL meeting. The calendar hears nothing."}</p>}
      </Panel>
      <Panel title="Meeting behavior">
        <div className="formGrid">
          <label>Entry<div className="fieldDisplay">Automatic, no waiting room</div></label>
          <label>Participant Audio<div className="fieldDisplay">Muted on entry</div></label>
          <label>Screen Sharing<div className="fieldDisplay">Enabled automatically</div></label>
        </div>
      </Panel>
      <Panel title="Zoom">
        <div className="formGrid" style={{ marginBottom: 16 }}>
          <label>Meeting Number<input value={draft.zoom.meetingNumber} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, meetingNumber: e.target.value } })} /></label>
          <label>Passcode<input value={draft.zoom.passcode ?? ""} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, passcode: e.target.value } })} /></label>
          <label>Join URL<input value={draft.zoom.joinUrl ?? ""} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, joinUrl: e.target.value } })} /></label>
        </div>
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "1fr 1fr" }}>
          <label>Display Name<input value={draft.zoom.displayName} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, displayName: e.target.value } })} /></label>
          <label>Redirect URI<input value={draft.zoom.redirectUri ?? ""} onChange={(e) => update({ ...draft, zoom: { ...draft.zoom, redirectUri: e.target.value } })} /></label>
        </div>
      </Panel>
      <Panel title="Zoom Runtime">
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "1fr 1fr" }}>
          <div><div style={{ color: "rgba(23,24,15,0.5)", fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>Mode</div><div style={{ color: "#17180F", fontWeight: 800, fontSize: 19, marginBottom: 4 }}>{snapshot.zoom.mode}</div><div style={{ color: "rgba(23,24,15,0.45)", fontSize: 12.5 }}>env controlled</div></div>
          <div><div style={{ color: "rgba(23,24,15,0.5)", fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>SDK Arch</div><div style={{ color: "#17180F", fontWeight: 800, fontSize: 19, marginBottom: 4 }}>{snapshot.zoom.sdkArch}</div><div style={{ color: "rgba(23,24,15,0.45)", fontSize: 12.5 }}>Pi target is linux-arm64</div></div>
        </div>
      </Panel>
      <Panel title="Zoom Account">
        <div className="metricGrid compactMetrics">
          <Metric label="Authorized" value={snapshot.zoom.oauth.authorized ? "Yes" : "No"} detail={snapshot.zoom.oauth.expiresAt ? new Date(snapshot.zoom.oauth.expiresAt).toLocaleString() : "Device OAuth not completed"} />
          <Metric label="User" value={snapshot.zoom.oauth.user?.displayName ?? "Unknown"} detail={snapshot.zoom.oauth.user?.email ?? "No Zoom user stored"} />
        </div>
        {deviceAuth && (
          <div className="deviceAuth">
            <label>User Code<input value={deviceAuth.userCode} readOnly /></label>
            <a href={deviceAuth.verificationUriComplete} target="_blank" rel="noreferrer">Open Zoom Authorization</a>
            <small>Expires {new Date(deviceAuth.expiresAt).toLocaleTimeString()}</small>
          </div>
        )}
        {authMsg && <p className="inlineNotice">{authMsg}</p>}
        <div className="toolbar" style={{ marginTop: 12 }}>
          <button className="command outline" onClick={() => void startDeviceAuth()} disabled={!adminUnlocked || !snapshot.zoom.configured}><Settings size={16} /> Start Device OAuth</button>
          <button className="command outline" onClick={() => void pollAuth()} disabled={!adminUnlocked || !deviceAuth}><Save size={16} /> Poll Authorization</button>
          <button className="command outline" onClick={() => void refreshAuth()} disabled={!adminUnlocked || !snapshot.zoom.oauth.expiresAt}><Activity size={16} /> Refresh Token</button>
        </div>
      </Panel>
      <div className="toolbar">
        <button className="command" onClick={() => void saveDraft()} disabled={saving || !adminUnlocked || !dirty}>
          <Save size={16} /> {saving ? "Saving…" : dirty ? "Save Settings" : "Settings Saved"}
        </button>
      </div>
    </div>
  );
}

// ── Diagnostics ───────────────────────────────────────────────────────────────

function Diagnostics({ snapshot }: { snapshot: StudyBoxSnapshot }) {
  return (
    <div className="stack">
      <div className="metricGrid">
        <Metric label="CPU"         value={`${snapshot.metrics.cpuPercent}%`}                     detail="1-min load across cores" />
        <Metric label="Storage"     value={`${snapshot.metrics.ssdPercent}%`}                     detail="root filesystem used" />
        <Metric label="WiFi"        value={snapshot.metrics.wifiConnected ? "Connected" : "Offline"} detail={snapshot.settings.wifi.ssid || "Ethernet preferred"} green={snapshot.metrics.wifiConnected} />
        <Metric label="Temperature" value={`${snapshot.metrics.temperatureC}C`}                   detail="Pi thermal sensor" />
      </div>
      <div className="metricGrid">
        <Metric label="Zoom Mode" value={snapshot.zoom.mode}            detail={snapshot.zoom.configured ? "credentials loaded" : "credentials missing"} />
        <Metric label="SDK Arch"  value={snapshot.zoom.sdkArch}         detail="native Zoom target" />
        <Metric label="Webhook"   value={snapshot.zoom.webhookSecretConfigured ? "Configured" : "Missing"} detail="event verification token" green={snapshot.zoom.webhookSecretConfigured} />
        <Metric label="Runner"    value={snapshot.zoom.runnerAvailable ? "Available" : "Missing"} detail="Zoom meeting bridge" green={snapshot.zoom.runnerAvailable} />
        <Metric label="Screen Share" value={snapshot.meeting.screenSharePolicy === "all-participants" ? "All participants" : snapshot.meeting.screenSharePolicy === "error" ? "Policy error" : "Pending"} detail="Verified after Zoom connects" green={snapshot.meeting.screenSharePolicy === "all-participants"} />
        <Metric label="Backup"    value={`${snapshot.backup.pendingCount} pending`} detail={snapshot.backup.lastEvent ?? snapshot.backup.target} />
      </div>
      <div className="metricGrid">
        <Metric label="OLED"        value={snapshot.hardware.oled.health}             detail={`${snapshot.hardware.oled.mode} · ${snapshot.hardware.oled.currentPageTitle}`} green={snapshot.hardware.oled.health === "ready"} />
        <Metric label="Page Button" value={snapshot.hardware.pageButton.health}       detail={snapshot.hardware.pageButton.lastEvent ?? "Ready"} green={snapshot.hardware.pageButton.health === "ready"} />
        <Metric label="ZOOM RGB"   value={formatZoomButtonState(snapshot)} detail={`${snapshot.hardware.zoomLed.health} · ${snapshot.hardware.zoomLed.mode}`} green={zoomButtonState(snapshot) === "ready" || zoomButtonState(snapshot) === "live"} />
        <Metric label="REC RGB"    value={formatRecorderButtonState(snapshot)} detail={`${snapshot.hardware.recordingLed.health} · ${snapshot.hardware.recordingLed.mode}`} green={recorderButtonState(snapshot) === "ready" || recorderButtonState(snapshot) === "recording"} />
      </div>
      <Panel title="Audio Hardware">
        {snapshot.hardware.audio.mode === "mock"
          ? <p className="inlineNotice">Audio hardware is simulated in development mode.</p>
          : snapshot.hardware.audio.health !== "ready"
          ? <p className="inlineNotice">Audio routing hardware controls are not implemented yet. The DJI recording input is monitored separately.</p>
          : (
            <div className="stack" style={{ gap: 10 }}>
              {snapshot.hardware.audio.devices.length === 0
                ? <div style={{ background: "#F7F6F1", borderRadius: 8, padding: "14px 16px", color: "rgba(23,24,15,0.4)", fontSize: 13 }}>No audio devices</div>
                : snapshot.hardware.audio.devices.map((d) => (
                  <div key={d.id} className="hwRouteRow">
                    <div>
                      <div className="name">{d.label}</div>
                      <div className={`status ${d.connected ? "connected" : "disconnected"}`}>{d.role} · {d.connected ? "connected" : "disconnected"}</div>
                      {d.levelPercent !== undefined && <div style={{ color: "rgba(23,24,15,0.5)", fontSize: 12 }}>Level {d.levelPercent}%</div>}
                      {d.error && <div style={{ color: "#D64545", fontWeight: 700, fontSize: 12 }}>{d.error}</div>}
                    </div>
                  </div>
                ))}
            </div>
          )}
      </Panel>
    </div>
  );
}

// ── Logs ──────────────────────────────────────────────────────────────────────

function Logs({ logs }: { logs: LogEntry[] }) {
  return (
    <div className="panel">
      <h2>Logs</h2>
      <div className="stack" style={{ gap: 10 }}>
        {logs.length === 0
          ? <div style={{ background: "#F7F6F1", borderRadius: 8, padding: "14px 16px", color: "rgba(23,24,15,0.4)", fontSize: 13 }}>No logs yet</div>
          : logs.map((log) => (
            <div key={log.id} style={{ background: "#F7F6F1", borderRadius: 8, padding: "14px 16px" }}>
              <div className="logHeader">
                <strong>{log.message}</strong>
                {log.result && <em className={`logResult${log.result === "failure" ? " failure" : ""}`}>{log.result}</em>}
              </div>
              <div style={{ color: "rgba(23,24,15,0.45)", fontSize: 12, marginTop: 3 }}>
                {new Date(log.timestamp).toLocaleTimeString()} · {log.source}{log.actor ? ` · ${log.actor}` : ""}{log.action ? ` · ${log.action}` : ""}
              </div>
              {log.details && <div style={{ color: "rgba(23,24,15,0.45)", fontSize: 12 }}>{formatLogDetails(log.details)}</div>}
            </div>
          ))}
      </div>
    </div>
  );
}

// ── Network ───────────────────────────────────────────────────────────────────

function NetworkView({ snapshot, adminUnlocked, setError, lockAdmin }: { snapshot: StudyBoxSnapshot; adminUnlocked: boolean; setError: (e?: string) => void; lockAdmin: () => void }) {
  const [networks, setNetworks] = useState<import("@studybox/shared").WifiNetwork[]>([]);
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [scanning, setScanning] = useState(false);
  const [connecting, setConnecting] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [manualSsid, setManualSsid] = useState("");
  const [manualPassword, setManualPassword] = useState("");
  const [wifiStatus, setWifiStatus] = useState<Awaited<ReturnType<typeof getWifiStatus>>>();
  const host = window.location.host || "localhost:5173";
  const hostname = window.location.hostname;
  const publicAccess = window.location.protocol === "https:" && !["localhost", "127.0.0.1"].includes(hostname);
  const tunnelHostname = snapshot.settings.cloudflare.hostname || (publicAccess ? hostname : "");
  const setupHotspot = wifiStatus?.mode === "setup";

  useEffect(() => {
    let cancelled = false;
    const load = () => void getWifiStatus().then((status) => { if (!cancelled) setWifiStatus(status); }).catch(() => undefined);
    load();
    const timer = window.setInterval(load, 5_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (adminUnlocked && networks.length === 0) void scan();
    // Scan once when the page is unlocked; later scans are manual.
  }, [adminUnlocked]);

  async function scan() {
    if (!adminUnlocked) { setError("Enter the admin PIN before scanning for Wi-Fi networks."); return; }
    setScanning(true);
    try { setNetworks(await scanWifiNetworks()); setError(undefined); }
    catch (caught) { if (isAdminAuthError(caught)) lockAdmin(); setError(caught instanceof Error ? caught.message : "Wi-Fi scan failed"); }
    finally { setScanning(false); }
  }

  async function connect(ssid: string, password: string) {
    if (!adminUnlocked) { setError("Enter the admin PIN before adding a Wi-Fi network."); return; }
    if (!ssid.trim()) { setError("Enter the Wi-Fi network name."); return; }
    if (password.length > 0 && password.length < 8) { setError("Wi-Fi passwords are at least 8 characters."); return; }
    setConnecting(ssid);
    try {
      const result = await connectWifi(ssid, password);
      setNotice(result.message);
      setError(undefined);
    }
    catch (caught) { if (isAdminAuthError(caught)) lockAdmin(); setError(caught instanceof Error ? caught.message : "Wi-Fi connection failed"); }
    finally { setConnecting(undefined); }
  }

  return (
    <div className="stack">
      <div className="metricGrid">
        <Metric label="WiFi"   value={wifiStatus?.mode === "connected" && wifiStatus.ssid ? wifiStatus.ssid : setupHotspot ? "Setup hotspot" : snapshot.settings.wifi.configured ? snapshot.settings.wifi.ssid : "Not configured"} detail={setupHotspot ? "Waiting for a network" : snapshot.metrics.wifiConnected ? "Connected" : "Offline"} green={snapshot.metrics.wifiConnected && !setupHotspot} />
        <Metric label="Tunnel" value={tunnelHostname ? "Available" : "Not configured"} detail={tunnelHostname || "No public hostname detected"} green={Boolean(tunnelHostname)} />
        <Metric label="Access" value={publicAccess ? "Public" : "Local"} detail={host} />
        <Metric label="API"    value="Online" detail={`${window.location.origin}/api`} green />
      </div>
      {wifiStatus?.error && <div className="errorBanner" role="alert">{wifiStatus.error}</div>}
      {notice && <div className="mutedText" role="status">{notice}</div>}
      <Panel title="Available Wi-Fi networks">
        <div className="wifiToolbar">
          <span className="mutedText">{setupHotspot
            ? "StudyBox is in setup mode. Pick this location's Wi-Fi and enter its password. These networks were found just before setup mode started."
            : "Add a network to StudyBox's saved connections. It reconnects to saved networks automatically."}</span>
          <button className="command" onClick={() => void scan()} disabled={scanning || !adminUnlocked}>{scanning ? "Scanning..." : setupHotspot ? "Refresh list" : "Scan"}</button>
        </div>
        {networks.length === 0
          ? <div className="mutedText">{adminUnlocked ? "No networks found yet. Scan, or type the network name below." : "Enter the admin PIN to see nearby networks."}</div>
          : <div className="wifiNetworkList">{networks.map((network) => <div className="wifiNetworkRow" key={network.ssid}>
            <div><strong>{network.ssid}</strong><small>{network.security} · {network.signalPercent}% signal{network.inUse ? " · connected" : ""}</small></div>
            <div className="wifiConnectControls"><input type="password" aria-label={`Password for ${network.ssid}`} placeholder={network.security === "Open" ? "No password" : "Password"} value={passwords[network.ssid] ?? ""} onChange={(event) => setPasswords((current) => ({ ...current, [network.ssid]: event.target.value }))} /><button className="command" onClick={() => void connect(network.ssid, passwords[network.ssid] ?? "")} disabled={connecting === network.ssid || !adminUnlocked}>{connecting === network.ssid ? "Saving..." : "Add"}</button></div>
          </div>)}</div>}
        <div className="wifiNetworkRow">
          <div><strong>Other network</strong><small>Names are case-sensitive; StudyBox fixes the case if the network is nearby.</small></div>
          <div className="wifiConnectControls">
            <input aria-label="Wi-Fi network name" placeholder="Network name" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={manualSsid} onChange={(event) => setManualSsid(event.target.value)} />
            <input type="password" aria-label="Wi-Fi password" placeholder="Password" value={manualPassword} onChange={(event) => setManualPassword(event.target.value)} />
            <button className="command" onClick={() => void connect(manualSsid.trim(), manualPassword)} disabled={!adminUnlocked || !manualSsid.trim() || connecting === manualSsid.trim()}>{connecting === manualSsid.trim() ? "Saving..." : "Add"}</button>
          </div>
        </div>
      </Panel>
    </div>
  );
}

// ── Wi-Fi setup (phone on the StudyBox-Setup hotspot) ─────────────────────────
// Reached from the step-2 QR code on the StudyBox screen or the phone's sign-in
// pop-up. No PIN: only a phone standing at the box, on its hotspot, can open it.

function WifiSetupPage() {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getWifiStatus>>>();
  const [networks, setNetworks] = useState<import("@studybox/shared").WifiNetwork[]>();
  const [selected, setSelected] = useState("");
  const [otherName, setOtherName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const ssid = selected === "__other" ? otherName.trim() : selected;
  const iPhone = /iPhone|iPad/.test(navigator.userAgent);

  useEffect(() => {
    // Tell the hotspot this phone has reached setup, so the phone keeps the
    // connection (instead of treating it as an unfinished hotel sign-in).
    void fetch(`http://${window.location.hostname}/studybox-release`, { mode: "no-cors", cache: "no-store" }).catch(() => undefined);
    let cancelled = false;
    const load = () => void getWifiStatus().then((value) => { if (!cancelled) setStatus(value); }).catch(() => undefined);
    load();
    const timer = window.setInterval(load, 4_000);
    void scanWifiNetworks()
      // Nothing pre-selected: the strongest network is not always this home's.
      .then((list) => { if (!cancelled) setNetworks(list); })
      .catch((caught) => { if (!cancelled) { setNetworks([]); setProblem(caught instanceof Error ? caught.message : "Could not list networks"); } });
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ssid) { setProblem("Pick the Wi-Fi network."); return; }
    if (password.length > 0 && password.length < 8) { setProblem("Wi-Fi passwords are at least 8 characters."); return; }
    setSending(true);
    setProblem(undefined);
    try {
      const result = await connectWifi(ssid, password);
      setSent(result.ssid);
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "StudyBox could not save that network");
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <main className="setupPage">
        <h1>Connecting to {sent}</h1>
        <p className="setupLead">That's it. Watch the StudyBox screen.</p>
        <ul>
          <li><strong>WIFI CONNECTED</strong> and three purple blinks: you're done.</li>
          <li>Back to <strong>STEP 1</strong> with a problem shown: scan the QR codes again and fix the password.</li>
        </ul>
        <p><strong>Closing this window:</strong> tap <strong>Done</strong> or <strong>✕</strong>. If your phone asks, choose <strong>Dismiss</strong>. Any choice is fine; StudyBox has already turned its setup network off, and your phone goes back to its usual Wi-Fi.</p>
      </main>
    );
  }

  return (
    <main className="setupPage">
      <h1>StudyBox Wi-Fi</h1>
      <p className="setupLead">Connect StudyBox to this home's Wi-Fi.</p>
      {status?.error && <div className="setupProblem" role="alert">{status.error}</div>}
      {status && status.mode !== "setup" && <div className="setupNote">StudyBox is already {status.mode === "connected" ? `connected${status.ssid ? ` to ${status.ssid}` : ""}` : "connecting"}.</div>}
      <form onSubmit={(event) => void submit(event)}>
        <label className="setupLabel" htmlFor="setupNetwork">1. Wi-Fi network</label>
        {networks === undefined
          ? <p className="setupNote">Finding nearby networks…</p>
          : <select id="setupNetwork" className="setupInput" value={selected} onChange={(event) => setSelected(event.target.value)}>
              <option value="" disabled>Choose a network</option>
              {networks.map((network) => <option key={network.ssid} value={network.ssid}>{network.ssid}{network.security === "Open" ? " (no password)" : ""}</option>)}
              <option value="__other">Other (type the name)</option>
            </select>}
        {selected === "__other" && <input className="setupInput" aria-label="Wi-Fi network name" placeholder="Network name (capitals matter)" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={otherName} onChange={(event) => setOtherName(event.target.value)} />}

        <label className="setupLabel" htmlFor="setupPassword">2. Wi-Fi password</label>
        {iPhone && <p className="setupTip">Tip: if this phone is already on the home's Wi-Fi, copy it from <strong>Settings → Wi-Fi → ⓘ → Password</strong> and paste it here.</p>}
        <input id="setupPassword" className="setupInput" type={showPassword ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Password (capitals matter)" value={password} onChange={(event) => setPassword(event.target.value)} />
        <label className="setupCheck"><input type="checkbox" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} /> Show password</label>

        {problem && <div className="setupProblem" role="alert">{problem}</div>}
        <button className="setupButton" disabled={sending || !ssid}>{sending ? "Sending…" : "3. Connect StudyBox"}</button>
      </form>
    </main>
  );
}

// ── Admin unlock ──────────────────────────────────────────────────────────────

function AdminUnlock({ session, unlock, lock }: { session?: AdminSession; unlock: (pin: string) => Promise<void>; lock: () => void }) {
  const [pin, setPin] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const active = isAdminSessionActive(session);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setUnlocking(true);
    try { await unlock(pin); setPin(""); } finally { setUnlocking(false); }
  }

  if (active && session) {
    return (
      <div className="adminBadge">
        <ShieldCheck size={15} />
        <span>Admin until {new Date(session.expiresAt).toLocaleTimeString()}</span>
        <button onClick={lock}>Lock</button>
      </div>
    );
  }

  return (
    <form className="adminUnlock" onSubmit={(e) => void submit(e)}>
      <input aria-label="Admin PIN" inputMode="numeric" placeholder="Admin PIN" type="password" value={pin} onChange={(e) => setPin(e.target.value)} />
      <button disabled={unlocking || pin.trim().length === 0}>{unlocking ? "…" : "Unlock"}</button>
    </form>
  );
}

// ── OLED panel ────────────────────────────────────────────────────────────────

function OledPanel({ snapshot, run, pendingAction }: { snapshot: StudyBoxSnapshot; run: (path: string, body?: unknown) => Promise<void>; pendingAction?: string }) {
  const currentPage = useMemo(
    () => snapshot.oled.pages.find((p) => p.id === snapshot.oled.currentPageId) ?? snapshot.oled.pages[0],
    [snapshot]
  );
  return (
    <div className="oledCard">
      <div className="oledCardHeader">
        <h2>Device OLED</h2>
        <div className="oledLive">
          <span className="oledLiveDot" />
          Live
        </div>
      </div>
      <div className="oledBezel">
        <div className="oledScreen">
          <div className="oledScanlines" />
          <div className="oledRow">
            <span className="oledTitle">{currentPage.title}</span>
          </div>
          {currentPage.lines.map((line, i) => (
            i === 0 && currentPage.id === "home"
              ? <div key={`${line}-${i}`} className="oledReady oledHomeBrand">{line}</div>
              : i === 0 && currentPage.id === "system"
              ? <div key={`${line}-${i}`} className="oledReady oledCenteredLine">{line}</div>
              : i === 0
              ? <div key={line} className="oledReady">{line}</div>
              : i === 1
              ? <div key={`${line}-${i}`} className="oledLabel">{line}</div>
              : <div key={`${line}-${i}`} className="oledValue">{line}</div>
          ))}
          {currentPage.id === "system" && <img className="oledPiLogo" src="/raspberrylogo.png" alt="" />}
        </div>
      </div>
      <div className="oledCaption">mirrors the physical StudyBox display</div>
      <div className="oledButtons">
        <button onClick={() => run("/api/buttons/page")} disabled={Boolean(pendingAction)}>{pendingAction === "/api/buttons/page" ? "WORKING…" : "PAGE"}</button>
        <button onClick={() => run("/api/buttons/zoom")} disabled={Boolean(pendingAction)}>{pendingAction === "/api/buttons/zoom" ? "WORKING…" : "ZOOM"}</button>
        <button onClick={() => run("/api/buttons/recording")} disabled={Boolean(pendingAction)}>{pendingAction === "/api/buttons/recording" ? "WORKING…" : "REC"}</button>
      </div>
    </div>
  );
}

// ── LED panel ─────────────────────────────────────────────────────────────────

function LedPanel({ snapshot }: { snapshot: StudyBoxSnapshot }) {
  const zoomState = zoomButtonState(snapshot);
  const recState = recorderButtonState(snapshot);
  return (
    <div className="ledCard">
      <h2>Button Status</h2>
      <div className="ledRows">
        <div className={`ledRow${zoomState === "unavailable" ? " muted" : ""}`}><span className={`led ${zoomButtonColor(zoomState)}`} />ZOOM {formatZoomButtonState(snapshot)}</div>
        <div className={`ledRow${recState === "unavailable" ? " muted" : ""}`}><span className={`led ${recButtonColor(recState)}`} />REC {formatRecorderButtonState(snapshot)}</div>
      </div>
      <div className="ledFooter">
        <img className="ledPiLogo" src="/raspberrylogo.png" alt="" />
        RGB status rings · DJI Mic Receiver
      </div>
    </div>
  );
}

// ── Primitives ────────────────────────────────────────────────────────────────

function Panel({ title, children, sm }: { title: string; children: React.ReactNode; sm?: boolean }) {
  return (
    <section className="panel">
      <h2 className={sm ? "sm" : undefined}>{title}</h2>
      {children}
    </section>
  );
}

function Metric({ label, value, detail, accent, gray, green }: { label: string; value: string; detail: string; accent?: boolean; gray?: boolean; green?: boolean }) {
  const valueColor = gray ? "#9AA098" : green ? "#2E9E5B" : "#17180F";
  return (
    <div className={`metric${accent ? " nextMeeting" : ""}`}>
      <span>{label}</span>
      <strong style={{ color: valueColor }}>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function EmptyList({ children, empty }: { children: React.ReactNode; empty: string }) {
  const hasItems = Array.isArray(children) ? children.filter(Boolean).length > 0 : Boolean(children);
  return (
    <div className="list">
      {hasItems ? children : <div style={{ background: "#F7F6F1", borderRadius: 8, padding: 14, color: "rgba(23,24,15,0.4)", fontSize: 13 }}>{empty}</div>}
    </div>
  );
}

function ListRow({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, background: "#F7F6F1", borderRadius: 8, padding: "14px 16px", marginBottom: 10 }}>
      {children}
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  return <span className={`statusPill ${status}`}>{status === "meeting-live" ? "Meeting Live" : status}</span>;
}

function ViewerPresence({ presence }: { presence: StudyBoxSnapshot["presence"] }) {
  const count = presence.activeViewerCount;
  return (
    <span className={`viewerPresence${count > 1 ? " active" : ""}`} title={`${count} admin screen${count !== 1 ? "s" : ""} active`}>
      <Eye size={14} /> {count}
    </span>
  );
}

function AudioReadiness({ podcast }: { podcast: StudyBoxSnapshot["podcast"] }) {
  const ready = podcast.audioReady === true;
  return (
    <span className={`audioReadiness${ready ? "" : " missing"}`} title={podcast.audioLastEvent ?? "DJI microphone status unknown"}>
      <span className="dot" />
      {ready ? "DJI Mic ready" : "Mic offline"}
    </span>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function isRecordingActive(snapshot: StudyBoxSnapshot) {
  return snapshot.podcast.status === "recording" || snapshot.podcast.status === "paused" || snapshot.podcast.status === "waitingForAudio" || (snapshot.podcast.status === "error" && Boolean(snapshot.podcast.activeRecording));
}

function statusCopy(snapshot: StudyBoxSnapshot): string {
  if (snapshot.podcast.audioReady !== true && snapshot.meeting.status !== "live") return "Audio is not ready; recording will wait";
  if (snapshot.systemStatus === "attention") return "Waiting room or raised hand needs attention";
  if (snapshot.meeting.status === "live") return "Meeting is live";
  return "Ready for the next scheduled study";
}

function getZoomJoinUrl(snapshot: StudyBoxSnapshot): string | undefined {
  const url = snapshot.settings.zoom.joinUrl?.trim();
  if (url) return url;
  const num = snapshot.settings.zoom.meetingNumber.replace(/\D/g, "");
  return num ? `https://zoom.us/j/${num}` : undefined;
}

function isZoomHostConnected(snapshot: StudyBoxSnapshot) {
  return snapshot.meeting.status === "live" && snapshot.zoom.mode === "runner" && snapshot.zoom.runnerAvailable;
}

function meetingPrimaryAction(snapshot: StudyBoxSnapshot): string {
  if (snapshot.meeting.status === "live") return snapshot.zoom.mode === "runner" && snapshot.zoom.runnerAvailable ? "End Zoom Meeting" : "End Local Session";
  return snapshot.zoom.mode === "runner" && snapshot.zoom.runnerAvailable ? "Start Zoom Meeting" : "Start Local Session";
}

function commandCopy(path: string): string {
  if (path === "/api/meeting/start") return "Starting meeting…";
  if (path === "/api/meeting/end") return "Ending meeting…";
  if (path === "/api/podcast/start") return "Starting recording…";
  if (path === "/api/podcast/stop") return "Finishing recording…";
  if (path === "/api/podcast/pause") return "Pausing recording…";
  if (path === "/api/podcast/resume") return "Resuming recording…";
  if (path === "/api/buttons/page") return "Changing OLED page…";
  if (path === "/api/buttons/zoom") return "Updating Zoom…";
  if (path === "/api/buttons/recording") return "Updating recording…";
  return "Working…";
}

function zoomButtonState(snapshot: StudyBoxSnapshot): ZoomButtonState {
  if (!snapshot.zoom.configured || !snapshot.zoom.runnerAvailable) return "unavailable";
  if (snapshot.meeting.status === "live") {
    return snapshot.meeting.waitingRoom.length > 0 || snapshot.meeting.raisedHands.length > 0 ? "attention" : "live";
  }
  if (snapshot.meeting.reconnecting || snapshot.meeting.status === "error") return "error";
  return "ready";
}

function recorderButtonState(snapshot: StudyBoxSnapshot): RecorderButtonState {
  if (snapshot.podcast.status === "recording") return "recording";
  if (snapshot.podcast.status === "paused") return "paused";
  if (snapshot.podcast.status === "error" || snapshot.podcast.status === "waitingForAudio") return "error";
  return snapshot.podcast.audioReady === true ? "ready" : "unavailable";
}

function formatZoomButtonState(snapshot: StudyBoxSnapshot): string {
  if (snapshot.meeting.reconnecting) return snapshot.meeting.reconnectAttempt
    ? `Rejoining (${snapshot.meeting.reconnectAttempt})`
    : "Rejoining";
  return {
    unavailable: "Unavailable",
    ready: "Ready",
    live: "Live",
    attention: "Attention",
    error: "Error"
  }[zoomButtonState(snapshot)];
}

function formatRecorderButtonState(snapshot: StudyBoxSnapshot): string {
  return {
    unavailable: "Unavailable",
    ready: "Ready",
    recording: "Recording",
    paused: "Paused",
    error: "Audio Error"
  }[recorderButtonState(snapshot)];
}

function zoomButtonColor(state: ReturnType<typeof zoomButtonState>): string {
  if (state === "live") return "blue";
  if (state === "attention") return "yellow";
  if (state === "error") return "orange";
  if (state === "ready") return "blue";
  return "off";
}

function recButtonColor(state: ReturnType<typeof recorderButtonState>): string {
  if (state === "recording" || state === "paused" || state === "error") return "red";
  if (state === "ready") return "green";
  return "off";
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600).toString().padStart(2, "0");
  const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, "0");
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function formatBytes(bytes: number): string { return `${(bytes / 1_000_000).toFixed(1)} MB`; }

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function getRecordingAsset(recording: Recording, kind: RecordingAssetKind): NonNullable<Recording["assets"]>[number] | undefined {
  const asset = recording.assets?.find((a) => a.kind === kind);
  if (asset) return asset;
  if (kind === "audio" && recording.downloadFileName) {
    return { kind: "audio", label: "Room audio", status: "available", fileName: recording.downloadFileName, mimeType: recording.downloadMimeType ?? "audio/wav", sizeBytes: recording.sizeBytes, availableUntil: recording.expiresAt };
  }
  return undefined;
}

function formatLogDetails(details: Record<string, string | number | boolean | undefined>): string {
  return Object.entries(details).filter((e): e is [string, string|number|boolean] => e[1] !== undefined).map(([k, v]) => `${k}: ${v}`).join(" · ");
}

function isAdminSessionActive(session?: AdminSession): boolean {
  return Boolean(session?.token && Date.parse(session.expiresAt) > Date.now());
}

function isAdminAuthError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

function readStoredAdminSession(): AdminSession | undefined {
  const stored = window.localStorage.getItem(adminSessionStorageKey);
  if (!stored) return undefined;
  try {
    const s = JSON.parse(stored) as AdminSession;
    if (isAdminSessionActive(s)) return s;
  } catch { /* ignore */ }
  window.localStorage.removeItem(adminSessionStorageKey);
  return undefined;
}

function readStoredPublicParticipant(): Participant | undefined {
  const stored = window.localStorage.getItem(publicJoinStorageKey);
  if (!stored) return undefined;
  try { return JSON.parse(stored) as Participant; }
  catch { window.localStorage.removeItem(publicJoinStorageKey); return undefined; }
}

function readOrCreateDashboardViewerId(): string {
  const stored = window.sessionStorage.getItem(dashboardViewerStorageKey);
  if (stored) return stored;
  const id = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `viewer-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.sessionStorage.setItem(dashboardViewerStorageKey, id);
  return id;
}
