'use strict';

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function closingDelimiter(source, delimiter, start) {
  let position = source.indexOf(delimiter, start);
  while (position !== -1) {
    let slashes = 0;
    for (let i = position - 1; i >= 0 && source[i] === '\\'; i--) slashes++;
    if (slashes % 2 === 0) return position;
    position = source.indexOf(delimiter, position + delimiter.length);
  }
  return -1;
}

// TeX is opaque to Markdown. Use the renderer's extension API, not a replacement
// renderer or post-render search/replace (which would already have lost \,).
hexo.extend.filter.register('marked:extensions', function(extensions) {
  if (!this.theme.config.mathjax.enable) return;
  extensions.push({
    name: 'vexo_math_block', level: 'block',
    start(source) {
      const index = source.search(/(?:^|\n) {0,3}(?:\$\$|\\\[)/);
      if (index >= 0) return index;
    },
    tokenizer(source) {
      const opening = /^ {0,3}(\$\$|\\\[)/.exec(source);
      if (!opening) return;
      const delimiter = opening[1] === '$$' ? '$$' : '\\]';
      const end = closingDelimiter(source, delimiter, opening[0].length);
      if (end === -1) return;
      const trailing = /^[ \t]*(?:\r?\n|$)/.exec(source.slice(end + delimiter.length));
      if (!trailing) return;
      return { type: 'vexo_math_block', math: source.slice(0, end + delimiter.length).trim(),
        raw: source.slice(0, end + delimiter.length + trailing[0].length) };
    },
    renderer(token) {
      return '<div class="math-source math-display">' + escapeHtml(token.math) + '</div>\n';
    }
  }, {
    name: 'vexo_math_inline', level: 'inline',
    start(source) {
      const index = source.search(/\$|\\\(/);
      if (index >= 0) return index;
    },
    tokenizer(source) {
      const opening = /^(\$\$|\$|\\\()/.exec(source);
      if (!opening) return;
      const delimiter = opening[1] === '\\(' ? '\\)' : opening[1];
      const start = opening[0].length;
      const end = closingDelimiter(source, delimiter, start);
      if (end <= start) return;
      if (delimiter === '$' && (/\s/.test(source[start]) || /\s/.test(source[end - 1]) ||
        /\d/.test(source[end + 1] || '') || source.slice(start, end).includes('\n'))) return;
      const raw = source.slice(0, end + delimiter.length);
      return { type: 'vexo_math_inline', raw };
    },
    renderer(token) {
      return '<span class="math-source">' + escapeHtml(token.raw) + '</span>';
    }
  });
});
