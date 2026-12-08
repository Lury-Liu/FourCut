# Repository Guidelines

## Project Structure

`src/` contains the Premiere UXP panel logic, export planning, caption parsing, SRT generation, and bitrate calculation. `plugin/` contains the UXP manifest, panel HTML, and CSS. `tests/` contains Node-based logic and host-mock tests; `scripts/` contains build, packaging, UI-check, and project-inspection tools. `docs/` contains the Chinese user guide. Generated packages, local Adobe preset templates, project files, and validation data are machine-specific and excluded from Git.

## Build and Development

Use Node.js 22 or newer. Install locked dependencies with `npm ci`; run `npm test` for logic checks and `npm run test:ui` for the simulated panel checks. Build the CCX with `npm run build`, then create a Windows distribution archive with `node scripts/package-release.js`.

The build needs an H.264 Adobe preset template. Keep the template outside the repository and set `FOURCUT_PRESET_SOURCE` to its path, or place a local copy at `local-assets/base.epr`. Do not commit project files or exported media.

## Style and Changes

Use the existing CommonJS style, four-space indentation, semicolons, and single-quoted JavaScript strings. Keep Premiere host calls in `src/host.js`; keep export rules in `src/plan.js`; keep parsing and serialization logic independently testable. Use descriptive test names that state observable behavior.

## Verification

Run the relevant logic tests and UI simulation after changing behavior. The UI checks use a simulated host and do not prove Premiere or Media Encoder output. Test real export behavior only on a project copy and record which parts were verified in Premiere and ME.

## Commits and Pull Requests

Use short imperative commit subjects, for example `Add English SRT batch export`. Describe user-visible behavior and include test results in pull requests. Never include Adobe project files, generated exports, local presets, personal paths, or support logs.
