# Third-party notices

No third-party photographs, generated sample sheets or fonts are included.

## fflate 0.8.2

- Used by the Pixel Maker, Pixel Palette and Sprite Sheet Fixer ZIP workflows.
- License: MIT.
- Source: <https://github.com/101arrowz/fflate>
- The vendored notice is retained at `pixel-maker/vendor/fflate.LICENSE.txt`.

## ffmpeg.wasm

- `@ffmpeg/ffmpeg` 0.12.15 browser wrapper: MIT.
- `@ffmpeg/core` 0.12.10 runtime: GPL-2.0-or-later.
- Source: <https://github.com/ffmpegwasm/ffmpeg.wasm>

The repository includes the browser wrapper in `video-frame-tool/vendor/ffmpeg.js`. The WebAssembly core, worker and JavaScript runtime are downloaded at runtime from jsDelivr, unpkg or esm.sh; the approximately 32 MB core is not committed here. The Pixel Maker, Sprite Sheet Fixer and Video Frame Tool first-party app code are therefore distributed under GPL-2.0-or-later in this repository.

## JSZip 3.10.1

- Used by the Video Frame Tool through cdnjs.
- License: MIT OR GPL-3.0-or-later; this project uses it under the MIT option.
- Source: <https://github.com/Stuk/jszip>

## Prior-art references

The Pixel Maker documentation links to Sprite Fusion Pixel Snapper by Hugo Duprez and Raky Image Color Quantizer as references for workflow ideas. The interface and implementation in this repository are independent.
