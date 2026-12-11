// Host tool: save the guest QR as a PNG. The QR opens https://<site>/?guest=<GUEST_CODE>.
// The code comes in on stdin, so it stays out of shell history and off the screen:
//
//   pbpaste | node scripts/guest-qr.mjs <output folder> [site]
//
// Copy GUEST_CODE (the Vercel environment variable) before you run it.
// WARNING: the PNG holds the guest code. Keep it out of git, and show it only at the event.
import { join, resolve } from 'node:path';
import QRCode from 'qrcode';

const [outDir, site = 'https://horse.jasonjlai.net'] = process.argv.slice(2);
const stop = (text) => {
  console.error(text);
  process.exit(1);
};

if (!outDir) stop('Usage: pbpaste | node scripts/guest-qr.mjs <output folder> [site]');
if (process.stdin.isTTY) stop('Send the guest code on stdin. Example: pbpaste | node scripts/guest-qr.mjs <output folder>');

let input = '';
for await (const chunk of process.stdin) input += chunk;
const lines = input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
if (lines.length === 0) stop('No guest code came in. Copy GUEST_CODE first.');
if (lines.length > 1) stop('The input has more than one line. Copy only GUEST_CODE.');
const code = lines[0];
if (/\s/.test(code)) stop('The guest code has a space in it. Copy only GUEST_CODE.');

const base = `${site.replace(/\/+$/, '')}/?guest=`;
const url = base + encodeURIComponent(code);
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
const file = join(resolve(outDir), `crypto-horse-guest-qr-${stamp}.png`);

// Large and with a wide quiet zone, so phones read it from a printout or a screen.
await QRCode.toFile(file, url, { width: 1200, margin: 4, errorCorrectionLevel: 'M' });
console.log(`Saved ${file}`);
console.log(`The QR opens ${base}… (code hidden, ${code.length} characters).`);
