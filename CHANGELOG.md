# Changelog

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
