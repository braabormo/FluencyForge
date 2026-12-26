import { exportSyncPayload, mergeSyncPayload, type SyncBackupPayload } from '../db/database';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const BACKUP_FILENAME = 'fluencyforge_sync_v1.json';

export const APP_BUILT_IN_GOOGLE_CLIENT_ID: string =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';

export function resolveGoogleClientId(overrideClientId?: string): string {
  return APP_BUILT_IN_GOOGLE_CLIENT_ID || (overrideClientId || '').trim();
}

interface TokenResponse {
  access_token?: string;
  error?: string;
}

interface GoogleAccountsOauth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (resp: TokenResponse) => void;
  }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleAccountsOauth2;
      };
    };
  }
}

let cachedAccessToken: string | null = null;

function loadGisScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${GIS_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('تعذّر تحميل مكتبة تسجيل دخول Google.')));
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('تعذّر تحميل Google Identity Services.'));
    document.head.appendChild(script);
  });
}

export async function authorizeGoogleDrive(clientId: string): Promise<string> {
  if (!clientId.trim()) {
    throw new Error('أضف Google OAuth Client ID في الإعدادات أولاً لربط Google Drive.');
  }
  await loadGisScript();
  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google OAuth غير متوفر في هذه الصفحة.'));
      return;
    }
    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || 'تم إلغاء تسجيل الدخول إلى Google Drive.'));
          return;
        }
        cachedAccessToken = resp.access_token;
        resolve(resp.access_token);
      },
    });
    client.requestAccessToken({ prompt: cachedAccessToken ? '' : 'consent' });
  });
}

async function findAppDataBackupFile(token: string): Promise<string | null> {
  const url =
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id,name,modifiedTime)&q=` +
    encodeURIComponent(`name='${BACKUP_FILENAME}' and trashed=false`);
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) throw new Error(`خطأ قراءة Drive (${resp.status})`);
  const data = (await resp.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id ?? null;
}

export async function syncWithGoogleDrive(clientId: string): Promise<{
  mergedCards: number;
  mergedProfiles: number;
  syncedAt: number;
}> {
  const token = cachedAccessToken || (await authorizeGoogleDrive(clientId));
  let fileId = await findAppDataBackupFile(token);

  let mergedCards = 0;
  let mergedProfiles = 0;

  // 1. Pull remote snapshot first & merge safely (Last-Write-Wins per record)
  if (fileId) {
    const dlResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (dlResp.ok) {
      try {
        const remotePayload = (await dlResp.json()) as SyncBackupPayload;
        const mergeRes = await mergeSyncPayload(remotePayload);
        mergedCards = mergeRes.mergedCards;
        mergedProfiles = mergeRes.mergedProfiles;
      } catch {
        // Ignore malformed legacy payload and overwrite with fresh local state
      }
    }
  }

  // 2. Push unified merged snapshot back to Drive appDataFolder
  const mergedPayload = await exportSyncPayload();
  const bodyJson = JSON.stringify(mergedPayload);

  if (fileId) {
    const upResp = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: bodyJson,
      }
    );
    if (!upResp.ok) throw new Error(`فشل رفع المزامنة إلى Drive (${upResp.status})`);
  } else {
    const boundary = 'fluencyforge_boundary_9911';
    const metadata = JSON.stringify({
      name: BACKUP_FILENAME,
      parents: ['appDataFolder'],
    });
    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${bodyJson}\r\n` +
      `--${boundary}--`;

    const createResp = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );
    if (!createResp.ok) throw new Error(`فشل إنشاء ملف المزامنة في Drive (${createResp.status})`);
  }

  return { mergedCards, mergedProfiles, syncedAt: Date.now() };
}
