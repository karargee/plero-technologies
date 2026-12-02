// Checks what the browser sent before anything is counted or paid for.
import { UserError } from '../../shared/trading/errors.js';

const MAX_IMAGE = 3.7 * 1024 * 1024; // just under 5 MB once base64 encoded

// Trust the bytes, not the file name.
export function imageType(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function readImages(list) {
  if (!Array.isArray(list) || !list.length) throw new UserError('Add a chart screenshot first.');
  if (list.length > 4) throw new UserError('Send up to 4 screenshots at a time.');
  return list.map((m) => {
    const buf = Buffer.from(typeof m?.data === 'string' ? m.data : '', 'base64');
    const mediaType = imageType(buf);
    if (!mediaType) throw new UserError('That file is not a PNG, JPEG or WebP image.', 415);
    if (buf.length > MAX_IMAGE) throw new UserError('That image is too large.', 413);
    const [width, height] = [m.width, m.height].map((n) => Math.round(Number(n)));
    if (!(width > 0 && width < 10000 && height > 0 && height < 10000)) throw new UserError('The size of that image is missing.');
    return { data: buf.toString('base64'), mediaType, width, height, timeframe: /^\d{1,2}[mhDWM]$/.test(m.timeframe) ? m.timeframe : '' };
  });
}
