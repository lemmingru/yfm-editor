# Changelog

## [0.6.4] - 2026-12-28

### Fixed

- Switching back from reading or preview no longer opens a collapsed section
  above the current passage in WebKit. Repeated mode changes reuse the same
  source position until the document or scroll position changes.
- Nested list items now use their own text height for positioning. The visual
  editor restores the position as soon as its content is attached.

## [0.6.3] - 2026-12-28

### Fixed

- Switching between WYSIWYG, Markdown, preview, split view and reading keeps
  the current passage in view. Both panes follow the position in split view.
- Dragging to select text in a long WYSIWYG document after scrolling no longer
  extends the selection to an earlier part of the document.

## [0.6.2] - 2026-12-28

### Fixed

- Reading mode disables the editor settings gear and closes its menu if it
  was open. Returning to editing restores the settings.

## [0.6.1] - 2026-12-28

### Changed

- Reading mode keeps the toolbar visible and dims editing controls. The same
  book button enters and leaves reading mode. The status bar shows **Read only**.
- Press ⌘F or Ctrl+F to search the reader. Esc closes search or an open dialog
  first, then returns to editing.

## [0.6.0] - 2026-12-28

### Added

- Reading mode with document outline, zoom and a gallery of resolved images.
  Press ⌥⌘R to read the current draft or return to editing.
- Russian and English slash menu shortcuts for formulas, diagrams and YFM blocks.
- Table cell selection, background controls and independent horizontal and
  vertical alignment, multiline checkbox labels and code wrapping controls.

### Changed

- Upgraded to Gravity UI Markdown Editor 16, UIKit 8, Diplodoc Transform 5
  and markdown-it 15. Reading and split preview share Markdown Viewer 1.
- WYSIWYG now writes image sizes as width and height attributes and YFM cell
  alignment as halign and valign. Generic Markdown attributes can become text.
- The macOS build signs the complete application bundle ad hoc by default.

### Fixed

- Toggling spell checking no longer recreates the editor and discards unsaved edits.

## [0.5.2] - 2026-12-03

### Fixed

- The link popup in the desktop editor opens HTTP and HTTPS links in the default browser. Query parameters and fragments are preserved.

## [0.5.1] - 2026-11-15

### Added

- Document text zoom from 75% to 200% in WYSIWYG, Markdown, and preview. Use the
  **View** menu or ⌘+ (or ⌘=), ⌘−, and ⌘0 on macOS. The status bar shows the
  current zoom for each window.

### Changed

- The desktop app bundles Inter fonts for offline startup and includes the
  third-party license notices.

## [0.5.0] - 2026-10-25

### Added

- Local images in WYSIWYG and split preview. Relative paths resolve from the
  Markdown file's folder; absolute paths and `file:` URLs are also supported.
  Encoded paths, Unicode filenames, and SVG fragments work alongside HTTP(S)
  image URLs.
- Localized placeholders for unavailable images, showing the original source
  and a retry button. Loading failures and retries preserve the Markdown,
  image dimensions, titles, links, and the document's saved state.
- Regression coverage for local and remote images, missing files, retrying,
  preview updates, and changes to the document location.

### Changed

- Local image paths are resolved again after saving a document in another
  folder. Late loading results from the previous location are ignored.
- The desktop app serves local images through Tauri's asset protocol with
  access granted per image file. Resolved URLs remain in the display layer
  rather than being written back to the document.

## [0.4.0] - 2026-10-24

### Added

- Document outline sidebar with heading navigation in WYSIWYG and Markdown modes,
  active-section highlighting, and collapsible subsections.
- Toolbar toggle and localized **View → Document Outline** menu command
  (⌥⌘O on macOS). Outline visibility is remembered for each saved file; narrow
  windows use an overlay that closes after navigation.
- Regression coverage for outline navigation, per-document view state, Markdown
  round-trips, and unavailable images.

### Fixed

- Opening a document with unavailable or protected images no longer marks it as
  edited. Failed image loads preserve the original image nodes, dimensions,
  titles, and links instead of replacing them with plain Markdown text.

### Changed

- Updated editor, Diplodoc, Tauri, build, and test dependencies and lockfiles.
- Source builds now require Node.js 24 LTS (or 26+), npm 11.5.1+, and Rust 1.90+;
  `.nvmrc` selects Node.js 24.
- Kept the previous browser build targets for compatibility with the system
  WebView after the Vite upgrade.
