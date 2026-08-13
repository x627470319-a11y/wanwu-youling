# Mobile Design QA

Date: 2026-08-13

## Target

- Product direction: Pocket field research station
- Primary viewport: 390 x 844
- Supported range checked: 360-430 px wide
- Flow: Observe home -> Identifying -> Result -> Collection detail

## Validation

- PASS: The observe home keeps capture, album, museum preview, daily task, and bottom navigation in one phone viewport.
- PASS: No horizontal overflow at 360 px, 390 px, or 430 px.
- PASS: Identifying is a dedicated full-screen route with no competing header or bottom navigation.
- PASS: Result opens as an in-app page, with back navigation and no browser popup or new tab.
- PASS: The result action dock remains fixed to the bottom of the viewport.
- PASS: Candidate comparison is collapsed by default and can update the selected species.
- PASS: Back navigation keeps the selected photo for another identification.
- PASS: Collection details open as the next in-app route and return to the result page.
- PASS: Reduced-motion rules cover page transitions and scanning animations.
- PASS: Production build completes successfully.

## Assets

- The home observation image is a generated raster asset owned by this project.
- The optimized asset is 1200 x 900 JPEG at approximately 164 KB.

## Result

Passed for mobile deployment.
