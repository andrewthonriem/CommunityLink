# CommunityLink — Assets

All images, illustrations and icons for the CommunityLink platform.

## Folder structure

```
assets/
├── images/
│   ├── choir.jpeg          — Community photo (hero + mission section)
│   └── mentor.jpeg         — Mentor/student photo (mission section)
│
├── illustrations/
│   ├── hero-banner.svg     — Hero section network graphic
│   ├── mission.svg         — Mission section map with stats
│   ├── org-dashboard.svg   — Org dashboard preview graphic
│   ├── auth-welcome.svg    — Auth modal welcome illustration
│   ├── admin-hero.svg      — Admin page hero illustration
│   ├── admin-card.svg      — Admin dashboard stat card illustration
│   ├── admin-approval.svg  — Admin approval workflow diagram
│   └── empty-state.svg     — Empty search results illustration
```

## Usage in code

```js
// In user.js
const IMAGES = {
  choir:  'assets/images/choir.jpeg',
  mentor: 'assets/images/mentor.jpeg'
};
```

```html
<!-- Illustrations -->
<img src="assets/illustrations/hero-banner.svg" alt="..." />
<img src="assets/illustrations/empty-state.svg" alt="No results found" />

<!-- Admin page -->
<img src="assets/illustrations/admin-hero.svg" alt="..." />
<img src="assets/illustrations/admin-approval.svg" alt="..." />
```

## Adding new assets

- **Photos**: drop `.jpeg` / `.png` / `.webp` into `assets/images/`
- **Illustrations**: SVG files go in `assets/illustrations/` — use the design tokens (`#0B3C26`, `#FDFBF7`, `#E27D60`)
- **Icons**: standalone SVG icons go in `assets/icons/`
