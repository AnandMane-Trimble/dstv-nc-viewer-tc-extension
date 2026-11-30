import React, { useState } from 'react';
import { FileCode2, Info, Layers } from 'lucide-react';
import { DstvFile } from '../dstv/types';

interface InspectorPanelProps {
  file: DstvFile;
}

type InspectorTab = 'properties' | 'entities' | 'source';

const PROFILE_CODE_LABELS: Record<string, string> = {
  I: 'I / H-Beam',
  L: 'Angle (L)',
  U: 'Channel (U)',
  B: 'Plate / Sheet',
  RU: 'Round Bar',
  RO: 'Round Tube',
  M: 'Rectangular Tube',
  C: 'C-Profile',
  T: 'T-Profile',
  SO: 'Special Profile',
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({ file }) => {
  const [tab, setTab] = useState<InspectorTab>('properties');
  const h = file.header;

  const isPlate = h.codeProfile === 'B';
  const approxWeightKg = isPlate
    ? (h.weightByMeter * (h.length / 1000) * (h.profileHeight / 1000))
    : (h.weightByMeter * (h.length / 1000));

  return (
    <aside className="inspector-panel">
      <div className="inspector-tabs">
        <button
          className={`ins-tab ${tab === 'properties' ? 'active' : ''}`}
          onClick={() => setTab('properties')}
        >
          <Info size={14} />
          <span>Header</span>
        </button>
        <button
          className={`ins-tab ${tab === 'entities' ? 'active' : ''}`}
          onClick={() => setTab('entities')}
        >
          <Layers size={14} />
          <span>Blocks</span>
          <span className="tab-count">
            {file.externalContours.length +
              file.internalContours.length +
              file.holes.length +
              file.markings.length +
              file.numerations.length}
          </span>
        </button>
        <button
          className={`ins-tab ${tab === 'source' ? 'active' : ''}`}
          onClick={() => setTab('source')}
        >
          <FileCode2 size={14} />
          <span>NC1</span>
        </button>
      </div>

      <div className="inspector-body">
        {tab === 'properties' && (
          <div className="prop-sections">
            <section className="prop-section">
              <h4>Identification</h4>
              <div className="prop-grid">
                <span>File Name</span>
                <strong>{file.fileName}</strong>
                <span>Order ID</span>
                <strong>{h.orderId || '—'}</strong>
                <span>Drawing ID</span>
                <strong>{h.drawingId || '—'}</strong>
                <span>Phase ID</span>
                <strong>{h.phaseId || '—'}</strong>
                <span>Piece ID</span>
                <strong>{h.pieceId || '—'}</strong>
                <span>Steel Grade</span>
                <strong className="accent">{h.steelQuality || '—'}</strong>
                <span>Quantity</span>
                <strong>{h.quantity} pcs</strong>
              </div>
            </section>

            <section className="prop-section">
              <h4>Profile &amp; Geometry</h4>
              <div className="prop-grid">
                <span>Profile</span>
                <strong className="accent">{h.profile || '—'}</strong>
                <span>Code Profile</span>
                <strong>
                  {h.codeProfile} ({PROFILE_CODE_LABELS[h.codeProfile] ?? 'Custom'})
                </strong>
                <span>Length</span>
                <strong>{h.length.toFixed(2)} mm</strong>
                {h.sawLength !== undefined && (
                  <>
                    <span>Saw Length</span>
                    <strong>{h.sawLength.toFixed(2)} mm</strong>
                  </>
                )}
                <span>{isPlate ? 'Plate Width' : 'Profile Height'}</span>
                <strong>{h.profileHeight.toFixed(2)} mm</strong>
                <span>{isPlate ? 'Flange / Thick' : 'Flange Width'}</span>
                <strong>{h.flangeWidth.toFixed(2)} mm</strong>
                <span>Flange Thick.</span>
                <strong>{h.flangeThickness.toFixed(2)} mm</strong>
                <span>{isPlate ? 'Plate Thick.' : 'Web Thick.'}</span>
                <strong>{h.webThickness.toFixed(2)} mm</strong>
                <span>Root Radius</span>
                <strong>{h.radius.toFixed(2)} mm</strong>
              </div>
            </section>

            <section className="prop-section">
              <h4>Mass, Surface &amp; Skew Cuts</h4>
              <div className="prop-grid">
                <span>Unit Weight</span>
                <strong>
                  {h.weightByMeter.toFixed(3)} {isPlate ? 'kg/m²' : 'kg/m'}
                </strong>
                <span>Est. Piece Mass</span>
                <strong>{approxWeightKg.toFixed(2)} kg</strong>
                <span>Painting Area</span>
                <strong>
                  {h.paintingSurfaceByMeter.toFixed(3)} {isPlate ? 'm²/m²' : 'm²/m'}
                </strong>
                <span>Web Start / End</span>
                <strong>
                  {h.webStartCut.toFixed(1)}° / {h.webEndCut.toFixed(1)}°
                </strong>
                <span>Flange Start / End</span>
                <strong>
                  {h.flangeStartCut.toFixed(1)}° / {h.flangeEndCut.toFixed(1)}°
                </strong>
              </div>
            </section>

            {h.textInfo.some(Boolean) && (
              <section className="prop-section">
                <h4>Piece Text Info</h4>
                <div className="text-info-list">
                  {h.textInfo.map((txt, i) =>
                    txt ? (
                      <div key={i} className="text-info-item">
                        <span className="ti-idx">#{i + 1}</span>
                        <span>{txt}</span>
                      </div>
                    ) : null
                  )}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'entities' && (
          <div className="prop-sections">
            <section className="prop-section">
              <h4>Block Summary</h4>
              <div className="summary-chips">
                <div className="sum-chip">
                  <span>AK External</span>
                  <strong>{file.externalContours.length}</strong>
                </div>
                <div className="sum-chip">
                  <span>IK Internal</span>
                  <strong>{file.internalContours.length}</strong>
                </div>
                <div className="sum-chip">
                  <span>BO Holes</span>
                  <strong>{file.holes.length}</strong>
                </div>
                <div className="sum-chip">
                  <span>SI Stamp</span>
                  <strong>{file.numerations.length}</strong>
                </div>
                <div className="sum-chip">
                  <span>PU/KO Mark</span>
                  <strong>{file.markings.length}</strong>
                </div>
                <div className="sum-chip">
                  <span>SC/KA</span>
                  <strong>{file.cuts.length + file.bends.length}</strong>
                </div>
              </div>
            </section>

            {file.holes.length > 0 && (
              <section className="prop-section">
                <h4>Holes (BO)</h4>
                <div className="entity-table-wrap">
                  <table className="entity-table">
                    <thead>
                      <tr>
                        <th>Face</th>
                        <th>X</th>
                        <th>Y</th>
                        <th>Ø / Slot</th>
                      </tr>
                    </thead>
                    <tbody>
                      {file.holes.map((bo, i) => (
                        <tr key={i}>
                          <td>
                            <span className={`face-tag face-${bo.face}`}>{bo.face}</span>
                          </td>
                          <td>{bo.x.toFixed(1)}</td>
                          <td>{bo.y.toFixed(1)}</td>
                          <td>
                            {bo.isSlot
                              ? bo.slotHeight > 0
                                ? `${bo.slotWidth}×${bo.slotHeight} (R${(bo.diameter / 2).toFixed(0)})`
                                : `Ø${bo.diameter}×${bo.slotWidth}`
                              : `Ø${bo.diameter}${bo.depth > 0 ? ` ↓${bo.depth}` : ''}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {file.externalContours.length > 0 && (
              <section className="prop-section">
                <h4>External Contours (AK)</h4>
                <div className="entity-list">
                  {file.externalContours.map((ak, i) => {
                    const arcCount = ak.points.filter((p) => Math.abs(p.radius) > 1e-4).length;
                    return (
                      <div key={i} className="entity-row">
                        <span className={`face-tag face-${ak.face}`}>{ak.face}</span>
                        <span>{ak.points.length} pts</span>
                        {arcCount > 0 && <span className="arc-badge">{arcCount} arcs</span>}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {file.markings.length > 0 && (
              <section className="prop-section">
                <h4>Scribing / Layout Marks (PU / KO)</h4>
                <div className="entity-list">
                  {file.markings.map((mk, i) => {
                    const first = mk.points[0];
                    return (
                      <div key={i} className="entity-row">
                        <span className={`face-tag face-${mk.face}`}>{mk.face}</span>
                        <strong className={mk.type === 'PU' ? 'pu-text' : 'ko-text'}>
                          {mk.type}
                        </strong>
                        <span>{mk.points.length} pts</span>
                        {first && (
                          <span className="muted" style={{ marginLeft: 'auto' }}>
                            ({first.x.toFixed(0)}, {first.y.toFixed(0)})
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {file.numerations.length > 0 && (
              <section className="prop-section">
                <h4>Hardstamps / Numeration (SI)</h4>
                <div className="entity-list">
                  {file.numerations.map((si, i) => (
                    <div key={i} className="entity-row">
                      <span className={`face-tag face-${si.face}`}>{si.face}</span>
                      <strong className="si-text">{si.text}</strong>
                      <span className="muted">
                        ({si.x.toFixed(0)}, {si.y.toFixed(0)})
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'source' && (
          <div className="source-view">
            {file.rawText.replace(/\r\n/g, '\n').split('\n').map((line, idx) => {
              const isComment = line.startsWith('**');
              const isBlock =
                !isComment &&
                line.length >= 2 &&
                line[0] !== ' ' &&
                line.slice(2).trim().length === 0;
              return (
                <div
                  key={idx}
                  className={`src-line ${
                    isComment ? 'src-comment' : isBlock ? 'src-block' : ''
                  }`}
                >
                  <span className="src-ln">{idx + 1}</span>
                  <span className="src-code">{line || ' '}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
