import * as WorkspaceAPI from 'trimble-connect-workspace-api';

export interface ConnectProjectInfo {
  id: string;
  name: string;
  location: string;
  rootId?: string;
}

export interface ConnectFileItem {
  id: string;
  name: string;
  type: 'FILE' | 'FOLDER';
  size?: number;
  modifiedOn?: string;
  parentId?: string;
}

export interface ConnectSession {
  mode: 'connected' | 'preview';
  api: WorkspaceAPI.WorkspaceAPI | null;
  project: ConnectProjectInfo | null;
  accessToken: string | null;
}

export function getConnectApiBaseUrl(location?: string): string {
  const loc = (location || '').toLowerCase();
  if (loc.includes('europe') || loc === 'eu') {
    return 'https://app21.connect.trimble.com/tc/api/2.0';
  }
  if (loc.includes('asia') || loc === 'ap') {
    return 'https://app31.connect.trimble.com/tc/api/2.0';
  }
  if (loc.includes('australia') || loc === 'au') {
    return 'https://app32.connect.trimble.com/tc/api/2.0';
  }
  return 'https://app.connect.trimble.com/tc/api/2.0';
}

export function isNcFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.nc1') || lower.endsWith('.nc') || lower.endsWith('.dstv');
}

export async function connectToTrimbleConnect(callbacks: {
  onCommand: (command: string) => void;
  onAccessToken: (token: string) => void;
}): Promise<ConnectSession> {
  const isInIframe = window.self !== window.top;
  if (!isInIframe) {
    return { mode: 'preview', api: null, project: null, accessToken: null };
  }

  try {
    const api = await WorkspaceAPI.connect(
      window.parent,
      (event: string, args: { data?: unknown }) => {
        if (event === 'extension.command' && typeof args?.data === 'string') {
          callbacks.onCommand(args.data);
        } else if (event === 'extension.accessToken' && typeof args?.data === 'string') {
          callbacks.onAccessToken(args.data);
        }
      },
      15000
    );

    const rawProject = (await api.project.getProject()) as unknown as Record<string, unknown>;
    const project: ConnectProjectInfo = {
      id: String(rawProject?.id ?? ''),
      name: String(rawProject?.name ?? 'Trimble Connect Project'),
      location: String(rawProject?.location ?? 'northAmerica'),
      rootId: rawProject?.rootId ? String(rawProject.rootId) : undefined,
    };

    const iconUrl = new URL('./nc-logo.png', window.location.href).href;
    try {
      await api.ui.setMenu({
        title: 'DSTV / NC1 Viewer',
        icon: iconUrl,
        command: 'open_viewer',
        subMenus: [
          {
            title: 'Project NC Files',
            icon: iconUrl,
            command: 'browse_project_nc',
          },
          {
            title: 'Support',
            icon: iconUrl,
            command: 'open_support',
          },
        ],
      });
    } catch {
      // Menu registration may be ignored in some viewer contexts
    }

    return {
      mode: 'connected',
      api,
      project,
      accessToken: null,
    };
  } catch {
    return { mode: 'preview', api: null, project: null, accessToken: null };
  }
}

export async function requestConnectAccessToken(
  api: WorkspaceAPI.WorkspaceAPI
): Promise<string> {
  const status = await api.extension.requestPermission('accesstoken');
  if (typeof status === 'string' && status !== 'pending' && status !== 'denied') {
    return status;
  }
  if (status === 'denied') {
    throw new Error('Access token permission was denied by the user.');
  }
  throw new Error('Waiting for Trimble Connect access token permission approval.');
}

export async function fetchFolderItems(
  project: ConnectProjectInfo,
  folderId: string,
  accessToken: string
): Promise<ConnectFileItem[]> {
  const base = getConnectApiBaseUrl(project.location);
  const res = await fetch(`${base}/folders/${encodeURIComponent(folderId)}/items`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Trimble Connect API error (${res.status}) while listing folder.`);
  }
  const data = (await res.json()) as Array<Record<string, unknown>>;
  return data
    .map((item) => ({
      id: String(item.id ?? ''),
      name: String(item.name ?? ''),
      type: (String(item.type ?? 'FILE').toUpperCase() === 'FOLDER' ? 'FOLDER' : 'FILE') as
        | 'FILE'
        | 'FOLDER',
      size: typeof item.size === 'number' ? item.size : undefined,
      modifiedOn: item.modifiedOn ? String(item.modifiedOn) : undefined,
      parentId: item.parentId ? String(item.parentId) : undefined,
    }))
    .filter((item) => item.type === 'FOLDER' || isNcFileName(item.name))
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'FOLDER' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

export async function searchProjectNcFiles(
  project: ConnectProjectInfo,
  accessToken: string
): Promise<ConnectFileItem[]> {
  const base = getConnectApiBaseUrl(project.location);
  const url = `${base}/search?projectId=${encodeURIComponent(project.id)}&query=nc&type=FILE`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Trimble Connect search error (${res.status}).`);
  }
  const data = (await res.json()) as Array<Record<string, unknown>>;
  return data
    .map((item) => ({
      id: String(item.id ?? ''),
      name: String(item.name ?? ''),
      type: 'FILE' as const,
      size: typeof item.size === 'number' ? item.size : undefined,
      modifiedOn: item.modifiedOn ? String(item.modifiedOn) : undefined,
      parentId: item.parentId ? String(item.parentId) : undefined,
    }))
    .filter((item) => isNcFileName(item.name))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function downloadProjectNcFile(
  project: ConnectProjectInfo,
  fileId: string,
  accessToken: string
): Promise<string> {
  const base = getConnectApiBaseUrl(project.location);
  const metaRes = await fetch(
    `${base}/files/fs/${encodeURIComponent(fileId)}/downloadurl`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (!metaRes.ok) {
    throw new Error(`Failed to get download URL (${metaRes.status}).`);
  }
  const meta = (await metaRes.json()) as { url?: string };
  if (!meta.url) {
    throw new Error('Download URL was not returned by Trimble Connect.');
  }
  const fileRes = await fetch(meta.url);
  if (!fileRes.ok) {
    throw new Error(`Failed to download NC file (${fileRes.status}).`);
  }
  return await fileRes.text();
}
