# Holometer Image Tools

画像や動画をサーバーへアップロードせず、ブラウザ内で処理するオープンソースの画像ツール集です。各フォルダはビルド不要のデモとして動き、独立した engine ファイルは別UIからも再利用できます。

This repository contains browser-first image tools extracted from Holometer. Input files stay on the device. The demos run without a build step.

## Tools

| Tool | Core capability | License |
| --- | --- | --- |
| `pixel-maker` | Pixel-grid detection, palette reduction, editing, batch and sprite export | GPL-2.0-or-later |
| `pixel-mosaic` | Photo-mosaic matching in CIE Lab with duplicate controls and source overlay | MIT |
| `color-cleaner` | Similar-color merging and target-palette reduction | MIT |
| `pixel-palette` | Shared-palette extraction, color remapping and GPL/ASE/PNG/CSS export | MIT |
| `video-frame-tool` | MP4 frame extraction and image-sequence MP4/GIF export | GPL-2.0-or-later |
| `pattern-maker` | 37 deterministic seamless patterns | MIT |
| `splash-maker` | Deterministic SVG splash generation | MIT |
| `sprite-sheet-fixer` | Grid detection, frame alignment, background removal, shared palettes and animation export | GPL-2.0-or-later |
| `gb-studio-converter` | Background, Sprite and Actor conversion plus format diagnostics | MIT |

The bundled photo-mosaic sample library is intentionally not included. Use photographs you created or have permission to use. `blue_tools` and `blue_prof` are not in this release because their renderers are still coupled to site-specific UI and publishing behavior.

## Run locally

```sh
git clone https://github.com/Mojah2929Mojaha/holometer-image-tools.git
cd holometer-image-tools
python3 -m http.server 8080
```

Open `http://localhost:8080/`. A local HTTP server is required for Workers and the video runtime.

Run the dependency-free checks with:

```sh
npm test
```

## Reusable engines

- `pattern-maker/pattern-engine.js` — UMD/CommonJS, deterministic pattern tiles.
- `splash-maker/splash-engine.js` — UMD/CommonJS, deterministic SVG output.
- `sprite-sheet-fixer/engine.js` — UMD/CommonJS, RGBA frame analysis and repair.
- `gb-studio-converter/engine.js` — UMD/CommonJS, RGBA conversion and diagnostics.
- `pixel-palette/engine.js` — UMD/CommonJS, OKLab palette extraction, remapping and palette export.
- `color-cleaner/engine.js` and `pixel-maker/palette-engine.js` — browser globals used by their demos.

The demos use Canvas, Blob, File, Worker and `createImageBitmap`. No selected image is uploaded. The video tools fetch `@ffmpeg/ffmpeg`, the GPL-licensed `@ffmpeg/core` WebAssembly runtime, and JSZip from the hosts listed in `THIRD_PARTY_NOTICES.md`.

## Accuracy boundary

GB Studio limits can vary by color mode, scene type and project settings. The converter reports the assumptions used; always confirm the result in the GB Studio version and project configuration you ship with. GB Studio, Aseprite and referenced products are trademarks of their respective owners; this project is unofficial and unaffiliated.

## License

This is a multi-license repository:

- `pixel-maker/`, `sprite-sheet-fixer/` and `video-frame-tool/`: GPL-2.0-or-later.
- Other first-party code: MIT.
- Third-party files and runtime dependencies retain their own licenses.

See `LICENSE`, `LICENSES/` and `THIRD_PARTY_NOTICES.md`.
