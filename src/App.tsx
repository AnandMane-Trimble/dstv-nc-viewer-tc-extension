import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  ChevronDown,
  CircleDot,
  Cloud,
  Compass,
  Eye,
  Grid,
  HelpCircle,
  LayoutGrid,
  LifeBuoy,
  MousePointer2,
  MoveDiagonal,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Ruler,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { parseDstv } from './dstv/parser';
import { SAMPLE_NC_FILES } from './dstv/samples';
import { MeasureTool, UserDimension } from './dstv/measurements';
import { ConnectSession, connectToTrimbleConnect } from './tc/connectClient';
import { Viewport3D } from './components/Viewport3D';
import { Viewport2D } from './components/Viewport2D';
import { InspectorPanel } from './components/InspectorPanel';
import { SupportModal } from './components/SupportModal';
import { ConnectFilesModal } from './components/ConnectFilesModal';
import ncLogo from './assets/nc-logo.png';

declare global {
  interface Window {
    electronAPI?: {
      onFileOpened: (cb: (payload: { name: string; content: string }) => void) => () => void;
      onOpenSupport?: (cb: () => void) => () => void;
      openFileDialog: () => Promise<void>;
    };
  }
}

type ActiveView = 'quad' | '3d' | 'top' | 'front' | 'bottom' | 'behind';

export function App() {
  const [rawContent, setRawContent] = useState<string>(SAMPLE_NC_FILES[0].content);
  const [fileName, setFileName] = useState<string>(SAMPLE_NC_FILES[0].name);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(SAMPLE_NC_FILES[0].id);
  const [activeView, setActiveView] = useState<ActiveView>('quad');
  const [showInspector, setShowInspector] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showHiddenLines, setShowHiddenLines] = useState(true);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [showScribing, setShowScribing] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [helpMenuOpen, setHelpMenuOpen] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showConnectFiles, setShowConnectFiles] = useState(false);

  // Trimble Connect Workspace API session
  const [tcSession, setTcSession] = useState<ConnectSession>({
    mode: 'preview',
    api: null,
    project: null,
    accessToken: null,
  });

  // 2D Interactive Measurement State (2D views only)
  const [measureTool, setMeasureTool] = useState<MeasureTool>('select');
  const [userDimensions, setUserDimensions] = useState<UserDimension[]>([]);
  const [selectedDimId, setSelectedDimId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const helpMenuRef = useRef<HTMLDivElement>(null);

  const parsedFile = useMemo(() => parseDstv(rawContent, fileName), [rawContent, fileName]);

  // Connect to Trimble Connect Workspace API on mount
  useEffect(() => {
    let mounted = true;
    connectToTrimbleConnect({
      onCommand: (cmd) => {
        if (cmd === 'browse_project_nc') setShowConnectFiles(true);
        else if (cmd === 'open_support') setShowSupportModal(true);
      },
      onAccessToken: (token) => {
        setTcSession((prev) => ({ ...prev, accessToken: token }));
      },
    }).then((session) => {
      if (mounted) setTcSession(session);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleLoadText = useCallback((text: string, name: string, sampleId = '') => {
    setRawContent(text);
    setFileName(name);
    setSelectedSampleId(sampleId);
    setUserDimensions([]);
    setSelectedDimId(null);
    setMeasureTool('select');
  }, []);

  const handleAddDimension = useCallback((dim: UserDimension) => {
    setUserDimensions((prev) => [...prev, dim]);
    setSelectedDimId(dim.id);
  }, []);

  const handleDeleteSelectedDim = useCallback(() => {
    if (!selectedDimId) return;
    setUserDimensions((prev) => prev.filter((d) => d.id !== selectedDimId));
    setSelectedDimId(null);
  }, [selectedDimId]);

  const handleClearAllDims = useCallback(() => {
    setUserDimensions([]);
    setSelectedDimId(null);
  }, []);

  // Delete / Backspace deletes selected dimension; Escape returns to Select/Pan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDimId) {
        e.preventDefault();
        handleDeleteSelectedDim();
      } else if (e.key === 'Escape' && measureTool !== 'select') {
        setMeasureTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedDimId, measureTool, handleDeleteSelectedDim]);

  useEffect(() => {
    if (!window.electronAPI) return;
    const unsubFile = window.electronAPI.onFileOpened(({ name, content }) => {
      handleLoadText(content, name, '');
    });
    const unsubSupport = window.electronAPI.onOpenSupport?.(() => {
      setShowSupportModal(true);
    });
    return () => {
      unsubFile();
      unsubSupport?.();
    };
  }, [handleLoadText]);

  useEffect(() => {
    if (!helpMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (helpMenuRef.current && !helpMenuRef.current.contains(e.target as Node)) {
        setHelpMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [helpMenuOpen]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleLoadText(reader.result, file.name, '');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleLoadText(reader.result, file.name, '');
      }
    };
    reader.readAsText(file);
  };

  const handleSampleSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const sample = SAMPLE_NC_FILES.find((s) => s.id === e.target.value);
    if (sample) {
      handleLoadText(sample.content, sample.name, sample.id);
    }
  };

  const toggleMax = (view: Exclude<ActiveView, 'quad'>) => {
    setActiveView((prev) => (prev === view ? 'quad' : view));
  };

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Toolbar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <div className="nc-logo-badge">
              <img src={ncLogo} alt="NC Viewer Logo" />
            </div>
            <div className="brand-text">
              <div className="brand-title-row">
                <h1>DSTV / NC1 Viewer</h1>
                <span className="internal-badge" title="For Internal Checking Purposes Only">
                  INTERNAL
                </span>
              </div>
              <span>Tekla Structures · Internal Checking Tool</span>
            </div>
          </div>

          <div className="divider" />

          <button
            className="primary-btn"
            onClick={() => setShowConnectFiles(true)}
            title="Browse &amp; open .nc1 / .nc / .dstv files from Trimble Connect project"
          >
            <Cloud size={14} />
            <span>Connect Files</span>
          </button>

          <button
            className="secondary-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Open a local .nc1, .nc, or .dstv file"
          >
            <Upload size={14} />
            <span>Local NC</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".nc1,.nc,.dstv,.txt"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />

          <select
            className="sample-select"
            value={selectedSampleId}
            onChange={handleSampleSelect}
            title="Load a sample NC1 file"
          >
            {selectedSampleId === '' && (
              <option value="">Loaded: {fileName}</option>
            )}
            {SAMPLE_NC_FILES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="topbar-center">
          <div className="view-switcher">
            <button
              className={`sw-btn ${activeView === 'quad' ? 'active' : ''}`}
              onClick={() => setActiveView('quad')}
              title="Quad View (3D + Top + Front + Bottom)"
            >
              <LayoutGrid size={13} />
              <span>Quad</span>
            </button>
            <button
              className={`sw-btn ${activeView === '3d' ? 'active' : ''}`}
              onClick={() => setActiveView('3d')}
              title="3D Isometric View"
            >
              3D
            </button>
            <button
              className={`sw-btn ${activeView === 'top' ? 'active' : ''}`}
              onClick={() => setActiveView('top')}
              title="Top View (o)"
            >
              Top
            </button>
            <button
              className={`sw-btn ${activeView === 'front' ? 'active' : ''}`}
              onClick={() => setActiveView('front')}
              title="Front View (v)"
            >
              Front
            </button>
            <button
              className={`sw-btn ${activeView === 'bottom' ? 'active' : ''}`}
              onClick={() => setActiveView('bottom')}
              title="Bottom View (u)"
            >
              Bottom
            </button>
            <button
              className={`sw-btn ${activeView === 'behind' ? 'active' : ''}`}
              onClick={() => setActiveView('behind')}
              title="Behind View (h)"
            >
              Behind
            </button>
          </div>
        </div>

        <div className="topbar-right">
          <button
            className={`icon-toggle ${showDimensions ? 'active' : ''}`}
            onClick={() => setShowDimensions((v) => !v)}
            title="Toggle Dimensions"
          >
            <Ruler size={14} />
            <span>Dims</span>
          </button>
          <button
            className={`icon-toggle ${showHiddenLines ? 'active' : ''}`}
            onClick={() => setShowHiddenLines((v) => !v)}
            title="Toggle Hidden / Reference Lines"
          >
            <Eye size={14} />
            <span>Hidden</span>
          </button>
          <button
            className={`icon-toggle ${showScribing ? 'active' : ''}`}
            onClick={() => setShowScribing((v) => !v)}
            title="Toggle Scribing / Layout Marks (PU / KO)"
          >
            <PenTool size={14} />
            <span>Scribe</span>
          </button>
          <button
            className={`icon-toggle ${showAnnotations ? 'active' : ''}`}
            onClick={() => setShowAnnotations((v) => !v)}
            title="Toggle Hardstamps (SI) &amp; Hole Labels"
          >
            <Tag size={14} />
            <span>Stamps</span>
          </button>
          <button
            className={`icon-toggle ${showGrid ? 'active' : ''}`}
            onClick={() => setShowGrid((v) => !v)}
            title="Toggle Grid"
          >
            <Grid size={14} />
          </button>

          <div className="divider" />

          {/* Help Menu with Support button */}
          <div className="help-menu-wrap" ref={helpMenuRef}>
            <button
              className={`icon-toggle ${helpMenuOpen ? 'active' : ''}`}
              onClick={() => setHelpMenuOpen((v) => !v)}
              title="Help &amp; Support"
            >
              <HelpCircle size={14} />
              <span>Help</span>
              <ChevronDown size={12} />
            </button>
            {helpMenuOpen && (
              <div className="help-dropdown">
                <button
                  className="help-dropdown-item"
                  onClick={() => {
                    setHelpMenuOpen(false);
                    setShowSupportModal(true);
                  }}
                >
                  <LifeBuoy size={14} />
                  <div className="help-item-text">
                    <strong>Support</strong>
                    <span>anandbharat.mane@trimble.com</span>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            className={`icon-toggle ${showInspector ? 'active' : ''}`}
            onClick={() => setShowInspector((v) => !v)}
            title={showInspector ? 'Hide Inspector' : 'Show Inspector'}
          >
            {showInspector ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
          </button>
        </div>
      </header>

      {/* 2D Measuring Sub-Toolbar (2D views only) */}
      {activeView !== '3d' && (
        <div className="measure-bar">
          <span className="measure-bar-label">2D MEASURE</span>
          <div className="measure-tool-group">
            <button
              className={`m-btn ${measureTool === 'select' ? 'active' : ''}`}
              onClick={() => setMeasureTool('select')}
              title="Select / Pan (Esc) — Click any added dimension to select &amp; delete"
            >
              <MousePointer2 size={13} />
              <span>Select</span>
            </button>
            <button
              className={`m-btn ${measureTool === 'horizontal' ? 'active' : ''}`}
              onClick={() => {
                setSelectedDimId(null);
                setMeasureTool('horizontal');
              }}
              title="Horizontal Dimension (2D views)"
            >
              <ArrowLeftRight size={13} />
              <span>Horizontal</span>
            </button>
            <button
              className={`m-btn ${measureTool === 'vertical' ? 'active' : ''}`}
              onClick={() => {
                setSelectedDimId(null);
                setMeasureTool('vertical');
              }}
              title="Vertical Dimension (2D views)"
            >
              <ArrowUpDown size={13} />
              <span>Vertical</span>
            </button>
            <button
              className={`m-btn ${measureTool === 'aligned' ? 'active' : ''}`}
              onClick={() => {
                setSelectedDimId(null);
                setMeasureTool('aligned');
              }}
              title="Aligned Dimension (2D views)"
            >
              <MoveDiagonal size={13} />
              <span>Aligned</span>
            </button>
            <button
              className={`m-btn ${measureTool === 'angle' ? 'active' : ''}`}
              onClick={() => {
                setSelectedDimId(null);
                setMeasureTool('angle');
              }}
              title="Angle Dimension (Vertex → Ray 1 → Ray 2)"
            >
              <Compass size={13} />
              <span>Angle</span>
            </button>
            <button
              className={`m-btn ${measureTool === 'radius' ? 'active' : ''}`}
              onClick={() => {
                setSelectedDimId(null);
                setMeasureTool('radius');
              }}
              title="Radius Dimension (Click an arc or hole → Place label)"
            >
              <CircleDot size={13} />
              <span>Radius</span>
            </button>
          </div>

          <span className="measure-hint">
            {measureTool === 'select' &&
              (selectedDimId
                ? 'Dimension selected — press Delete or click Remove.'
                : 'Select a measure tool to add 2D dimensions, or click an added dimension to remove it.')}
            {(measureTool === 'horizontal' ||
              measureTool === 'vertical' ||
              measureTool === 'aligned') &&
              'Click 1st point → 2nd point → click to place dimension line (auto-snaps to vertices & centers).'}
            {measureTool === 'angle' &&
              'Click vertex → 1st ray point → 2nd ray point to measure interior angle.'}
            {measureTool === 'radius' &&
              'Hover & click any arc or hole → move cursor and click to place radius leader.'}
          </span>

          <div className="measure-actions">
            <button
              className="m-btn danger"
              disabled={!selectedDimId}
              onClick={handleDeleteSelectedDim}
              title="Remove selected dimension (Delete)"
            >
              <Trash2 size={13} />
              <span>Remove</span>
            </button>
            {userDimensions.length > 0 && (
              <button
                className="m-btn"
                onClick={handleClearAllDims}
                title="Clear all added dimensions"
              >
                Clear All ({userDimensions.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="workspace">
        <main className={`viewport-grid ${activeView === 'quad' ? 'mode-quad' : 'mode-single'}`}>
          {(activeView === 'quad' || activeView === '3d') && (
            <Viewport3D
              file={parsedFile}
              isMaximized={activeView === '3d'}
              onToggleMaximize={() => toggleMax('3d')}
              showGrid={showGrid}
              showScribing={showScribing}
              showAnnotations={showAnnotations}
            />
          )}

          {(activeView === 'quad' || activeView === 'top') && (
            <Viewport2D
              file={parsedFile}
              face="o"
              title="Top View (2D)"
              badgeText="TOP · o"
              badgeClass="badge-top"
              isMaximized={activeView === 'top'}
              onToggleMaximize={() => toggleMax('top')}
              showDimensions={showDimensions}
              showHiddenLines={showHiddenLines}
              showAnnotations={showAnnotations}
              showScribing={showScribing}
              showGrid={showGrid}
              measureTool={measureTool}
              userDimensions={userDimensions.filter((d) => d.face === 'o')}
              selectedDimId={selectedDimId}
              onAddDimension={handleAddDimension}
              onSelectDimension={setSelectedDimId}
            />
          )}

          {(activeView === 'quad' || activeView === 'front') && (
            <Viewport2D
              file={parsedFile}
              face="v"
              title="Front View (2D)"
              badgeText="FRONT · v"
              badgeClass="badge-front"
              isMaximized={activeView === 'front'}
              onToggleMaximize={() => toggleMax('front')}
              showDimensions={showDimensions}
              showHiddenLines={showHiddenLines}
              showAnnotations={showAnnotations}
              showScribing={showScribing}
              showGrid={showGrid}
              measureTool={measureTool}
              userDimensions={userDimensions.filter((d) => d.face === 'v')}
              selectedDimId={selectedDimId}
              onAddDimension={handleAddDimension}
              onSelectDimension={setSelectedDimId}
            />
          )}

          {(activeView === 'quad' || activeView === 'bottom') && (
            <Viewport2D
              file={parsedFile}
              face="u"
              title="Bottom View (2D)"
              badgeText="BOTTOM · u"
              badgeClass="badge-bottom"
              isMaximized={activeView === 'bottom'}
              onToggleMaximize={() => toggleMax('bottom')}
              showDimensions={showDimensions}
              showHiddenLines={showHiddenLines}
              showAnnotations={showAnnotations}
              showScribing={showScribing}
              showGrid={showGrid}
              measureTool={measureTool}
              userDimensions={userDimensions.filter((d) => d.face === 'u')}
              selectedDimId={selectedDimId}
              onAddDimension={handleAddDimension}
              onSelectDimension={setSelectedDimId}
            />
          )}

          {activeView === 'behind' && (
            <Viewport2D
              file={parsedFile}
              face="h"
              title="Behind View (2D)"
              badgeText="BEHIND · h"
              badgeClass="badge-behind"
              isMaximized={true}
              onToggleMaximize={() => toggleMax('behind')}
              showDimensions={showDimensions}
              showHiddenLines={showHiddenLines}
              showAnnotations={showAnnotations}
              showScribing={showScribing}
              showGrid={showGrid}
              measureTool={measureTool}
              userDimensions={userDimensions.filter((d) => d.face === 'h')}
              selectedDimId={selectedDimId}
              onAddDimension={handleAddDimension}
              onSelectDimension={setSelectedDimId}
            />
          )}
        </main>

        {showInspector && <InspectorPanel file={parsedFile} />}
      </div>

      {/* Footer / Copyright Bar */}
      <footer className="app-footer">
        <span>© 2026, Trimble Inc. All rights reserved.</span>
        <span className="footer-sep">·</span>
        <span className="footer-internal">Internal Checking Tool</span>
        <span className="footer-sep">·</span>
        <span className="footer-tc-status">
          {tcSession.mode === 'connected' && tcSession.project
            ? `Trimble Connect: ${tcSession.project.name}`
            : 'Trimble Connect Extension (Preview Mode)'}
        </span>
        <span className="footer-spacer" />
        <button className="footer-support-btn" onClick={() => setShowSupportModal(true)}>
          Support: anandbharat.mane@trimble.com
        </button>
      </footer>

      {/* Trimble Connect Project File Browser Modal */}
      {showConnectFiles && (
        <ConnectFilesModal
          session={tcSession}
          onTokenAcquired={(token) =>
            setTcSession((prev) => ({ ...prev, accessToken: token }))
          }
          onFileLoaded={(name, content) => handleLoadText(content, name, '')}
          onClose={() => setShowConnectFiles(false)}
        />
      )}

      {/* Support Modal */}
      {showSupportModal && <SupportModal onClose={() => setShowSupportModal(false)} />}

      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="drop-overlay">
          <div className="drop-box">
            <Upload size={36} />
            <h2>Drop DSTV / NC1 File Here</h2>
            <p>Supports Tekla Structures .nc1, .nc, and .dstv files</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
