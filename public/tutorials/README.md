# VERTEX Local Tutorials

This folder contains the locally bundled tutorial videos and preview images
displayed in the VERTEX Tutorials tab.

## Adding a tutorial

1. Place the tutorial video in this folder as `<name>.mp4`.
2. Place its preview image in this folder as `<name>.png`.
3. Open `manifest.json`.
4. Add an entry to the `tutorials` array.
5. Give the entry a unique ID.
6. Set its title, description, category and filenames.
7. Set `durationSec` to the known duration in seconds.
8. Set `addedAt` to the tutorial's addition date.
9. Update the manifest's `updatedAt`.
10. Refresh the Tutorials tab, or wait for its 10-minute cache to expire.

## Manifest entry example

{
  "id": "tut-example",
  "title": "Example Tutorial",
  "description": "A description of the tutorial.",
  "category": "Tutorials",
  "durationSec": 120,
  "videoUrl": "Example_Tutorial.mp4",
  "thumbnailUrl": "Example_Tutorial.png",
  "addedAt": "2026-12-30"
}

## Important notes

- Video and preview filenames must match the actual files.
- IDs must be unique.
- Video and thumbnail paths are relative to this folder.
- Duration is automatically updated in the UI using browser video metadata.
- A durationSec value of 0 means that the duration is not yet known.
- The Tutorials tab uses sessionStorage caching with a 10-minute TTL.
- The Refresh button forces a fresh manifest request.

The hard-coded TUTORIAL_GUIDES collection remains available as a fallback
if the local manifest is unavailable.

## Future community tutorials

Community-hosted tutorials can use the same manifest structure.

A future community tutorial catalog can fetch a remote manifest while
retaining the existing local catalog as the built-in source.