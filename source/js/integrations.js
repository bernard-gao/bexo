(function() {
  'use strict';

  const { config, loadScript, pattern } = window.Vexo;
  const options = config.integrations;
  const warn = error => console.warn('Vexo integration:', error.message);

  if (options.mathjax) {
    window.MathJax = {
      messageStyle: 'none',
      tex2jax: {
        inlineMath: [['$', '$'], ['\\(', '\\)']],
        processEscapes: true,
        ignoreClass: 'article-summary',
        skipTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
      }
    };
    loadScript(options.mathjax).catch(warn);
  }

  const canvas = document.getElementById('share-qrcode');
  if (canvas) {
    loadScript(config.assets.qrious).then(() => {
      new window.QRious({ element: canvas, value: location.href });
    }).catch(warn);
  }

  const utterances = document.getElementById('utterances');
  if (utterances && options.utterances.repo) {
    loadScript(config.assets.utterances, { repo: options.utterances.repo,
      'issue-term': options.utterances.issueTerm, theme: options.utterances.theme,
      crossorigin: 'anonymous' }, utterances).catch(warn);
  }
  if (document.getElementById('uyan_frame')) loadScript(config.assets.uyan).catch(warn);
  if (document.getElementById('comments')) {
    // Legacy Gitment's client-secret OAuth flow is not safe in a static blog.
    document.getElementById('comments').textContent = 'Gitment requires a secure OAuth proxy. Use Utterances instead.';
  }
  if (document.getElementById('disqus_thread') && options.disqus) {
    window.disqus_config = function() {
      this.page.url = config.permalink;
      this.page.identifier = config.permalink;
      this.page.title = config.title;
    };
    if (/^[a-z\d-]+$/i.test(options.disqus)) {
      loadScript(config.links.disqus.replace('{shortname}', options.disqus)).catch(warn);
    }
  }

  if (options.google) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function() { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', options.google);
    loadScript(config.links.google_analytics + '?id=' + encodeURIComponent(options.google)).catch(warn);
  }
  if (options.baidu) {
    window._hmt = window._hmt || [];
    loadScript(config.links.baidu + '?' + encodeURIComponent(options.baidu)).catch(warn);
  }

  const projects = document.getElementById('all-project');
  if (projects) {
    const user = projects.dataset.user;
    if (!user) {
      projects.textContent = 'Configure about.github_username to show projects.';
      return;
    }
    const endpoint = new URL('users/' + encodeURIComponent(user) + '/repos', config.links.github_api);
    endpoint.searchParams.set('per_page', '100');
    fetch(endpoint, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) })
      .then(response => {
        if (!response.ok) throw new Error('GitHub request failed (' + response.status + ')');
        return response.json();
      }).then(repos => {
        const cards = repos.sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 6).map(repo => {
          const section = document.createElement('section');
          section.className = 'project-card';
          const link = document.createElement('a');
          link.className = 'card-wrap';
          link.href = repo.html_url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          const header = document.createElement('div');
          header.className = 'card-header';
          const title = document.createElement('h3');
          title.className = 'card-title';
          title.textContent = repo.name;
          const description = document.createElement('p');
          description.className = 'card-description';
          const text = repo.description || '';
          description.textContent = text.length > 72 ? text.slice(0, 72) + '…' : text;
          const footer = document.createElement('div');
          footer.className = 'card-footer';
          footer.textContent = '★ ' + repo.stargazers_count + '  ⑂ ' + repo.forks_count;
          link.append(header, title, description, footer);
          section.append(link);
          pattern(header, repo.name);
          return section;
        });
        projects.replaceChildren(...cards);
        if (!cards.length) projects.textContent = 'No public projects.';
      }).catch(error => {
        projects.textContent = 'Projects are temporarily unavailable.';
        warn(error);
      });
  }
})();
