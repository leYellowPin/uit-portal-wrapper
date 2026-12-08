const fs = require('fs');
const path = require('path');

const configDir = fs.existsSync(path.join(__dirname, 'src/config'))
  ? path.join(__dirname, 'src/config')
  : path.join(__dirname, 'config');

const defaultSettingsResource = path.join(configDir, 'default-settings.json');
const subjectColorsResource = path.join(configDir, 'subject-colors.json');

module.exports = {
  packagerConfig: {
    asar: true,
    prune: true,
    icon: path.join(__dirname, 'build/icon'),
    extraResource: [
      path.join(__dirname, 'build/icon.ico'),
      ...(fs.existsSync(defaultSettingsResource) ? [defaultSettingsResource] : []),
      ...(fs.existsSync(subjectColorsResource) ? [subjectColorsResource] : [])
    ],
    ignore: [
      /^\/\.git/,
      /^\/\.vscode/,
      /^\/build/,
      /^\/out/,
      /^\/README\.md$/,
      /^\/LICENSE$/,
      /^\/\.gitattributes$/,
      /^\/\.gitignore$/
    ]
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        name: 'uit_portal_wrapper',
        setupIcon: path.join(__dirname, 'build/icon.ico')
      }
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin', 'win32']
    },
    {
      name: '@electron-forge/maker-deb',
      config: {}
    }
  ],
  hooks: {
    postPackage: async (forgeConfig, options) => {
      const keepLocales = new Set(['en-US.pak', 'vi.pak']);

      for (const outputPath of options.outputPaths) {
        const localesDir = path.join(outputPath, 'locales');
        if (!fs.existsSync(localesDir)) continue;

        for (const file of fs.readdirSync(localesDir)) {
          if (!keepLocales.has(file)) {
            fs.unlinkSync(path.join(localesDir, file));
          }
        }
      }
    }
  }
};