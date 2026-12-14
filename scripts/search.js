'use strict';

// Generate only when the feature is enabled; no external search plugin needed.
hexo.extend.generator.register('vexo-search', function(locals) {
  const search = this.theme.config.local_search;
  if (!search.enable) return [];
  const urlFor = this.extend.helper.get('url_for');
  const entries = locals.posts.sort('-date').map(post => ({
    title: post.title || '', content: post.content,
    url: urlFor.call({ config: this.config }, post.path, { relative: false })
  }));
  const path = search.path.replace(/^\/+/, '');
  if (path.endsWith('.json')) return { path, data: JSON.stringify(entries) };
  if (!path.endsWith('.xml')) throw new Error('local_search.path must end in .xml or .json');
  const escape = text => String(text || '').replace(/[<>&"']/g, char =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[char]));
  return { path, data: '<?xml version="1.0" encoding="UTF-8"?><search>' + entries.map(entry =>
    '<entry><title>' + escape(entry.title) + '</title><content>' + escape(entry.content) +
    '</content><url>' + escape(entry.url) + '</url></entry>').join('') + '</search>' };
});
