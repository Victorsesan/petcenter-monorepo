const fs = require('fs');
const path = require('path');

function checkCodeLeaking(fullPath) {
  const content = fs.readFileSync(fullPath, 'utf8');
  let clean = content.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  clean = clean.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
  clean = clean.replace(/<!--[\s\S]*?-->/g, '');
  
  const patterns = [
    { regex: /\bfunction\b/, name: 'function' },
    { regex: /\bvar\s+\w+\s*=/, name: 'var assignment' },
    { regex: /\bconst\s+\w+\s*=/, name: 'const assignment' },
    { regex: /\blet\s+\w+\s*=/, name: 'let assignment' },
    { regex: /\bif\s*\(/, name: 'if statement' },
    { regex: /\bfor\s*\(/, name: 'for loop' },
    { regex: /\bwhile\s*\(/, name: 'while loop' },
    { regex: /\.addEventListener/, name: 'addEventListener' },
    { regex: /\.querySelector/, name: 'querySelector' },
    { regex: /document\./, name: 'document.' },
    { regex: /window\./, name: 'window.' },
    { regex: /console\./, name: 'console.' },
    { regex: /\$\./, name: '$.' },
    { regex: /<%=/, name: '<%=' },
    { regex: /<%\s/, name: '<% ' },
    { regex: /%>/, name: '%>' },
    { regex: /\{\{/, name: '{{' },
    { regex: /\{%/, name: '{%' },
    { regex: /%\}/, name: '%}' },
    { regex: /\becho\s/, name: 'echo' },
    { regex: /\bprint\s/, name: 'print' },
    { regex: /\$_[A-Z]+/, name: '$_SERVER etc' },
    { regex: /\$\w+\s*=/, name: '$var assignment' },
  ];
  
  for (const p of patterns) {
    const match = clean.match(p.regex);
    if (match) {
      const idx = clean.indexOf(match[0]);
      const context = clean.substring(Math.max(0, idx - 50), idx + 100);
      return { pattern: p.name, match: match[0], context };
    }
  }
  return null;
}

const dir = '/workspace/app/adopt';
const files = [];
function walk(d) {
  const entries = fs.readdirSync(d);
  for (const e of entries) {
    const p = path.join(d, e);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) {
      if (!e.includes('vendor') && !e.includes('Old')) walk(p);
    } else if (e.endsWith('.html') || e.endsWith('.htm')) {
      files.push(p);
    }
  }
}
walk(dir);

for (const f of files) {
  const result = checkCodeLeaking(f);
  if (result) {
    console.log('CODE LEAKING:', f.replace(dir + '/', ''));
    console.log('  Pattern:', result.pattern);
    console.log('  Match:', result.match);
    console.log('  Context:', JSON.stringify(result.context).substring(0, 200));
    console.log('');
  }
}