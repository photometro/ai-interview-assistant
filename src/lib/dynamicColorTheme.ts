import { argbFromRgb, blueFromArgb, greenFromArgb, Hct, hexFromArgb, QuantizerCelebi, redFromArgb, Score, TonalPalette } from '@material/material-color-utilities';

const NEUTRAL_SOURCE = argbFromRgb(110, 110, 110);
const SAMPLE_SIZE = 120;
const palettes = new Map<string, Promise<Record<string, string>>>();

function wallpaperUrls(backgroundImage: string) {
  const pattern = /url\((?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi;
  return [...backgroundImage.matchAll(pattern)]
    .map((match) => (match[1] ?? match[2] ?? match[3] ?? '').trim())
    .filter(Boolean);
}

function readPixels(context: CanvasRenderingContext2D) {
  const { width, height } = context.canvas;
  const bytes = context.getImageData(0, 0, width, height).data;
  const pixels: number[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    if (bytes[i + 3] >= 240) pixels.push(argbFromRgb(bytes[i], bytes[i + 1], bytes[i + 2]));
  }
  return pixels;
}

function selectSource(pixels: number[]) {
  const clusters = QuantizerCelebi.quantize(pixels, 24);
  const representative = new Map<number, number>();
  let coloredArea = 0;
  let red = 0;
  let green = 0;
  let blue = 0;
  let total = 0;
  for (const [color, population] of clusters) {
    red += redFromArgb(color) * population;
    green += greenFromArgb(color) * population;
    blue += blueFromArgb(color) * population;
    total += population;
    if (population < pixels.length * .025) continue;
    const { chroma, tone } = Hct.fromInt(color);
    if (tone >= 14 && tone <= 98 && chroma >= 9) {
      coloredArea += population;
      representative.set(color, population);
    }
  }

  if (!total) return NEUTRAL_SOURCE;
  // Use the overall tint for subdued images so a small vivid detail cannot set the theme.
  const average = argbFromRgb(Math.round(red / total), Math.round(green / total), Math.round(blue / total));
  if (coloredArea < total * .18) return average;
  return Score.score(representative, { desired: 1, fallbackColorARGB: average })[0];
}

async function sampleWallpaper(backgroundImage: string, backgroundColor: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return NEUTRAL_SOURCE;

  context.fillStyle = backgroundColor;
  context.fillRect(0, 0, 1, 1);
  const [fallback = NEUTRAL_SOURCE] = readPixels(context);
  for (const url of wallpaperUrls(backgroundImage).reverse()) {
    try {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = new URL(url, window.location.href).href;
      await image.decode();
      const scale = Math.min(1, SAMPLE_SIZE / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = readPixels(context);
      if (pixels.length) return selectSource(pixels);
    } catch {
      // Try the next layer when an image fails to load or blocks pixel access.
    }
  }
  return fallback;
}

function paletteFromSource(source: number) {
  const { hue, chroma } = Hct.fromInt(source);
  const colorfulness = chroma < 4.5 ? 0 : Math.min(chroma, 27);
  const accent = TonalPalette.fromHueAndChroma(hue, colorfulness);
  const neutral = TonalPalette.fromHueAndChroma(hue, Math.min(colorfulness * .23, 4));
  const wash = TonalPalette.fromHueAndChroma(hue, Math.min(colorfulness * .58, 14));
  const accentTone = (tone: number) => hexFromArgb(accent.tone(tone));
  const neutralTone = (tone: number) => hexFromArgb(neutral.tone(tone));
  const washTone = (tone: number) => hexFromArgb(wash.tone(tone));

  return {
    '--theme-accent': accentTone(38),
    '--theme-accent-hover': accentTone(31),
    '--theme-accent-dark': accentTone(86),
    '--theme-accent-dark-on': accentTone(19),
    '--theme-tint': washTone(93),
    '--theme-page': washTone(94),
    '--theme-panel': washTone(98),
    '--theme-well': washTone(96),
    '--theme-control': washTone(92),
    '--theme-inset': neutralTone(98),
    '--theme-border': washTone(87),
    '--theme-text': neutralTone(16),
    '--theme-body': neutralTone(29),
    '--theme-muted': neutralTone(40),
    '--theme-subtle': neutralTone(44),
    '--theme-practice-glow': washTone(91),
    '--theme-practice-edge': washTone(94),
  };
}

export function deriveDynamicColorTheme(backgroundImage: string, backgroundColor: string) {
  const key = JSON.stringify([backgroundImage, backgroundColor]);
  let palette = palettes.get(key);
  if (!palette) {
    palette = sampleWallpaper(backgroundImage, backgroundColor).then(paletteFromSource);
    palettes.set(key, palette);
  }
  return palette;
}
