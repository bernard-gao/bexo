'use strict';

// Add a display label only. Hexo owns tokenization, line numbers and escaping.
hexo.extend.filter.register('after_post_render', function(data) {
  if (typeof data.content !== 'string') return data;
  data.content = data.content.replace(/<figure class="highlight(?: ([^"]+))?"/g, (tag, classes) => {
    const language = (classes || 'text').split(' ')[0].replace(/[^a-z\d_+-]/gi, '');
    return tag + ' data-lang="' + language.toUpperCase() + '"';
  });
  return data;
});
