# Bundled PDF reader

`pdfjs.mjs` is the unmodified `dist/pdfjs.mjs` from the npm package `unpdf@3.0.0` (PDF.js 6.5.438).
It is used only by `scripts/read-document.mjs`, in a separate process.

It is bundled so that adding it didn't change `package-lock.json`: the in-app updater reinstalls
packages when that file changes, which can fail on Windows while the studio is running.

`npm audit` does not cover this file. Check https://github.com/mozilla/pdf.js/security/advisories,
and to update it, copy the same files from a newer `unpdf` and change the versions here and in
`THIRD_PARTY_NOTICES.md`.
