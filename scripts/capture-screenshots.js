const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const outDir = path.join(__dirname, '..', 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const candidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const browser = candidates.find((p) => fs.existsSync(p));
if (!browser) {
  console.error('Edge/Chrome not found for screenshot capture.');
  process.exit(1);
}

const indexUrl = 'file:///' + path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/');

const shots = [
  { file: '01-connect.png', query: '' },
  { file: '02-official-presets.png', query: '?demo=1&tab=official' },
  { file: '03-parametric-eq.png', query: '?demo=1&tab=advanced' },
  { file: '04-custom-presets.png', query: '?demo=1&tab=custom' },
  { file: '05-configs-io.png', query: '?demo=1&tab=configs' },
  { file: '06-hebrew-rtl.png', query: '?demo=1&tab=advanced&lang=he' },
  { file: '07-audio-test.png', query: '?demo=1&tab=audiotest' },
];

for (const s of shots) {
  const target = path.join(outDir, s.file);
  execFileSync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--window-size=1400,880',
    '--virtual-time-budget=2500',
    `--screenshot=${target}`,
    indexUrl + s.query,
  ], { stdio: 'ignore' });
  console.log('Captured', s.file);
}
