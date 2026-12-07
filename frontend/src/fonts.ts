/**
 * Brand fonts: Matterhorn (body text) and Codec Pro (dashboard headings).
 *
 * Both are commercial typefaces, so they are not bundled by default. Put licensed font files in
 * src/assets/fonts/ (for example Matterhorn-Regular.woff2, Matterhorn-Bold.woff2,
 * CodecPro-Bold.woff2) and they are bundled and registered here automatically, offline included.
 * The weight is read from the file name (Light, Regular, Medium, SemiBold, Bold, ExtraBold, Black…).
 * Fonts installed on the computer are also used (see the local() rules in global.css).
 * With no files, nothing is requested and the app falls back to Inter.
 */
const files = import.meta.glob('./assets/fonts/*.{woff2,woff,otf,ttf}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

const FAMILIES: [RegExp, string][] = [[/^codec/i, 'Codec Pro'], [/^matterhorn/i, 'Matterhorn']];
const WEIGHTS: [RegExp, number][] = [
  [/thin|hairline/i, 100], [/extra-?light|ultra-?light/i, 200], [/light/i, 300], [/medium/i, 500],
  [/semi-?bold|demi-?bold/i, 600], [/extra-?bold|ultra-?bold|heavy/i, 800], [/black|fat/i, 900], [/bold/i, 700],
];

if (typeof document !== 'undefined' && 'fonts' in document) {
  for (const [path, url] of Object.entries(files)) {
    const name = path.split('/').pop()!.replace(/\.[^.]+$/, '');
    const family = FAMILIES.find(([re]) => re.test(name))?.[1];
    if (!family) continue;
    const weight = String(WEIGHTS.find(([re]) => re.test(name.replace(/^(codec\s*pro|matterhorn)/i, '')))?.[1] ?? 400);
    const style = /italic|oblique/i.test(name) ? 'italic' : 'normal';
    new FontFace(family, `url(${url})`, { weight, style, display: 'swap' }).load().then((f) => document.fonts.add(f)).catch(() => { /* bad file: keep the fallback */ });
  }
}
