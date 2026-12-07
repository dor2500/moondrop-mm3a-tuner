const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const pngToIco = require('png-to-ico');

const buildDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(buildDir, { recursive: true });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#18191e"/>
      <stop offset="1" stop-color="#0a0b0e"/>
    </linearGradient>
    <linearGradient id="acc" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3b82f6"/>
      <stop offset="1" stop-color="#0a6cff"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ebd59e"/>
      <stop offset="1" stop-color="#8b6f36"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <rect x="16" y="16" width="480" height="480" rx="100" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>
  <!-- Stylized Speaker / Wave Emblem -->
  <circle cx="256" cy="256" r="168" fill="#111216" stroke="url(#gold)" stroke-width="10"/>
  <circle cx="256" cy="256" r="126" fill="#181a20" stroke="rgba(255,255,255,0.07)" stroke-width="3"/>
  <!-- Parametric EQ Curve -->
  <path d="M126 278 C176 278, 196 186, 256 186 C316 186, 336 312, 386 244"
        fill="none" stroke="url(#acc)" stroke-width="18" stroke-linecap="round"/>
  <circle cx="192" cy="240" r="14" fill="#3b82f6" stroke="#fff" stroke-width="5"/>
  <circle cx="256" cy="186" r="16" fill="#22c55e" stroke="#fff" stroke-width="5"/>
  <circle cx="328" cy="276" r="14" fill="#f59e0b" stroke="#fff" stroke-width="5"/>
</svg>`;

(async () => {
  const pngPath = path.join(buildDir, 'icon.png');
  await sharp(Buffer.from(svg)).resize(512, 512).png().toFile(pngPath);

  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const bufs = await Promise.all(sizes.map((s) => sharp(Buffer.from(svg)).resize(s, s).png().toBuffer()));
  const icoFn = typeof pngToIco === 'function' ? pngToIco : pngToIco.default;
  const icoBuf = await icoFn(bufs);
  fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuf);
  console.log('Generated build/icon.png and build/icon.ico');
})();
