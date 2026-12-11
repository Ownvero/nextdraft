# Third-party notices

Nextdraft is MIT licensed (see LICENSE). It is installed with `npm ci`, which downloads the
runtime dependencies below from the npm registry. The only bundled library is the PDF reader
described under "Bundled code"; Nextdraft does not modify any of them.
Each package is used under its own licence, available in `node_modules/<package>/`.
`npm run sbom` regenerates the production CycloneDX inventory from `package-lock.json`, including
optional platform-specific packages. Update these notices when the dependency graph changes.

## Bundled code

`vendor/pdfjs/pdfjs.mjs` is Mozilla PDF.js 6.5.438 (Apache-2.0, https://github.com/mozilla/pdf.js) as
built by unpdf 3.0.0 (MIT, https://github.com/unjs/unpdf). Licences are in `vendor/pdfjs/`.

## Runtime dependencies (production, including transitive)

| Package | Version | Licence | Source |
|---|---|---|---|
| @astryxdesign/core | 0.7.21 | MIT | https://github.com/meta/astryx |
| @formatjs/fast-memoize | 3.1.7 | MIT | formatjs/formatjs |
| @formatjs/icu-messageformat-parser | 3.5.18 | MIT | https://github.com/formatjs/formatjs |
| @formatjs/icu-skeleton-parser | 2.1.11 | MIT | https://github.com/formatjs/formatjs |
| @img/colour | 1.1.0 | MIT | https://github.com/lovell/colour |
| @emnapi/runtime | 1.11.3 | MIT | https://github.com/toyobayashi/emnapi |
| @img/sharp-* | 0.35.5 | Apache-2.0, with additional licenses for Windows and WebAssembly variants | https://github.com/lovell/sharp |
| @img/sharp-libvips-* | 1.3.4 | LGPL-3.0-or-later | https://github.com/lovell/sharp-libvips |
| @next/env | 15.5.29 | MIT | https://github.com/vercel/next.js |
| @next/swc-* | 15.5.29 | MIT | https://github.com/vercel/next.js |
| @stylexjs/stylex | 0.19.2 | MIT | https://github.com/facebook/stylex |
| @swc/helpers | 0.5.15 | Apache-2.0 | https://github.com/swc-project/swc |
| client-only | 0.0.1 | MIT |  |
| detect-libc | 2.1.2 | Apache-2.0 | git://github.com/lovell/detect-libc |
| intl-messageformat | 11.2.15 | BSD-3-Clause | git@github.com:formatjs/formatjs |
| lucide-react | 0.475.0 | ISC | https://github.com/lucide-icons/lucide |
| nanoid | 3.3.20 | MIT | ai/nanoid |
| next | 15.5.29 | MIT | vercel/next.js |
| picocolors | 1.1.1 | ISC | alexeyraspopov/picocolors |
| postcss | 8.5.34 | MIT | postcss/postcss |
| react | 19.3.1 | MIT | https://github.com/react/react |
| react-dom | 19.3.1 | MIT | https://github.com/react/react |
| scheduler | 0.28.0 | MIT | https://github.com/react/react |
| semver | 7.8.6 | ISC | https://github.com/npm/node-semver |
| sharp | 0.35.5 | Apache-2.0 | https://github.com/lovell/sharp |
| source-map-js | 1.2.4 | BSD-3-Clause | 7rulnik/source-map-js |
| styled-jsx | 5.1.6 | MIT | vercel/styled-jsx |
| styleq | 0.2.1 | MIT | https://github.com/necolas/styleq |
| tslib | 2.9.1 | 0BSD | https://github.com/Microsoft/tslib |

### Notes on specific licences

- **@img/sharp-*:** Windows variants are Apache-2.0 AND LGPL-3.0-or-later. The `@img/sharp-wasm32`
  declaration also includes MIT. See the exact component expressions in the SBOM.
- **@img/sharp-libvips-* (LGPL-3.0-or-later)**: prebuilt libvips, dynamically loaded by `sharp`
  (a Next.js image dependency). It is fetched unmodified from npm at install time and can be
  replaced with your own libvips build. Source: https://github.com/libvips/libvips
- **caniuse-lite (CC-BY-4.0):** development and build-time browser support data by
  [Can I Use contributors](https://caniuse.com), version `1.0.30001828` in the lockfile.

## External tools (not bundled)

Nextdraft calls tools you install yourself; their licences apply to your installation:
FFmpeg (LGPL/GPL), whisper.cpp (MIT), yt-dlp (Unlicense), cloudflared (Apache-2.0),
HyperFrames, and the AI CLIs you choose (Claude Code, Codex, Antigravity) under their providers' terms.
