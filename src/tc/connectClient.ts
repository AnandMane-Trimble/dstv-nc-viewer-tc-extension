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
  folderPath?: string;
  isNc: boolean;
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

export function isNcFileName(name: string, ext?: string): boolean {
  const lower = name.toLowerCase().trim();
  const extLower = (ext || '').toLowerCase().replace(/^\./, '').trim();
  return (
    lower.endsWith('.nc1') ||
    lower.endsWith('.nc') ||
    lower.endsWith('.dstv') ||
    extLower === 'nc1' ||
    extLower === 'nc' ||
    extLower === 'dstv'
  );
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
  throw new Error(
    'Please approve the Trimble Connect permission prompt, then click Refresh.'
  );
}

/**
 * Fetch the project's root folder ID via Connect Core API (/projects/{id})
 * since WorkspaceAPI.project.getProject() does not include rootId.
 */
export async function fetchProjectRootId(
  project: ConnectProjectInfo,
  accessToken: string
): Promise<string> {
  if (project.rootId) return project.rootId;
  const base = getConnectApiBaseUrl(project.location);
  const url = `${base}/projects/${encodeURIComponent(project.id)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    throw new Error(`GET ${url} failed (${res.status} ${res.statusText}).`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  const rootId = String(data.rootId ?? data.rootFolderId ?? '');
  if (!rootId) {
    throw new Error(
      `Project details did not contain rootId (keys: ${Object.keys(data).join(', ')}).`
    );
  }
  return rootId;
}

function normalizeItems(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) return raw as Array<Record<string, unknown>>;
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as Array<Record<string, unknown>>;
    if (Array.isArray(obj.data)) return obj.data as Array<Record<string, unknown>>;
    if (Array.isArray(obj.files)) return obj.files as Array<Record<string, unknown>>;
  }
  return [];
}

function mapRawItem(item: Record<string, unknown>): ConnectFileItem {
  const rawName = String(item.name ?? item.fileName ?? item.title ?? '');
  const ext = item.extension ? String(item.extension) : '';
  const typeStr = String(item.type ?? '').toUpperCase();
  const isFolder = typeStr === 'FOLDER' || item.isFolder === true;
  return {
    id: String(item.id ?? item.versionId ?? ''),
    name: rawName,
    type: isFolder ? 'FOLDER' : 'FILE',
    size: typeof item.size === 'number' ? item.size : undefined,
    modifiedOn: item.modifiedOn ? String(item.modifiedOn) : undefined,
    parentId: item.parentId ? String(item.parentId) : undefined,
    isNc: !isFolder && isNcFileName(rawName, ext),
  };
}

export async function fetchFolderItems(
  project: ConnectProjectInfo,
  folderId: string,
  accessToken: string,
  includeAllFiles = false
): Promise<ConnectFileItem[]> {
  const base = getConnectApiBaseUrl(project.location);
  const url = `${base}/folders/${encodeURIComponent(folderId)}/items`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    throw new Error(`GET /folders/${folderId}/items failed (${res.status} ${res.statusText}).`);
  }
  const data = normalizeItems(await res.json());
  return data
    .map(mapRawItem)
    .filter((item) => includeAllFiles || item.type === 'FOLDER' || item.isNc)
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'FOLDER' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

export interface ScanSummary {
  rootId: string;
  files: ConnectFileItem[];
  foldersScanned: number;
  totalItemsSeen: number;
}

/**
 * Recursively scan project folders starting from rootId to find ALL .nc1 / .nc / .dstv files.
 */
export async function findAllProjectNcFiles(
  project: ConnectProjectInfo,
  accessToken: string,
  maxFolders = 80
): Promise<ScanSummary> {
  const rootId = await fetchProjectRootId(project, accessToken);
  const found: ConnectFileItem[] = [];
  const queue: { id: string; path: string }[] = [{ id: rootId, path: '' }];
  const visited = new Set<string>([rootId]);
  let foldersScanned = 0;
  let totalItemsSeen = 0;

  while (queue.length > 0 && foldersScanned < maxFolders) {
    const batch = queue.splice(0, 4);

    const results = await Promise.all(
      batch.map(async (folder) => {
        const isRoot = folder.id === rootId;
        try {
          const items = await fetchFolderItems(project, folder.id, accessToken, true);
          return { folder, items };
        } catch (err) {
          // Do NOT swallow errors on the root folder — surface them clearly!
          if (isRoot) throw err;
          return { folder, items: [] as ConnectFileItem[] };
        }
      })
    );

    foldersScanned += batch.length;

    for (const { folder, items } of results) {
      totalItemsSeen += items.length;
      for (const item of items) {
        if (item.type === 'FOLDER') {
          if (!visited.has(item.id)) {
            visited.add(item.id);
            const nextPath = folder.path ? `${folder.path} / ${item.name}` : item.name;
            queue.push({ id: item.id, path: nextPath });
          }
        } else if (item.isNc) {
          found.push({
            ...item,
            folderPath: folder.path || 'Project Root',
          });
        }
      }
    }
  }

  found.sort((a, b) => a.name.localeCompare(b.name));
  return { rootId, files: found, foldersScanned, totalItemsSeen };
}

export async function downloadProjectNcFile(
  project: ConnectProjectInfo,
  fileId: string,
  accessToken: string
): Promise<string> {
  const base = getConnectApiBaseUrl(project.location);
  const endpoints = [
    `${base}/files/fs/${encodeURIComponent(fileId)}/downloadurl`,
    `${base}/files/${encodeURIComponent(fileId)}/downloadurl`,
  ];

  let downloadUrl: string | null = null;
  let lastStatus = 0;

  for (const ep of endpoints) {
    const metaRes = await fetch(ep, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    lastStatus = metaRes.status;
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as { url?: string };
      if (meta.url) {
        downloadUrl = meta.url;
        break;
      }
    }
  }

  if (!downloadUrl) {
    throw new Error(`Failed to get download URL (HTTP ${lastStatus}).`);
  }

  const fileRes = await fetch(downloadUrl);
  if (!fileRes.ok) {
    throw new Error(`Failed to download NC file (${fileRes.status}).`);
  }
  return await fileRes.text();
}
