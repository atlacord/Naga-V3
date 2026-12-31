const path = require('node:path');

const axios = require('axios');
const { container } = require('@sapphire/framework');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const quantize = require('quantize');

const FONTS_PATH = path.join(__dirname, '..', '..', 'assets', 'fonts');

GlobalFonts.registerFromPath(path.join(FONTS_PATH, 'Inter-Regular.ttf'), 'Naga Regular');
GlobalFonts.registerFromPath(path.join(FONTS_PATH, 'Inter-Medium.ttf'), 'Naga Medium');
GlobalFonts.registerFromPath(path.join(FONTS_PATH, 'Inter-Black.ttf'), 'Naga Black');

const WIDTH = 800;
const HEIGHT = 600;

// Controls the roundness of everything on the card. 0 gives square corners.
const BORDER_RADIUS = 6;

// Font size of the stats, role progress, and bio
const BODY_FONT_SIZE = 24;

// Width of the stat icons, and the space between an icon and its text
const ICON_SIZE = 24;
const ICON_GAP = 9;

// These keep text readable on top of bright backgrounds. The panel color is layered on top of the background tint.
const BACKGROUND_TINT = 'rgba(0, 0, 0, 0.35)';
const PANEL_COLOR = 'rgba(0, 0, 0, 0.45)';

// Used when a color can't be taken from the background
const DEFAULT_BORDER_COLOR = '#ffffff';
const DEFAULT_TEXT_COLOR = '#ffffff';

// Border colors darker than this are lightened so that they stand out from the background. 0 is black and 1 is white.
const MIN_BORDER_LUMINANCE = 0.3;

const DEFAULT_BACKGROUND = 'https://i.imgur.com/gcd6h3O.jpg'; // Same default as v2

const BADGE_SIZE = 35;
const BADGE_COLUMNS = [488, 542, 596, 650, 704];
const BADGE_ROWS = [324, 378, 432, 486];
const EMPTY_BADGE_COLOR = '#8a8a8a';
const EMPTY_BADGE_RADIUS = 4;

const font = (weight, size) => `${size}px "Naga ${weight}", sans-serif`;

// Gets the baseline that vertically centers body text on a point
const centeredBaseline = (centerY) => Math.round(centerY + BODY_FONT_SIZE * 0.364);

/**
 * Downloads the user's profile image. Returns null if it can't be loaded so the renderer can fall back to the default image
 * @param {string} url
 */
async function fetchImage(url) {
  try {
    const { data } = await axios.get(url, {
      responseType: 'arraybuffer',
      headers: { 'User-Agent': 'atlacord/naga' }, // Imgur rejects the default axios user agent
      timeout: 5000,
      maxContentLength: 15 * 1024 * 1024
    });
    return await loadImage(Buffer.from(data));
  } catch (err) {
    container.logger.warn(`Couldn't load profile image ${url}: ${err.message}`);
    return null;
  }
}

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

/**
 * Draws an image so that it fills the given area without being stretched, cropping whatever doesn't fit
 */
function drawCover(ctx, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const cropWidth = width / scale;
  const cropHeight = height / scale;

  ctx.drawImage(
    image,
    (image.width - cropWidth) / 2, (image.height - cropHeight) / 2, cropWidth, cropHeight,
    x, y, width, height
  );
}

/**
 * Shortens text with an ellipsis if it's wider than maxWidth
 */
function truncate(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;

  const characters = [...text];
  while (characters.length && ctx.measureText(`${characters.join('')}…`).width > maxWidth) characters.pop();
  return `${characters.join('').trimEnd()}…`;
}

/**
 * Draws a single line of text, shrinking it down to minSize to fit in maxWidth before resorting to an ellipsis
 */
function fillFittedText(ctx, text, x, y, { weight, size, minSize, maxWidth }) {
  ctx.font = font(weight, size);
  while (size > minSize && ctx.measureText(text).width > maxWidth) ctx.font = font(weight, --size);
  ctx.fillText(truncate(ctx, text, maxWidth), x, y);
}

/**
 * Splits text into lines that fit in maxWidth, keeping the user's own line breaks
 */
function wrapText(ctx, text, maxWidth, maxLines) {
  const fits = (string) => ctx.measureText(string).width <= maxWidth;
  const lines = [];

  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';

    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;

      if (fits(candidate)) {
        line = candidate;
        continue;
      }

      if (line) lines.push(line);
      line = '';

      // Break up words that are too long for a single line, like URLs
      for (const character of word) {
        if (line && !fits(line + character)) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }

    lines.push(line);
  }

  if (lines.length <= maxLines) return lines;

  const visible = lines.slice(0, maxLines);
  visible[maxLines - 1] = truncate(ctx, `${visible[maxLines - 1]}…`, maxWidth);
  return visible;
}

function drawBackground(ctx, image) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  if (!image) return;

  drawCover(ctx, image, 0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = BACKGROUND_TINT;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

/**
 * Gets the relative luminance of a color, from 0 (black) to 1 (white)
 * @param {number[]} rgb
 */
function getLuminance(rgb) {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Mixes a color with just enough white to reach a minimum luminance
 * @param {number[]} rgb
 * @param {number} minLuminance
 */
function lighten(rgb, minLuminance) {
  if (getLuminance(rgb) >= minLuminance) return rgb;

  const mix = (amount) => rgb.map((channel) => channel + (255 - channel) * amount);
  let low = 0;
  let high = 1;

  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (getLuminance(mix(middle)) < minLuminance) low = middle;
    else high = middle;
  }

  return mix(high);
}

/**
 * Gets the border color from the most prominent color in the background
 * @param {Image|null} image
 * @returns {string} A CSS color
 */
function getBorderColor(image) {
  if (!image) return DEFAULT_BORDER_COLOR;

  try {
    // A small copy of the visible area is enough to find the color
    const canvas = createCanvas(WIDTH / 4, HEIGHT / 4);
    const ctx = canvas.getContext('2d');
    drawCover(ctx, image, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

    // Sample every 10th pixel, ignoring transparent ones
    const pixels = [];
    for (let i = 0; i < data.length; i += 4 * 10) {
      if (data[i + 3] >= 127) pixels.push([data[i], data[i + 1], data[i + 2]]);
    }
    if (!pixels.length) return DEFAULT_BORDER_COLOR;

    // Group the pixels into 5 colors, ordered from most to least prominent
    const [color] = quantize(pixels, 5).palette();
    return `rgb(${lighten(color, MIN_BORDER_LUMINANCE).map(Math.round).join(', ')})`;
  } catch (err) {
    container.logger.warn(`Couldn't get a border color from the background: ${err.message}`);
    return DEFAULT_BORDER_COLOR;
  }
}

// Draws user data (avatar, username, and nickname)
function drawUser(ctx, { avatar, nickname, username }) {
  ctx.save();
  roundedRect(ctx, 43, 39, 74, 74, BORDER_RADIUS);
  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  if (avatar) {
    ctx.clip();
    drawCover(ctx, avatar, 43, 39, 74, 74);
  } else {
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.letterSpacing = '-1.5px';
  fillFittedText(ctx, nickname, 144, 75, { weight: 'Medium', size: 44, minSize: 26, maxWidth: 440 });

  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.letterSpacing = '-0.8px';
  fillFittedText(ctx, `${username}`, 147, 107, { weight: 'Medium', size: 28, minSize: 18, maxWidth: 440 });
  ctx.letterSpacing = '0px';
}

// Draws the user's level
function drawLevel(ctx, level) {
  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.font = font('Black', 28);
  ctx.textAlign = 'right';
  ctx.fillText(`Level ${level}`, 757, 103);
  ctx.textAlign = 'left';
}

// Draws the user's Tatsu rank
function drawRank(ctx, rank) {
  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.font = font('Black', 36);
  ctx.textAlign = 'right';
  ctx.fillText(`#${rank}`, 757, 65);
  ctx.textAlign = 'left';
}

/**
 * Draws an icon at ICON_SIZE. Every icon is designed on a 24x24 grid and spans its full width, so that they all match.
 * @param {number} x Left edge of the icon
 * @param {number} centerY Vertical center of the icon
 * @param {Function} draw One of the icon functions below
 */
function drawIcon(ctx, x, centerY, draw) {
  ctx.save();
  ctx.translate(x, centerY - ICON_SIZE / 2);
  ctx.scale(ICON_SIZE / 24, ICON_SIZE / 24);
  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.strokeStyle = DEFAULT_TEXT_COLOR;
  ctx.lineWidth = 2.4;
  draw(ctx);
  ctx.restore();
}

// Birthday icon
function cakeIcon(ctx) {
  // Candles
  for (const candleX of [4.8, 12, 19.2]) {
    ctx.beginPath();
    ctx.ellipse(candleX, 2.7, 2.1, 2.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(candleX - 1.9, 6.4, 3.8, 5);
  }

  // Top layer, with icing along its bottom edge
  ctx.beginPath();
  ctx.moveTo(0, 14.9);
  ctx.lineTo(0, 13.4);
  ctx.quadraticCurveTo(0, 10.4, 3.6, 10.4);
  ctx.lineTo(20.4, 10.4);
  ctx.quadraticCurveTo(24, 10.4, 24, 13.4);
  ctx.lineTo(24, 14.9);
  ctx.quadraticCurveTo(19.2, 18.4, 15.6, 15.7);
  ctx.quadraticCurveTo(12, 13.7, 8.4, 15.7);
  ctx.quadraticCurveTo(4.8, 18.4, 0, 14.9);
  ctx.fill();

  // Bottom layer
  ctx.beginPath();
  ctx.moveTo(0, 17.2);
  ctx.quadraticCurveTo(4.8, 20.2, 8.4, 17.8);
  ctx.quadraticCurveTo(12, 15.8, 15.6, 17.8);
  ctx.quadraticCurveTo(19.2, 20.2, 24, 17.2);
  ctx.lineTo(24, 21.9);
  ctx.quadraticCurveTo(24, 23.9, 21.6, 23.9);
  ctx.lineTo(2.4, 23.9);
  ctx.quadraticCurveTo(0, 23.9, 0, 21.9);
  ctx.fill();
}

// Server credits icon
function creditIcon(ctx) {
  roundedRect(ctx, 1.2, 3.2, 21.6, 17.6, 3);
  ctx.stroke();
  ctx.fillRect(1, 7.5, 22, 3);
  ctx.fillRect(5, 15, 4, 2.4);
  ctx.fillRect(11, 15, 6, 2.4);
}

// XP icon
function xpIcon(ctx) {
  ctx.font = font('Black', 21);
  ctx.letterSpacing = '0px';
  ctx.textAlign = 'center';
  ctx.fillText('XP', 12, 19.6, 25); // Condensed to fit the grid
}

// Server join date icon
function calendarIcon(ctx) {
  roundedRect(ctx, 1.2, 3.7, 21.6, 19.1, 3);
  ctx.stroke();
  ctx.fillRect(1, 9, 22, 2.4);
  ctx.fillRect(5.8, 0, 2.4, 6.5);
  ctx.fillRect(15.8, 0, 2.4, 6.5);
}

// Draw all of the user stats (xp, birthday, etc.)
function drawStats(ctx, { birthday, credits, xp, joined }) {
  const firstRowY = 156;
  const secondRowY = 197;
  const baseline = centeredBaseline(firstRowY);
  const textOffset = ICON_SIZE + ICON_GAP;
  const gap = 24;
  let x = 43;

  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.letterSpacing = '-0.5px';

  // The first row flows from left to right since the width of each stat varies
  drawIcon(ctx, x, firstRowY, cakeIcon);
  x += textOffset;
  fillFittedText(ctx, birthday, x, baseline, { weight: 'Regular', size: BODY_FONT_SIZE, minSize: 12, maxWidth: 220 });
  x += Math.min(ctx.measureText(birthday).width, 220) + gap;

  drawIcon(ctx, x, firstRowY, creditIcon);
  x += textOffset;
  ctx.font = font('Regular', BODY_FONT_SIZE);
  ctx.fillText(String(credits), x, baseline);
  x += ctx.measureText(String(credits)).width + gap;

  drawIcon(ctx, x, firstRowY, xpIcon);
  x += textOffset;
  ctx.fillText(String(xp), x, baseline);

  if (joined) {
    drawIcon(ctx, 43, secondRowY, calendarIcon);
    ctx.fillText(`Joined ${joined}`, 43 + textOffset, centeredBaseline(secondRowY));
  }

  ctx.letterSpacing = '0px';
}

// Draw role progress
function drawRoleProgress(ctx, { xp, nextRoleXP }) {
  const text = nextRoleXP === null ? 'All Roles Unlocked' : `${xp} / ${nextRoleXP}`;

  roundedRect(ctx, 44, 228, 712, 36, BORDER_RADIUS);
  ctx.fillStyle = PANEL_COLOR;
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.font = font('Regular', BODY_FONT_SIZE);
  ctx.letterSpacing = '-0.5px';
  ctx.textAlign = 'center';
  ctx.fillText(text, 400, centeredBaseline(246));
  ctx.textAlign = 'left';
  ctx.letterSpacing = '0px';
}

// Draw the user's bio
function drawAboutMe(ctx, bio) {
  const [left, top, right, bottom, radius] = [44, 292, 756, 560, BORDER_RADIUS];

  roundedRect(ctx, left, top, right - left, bottom - top, radius);
  ctx.fillStyle = PANEL_COLOR;
  ctx.fill();

  // The border has a gap in it for the title, so it can't be a regular rounded rectangle
  ctx.beginPath();
  ctx.moveTo(222, top);
  ctx.arcTo(right, top, right, bottom, radius);
  ctx.arcTo(right, bottom, left, bottom, radius);
  ctx.arcTo(left, bottom, left, top, radius);
  ctx.arcTo(left, top, right, top, radius);
  ctx.lineTo(85, top);
  ctx.stroke();

  ctx.fillStyle = DEFAULT_TEXT_COLOR;
  ctx.font = font('Regular', 22);
  ctx.letterSpacing = '-0.3px';
  ctx.fillText('About Me', 103, 298);

  ctx.font = font('Medium', BODY_FONT_SIZE);
  ctx.letterSpacing = '-0.5px';
  const bioTop = 312;
  const bioHeight = 240;
  const lineHeight = Math.round(BODY_FONT_SIZE * 1.25);
  const maxLines = Math.floor(bioHeight / lineHeight);
  const firstBaseline = bioTop + Math.round(BODY_FONT_SIZE * 0.75);
  wrapText(ctx, bio, 395, maxLines).forEach((line, i) => ctx.fillText(line, 63, firstBaseline + i * lineHeight));
  ctx.letterSpacing = '0px';
}

// TODO: Draw the user's event badges here once they're implemented. For now, every slot is empty and shown as a dot.
function drawBadges(ctx, color) {
  ctx.fillStyle = color;

  for (const y of BADGE_ROWS) {
    for (const x of BADGE_COLUMNS) {
      ctx.beginPath();
      ctx.arc(x + BADGE_SIZE / 2, y + BADGE_SIZE / 2, EMPTY_BADGE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Renders a profile card
 * @param {Object} profile
 * @param {string} profile.nickname
 * @param {string} profile.username
 * @param {string} profile.avatarURL
 * @param {string|null} profile.backgroundURL Falls back to the default background
 * @param {string} profile.bio
 * @param {string} profile.birthday
 * @param {string|null} profile.joined How long ago the member joined, like "10 years ago". Left off the card if null
 * @param {number} profile.level
 * @param {number|null} profile.rank Leaderboard position, left off the card if null
 * @param {number} profile.credits
 * @param {number} profile.xp
 * @param {number|null} profile.nextRoleXP XP needed for the next progression role, or null if they're all unlocked
 * @returns {Promise<Buffer>} A PNG
 */
module.exports = async function renderProfileCard(profile) {
  const { nickname, username, avatarURL, backgroundURL, bio, birthday, joined, level, rank, credits, xp, nextRoleXP } = profile;

  const [avatar, customBackground] = await Promise.all([
    fetchImage(avatarURL),
    backgroundURL ? fetchImage(backgroundURL) : null
  ]);
  const background = customBackground || await fetchImage(DEFAULT_BACKGROUND);

  const borderColor = getBorderColor(background);

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;

  // Everything is clipped to the card's shape, which leaves the corners transparent
  roundedRect(ctx, 0, 0, WIDTH, HEIGHT, BORDER_RADIUS);
  ctx.clip();

  drawBackground(ctx, background);
  drawUser(ctx, { avatar, nickname, username });
  drawLevel(ctx, level);
  if (rank) drawRank(ctx, rank);
  drawStats(ctx, { birthday, credits, xp, joined });
  drawRoleProgress(ctx, { xp, nextRoleXP });
  drawAboutMe(ctx, bio);
  drawBadges(ctx, borderColor);

  return canvas.encode('png');
};
