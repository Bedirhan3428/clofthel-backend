const fs = require('fs');
const path = require('path');
const babel = require(path.resolve(__dirname, '../node_modules/@babel/core'));

const srcPath = path.resolve(__dirname, '../src/services/lightweightResolver.js');
const outPath = path.resolve(__dirname, 'mobileResolver.cjs');

const src = fs.readFileSync(srcPath, 'utf8');
const transformed = babel.transformSync(src, {
  babelrc: false,
  configFile: false,
  plugins: [path.resolve(__dirname, '../node_modules/@babel/plugin-transform-modules-commonjs')],
});

fs.writeFileSync(outPath, transformed.code, 'utf8');
console.log(`Compiled mobile lightweightResolver.js -> desktop/mobileResolver.cjs (${transformed.code.length} bytes)`);
