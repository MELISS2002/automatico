// Fix the detail page router: getRouteParts() strips "pelis" and returns 3 parts.
// We need to use parts[1] (type) and parts[2] (slug) instead of parts[2] and parts[3].
const fs = require('fs');
const appJsPath = 'C:/Users/dza/Desktop/automatico-main/public/pelis/js/app.js';
let s = fs.readFileSync(appJsPath, 'utf8');

// The current (wrong) fix uses parts[2] and parts[3]
// We need to change it to parts[1] and parts[2]
const oldWrong = 'case "detalle": return parts[2] && parts[3] ? renderDetail(parts[2], parts[3]) : renderHome()';
const newCorrect = 'case "detalle": return parts[1] && parts[2] ? renderDetail(parts[1], parts[2]) : renderHome()';

if (s.includes(oldWrong)) {
  s = s.replace(oldWrong, newCorrect);
  console.log('Fixed router: changed parts[2],parts[3] to parts[1],parts[2]');
} else {
  console.log('Looking for alternative pattern...');
  // Try to find the line
  const idx = s.indexOf('case "detalle"');
  if (idx >= 0) {
    console.log('Found case detalle, checking context...');
    // Just print what's around line 569 area
    const lines = s.split('\n');
    for (let i = 560; i < Math.min(lines.length, 580); i++) {
      console.log((i+1)+':'+lines[i]);
    }
  }
}

fs.writeFileSync(appJsPath, s, 'utf8');
console.log('Done');
