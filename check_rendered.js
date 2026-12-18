const http = require('http');

function fetchPage(path) {
  return new Promise((resolve) => {
    http.get('http://localhost:8080' + path, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    }).on('error', () => resolve(''));
  });
}

async function checkAll() {
  const pages = ['/', '/pets/cats/', '/contact-us/', '/about/', '/pet-match/', '/admin/', '/testimonials/', '/original-adoption-application.html'];
  
  for (const page of pages) {
    const html = await fetchPage(page);
    // Remove script and style contents
    const bodyOnly = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
                         .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                         .replace(/<!--[\s\S]*?-->/g, '')
                         .replace(/<[^>]+>/g, ' ')  // strip tags
                         .replace(/\s+/g, ' ')
                         .trim();
    
    // Look for code patterns in visible text
    const patterns = [
      { regex: /\bfunction\b/, name: 'function' },
      { regex: /\bvar\s+\w+\s*=/, name: 'var assignment' },
      { regex: /\bconst\s+\w+\s*=/, name: 'const assignment' },
      { regex: /\blet\s+\w+\s*=/, name: 'let assignment' },
      { regex: /\bif\s*\(/, name: 'if statement' },
      { regex: /\bfor\s*\(/, name: 'for loop' },
      { regex: /\.addEventListener/, name: 'addEventListener' },
      { regex: /\.querySelector/, name: 'querySelector' },
      { regex: /document\./, name: 'document.' },
      { regex: /window\./, name: 'window.' },
      { regex: /console\./, name: 'console.' },
      { regex: /\$\./, name: '$.' },
      { regex: /<%=/, name: '<%=' },
      { regex: /<%/, name: '<%' },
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
      const match = bodyOnly.match(p.regex);
      if (match) {
        console.log('POTENTIAL CODE LEAK in ' + page + ': ' + p.name + ' -> ' + match[0]);
        const idx = bodyOnly.indexOf(match[0]);
        console.log('  Context: ' + bodyOnly.substring(Math.max(0, idx - 50), idx + 100));
      }
    }
  }
  console.log('Done checking');
}

checkAll();