'use strict';

function serialize(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, char =>
    '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}

hexo.extend.helper.register('vexo_json', serialize);
hexo.extend.helper.register('vexo_asset', function(key) {
  const path = this.theme.assets[key];
  return path ? this.url_for(path, { relative: false }) : '';
});
hexo.extend.helper.register('vexo_math_enabled', function() {
  return Boolean(this.theme.mathjax.enable && this.page.mathjax !== false &&
    (!this.theme.mathjax.per_page || this.page.mathjax === true));
});
hexo.extend.helper.register('vexo_menu', function() {
  const normalize = path => path.replace(/index\.html$/, '').replace(/\/+$/, '') || '/';
  const current = normalize(this.url_for(this.page.path || '', { relative: false }));
  return Object.entries(this.theme.menu || {}).map(([name, path]) => {
    const href = this.url_for(path, { relative: false });
    return { name, href, active: normalize(href) === current };
  });
});
hexo.extend.helper.register('vexo_social', function() {
  return Object.entries(this.theme.links.social).flatMap(([name, base]) => {
    const user = this.theme.about[name + '_username'];
    return user ? [{ name, href: base + encodeURIComponent(user) + '/' }] : [];
  });
});
hexo.extend.helper.register('vexo_config', function() {
  const assets = Object.fromEntries(Object.keys(this.theme.assets).map(key => [key, this.vexo_asset(key)]));
  const comment = this.page.comments === false ? '' : this.theme.comment;
  const integrations = {
    mathjax: this.vexo_math_enabled() ? this.url_for(this.theme.mathjax.cdn, { relative: false }) : '',
    google: this.theme.google_analytics || '',
    baidu: this.theme.baidu_id || '',
    comment: comment || '',
    utterances: { repo: this.theme.utterances_repo, issueTerm: this.theme.utterances_issue_term, theme: this.theme.utterances_theme },
    gitment: { owner: this.theme.gitment_owner, repo: this.theme.gitment_repo, clientId: this.theme.gitment_oauth_id },
    disqus: this.theme.disqus_shortname || ''
  };
  // Never serialize OAuth secrets into a public page.
  return { assets, links: this.theme.links, integrations,
    searchPath: this.url_for(this.theme.local_search.path, { relative: false }),
    permalink: this.page.permalink || '', title: this.page.title || this.config.title };
});

module.exports = { serialize };
