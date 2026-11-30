import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Cloud,
  File,
  FileCode2,
  Folder,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  ConnectFileItem,
  ConnectSession,
  downloadProjectNcFile,
  fetchFolderItems,
  fetchProjectRootId,
  findAllProjectNcFiles,
  requestConnectAccessToken,
} from '../tc/connectClient';

interface ConnectFilesModalProps {
  session: ConnectSession;
  onTokenAcquired: (token: string) => void;
  onFileLoaded: (name: string, content: string) => void;
  onClose: () => void;
}

interface Crumb {
  id: string;
  name: string;
}

export const ConnectFilesModal: React.FC<ConnectFilesModalProps> = ({
  session,
  onTokenAcquired,
  onFileLoaded,
  onClose,
}) => {
  const [items, setItems] = useState<ConnectFileItem[]>([]);
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [rootId, setRootId] = useState<string | null>(session.project?.rootId ?? null);
  const [viewMode, setViewMode] = useState<'all' | 'folders'>('all');
  const [showAllFileTypes, setShowAllFileTypes] = useState(false);
  const [scanInfo, setScanInfo] = useState<string>('');
  const [filterText, setFilterText] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ensureToken = async (): Promise<string> => {
    if (session.accessToken) return session.accessToken;
    if (!session.api) throw new Error('Not connected to Trimble Connect Workspace.');
    const token = await requestConnectAccessToken(session.api);
    onTokenAcquired(token);
    return token;
  };

  const loadAllNcFiles = async () => {
    if (!session.project) return;
    setLoading(true);
    setError(null);
    try {
      const token = await ensureToken();
      const summary = await findAllProjectNcFiles(
        { ...session.project, rootId: rootId ?? session.project.rootId },
        token
      );
      setRootId(summary.rootId);
      setItems(summary.files);
      setScanInfo(
        `Scanned ${summary.foldersScanned} folder${summary.foldersScanned === 1 ? '' : 's'} (${summary.totalItemsSeen} items)`
      );
      setViewMode('all');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const loadFolder = async (
    folderId: string,
    nextCrumbs: Crumb[],
    allTypes = showAllFileTypes
  ) => {
    if (!session.project) return;
    setLoading(true);
    setError(null);
    try {
      const token = await ensureToken();
      const list = await fetchFolderItems(session.project, folderId, token, allTypes);
      setItems(list);
      setCrumbs(nextCrumbs);
      setScanInfo(`${list.length} item${list.length === 1 ? '' : 's'} in folder`);
      setViewMode('folders');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const openFoldersRoot = async (allTypes = showAllFileTypes) => {
    if (!session.project) return;
    setLoading(true);
    setError(null);
    try {
      const token = await ensureToken();
      const rid = rootId ?? (await fetchProjectRootId(session.project, token));
      setRootId(rid);
      await loadFolder(rid, [{ id: rid, name: 'Project Root' }], allTypes);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  };

  useEffect(() => {
    if (session.mode === 'connected' && session.project) {
      loadAllNcFiles();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.mode, session.project?.id, session.accessToken]);

  const handleOpenItem = async (item: ConnectFileItem) => {
    if (!session.project) return;
    if (item.type === 'FOLDER') {
      await loadFolder(item.id, [...crumbs, { id: item.id, name: item.name }]);
      return;
    }
    setDownloadingId(item.id);
    setError(null);
    try {
      const token = await ensureToken();
      const text = await downloadProjectNcFile(session.project, item.id, token);
      onFileLoaded(item.name, text);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const filtered = items.filter((it) =>
    `${it.name} ${it.folderPath ?? ''}`
      .toLowerCase()
      .includes(filterText.trim().toLowerCase())
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card tc-files-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-header-brand">
            <Cloud size={17} color="#ffffff" />
            <span className="modal-header-title">
              Trimble Connect Project Files
              {session.project ? ` — ${session.project.name}` : ''}
            </span>
          </div>
          <button className="vp-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {session.mode !== 'connected' ? (
            <div className="internal-notice">
              <span>
                <strong>Standalone Preview Mode:</strong> Load this extension inside{' '}
                <strong>Trimble Connect for Browser</strong> (Project Settings → Extensions) to
                browse and open <code>.nc1</code> / <code>.nc</code> / <code>.dstv</code> files
                directly from your Trimble Connect project. You can still open local files or drag
                and drop them onto the viewer.
              </span>
            </div>
          ) : (
            <>
              <div className="tc-browser-toolbar">
                <div className="btn-group">
                  <button
                    className={`vp-btn ${viewMode === 'all' ? 'active' : ''}`}
                    onClick={loadAllNcFiles}
                  >
                    All NC Files
                  </button>
                  <button
                    className={`vp-btn ${viewMode === 'folders' ? 'active' : ''}`}
                    onClick={() => openFoldersRoot()}
                  >
                    Folders
                  </button>
                </div>

                <div className="tc-search-box">
                  <Search size={13} />
                  <input
                    type="text"
                    placeholder="Filter files..."
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                  />
                </div>

                {viewMode === 'folders' && (
                  <button
                    className={`vp-btn ${showAllFileTypes ? 'active' : ''}`}
                    onClick={() => {
                      const next = !showAllFileTypes;
                      setShowAllFileTypes(next);
                      if (crumbs.length > 0) {
                        const last = crumbs[crumbs.length - 1];
                        loadFolder(last.id, crumbs, next);
                      } else {
                        openFoldersRoot(next);
                      }
                    }}
                    title="Show all file types in folder (not just .nc1/.nc/.dstv)"
                  >
                    All types
                  </button>
                )}

                <button
                  className="vp-btn"
                  onClick={() => {
                    if (viewMode === 'all') loadAllNcFiles();
                    else if (crumbs.length > 0) {
                      const last = crumbs[crumbs.length - 1];
                      loadFolder(last.id, crumbs);
                    } else {
                      openFoldersRoot();
                    }
                  }}
                  title="Refresh"
                >
                  <RefreshCw size={13} />
                </button>
              </div>

              {viewMode === 'folders' && crumbs.length > 0 && (
                <div className="tc-breadcrumbs">
                  {crumbs.map((c, idx) => (
                    <React.Fragment key={c.id}>
                      {idx > 0 && <ChevronRight size={12} />}
                      <button
                        className="tc-crumb-btn"
                        onClick={() => loadFolder(c.id, crumbs.slice(0, idx + 1))}
                      >
                        {c.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              )}

              {error && <div className="tc-error-box">{error}</div>}

              <div className="tc-file-list">
                {loading ? (
                  <div className="tc-empty-state">
                    <Loader2 size={18} className="spin" />
                    <span>Scanning Trimble Connect project folders...</span>
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="tc-empty-state">
                    <span>
                      No .nc1 / .nc / .dstv files found.
                      {viewMode === 'all' ? ' Try the Folders tab to inspect project folders.' : ''}
                    </span>
                  </div>
                ) : (
                  filtered.map((item) => (
                    <button
                      key={item.id}
                      className="tc-file-row"
                      disabled={downloadingId === item.id}
                      onClick={() => handleOpenItem(item)}
                    >
                      {item.type === 'FOLDER' ? (
                        <Folder size={15} className="tc-folder-icon" />
                      ) : item.isNc ? (
                        <FileCode2 size={15} className="tc-file-icon" />
                      ) : (
                        <File size={15} style={{ color: '#9ca3af', flexShrink: 0 }} />
                      )}
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                        <span className="tc-file-name">{item.name}</span>
                        {item.folderPath && viewMode === 'all' && (
                          <span style={{ fontSize: '10.5px', color: '#6b7280' }}>
                            {item.folderPath}
                          </span>
                        )}
                      </div>
                      {downloadingId === item.id ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        item.size !== undefined && (
                          <span className="tc-file-size">
                            {(item.size / 1024).toFixed(1)} KB
                          </span>
                        )
                      )}
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <span className="copyright-text">
            {session.project
              ? `Region: ${session.project.location}${scanInfo ? ` · ${scanInfo}` : ''}`
              : 'Trimble Connect Workspace Extension'}
          </span>
          <button className="primary-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
