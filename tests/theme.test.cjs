const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createRequire } = require('node:module');
const Hexo = require('hexo');
const yaml = createRequire(require.resolve('hexo'))('js-yaml');
const { JSDOM } = createRequire(require.resolve('hexo-renderer-marked'))('jsdom');
const renderer = createRequire(require.resolve('hexo-renderer-marked'))('./lib/renderer');
const ejs = createRequire(require.resolve('hexo-renderer-ejs'))('ejs');
const theme = path.resolve(__dirname, '..');
const blog = path.resolve(theme, '../..');
let hexo, temp;

test.before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vexo-regression-'));
  fs.mkdirSync(path.join(temp, 'themes'));
  fs.symlinkSync(theme, path.join(temp, 'themes/vexo'), 'dir');
  fs.symlinkSync(path.join(blog, 'node_modules'), path.join(temp, 'node_modules'), 'dir');
  fs.cpSync(path.join(blog, 'source'), path.join(temp, 'source'), { recursive: true });
  fs.appendFileSync(path.join(temp, 'source/about/index.md'), '\n\n# About content fixture\n\nA longer paragraph for testing the About reading layout.\n\n- List item\n');
  fs.copyFileSync(path.join(blog, 'package.json'), path.join(temp, 'package.json'));
  const siteConfig = fs.readFileSync(path.join(blog, '_config.yml'), 'utf8')
    .replace(/^url:.*$/m, 'url: https://example.test/blog/')
    .replace(/^tag_dir:.*$/m, 'tag_dir: topics');
  fs.writeFileSync(path.join(temp, '_config.yml'), siteConfig);
  const themeConfig = yaml.load(fs.readFileSync(path.join(blog, '_config.vexo.yml'), 'utf8'));
  themeConfig.colors = { ...themeConfig.colors, primary: '#123456', 'toc-text': '#374151' };
  fs.writeFileSync(path.join(temp, '_config.vexo.yml'), yaml.dump(themeConfig));
  fs.appendFileSync(path.join(temp, '_config.yml'), '\nroot: /blog/\narchive_generator:\n  per_page: 2\n');
  for (let i = 1; i <= 4; i++) {
    fs.writeFileSync(path.join(temp, 'source/_posts/fixture-' + i + '.md'),
      '---\ntitle: Fixture ' + i + '\ndate: ' + (i === 1 ? '2025-01-01' : '2026-02-0' + i) + '\ntags: ["C++", "中文 / tag"]\ncategories: [Engineering, Notes]\ncatalog: false\n---\n\nBody ' + i);
  }
  hexo = new Hexo(temp, { silent: true });
  await hexo.init();
  await hexo.call('generate', { force: true });
});
test.after(async () => {
  if (hexo) await hexo.exit();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});
const html = file => fs.readFileSync(path.join(temp, 'public', file), 'utf8');
const render = async text => (await hexo.post.render('fixture.md', { content: text })).content;

test('Marked, not MathJax, consumes punctuation escapes without the extension', async () => {
  const raw = String.raw`$\hat f(\xi)\,e^x$`;
  const context = { config: hexo.config, execFilterSync() {}, model: hexo.model.bind(hexo), source_dir: hexo.source_dir };
  const baseline = renderer.call(context, { text: raw }, {});
  assert.ok(baseline.includes(String.raw`\hat f(\xi),e`));
  assert.ok(!baseline.includes(String.raw`\,`));
  assert.ok((await render(raw)).includes(raw));
});
test('math preserves TeX, escapes HTML, and leaves code/currency untouched', async () => {
  const rendered = await render(String.raw`Inline $a_k\,b_k$ and \(x\{y\}\).

$$
\hat f(\xi)\,e^x
$$

\[
\frac{x}{y}\,d\xi
\]

$\text{<script>bad</script>}$`);
  assert.ok(rendered.includes(String.raw`$a_k\,b_k$`));
  assert.ok(rendered.includes(String.raw`\hat f(\xi)\,e`));
  assert.ok(rendered.includes(String.raw`\frac{x}{y}\,d\xi`));
  assert.ok(!rendered.includes('<script>'));
  assert.ok(!rendered.includes('<em>'));
  assert.ok(!rendered.includes('<br>'));
  const code = await render('Code `$x$`\n\n```text\n$x$\n```\n\nPrice $12.\n\n| Item | Price |\n| --- | ---: |\n| A | $1600 |\n| B | $12 |');
  assert.ok(!code.includes('math-source'));
});
test('Hexo page layouts create About and Tags, with standard site metadata', () => {
  const about = html('about/index.html');
  const tags = html('tags/index.html');
  assert.ok(about.includes('<h1>Bernard</h1>'));
  assert.ok(tags.includes('taxonomy-cloud'));
  assert.ok(tags.includes('C++'));
  assert.ok(about.includes('aria-current="page">About'));
  assert.ok(about.includes('name="keywords"'));
  assert.ok(!about.includes('name="keyword"'));
  assert.ok(!about.includes('John Doe'));
  assert.ok(!about.includes('js/integrations.js"></script>'));
});
test('About keeps its centered profile separate from left-aligned long-form content', () => {
  const dom = new JSDOM('<style>' + html('css/style.css') + '</style>' + html('about/index.html'));
  const document = dom.window.document;
  const profile = document.querySelector('.about-profile');
  const content = document.querySelector('article.about-content.markdown-content');
  assert.ok(profile && content);
  assert.ok(!profile.contains(content));
  assert.ok(content.querySelector('h1'));
  assert.ok(content.querySelector('li'));
  assert.equal(dom.window.getComputedStyle(profile).textAlign, 'center');
  assert.equal(dom.window.getComputedStyle(content).textAlign, 'left');
  assert.equal(dom.window.getComputedStyle(content).maxWidth, '48rem');
  const css = html('css/style.css');
  assert.ok(css.includes('.author .about-profile > h1'));
  assert.ok(!/\.author h1\s*\{/.test(css));
  dom.window.close();
});
test('resources and tag links respect root, custom tag_dir, and theme overrides', () => {
  const home = html('index.html');
  assert.ok(home.includes('href="/blog/about/"'));
  assert.ok(home.includes('href="/blog/topics/C/"'));
  assert.ok(home.includes('src="/blog/js/script.js"'));
  const settings = html('css/settings.css');
  assert.ok(settings.includes('--color-primary: #123456;'));
  assert.ok(settings.includes('url("/blog/css/images/logo.png")'));
  assert.ok(settings.includes('url("/blog/fonts/SourceSansPro.ttf")'));
});
test('favicon and logo use the unified assets configuration in generated pages', () => {
  const document = new JSDOM(html('index.html')).window.document;
  assert.equal(document.querySelector('link[rel="icon"]').getAttribute('href'), '/blog/images/favicon.png');
  const config = JSON.parse(document.getElementById('vexo-config').textContent);
  assert.equal(config.assets.favicon, '/blog/images/favicon.png');
  assert.equal(config.assets.logo, '/blog/css/images/logo.png');
  assert.equal(document.querySelector('.wechat-share img').getAttribute('src'), config.assets.logo);
});
test('favicon supports remote URLs, falls back to logo, and is omitted when both are empty', () => {
  const template = fs.readFileSync(path.join(theme, 'layout/_partial/head.ejs'), 'utf8');
  const asset = hexo.extend.helper.get('vexo_asset');
  const urlFor = hexo.extend.helper.get('url_for');
  function iconHref(overrides) {
    const assets = { ...hexo.theme.config.assets, ...overrides };
    const context = { theme: { assets }, url_for: (path, options) => urlFor.call({ config: hexo.config }, path, options) };
    const output = ejs.render(template, { page: {}, config: hexo.config,
      theme: { ...hexo.theme.config, assets }, vexo_asset: key => asset.call(context, key), css: () => '' });
    return new JSDOM(output).window.document.querySelector('link[rel="icon"]')?.getAttribute('href');
  }
  assert.equal(iconHref({ favicon: '', logo: 'images/site-logo.svg' }), '/blog/images/site-logo.svg');
  assert.equal(iconHref({ favicon: 'https://example.test/site.ico' }), 'https://example.test/site.ico');
  assert.equal(iconHref({ favicon: '', logo: '' }), undefined);
});
test('custom logo paths reach the generated CSS without changing About-specific assets', async () => {
  const assets = hexo.theme.config.assets;
  const about = { ...hexo.theme.config.about };
  try {
    hexo.theme.config.assets = { ...assets, logo: 'images/custom-logo.svg' };
    const settings = await hexo.extend.generator.get('vexo-settings').call(hexo);
    assert.ok(settings.data.includes('--asset-logo: url("/blog/images/custom-logo.svg")'));
    assert.deepEqual(hexo.theme.config.about, about);
  } finally { hexo.theme.config.assets = assets; }
});
test('archive routes use scoped paginated posts instead of all site.posts', () => {
  const month = new JSDOM(html('archives/2026/02/index.html')).window.document;
  const titles = [...month.querySelectorAll('.archive-title')].map(link => link.textContent);
  assert.equal(titles.length, 2);
  assert.ok(titles.every(title => title.startsWith('Fixture')));
  assert.ok(!titles.includes('Fixture 1'));
  assert.ok(month.querySelector('.guide-pager'));
  const year = html('archives/2025/index.html');
  assert.ok(year.includes('Fixture 1'));
  assert.ok(!year.includes('Fixture 2'));
});
test('only deferred first-party scripts run, and optional disabled features stay disabled', () => {
  const document = new JSDOM(html('index.html')).window.document;
  assert.ok([...document.querySelectorAll('script[src]')].every(script => script.defer));
  assert.equal(document.querySelectorAll('script:not([src]):not([type="application/json"])').length, 0);
  assert.ok(!document.querySelector('.popup-trigger'));
  assert.ok(!fs.existsSync(path.join(temp, 'public/search.xml')));
  assert.ok(!document.querySelector('script[src*="jquery"],script[src*="highlight"],script[src*="fastclick"]'));
  const config = JSON.parse(document.getElementById('vexo-config').textContent);
  assert.equal(config.integrations.comment, '');
  assert.equal(config.integrations.google, '');
  assert.ok(!JSON.stringify(config).includes('client_secret'));
});
test('the code fixture is highlighted once by Hexo and keeps its language labels', () => {
  const article = html('2026/11/28/hello-world/index.html');
  assert.ok(article.includes('data-lang="JAVASCRIPT"'));
  assert.ok(article.includes('<span class="keyword">function</span>'));
  assert.ok(article.includes(String.raw`\hat f(\xi)\,e`));
  assert.ok(article.includes(String.raw`\,d\xi`));
  assert.ok(!article.includes('highlight.min.js'));
});
test('articles without a TOC render normally and do not require a catalog target', () => {
  const article = html('2025/01/01/fixture-1/index.html');
  assert.ok(article.includes('Body 1'));
  assert.ok(!article.includes('<aside class="catalog-container"'));
  assert.ok(article.includes('defer src="/blog/js/script.js"'));
});
test('runtime configuration cannot close its script element', () => {
  const serialize = hexo.extend.helper.get('vexo_json');
  const value = { title: '</script><script>alert(1)</script>', url: "https://example.test/?x=1&y='two'" };
  const json = serialize(value);
  assert.ok(!json.includes('<'));
  assert.deepEqual(JSON.parse(json), value);
});
test('TOC typography stays style-owned while colors remain configurable', () => {
  const settings = html('css/settings.css');
  assert.ok(!settings.includes('--toc-'));
  assert.equal(hexo.theme.config.toc, undefined);
  assert.equal(yaml.load(fs.readFileSync(path.join(blog, '_config.vexo.yml'), 'utf8')).toc, undefined);
  assert.ok(settings.includes('--color-toc-text: #374151;'));
  const css = html('css/style.css');
  assert.ok(css.includes('font-size: 0.875rem'));
  assert.ok(css.includes('padding-inline-start: 0.8125rem'));
  assert.ok(css.includes('font-weight: 600'));
  assert.ok(css.includes('line-height: 1.65'));
  assert.ok(css.includes('PingFang SC'));
  assert.ok(css.includes('color: var(--color-toc-text)'));
  assert.ok(css.includes('[aria-current=\'location\']') || css.includes('[aria-current="location"]'));
});
test('TOC text and selected links have readable contrast', () => {
  const colors = hexo.theme.config.colors;
  function luminance(hex) {
    const rgb = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return rgb.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  }
  for (const [text, background] of [['toc-text', 'surface'], ['toc-active', 'toc-active-background'], ['toc-active', 'toc-hover-background']]) {
    const a = luminance(colors[text]), b = luminance(colors[background]);
    assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, text);
  }
});
test('TOC follows scrolling, highlights one item, and scrolls only its own viewport', () => {
  const dom = new JSDOM('<header class="header"><a aria-current="page">Home</a></header>' +
    '<aside class="catalog-container"><ol class="toc-nav">' +
    ['One', 'Two', 'Three'].map(text => '<li><a href="#' + text + '">' + text + '</a></li>').join('') + '</ol></aside>' +
    '<main class="markdown-content">' + ['One', 'Two', 'Three'].map(text => '<h2 id="' + text + '">' + text + '</h2>').join('') + '</main>' +
    '<script id="vexo-config" type="application/json">{"assets":{"geopattern":""}}</script>',
  { url: 'https://example.test/article/', runScripts: 'outside-only' });
  const { window } = dom;
  const document = window.document;
  let pageY = 0;
  Object.defineProperty(window, 'scrollY', { get: () => pageY });
  Object.defineProperty(window, 'innerHeight', { value: 600 });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 1600 });
  Object.defineProperty(document.querySelector('header'), 'offsetHeight', { value: 60 });
  window.matchMedia = () => ({ matches: true });
  window.requestAnimationFrame = callback => { callback(); return 0; };
  const nav = document.querySelector('.toc-nav');
  nav.getBoundingClientRect = () => ({ top: 80, bottom: 180 });
  document.querySelectorAll('h2').forEach((heading, index) => {
    heading.getBoundingClientRect = () => ({ top: [120, 420, 920][index] - pageY });
  });
  document.querySelectorAll('.toc-nav a').forEach((link, index) => {
    link.getBoundingClientRect = () => ({ top: 80 + index * 90 - nav.scrollTop, bottom: 110 + index * 90 - nav.scrollTop });
  });
  window.eval(fs.readFileSync(path.join(theme, 'source/js/script.js'), 'utf8'));
  const active = () => [...document.querySelectorAll('.toc-nav [aria-current="location"]')].map(link => link.textContent);
  assert.deepEqual(active(), ['One']);
  pageY = 400;
  window.dispatchEvent(new window.Event('scroll'));
  assert.deepEqual(active(), ['Two']);
  pageY = 1100;
  window.dispatchEvent(new window.Event('scroll'));
  assert.deepEqual(active(), ['Three']);
  assert.ok(nav.scrollTop > 0);
  assert.equal(pageY, 1100);
  nav.scrollTop = 0;
  window.dispatchEvent(new window.Event('resize'));
  assert.deepEqual(active(), ['Three']);
  assert.ok(nav.scrollTop > 0);
  assert.equal(document.querySelector('header a').getAttribute('aria-current'), 'page');
  document.querySelector('aside').style.display = 'none';
  pageY = 0;
  window.dispatchEvent(new window.Event('scroll'));
  assert.deepEqual(active(), ['Three']);
  document.querySelector('aside').style.display = 'block';
  window.dispatchEvent(new window.Event('resize'));
  assert.deepEqual(active(), ['One']);
  dom.window.close();
});
test('JavaScript repairs special headings and safely handles malformed/missing hashes', () => {
  const dom = new JSDOM(html('2026/11/28/hello-world/index.html'), { url: 'https://example.test/blog/article/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const config = window.document.getElementById('vexo-config');
  const data = JSON.parse(config.textContent);
  data.assets.geopattern = '';
  config.textContent = JSON.stringify(data);
  window.matchMedia = () => ({ matches: true });
  let target;
  window.HTMLElement.prototype.scrollIntoView = function() { target = this; };
  const errors = [];
  window.addEventListener('error', event => errors.push(event.error));
  const before = window.document.querySelector('figure').innerHTML;
  window.eval(fs.readFileSync(path.join(theme, 'source/js/script.js'), 'utf8'));
  assert.equal(window.document.querySelector('figure').innerHTML, before);
  const headings = [...window.document.querySelectorAll('.markdown-content h1,.markdown-content h2,.markdown-content h3,.markdown-content h4,.markdown-content h5,.markdown-content h6')];
  assert.ok(headings.every(heading => heading.id));
  assert.equal(new Set(headings.map(heading => heading.id)).size, headings.length);
  const link = [...window.document.querySelectorAll('.toc-nav a')].find(link => link.textContent === '<ins>');
  link.click();
  assert.equal(target.textContent, '<ins>');
  assert.ok(window.location.hash.includes('heading-ins'));
  for (const href of ['#%ZZ', '#missing', '#']) { link.setAttribute('href', href); link.click(); }
  assert.deepEqual(errors, []);
  assert.equal(window.document.querySelector('.menu-mask').inert, undefined);
  window.document.querySelector('.menu').click();
  assert.equal(window.document.querySelector('.menu').getAttribute('aria-expanded'), 'true');
  window.document.querySelector('.menu').click();
  assert.equal(window.document.querySelector('.menu').getAttribute('aria-expanded'), 'false');
  dom.window.close();
});
test('TOC clicks jump immediately and keep the clicked item without moving the directory', () => {
  const dom = new JSDOM(html('2026/11/28/hello-world/index.html'),
    { url: 'https://example.test/article/', runScripts: 'outside-only' });
  const { window } = dom;
  const document = window.document;
  const config = document.getElementById('vexo-config');
  const data = JSON.parse(config.textContent);
  data.assets.geopattern = '';
  config.textContent = JSON.stringify(data);
  let pageY = 0;
  Object.defineProperty(window, 'scrollY', { get: () => pageY });
  Object.defineProperty(window, 'innerHeight', { value: 600 });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 1000 });
  Object.defineProperty(document.querySelector('header'), 'offsetHeight', { value: 60 });
  window.matchMedia = () => ({ matches: false });
  window.requestAnimationFrame = callback => { callback(); return 0; };
  const nav = document.querySelector('.toc-nav');
  nav.getBoundingClientRect = () => ({ top: 80, bottom: 180 });
  document.querySelectorAll('.markdown-content h1,.markdown-content h2,.markdown-content h3,.markdown-content h4,.markdown-content h5,.markdown-content h6').forEach((heading, index) => {
    heading.getBoundingClientRect = () => ({ top: 100 + index * 200 - pageY });
  });
  document.querySelectorAll('.toc-nav a').forEach((link, index) => {
    link.getBoundingClientRect = () => ({ top: 80 + index * 30 - nav.scrollTop, bottom: 110 + index * 30 - nav.scrollTop });
  });
  let jump;
  window.HTMLElement.prototype.scrollIntoView = function(options) {
    jump = { id: this.id, behavior: options.behavior };
    pageY = 400; // Bottom of the page: ordinary scroll tracking would select End.
  };
  window.eval(fs.readFileSync(path.join(theme, 'source/js/script.js'), 'utf8'));
  nav.scrollTop = 200;
  const link = [...nav.querySelectorAll('a')].find(link => link.textContent === '<ins>');
  link.click();
  assert.deepEqual(jump, { id: 'heading-ins', behavior: 'auto' });
  window.dispatchEvent(new window.Event('scroll'));
  assert.equal(nav.querySelector('[aria-current="location"]').textContent, '<ins>');
  assert.equal(nav.scrollTop, 200);
  assert.equal(window.location.hash, '#heading-ins');
  const historyLength = window.history.length;
  link.click();
  assert.equal(window.history.length, historyLength);
  pageY = 200;
  window.dispatchEvent(new window.Event('scroll'));
  assert.equal(nav.querySelector('[aria-current="location"]').textContent, 'Editor.md');
  dom.window.close();
});
test('first-party styles contain no literal colors, asset paths or invalid mobile mixins', () => {
  const files = [path.join(theme, 'source/css/style.styl'), ...fs.readdirSync(path.join(theme, 'source/css/_partial')).filter(file => file.endsWith('.styl')).map(file => path.join(theme, 'source/css/_partial', file))];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|url\(|\+mobile\(/i.test(text), file);
  }
  for (const file of ['about', 'archive', 'page', 'project', 'series', 'tags']) {
    assert.ok(!fs.readFileSync(path.join(theme, 'layout/' + file + '.ejs'), 'utf8').includes('<script'));
  }
  const settings = html('css/settings.css');
  const css = html('css/style.css');
  for (const match of css.matchAll(/var\((--[a-z\d-]+)/g)) {
    assert.ok(match[1] === '--header-height' || settings.includes(match[1] + ':'), match[1]);
  }
});
