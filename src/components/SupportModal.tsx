import React, { useState } from 'react';
import { Check, Copy, Mail, ShieldAlert, X } from 'lucide-react';
import ncLogo from '../assets/nc-logo.png';

interface SupportModalProps {
  onClose: () => void;
}

const SUPPORT_EMAIL = 'anandbharat.mane@trimble.com';

export const SupportModal: React.FC<SupportModalProps> = ({ onClose }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-header-brand">
            <div className="nc-logo-badge sm">
              <img src={ncLogo} alt="NC Viewer Logo" />
            </div>
            <span className="modal-header-title">DSTV / NC1 Viewer</span>
            <span className="internal-badge">INTERNAL</span>
          </div>
          <button className="vp-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <h3>DSTV / NC1 File Viewer — Support</h3>
          <p className="modal-desc">
            Tekla Structures NC (DSTV 7th Ed.) 3D &amp; 2D inspection tool.
          </p>

          <div className="internal-notice">
            <ShieldAlert size={16} />
            <span>
              <strong>Internal Use Only:</strong> This application is intended for internal
              Trimble checking and verification purposes.
            </span>
          </div>

          <div className="support-box">
            <span className="support-label">Support Contact</span>
            <div className="support-email-row">
              <Mail size={15} className="support-mail-icon" />
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Trimble%20DSTV%20NC1%20Viewer%20(Internal)%20Support`}
                className="support-email-link"
              >
                {SUPPORT_EMAIL}
              </a>
              <button className="copy-btn" onClick={handleCopy} title="Copy email address">
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <span className="copyright-text">
            © 2026, Trimble Inc. All rights reserved.
          </span>
          <button className="primary-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
