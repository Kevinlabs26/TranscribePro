const fs = require('node:fs')
const path = require('node:path')

module.exports = ({ packager }) => {
  const stage = path.join(packager.projectDir, '.runtime', 'audio-ffmpeg-runtime')
  const required = ['licenses/ffmpeg-9.0.3.tar.xz', 'licenses/COPYING.LGPLv2.1', 'site-packages/av/__init__.py']
  if (!required.every(file => fs.existsSync(path.join(stage, file)))) {
    throw new Error('Run npm run prepare:audio-ffmpeg before creating the Windows installer.')
  }
}
