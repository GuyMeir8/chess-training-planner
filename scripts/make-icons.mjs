// Makes the app icons and splash screens from assets/icon.svg.
// Run from the project folder:  node scripts/make-icons.mjs
// Writes assets/*.png (inputs for @capacitor/assets), then generates every Android
// size, and public/favicon.svg for the browser tab.
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

const svg = readFileSync('assets/icon.svg', 'utf8')
const part = (id) => svg.match(new RegExp(`<g id="${id}"[\\s\\S]*?</g>\\s*(?=<g id=|</svg>)`))[0]
const wrap = (inner, size = 1024, bg = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}">${bg}${inner}</svg>`
const png = (text, file) => sharp(Buffer.from(text)).png().toFile(file)

// Full icon, and the two layers of Android's adaptive icon.
await png(wrap(part('background') + part('foreground')), 'assets/icon-only.png')
await png(wrap(part('background')), 'assets/icon-background.png')
await png(wrap(part('foreground')), 'assets/icon-foreground.png')

// Splash: the pawn small in the middle of the app's background colour.
const splash = (bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2732 2732" width="2732" height="2732"><rect width="2732" height="2732" fill="${bg}"/><g transform="translate(1110 1110) scale(0.5)">${part('background').replace('<rect width="1024" height="1024"', '<rect width="1024" height="1024" rx="180"')}${part('foreground')}</g></svg>`
await png(splash('#f6f5f2'), 'assets/splash.png')
await png(splash('#17191c'), 'assets/splash-dark.png')

// Browser tab icon: rounded square.
writeFileSync(
  'public/favicon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><clipPath id="r"><rect width="1024" height="1024" rx="200"/></clipPath><g clip-path="url(#r)">${part('background')}${part('foreground')}</g></svg>\n`,
)

// Desktop/installed-website icons (used by public/manifest.webmanifest and index.html).
// Rounded square with see-through corners, like the phone icon; "maskable" is the full
// square, which Windows/Android crop to their own shape.
const rounded = (size) =>
  wrap(`<clipPath id="r"><rect width="1024" height="1024" rx="200"/></clipPath><g clip-path="url(#r)">${part('background')}${part('foreground')}</g>`, size)
await png(rounded(192), 'public/icon-192.png')
await png(rounded(512), 'public/icon-512.png')
await png(wrap(part('background') + part('foreground'), 512), 'public/icon-maskable-512.png')
await png(wrap(part('background') + part('foreground'), 180), 'public/apple-touch-icon.png')

if (process.argv.includes('--web-only')) process.exit(0)

execSync('npx capacitor-assets generate --android --iconBackgroundColor "#2f6f4f" --iconBackgroundColorDark "#2f6f4f" --splashBackgroundColor "#f6f5f2" --splashBackgroundColorDark "#17191c"', { stdio: 'inherit' })
