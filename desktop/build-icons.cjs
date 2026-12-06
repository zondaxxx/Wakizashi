'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { renderAppIconPng, buildIcoBuffer } = require('./icons.cjs');

const assetsDir = path.resolve(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const pngPath = path.join(assetsDir, 'icon.png');
const icoPath = path.join(assetsDir, 'icon.ico');

const pngBuf = renderAppIconPng(256);
const icoBuf = buildIcoBuffer([16, 32, 48, 64, 128, 256]);

fs.writeFileSync(pngPath, pngBuf);
fs.writeFileSync(icoPath, icoBuf);

console.log(`Generated ${pngPath} (${pngBuf.length} bytes)`);
console.log(`Generated ${icoPath} (${icoBuf.length} bytes)`);
