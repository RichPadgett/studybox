import type { AdminSession, Participant, RecordingAssetKind, StudyBoxSettings, StudyBoxSnapshot, TranscriptDocument, TranscriptDocumentPage, TranscriptSearchResult, WifiNetwork, ZoomDeviceAuthorization, ZoomOAuthStatus } from "@studybox/shared";

let adminToken: string | undefined;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

let dashboardViewerId: string | undefined;

export function setAdminToken(token?: string): void {
  adminToken = token;
}

export function setDashboardViewerId(viewerId?: string): void {
  dashboardViewerId = viewerId;
}

export async function loginAdmin(pin: string): Promise<AdminSession> {
  return request<AdminSession>("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin })
  });
}

export async function validateAdminSession(): Promise<AdminSession> {
  return request<AdminSession>("/api/admin/session");
}

export async function getSnapshot(): Promise<StudyBoxSnapshot> {
  return request<StudyBoxSnapshot>("/api/snapshot");
}

export async function searchTranscriptLibrary(query: string): Promise<TranscriptSearchResult[]> {
  return request<TranscriptSearchResult[]>(`/api/library/search?q=${encodeURIComponent(query)}`);
}

export async function getLibraryPage(offset: number, limit: number, publicList = false): Promise<TranscriptDocumentPage> {
  return request<TranscriptDocumentPage>(`/api/library/${publicList ? "public/" : ""}documents?offset=${offset}&limit=${limit}`);
}

export async function getTranscript(recordingId: string): Promise<{ document: TranscriptDocument; fullText?: string }> {
  return request<{ document: TranscriptDocument; fullText?: string }>(`/api/library/${encodeURIComponent(recordingId)}`);
}

export async function saveLibraryTitle(recordingId: string, title: string): Promise<StudyBoxSnapshot> {
  return request<StudyBoxSnapshot>(`/api/library/${encodeURIComponent(recordingId)}/title`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title })
  });
}

export async function publishLibraryRecording(recordingId: string): Promise<{ status: "publishing" | "published"; recordingId: string }> {
  return request<{ status: "publishing" | "published"; recordingId: string }>(`/api/library/${encodeURIComponent(recordingId)}/publish`, { method: "POST" });
}

export async function getLibraryPublicationStatus(recordingId: string): Promise<{ status: "idle" | "publishing" | "published" | "failed"; error?: string }> {
  return request<{ status: "idle" | "publishing" | "published" | "failed"; error?: string }>(`/api/library/${encodeURIComponent(recordingId)}/publication-status`);
}

export async function createLibraryShare(recordingId: string): Promise<{ token: string; url: string }> {
  return request<{ token: string; url: string }>(`/api/library/${encodeURIComponent(recordingId)}/share`, { method: "POST" });
}

export async function getPublicLibraryShare(token: string): Promise<{ document: TranscriptDocument; fullText?: string; hasZoom?: boolean }> {
  return request<{ document: TranscriptDocument; fullText?: string; hasZoom?: boolean }>(`/api/library/share/${encodeURIComponent(token)}`);
}

export async function searchPublicLibrary(query: string): Promise<TranscriptSearchResult[]> {
  return request<TranscriptSearchResult[]>(`/api/library/public/search?q=${encodeURIComponent(query)}`);
}

export async function getPublicLibraryDocument(recordingId: string): Promise<{ document: TranscriptDocument; fullText?: string }> {
  return request<{ document: TranscriptDocument; fullText?: string }>(`/api/library/public/${encodeURIComponent(recordingId)}`);
}

export async function getPublicLibraryAudio(recordingId: string, chunkIndex: number): Promise<string> {
  const response = await fetch(`/api/library/public/${encodeURIComponent(recordingId)}/audio/${chunkIndex}`);
  if (!response.ok) throw await createApiError(response);
  return URL.createObjectURL(await response.blob());
}

export async function getPublicLibraryShareAudio(token: string, chunkIndex: number): Promise<string> {
  const response = await fetch(`/api/library/share/${encodeURIComponent(token)}/audio/${chunkIndex}`);
  if (!response.ok) throw await createApiError(response);
  return URL.createObjectURL(await response.blob());
}

export async function getTranscriptAudio(recordingId: string, chunkIndex: number): Promise<string> {
  const response = await fetch(`/api/library/${encodeURIComponent(recordingId)}/audio/${chunkIndex}`, { headers: authorizedHeaders() });
  if (!response.ok) throw await createApiError(response);
  return URL.createObjectURL(await response.blob());
}

export async function scanWifiNetworks(): Promise<WifiNetwork[]> {
  return request<WifiNetwork[]>("/api/network/wifi");
}

export interface WifiConnectResult {
  settings: StudyBoxSettings;
  message: string;
  mode: "switching" | "applied";
  ssid: string;
}

export async function connectWifi(ssid: string, password: string): Promise<WifiConnectResult> {
  return request<WifiConnectResult>("/api/network/wifi", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ssid, password })
  });
}

export interface WifiSupervisorStatus {
  mode: "searching" | "setup" | "trying" | "connected" | "unknown";
  ssid?: string;
  error?: string;
  updatedAt?: string;
}

export async function getWifiStatus(): Promise<WifiSupervisorStatus> {
  return request<WifiSupervisorStatus>("/api/network/wifi/status");
}

export async function postAction(path: string, body?: unknown): Promise<StudyBoxSnapshot> {
  return request<StudyBoxSnapshot>(path, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

export async function requestMeetingJoin(displayName: string): Promise<Participant> {
  return request<Participant>("/api/meeting/join-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName })
  });
}

export async function saveSettings(settings: StudyBoxSettings): Promise<StudyBoxSettings> {
  return request<StudyBoxSettings>("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings)
  });
}

export async function startZoomDeviceAuthorization(): Promise<ZoomDeviceAuthorization> {
  return request<ZoomDeviceAuthorization>("/api/zoom/device-authorization", { method: "POST" });
}

export async function pollZoomDeviceToken(deviceCode: string): Promise<ZoomOAuthStatus> {
  return request<ZoomOAuthStatus>("/api/zoom/device-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceCode })
  });
}

export async function refreshZoomToken(): Promise<ZoomOAuthStatus> {
  return request<ZoomOAuthStatus>("/api/zoom/refresh-token", { method: "POST" });
}

export async function downloadRecording(recordingId: string): Promise<void> {
  return downloadRecordingAsset(recordingId, "audio");
}

export async function downloadRecordingAsset(recordingId: string, assetKind: RecordingAssetKind): Promise<void> {
  if (assetKind === "zoom") {
    try {
      const { url } = await request<{ url: string }>(`/api/podcast/recordings/${encodeURIComponent(recordingId)}/assets/zoom/url`);
      triggerDownload(url, `${recordingId}-zoom.mp4`);
      return;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      // Older/local Zoom assets fall through to the same-origin stream.
    }
  }
  // Direct navigation lets the browser stream large local WAV/MP4 files to
  // disk. Fetching a Blob first can exhaust memory before a download appears.
  const extension = assetKind === "zoom" ? "mp4" : "wav";
  triggerDownload(
    `/api/library/public/${encodeURIComponent(recordingId)}/assets/${encodeURIComponent(assetKind)}/download`,
    `${recordingId}-${assetKind}.${extension}`
  );
}

function triggerDownload(url: string, fileName: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = authorizedHeaders(init?.headers);
  const response = await fetch(path, { ...init, headers });
  if (!response.ok) {
    throw await createApiError(response);
  }

  return response.json() as Promise<T>;
}

function authorizedHeaders(headersInit?: HeadersInit): Headers {
  const headers = new Headers(headersInit);
  if (adminToken) {
    headers.set("Authorization", `Bearer ${adminToken}`);
  }
  if (dashboardViewerId) {
    headers.set("X-StudyBox-Viewer-Id", dashboardViewerId);
  }
  return headers;
}

async function createApiError(response: Response): Promise<ApiError> {
  const body = await response.text();
  try {
    const parsed = JSON.parse(body) as { error?: string };
    return new ApiError(response.status, parsed.error ?? body);
  } catch {
    return new ApiError(response.status, body);
  }
}
