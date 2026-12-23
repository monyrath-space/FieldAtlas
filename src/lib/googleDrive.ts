import { clearDriveAccessToken } from './firebase';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const FIELD_ATLAS_FOLDER_NAME = 'FieldAtlas Backups';

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive connection expired. Please reconnect Google Drive.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string;
  webViewLink?: string;
}

function escapeQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFetch(
  url: string,
  token: string,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    clearDriveAccessToken('expired');
    throw new DriveAuthError();
  }
  if (res.status === 403) {
    const preview = await res.clone().text().catch(() => '');
    if (/insufficient|scope|permission|unauthorized/i.test(preview)) {
      clearDriveAccessToken('missing_scope');
      throw new DriveAuthError(
        'Google Drive permission is missing or expired. Please reconnect Google Drive and allow access.',
      );
    }
  }
  return res;
}

function parseDriveError(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // ignore JSON parse error
  }
  return `Google Drive request failed (HTTP ${status}).`;
}

export async function ensureFieldAtlasFolder(token: string): Promise<{
  id: string;
  name: string;
  webViewLink?: string;
}> {
  const q = `name = '${escapeQueryValue(FIELD_ATLAS_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(
    'files(id,name,webViewLink)',
  )}&pageSize=1`;

  const searchRes = await driveFetch(searchUrl, token);
  if (!searchRes.ok) {
    throw new Error(parseDriveError(searchRes.status, await searchRes.text()));
  }
  const searchData = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string; webViewLink?: string }>;
  };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0];
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name,webViewLink`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: FIELD_ATLAS_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error(parseDriveError(createRes.status, await createRes.text()));
  }
  return (await createRes.json()) as { id: string; name: string; webViewLink?: string };
}

export async function uploadFileToDrive(params: {
  token: string;
  folderId: string;
  filename: string;
  content: string;
  mimeType: string;
}): Promise<DriveFileSummary> {
  const { token, folderId, filename, content, mimeType } = params;
  const metadata = {
    name: filename,
    mimeType,
    parents: [folderId],
  };

  const boundary = `fieldatlas_${Date.now().toString(36)}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const url = `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${encodeURIComponent(
    'id,name,mimeType,size,modifiedTime,webViewLink',
  )}`;
  const res = await driveFetch(url, token, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    throw new Error(parseDriveError(res.status, await res.text()));
  }

  const data = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    modifiedTime: string;
    webViewLink?: string;
  };
  return {
    id: data.id,
    name: data.name,
    mimeType: data.mimeType,
    sizeBytes: Number(data.size || content.length) || 0,
    modifiedTime: data.modifiedTime || new Date().toISOString(),
    webViewLink: data.webViewLink,
  };
}

export async function listDriveImportableFiles(
  token: string,
  searchQuery = '',
): Promise<DriveFileSummary[]> {
  const extClauses = [
    "name contains '.kml'",
    "name contains '.kmz'",
    "name contains '.csv'",
    "name contains '.geojson'",
    "name contains '.json'",
    "mimeType = 'application/vnd.google-earth.kml+xml'",
    "mimeType = 'application/vnd.google-earth.kmz'",
    "mimeType = 'text/csv'",
    "mimeType = 'application/geo+json'",
  ].join(' or ');

  let q = `trashed = false and (${extClauses})`;
  const trimmed = searchQuery.trim();
  if (trimmed) {
    q = `trashed = false and name contains '${escapeQueryValue(trimmed)}' and (${extClauses})`;
  }

  const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime%20desc&pageSize=40&fields=${encodeURIComponent(
    'files(id,name,mimeType,size,modifiedTime,webViewLink)',
  )}`;
  const res = await driveFetch(url, token);
  if (!res.ok) {
    throw new Error(parseDriveError(res.status, await res.text()));
  }
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime: string;
      webViewLink?: string;
    }>;
  };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    sizeBytes: Number(f.size || 0) || 0,
    modifiedTime: f.modifiedTime || '',
    webViewLink: f.webViewLink,
  }));
}

export async function listFieldAtlasDriveBackups(token: string): Promise<DriveFileSummary[]> {
  const q = `trashed = false and mimeType != 'application/vnd.google-apps.folder' and name contains 'fieldatlas-' and name contains '.json'`;
  const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime%20desc&pageSize=30&fields=${encodeURIComponent(
    'files(id,name,mimeType,size,modifiedTime,webViewLink)',
  )}`;
  const res = await driveFetch(url, token);
  if (!res.ok) {
    throw new Error(parseDriveError(res.status, await res.text()));
  }
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime: string;
      webViewLink?: string;
    }>;
  };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    sizeBytes: Number(f.size || 0) || 0,
    modifiedTime: f.modifiedTime || '',
    webViewLink: f.webViewLink,
  }));
}

export async function downloadDriveFileArrayBuffer(
  token: string,
  fileId: string,
): Promise<ArrayBuffer> {
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(url, token);
  if (!res.ok) {
    throw new Error(parseDriveError(res.status, await res.text()));
  }
  return res.arrayBuffer();
}

export async function downloadDriveFileText(token: string, fileId: string): Promise<string> {
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(url, token);
  if (!res.ok) {
    throw new Error(parseDriveError(res.status, await res.text()));
  }
  return res.text();
}

/**
 * Deletes a file created by FieldAtlas in Google Drive.
 * Callers MUST display an explicit confirmation dialog before invoking this.
 */
export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`;
  const res = await driveFetch(url, token, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    throw new Error(parseDriveError(res.status, await res.text()));
  }
}
