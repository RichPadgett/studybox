export type SystemStatus = "booting" | "ready" | "meeting-live" | "attention" | "error" | "wifi-setup";

export type LedColor = "green" | "blue" | "yellow" | "red" | "purple" | "white" | "off";

export type RecLedState = "solid" | "blinking" | "off";
export type ZoomLedState = "off" | "solid" | "slowBlink" | "fastBlink";
export type ZoomButtonState = "unavailable" | "ready" | "live" | "attention" | "error";
export type RecorderButtonState = "unavailable" | "ready" | "recording" | "paused" | "error";

export type ParticipantStatus = "joined" | "waiting" | "raised-hand";

export type ParticipantAudioState = "muted" | "allowed-to-speak" | "speaking";

export type MeetingModerationMode = "moderated" | "open" | "trusted-speakers";

export interface Participant {
  id: string;
  displayName: string;
  status: ParticipantStatus;
  role?: "host" | "cohost";
  audioState?: ParticipantAudioState;
  includedInPodcast?: boolean;
  trustedSpeaker?: boolean;
  joinedAt?: string;
  /** When this person asked for the Zoom link on the StudyBox join page. */
  requestedAt?: string;
}

export interface MeetingState {
  status: "idle" | "starting" | "live" | "ending" | "error";
  title: string;
  moderationMode: MeetingModerationMode;
  meetingId?: string;
  startedAt?: string;
  participants: Participant[];
  lobbyRequests: Participant[];
  waitingRoom: Participant[];
  raisedHands: Participant[];
  activeSpeaker?: Participant;
  reconnecting?: boolean;
  reconnectAttempt?: number;
  sdkStatus?: string;
  sdkResult?: number;
  /** "pending-host": joined but host is still held elsewhere; StudyBox is reclaiming it. */
  screenSharePolicy?: "all-participants" | "pending-host" | "error" | "unknown";
  lastEvent?: string;
}

export interface Recording {
  id: string;
  title: string;
  startedAt: string;
  endedAt?: string;
  durationSeconds: number;
  sizeBytes: number;
  downloadFileName?: string;
  downloadMimeType?: string;
  filePath?: string;
  expiresAt?: string;
  assets?: RecordingAsset[];
}

export type RecordingAssetKind = "audio" | "zoom";

export type RecordingAssetStatus = "available" | "pending" | "expired" | "missing";

export interface RecordingAsset {
  kind: RecordingAssetKind;
  label: string;
  status: RecordingAssetStatus;
  fileName?: string;
  mimeType?: string;
  filePath?: string;
  sizeBytes?: number;
  availableUntil?: string;
  archiveProvider?: "s3";
  archiveBucket?: string;
  archiveKey?: string;
  archiveEndpoint?: string;
  archiveSha256?: string;
  archiveEtag?: string;
}

export interface RecordingDownload {
  recording: Recording;
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

export interface BackupFileSource {
  filePath: string;
  fileName: string;
  mimeType: string;
}

export interface PodcastState {
  status: "idle" | "recording" | "paused" | "waitingForAudio" | "stopping" | "error";
  audioReady?: boolean;
  audioLastCheckedAt?: string;
  audioLastEvent?: string;
  audioFailureCount?: number;
  audioCaptureDevice?: string;
  audioRecorderPid?: number;
  audioProbeLastResult?: string;
  activeRecording?: Recording;
  elapsedSeconds: number;
  recordings: Recording[];
  lastEvent?: string;
  recoveredFinalization?: boolean;
  recoveredRecordingIds?: string[];
}

export type OledPageId = "home" | "meeting" | "podcast" | "screenShare" | "recordingStop" | "system" | "wifiSetup" | "screensaver";

export interface OledPage {
  id: OledPageId;
  title: string;
  lines: string[];
  actionLabel?: string;
}

export interface SystemMetrics {
  cpuPercent: number;
  ssdPercent: number;
  wifiConnected: boolean;
  /** Wi-Fi supervisor state: "setup" while the StudyBox-Setup hotspot is open. */
  wifiMode?: "searching" | "setup" | "trying" | "connected" | "unknown";
  /** True while the StudyBox-Setup hotspot is open. */
  wifiSetupMode?: boolean;
  /** Network being joined (trying) or joined (connected). */
  wifiSsid?: string;
  /** Why the last network failed to connect, from the Wi-Fi supervisor. */
  wifiSetupError?: string;
  /** A phone has joined the setup hotspot (screen moves to step 2). */
  wifiSetupPhoneJoined?: boolean;
  /** A phone has opened the setup page (screen moves to step 3). */
  wifiSetupPageOpened?: boolean;
  /** Scheduled study shown on the OLED home page, e.g. "SAT 12:00 PM". */
  nextMeeting?: string;
  temperatureC: number;
}

export type HardwareMode = "mock" | "raspberryPi";
export type HardwareHealth = "ready" | "missing" | "error";

export interface HardwareComponentStatus {
  mode: HardwareMode;
  health: HardwareHealth;
  connected: boolean;
  lastEvent?: string;
  error?: string;
}

export interface ButtonHardwareStatus extends HardwareComponentStatus {
  label: "PAGE" | "ACTION";
  lastPressedAt?: string;
}

export interface AudioHardwareDeviceStatus {
  id: string;
  label: string;
  role: "teacher-mic" | "audience-mic" | "speaker-output" | "mixed-bus" | "zoom-output" | "recording-output" | "remote-audio" | "approved-remote-speaker";
  connected: boolean;
  levelPercent?: number;
  muted?: boolean;
  includedInPodcast?: boolean;
  error?: string;
}

export interface AudioDeviceOption {
  id: string;
  label: string;
  kind: "input" | "output" | "virtual";
  connected: boolean;
}

export interface AudioServiceState extends HardwareComponentStatus {
  inputDevices: AudioDeviceOption[];
  outputDevices: AudioDeviceOption[];
  selectedTeacherInputDeviceId: string;
  selectedAudienceInputDeviceId: string;
  selectedSpeakerOutputDeviceId: string;
  devices: AudioHardwareDeviceStatus[];
  mixedLevelPercent: number;
}

export interface HardwareState {
  oled: HardwareComponentStatus & {
    currentPageId: OledPageId;
    currentPageTitle: string;
  };
  pageButton: ButtonHardwareStatus;
  actionButton: ButtonHardwareStatus & {
    ringColor: LedColor;
    ringMode: "solid" | "pulsing" | "off";
  };
  recordingLed: HardwareComponentStatus & {
    state: RecLedState;
  };
  zoomLed: HardwareComponentStatus & {
    state: ZoomLedState;
  };
  audio: AudioServiceState;
}

export interface MeetingSchedule {
  dayOfWeek: "Sunday" | "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday";
  time: string;
  timezone: string;
  autoStartMeeting: boolean;
}

export interface MeetingModerationSettings {
  mode: MeetingModerationMode;
  joinMuted: boolean;
  raiseHandRequired: boolean;
  assistantApprovesSpeakers: boolean;
  includeApprovedRemoteSpeakersInPodcast: boolean;
}

export interface ZoomSettings {
  meetingNumber: string;
  passcode?: string;
  joinUrl?: string;
  /** Used instead of the real meeting while testMode is on, so nobody can join a test by accident. */
  testMeetingNumber?: string;
  testPasscode?: string;
  testJoinUrl?: string;
  displayName: string;
  clientIdConfigured?: boolean;
  sdkSecretConfigured: boolean;
  webhookSecretConfigured?: boolean;
  redirectUri?: string;
  deviceOAuthEnabled?: boolean;
}

export interface AudioSettings {
  inputDevice: string;
  gain: number;
  monitorEnabled: boolean;
}

export interface CloudflareSettings {
  tunnelEnabled: boolean;
  hostname: string;
}

export interface OledSettings {
  brightness: number;
  rotate180: boolean;
}

export interface WifiSettings {
  ssid: string;
  configured: boolean;
}

export interface WifiNetwork {
  ssid: string;
  signalPercent: number;
  security: string;
  inUse: boolean;
}

export interface StudyBoxSettings {
  testMode: boolean;
  schedule: MeetingSchedule;
  moderation: MeetingModerationSettings;
  zoom: ZoomSettings;
  audio: AudioSettings;
  wifi: WifiSettings;
  cloudflare: CloudflareSettings;
  oled: OledSettings;
}

export type LogSource = "system" | "web" | "button" | "meeting" | "podcast" | "backup" | "hal" | "scheduler" | "zoom-webhook" | "zoom-runner" | "calendar-events";
export type LogLevel = "info" | "warn" | "error";
export type LogResult = "success" | "failure";

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: LogSource;
  message: string;
  action?: string;
  actor?: string;
  result?: LogResult;
  details?: Record<string, string | number | boolean | undefined>;
}

export interface StudyBoxSnapshot {
  systemStatus: SystemStatus;
  meeting: MeetingState;
  zoom: ZoomRuntimeStatus;
  cloudRecording: ZoomCloudRecordingStatus;
  podcast: PodcastState;
  backup: BackupSyncState;
  library: TranscriptLibraryState;
  hardware: HardwareState;
  oled: {
    currentPageId: OledPageId;
    pages: OledPage[];
  };
  metrics: SystemMetrics;
  presence: DashboardPresence;
  settings: StudyBoxSettings;
  logs: LogEntry[];
}

export interface ZoomCloudRecordingStatus {
  pending: number;
  processing: number;
  failed: number;
  completed: number;
  lastEvent?: string;
  lastError?: string;
}

export type TranscriptJobStatus = "queued" | "chunking" | "transcribing" | "analyzing" | "completed" | "failed";

export interface TranscriptMarker {
  timestampSeconds: number;
  label: string;
  scripture?: string;
  kind?: "major" | "minor";
}

export type TranscriptEntityType = "person" | "place" | "event" | "topic" | "scripture" | "organization" | "term";

export interface TranscriptEntity {
  id: string;
  canonicalName: string;
  type: TranscriptEntityType;
  aliases: string[];
}

export interface TranscriptEntityOccurrence {
  entityId: string;
  recordingId: string;
  chunkId: string;
  timestampSeconds: number;
  quote: string;
  confidence: number;
  source: "transcript" | "ai" | "human";
}

export interface TranscriptEntityRelationship {
  fromEntityId: string;
  toEntityId: string;
  relationship: "mentions" | "explains" | "contrastsWith" | "connectedTo" | "quotes" | "interprets" | "contextFor";
  recordingId: string;
  chunkId: string;
  evidence: string;
  confidence: number;
  source: "ai" | "human";
}

export interface TranscriptChunk {
  id: string;
  fileUuid: string;
  index: number;
  startSeconds: number;
  endSeconds?: number;
  audioFileName: string;
  text?: string;
  status: "pending" | "transcribed" | "failed";
  error?: string;
}

export interface TranscriptDocument {
  recordingId: string;
  recordingUuid: string;
  sourceFileUuid: string;
  sourceFileSha256: string;
  sourceFileName?: string;
  title?: string;
  description?: string;
  markers: TranscriptMarker[];
  fullTextPath: string;
  chunks: TranscriptChunk[];
  chunkCount?: number;
  entities?: TranscriptEntity[];
  occurrences?: TranscriptEntityOccurrence[];
  relationships?: TranscriptEntityRelationship[];
  status: TranscriptJobStatus;
  recordedAt?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export interface TranscriptJob {
  id: string;
  recordingId: string;
  recordingTitle: string;
  status: TranscriptJobStatus;
  progressPercent: number;
  currentChunk?: number;
  chunkCount?: number;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export interface TranscriptLibraryState {
  enabled: boolean;
  rootDir: string;
  jobs: TranscriptJob[];
  documents: TranscriptDocument[];
  lastEvent?: string;
}

export interface TranscriptDocumentPage {
  total: number;
  offset: number;
  limit: number;
  documents: TranscriptDocument[];
}

export interface TranscriptSearchResult {
  recordingId: string;
  recordingTitle: string;
  startedAt?: string;
  timestampSeconds: number;
  timestampLabel: string;
  snippet: string;
  scripture?: string;
}

export interface DashboardPresence {
  activeViewerCount: number;
  currentViewerId?: string;
  lastSeenAt?: string;
}

export interface ZoomRuntimeStatus {
  mode: "mock" | "runner";
  configured: boolean;
  clientIdConfigured: boolean;
  clientSecretConfigured: boolean;
  webhookSecretConfigured: boolean;
  redirectUri?: string;
  runnerPath?: string;
  runnerAvailable: boolean;
  sdkArch: "linux-arm64" | "linux-x86_64" | "unknown";
  oauth: ZoomOAuthStatus;
  lastError?: string;
}

export interface ZoomOAuthStatus {
  authorized: boolean;
  expiresAt?: string;
  scopes?: string[];
  user?: ZoomUserProfile;
}

export interface ZoomUserProfile {
  id: string;
  accountId?: string;
  displayName?: string;
  email?: string;
}

export interface ZoomDeviceAuthorization {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  expiresIn: number;
  interval: number;
  expiresAt: string;
}

export interface AdminSession {
  token: string;
  expiresAt: string;
}

export interface ZoomZakStatus {
  available: boolean;
  expiresAt?: string;
  tokenLength?: number;
}

export type BackupBundleStatus = "pending" | "zipping" | "uploading" | "promoting" | "uploaded" | "failed";

export interface BackupBundle {
  id: string;
  recordingId: string;
  recordingTitle: string;
  fileName: string;
  meetingEndedAt: string;
  recordingStartedAt: string;
  recordingEndedAt: string;
  createdAt: string;
  status: BackupBundleStatus;
  target: string;
  logEntryCount: number;
  lastAttemptAt?: string;
  uploadedAt?: string;
  progressPercent?: number;
  stage?: string;
  error?: string;
}

export interface BackupSyncState {
  mode: "mock" | "rsync";
  target: string;
  pendingCount: number;
  uploadedCount: number;
  failedCount: number;
  bundles: BackupBundle[];
  activeBundleId?: string;
  activeStage?: BackupBundleStatus;
  activeProgressPercent?: number;
  lastEvent?: string;
}

export interface BackupSyncService {
  load(): Promise<BackupSyncState>;
  getState(): BackupSyncState;
  createBundle(input: {
    recording: Recording;
    source: BackupFileSource;
    logs: LogEntry[];
    meetingEndedAt: string;
  }): Promise<BackupBundle>;
  syncPending(): Promise<BackupSyncState>;
}

export interface MeetingService {
  getState(): MeetingState;
  syncState(): Promise<MeetingState>;
  requestParticipantJoin(displayName: string): Promise<Participant>;
  startMeeting(): Promise<MeetingState>;
  recoverMeeting(): Promise<MeetingState>;
  endMeeting(): Promise<MeetingState>;
  markTerminalError(message: string): MeetingState;
  admitParticipant(participantId: string): Promise<MeetingState>;
  dismissRaisedHand(participantId: string): Promise<MeetingState>;
  allowParticipantToSpeak(participantId: string): Promise<MeetingState>;
  muteParticipant(participantId: string): Promise<MeetingState>;
  makeParticipantHost(participantId: string): Promise<MeetingState>;
  allowScreenShare(): Promise<MeetingState>;
  setParticipantPodcastInclusion(participantId: string, included: boolean): Promise<MeetingState>;
  setModerationMode(mode: MeetingModerationMode): Promise<MeetingState>;
  startZoomRecording(recordingDirectory: string): Promise<void>;
  stopZoomRecording(): Promise<string | undefined>;
}

export interface PodcastService {
  getState(): PodcastState;
  startRecording(): Promise<PodcastState>;
  pauseRecording(): Promise<PodcastState>;
  resumeRecording(): Promise<PodcastState>;
  stopRecording(): Promise<PodcastState>;
  listRecordings(): Promise<Recording[]>;
  getRecordingDownload(recordingId: string): Promise<RecordingDownload | undefined>;
  getRecordingAssetDownload(recordingId: string, assetKind: RecordingAssetKind): Promise<RecordingDownload | undefined>;
  getRecordingAssetUrl(recordingId: string, assetKind: RecordingAssetKind): Promise<string | undefined>;
  setRecordingTitle(recordingId: string, title: string): Promise<PodcastState>;
  setZoomRecordingAsset(recordingId: string | string[], filePath: string, archive?: boolean): Promise<PodcastState>;
}

export interface SchedulerService {
  getSchedule(): MeetingSchedule;
  updateSchedule(schedule: MeetingSchedule): Promise<MeetingSchedule>;
}

export interface OledDisplay {
  getPages(): OledPage[];
  getCurrentPage(): OledPage;
  showWatchdogStatus(): Promise<void>;
  showPage(pageId: OledPageId): Promise<OledPage>;
  nextPage(): Promise<OledPage>;
  render(page: OledPage): Promise<void>;
}

export interface WatchdogStatus {
  live: boolean;
  issues: string[];
  lastCheckAt?: string;
}

export interface ButtonController {
  pressPage(): Promise<void>;
  pressAction(): Promise<void>;
  pressZoom(): Promise<void>;
  pressRecording(): Promise<void>;
}

export interface LedController {
  setSystem(color: LedColor): Promise<void>;
  setRecording(state: RecLedState): Promise<void>;
  setZoomConnection(state: ZoomLedState): Promise<void>;
  setRecorderState(state: RecorderButtonState): Promise<void>;
  setZoomState(state: ZoomButtonState): Promise<void>;
  /** Both buttons purple during Wi-Fi setup ("off" hands them back to normal states). */
  setWifiSetup?(mode: "searching" | "waiting" | "connecting" | "off"): Promise<void>;
  /** Wi-Fi joined after setup: a short "it worked" flash on both buttons. */
  flashWifiConnected?(): Promise<void>;
  /** After Finish: both buttons fade purple until the audio is joined and backed up. */
  setWrappingUp?(on: boolean): Promise<void>;
}

export interface AudioDevice {
  getInputDevices(): Promise<string[]>;
  getLevel(): Promise<number>;
}

export interface AudioRoutingContext {
  meetingStatus: MeetingState["status"];
  podcastStatus: PodcastState["status"];
  activeSpeaker?: Participant;
}

export interface AudioService {
  getState(context: AudioRoutingContext): AudioServiceState;
  listInputDevices(): Promise<AudioDeviceOption[]>;
  listOutputDevices(): Promise<AudioDeviceOption[]>;
  setTeacherInputDevice(deviceId: string): Promise<AudioServiceState>;
  setAudienceInputDevice(deviceId: string): Promise<AudioServiceState>;
  setSpeakerOutputDevice(deviceId: string): Promise<AudioServiceState>;
}

export interface ZoomRunnerStartMeetingPayload {
  meetingNumber: string;
  password?: string;
  displayName: string;
  sdkJwt: string;
  zak: string;
}

export type ZoomRunnerCommand =
  | ({ id: string; type: "startMeeting" } & Partial<ZoomRunnerStartMeetingPayload>)
  | { id: string; type: "endMeeting" }
  | { id: string; type: "admitParticipant"; participantId: string }
  | { id: string; type: "dismissRaisedHand"; participantId: string }
  | { id: string; type: "allowParticipantToSpeak"; participantId: string }
  | { id: string; type: "muteParticipant"; participantId: string }
  | { id: string; type: "makeHost"; participantId: string }
  | { id: string; type: "allowScreenShare" }
  | { id: string; type: "setParticipantPodcastInclusion"; participantId: string; included: boolean }
  | { id: string; type: "setModerationMode"; mode: MeetingModerationMode }
  | { id: string; type: "startZoomRecording"; recordingDirectory: string }
  | { id: string; type: "stopZoomRecording" }
  | { id: string; type: "getState" };

export type ZoomRunnerResponse =
  | { id: string; ok: true; state?: MeetingState }
  | { id: string; ok: false; error: string; state?: MeetingState };

export type ZoomRunnerEvent =
  | { type: "ready"; state: MeetingState }
  | { type: "meeting.state"; state: MeetingState }
  | { type: "log"; level: LogEntry["level"]; message: string }
  | { type: "error"; message: string };
