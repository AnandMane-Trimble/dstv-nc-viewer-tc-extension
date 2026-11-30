# DSTV / NC1 Viewer — Trimble Connect Workspace Extension (Internal)

A **Trimble Connect for Browser** Workspace Extension for inspecting Tekla Structures NC (DSTV 7th Ed.) files in **3D** and **2D** (Top, Front, Bottom, Behind) with 3D bevels/chamfers, scribing (`PU`/`KO`), hardstamps (`SI`), and interactive 2D measuring tools.

> This extension project is kept completely separate from the standalone Electron desktop viewer (`../dstv-nc-viewer`).

## Features
- **Trimble Connect Workspace API integration** (`trimble-connect-workspace-api`):
  - Registers a left-navigation menu item (`DSTV / NC1 Viewer`) with sub-items (`Project NC Files`, `Support`).
  - Reads the active Trimble Connect project (`id`, `name`, `location` region) and requests `accesstoken` permission on demand.
  - Built-in **Connect Files** browser to search or browse project folders and open `.nc1`, `.nc`, and `.dstv` files directly from Trimble Connect.
- **Local fallback:** Also supports **Local NC** file upload, drag-and-drop, and built-in sample files (works even outside Trimble Connect in Preview Mode).
- **Full viewer parity:** 3D isometric view with planar-clipped bevels/chamfers, 3D & 2D scribing (`PU`/`KO`) and hardstamps (`SI`), and 2D measuring tools (Horizontal, Vertical, Aligned, Angle, Radius + OSNAP + Select/Remove).

## Local Development & Preview
```powershell
npm install
npm run dev
```
Open `http://localhost:5174/` to test locally in Preview Mode.

## Building & Deploying to Trimble Connect
1. Build the static web bundle:
   ```powershell
   npm run build
   ```
   This outputs the deployable static files into `dist/` (including `dist/manifest.json` and `dist/nc-logo.png`).
2. Host the `dist/` folder on any HTTPS static host with **CORS enabled (`Access-Control-Allow-Origin: *`)** (e.g., Azure Static Web Apps, GitHub Pages, Netlify, AWS S3 + CloudFront, or an internal Trimble HTTPS web server).
3. Update `dist/manifest.json` (or `public/manifest.json` before building) so `url` and `icon` point to your hosted HTTPS domain:
   ```json
   {
     "title": "DSTV / NC1 Viewer (Internal)",
     "description": "Internal Tekla Structures DSTV / NC1 3D & 2D Viewer with scribing, hardstamps, bevels, and 2D measuring tools.",
     "url": "https://your-host.example.com/index.html",
     "icon": "https://your-host.example.com/nc-logo.png",
     "enabled": true,
     "configCommand": "open_support",
     "extensionType": ["project"]
   }
   ```
4. Register in **Trimble Connect for Browser**:
   - Open your Trimble Connect project → **Settings** → **Extensions** → **Add Custom Extension**.
   - Paste your hosted `https://your-host.example.com/manifest.json` URL and enable it.

## Support
- Contact: `anandbharat.mane@trimble.com`
- © 2026, Trimble Inc. All rights reserved. Internal Checking Tool.
