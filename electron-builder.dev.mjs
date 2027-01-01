// "Yokuyo Dev": the same app for trying it as a new user does, beside the normal one. Nothing of it is ever released.
// It has its own name everywhere, so it has its own data, launcher entry and installation. What it does differently is in src/main/dev-build.ts.
import { execFileSync } from 'node:child_process'

const git = (...args) => { try { return execFileSync('git', args, { encoding: 'utf8' }).trim() } catch { return '' } }

export default {
  extends: './electron-builder.yml',
  appId: 'io.github.yokuyo.dev',
  productName: 'Yokuyo Dev',
  directories: { output: 'dist/dev', buildResources: 'resources' },
  artifactName: 'Yokuyo-Dev-${version}-${os}-${arch}.${ext}',
  extraMetadata: {
    name: 'yokuyo-dev', productName: 'Yokuyo Dev', desktopName: 'yokuyo-dev.desktop',
    // Another build has another id, and starts without the data of the one before.
    devBuild: { id: Date.now().toString(36), commit: git('rev-parse', '--short=7', 'HEAD') },
  },
  linux: { executableName: 'yokuyo-dev', desktop: { entry: { Name: 'Yokuyo Dev', 'Name[ja]': '抑揚 Dev' } } },
  win: { artifactName: 'Yokuyo-Dev-${version}-windows-${arch}.${ext}' },
}
