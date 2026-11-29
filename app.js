// Transitional stub (v31). The app now loads js/main.js as an ES module.
// A browser or CDN edge that still holds the pre-v31 index.html (cached for
// up to ten minutes) asks for this file; send it to the current page instead
// of leaving it blank. Safe to delete in any later release.
location.replace(location.pathname + '?u=' + Date.now());
