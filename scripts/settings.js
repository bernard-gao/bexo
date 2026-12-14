'use strict';

hexo.extend.generator.register('vexo-settings', function() {
  const theme = this.theme.config;
  const assetUrl = path => this.extend.helper.get('url_for').call({ config: this.config }, path, { relative: false });
  const quote = value => JSON.stringify(value).replace(/</g, '\\3c ').replace(/>/g, '\\3e ');
  const variables = Object.entries(theme.colors).map(([name, value]) => {
    if (!/^[a-z][a-z0-9-]*$/.test(name) || !/^#[\da-f]{3,8}$/i.test(value) || ![4, 5, 7, 9].includes(value.length)) {
      throw new Error('Invalid Vexo color token: ' + name);
    }
    return '  --color-' + name + ': ' + value + ';';
  });
  for (const key of ['logo', 'top', 'catalog', 'error_image', 'escheres', 'alipay', 'wechat']) {
    variables.push('  --asset-' + key.replace(/_/g, '-') + ': url(' + quote(assetUrl(theme.assets[key])) + ');');
  }
  return {
    path: theme.assets.settings,
    data: ':root {\n' + variables.join('\n') + '\n}\n@font-face {\n' +
      "  font-family: 'Source Sans Pro';\n  src: url(" + quote(assetUrl(theme.assets.font)) +
      ") format('truetype');\n  font-display: swap;\n}\n"
  };
});
