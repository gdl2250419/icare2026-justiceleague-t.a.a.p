/**
 * Must be imported before anything from 'cesium' is used: tells Cesium where its workers,
 * textures and widget files are served from (copied to public/cesium by tools/copy-cesium.mjs).
 * Relative to the page, so the build still works from any folder or static host.
 */
(window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = new URL('./cesium/', document.baseURI).href;
export {};
