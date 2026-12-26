const fs = require('fs'), { execSync } = require('child_process');
fs.mkdirSync('dist/f', { recursive: true });
const copy = (a, b) => fs.copyFileSync('node_modules/' + a, 'dist/f/' + b);
copy('@fontsource-variable/afacad-flux/files/afacad-flux-latin-wght-normal.woff2', 'display.woff2');
copy('@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2', 'body.woff2');
copy('@fontsource/source-code-pro/files/source-code-pro-latin-500-normal.woff2', 'mono.woff2');
copy('material-symbols/material-symbols-outlined.woff2', 'icons.woff2');
execSync('npx tailwindcss -c tailwind.config.js -i input.css -o dist/app.css --minify', { stdio: 'inherit' });
