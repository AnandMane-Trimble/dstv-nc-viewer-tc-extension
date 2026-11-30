import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Cloud,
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
  requestConnectAccessToken,
  searchProjectNcFiles,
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
  const [viewMode, setViewMode] = useState<'search' | 'folders'>('search');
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

  const loadSearch = async () => {
    if (!session.project) return;
    setLoading(true);
    setError(null);
    try {
      const token = await ensureToken();
      const found = await searchProjectNcFiles(session.project, token);
      setItems(found);
      setViewMode('search');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const loadFolder = async (folderId: string, nextCrumbs: Crumb[]) => {
    if (!session.project) return;
    setLoading(true);
    setError(null);
    try {
      const token = await ensureToken();
      const list = await fetchFolderItems(session.project, folderId, token);
      setItems(list);
      setCrumbs(nextCrumbs);
      setViewMode('folders');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (session.mode === 'connected' && session.project) {
      loadSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.mode, session.project?.id]);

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
    it.name.toLowerCase().includes(filterText.trim().toLowerCase())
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
                    className={`vp-btn ${viewMode === 'search' ? 'active' : ''}`}
                    onClick={loadSearch}
                  >
                    All NC Files
                  </button>
                  {session.project?.rootId && (
                    <button
                      className={`vp-btn ${viewMode === 'folders' ? 'active' : ''}`}
                      onClick={() =>
                        loadFolder(session.project!.rootId!, [
                          { id: session.project!.rootId!, name: 'Project Root' },
                        ])
                      }
                    >
                      Folders
                    </button>
                  )}
                </div>

                <div className="tc-search-box">
                  <Search size={13} />
                  <input
                    type="text"
                    placeholder="Filter .nc1 / .nc / .dstv files..."
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                  />
                </div>

                <button
                  className="vp-btn"
                  onClick={() => {
                    if (viewMode === 'search') loadSearch();
                    else if (crumbs.length > 0) {
                      const last = crumbs[crumbs.length - 1];
                      loadFolder(last.id, crumbs);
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
                    <span>Loading Trimble Connect project files...</span>
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="tc-empty-state">
                    <span>No .nc1 / .nc / .dstv files found here.</span>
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
                      ) : (
                        <FileCode2 size={15} className="tc-file-icon" />
                      )}
                      <span className="tc-file-name">{item.name}</span>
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
              ? `Region: ${session.project.location}`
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
