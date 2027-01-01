// electron-builder afterAllArtifactBuild: notarize + staple the dmg itself
// (the .app inside was already notarized before the dmg was built, in the
// afterSign hook of electron-builder.cjs). mac-notarize.cjs reads the
// credentials and tries again when the connection drops.
//
// Only a Developer ID build (GENOFFICE_MAC_SIGN=1) is notarized; an ad hoc
// signed build cannot pass notarization, so it is skipped.
const { notarize } = require('./mac-notarize.cjs')

exports.default = async function (result) {
  if (process.platform !== 'darwin') return []
  if (process.env.GENOFFICE_MAC_SIGN !== '1') return []
  for (const file of result.artifactPaths.filter((p) => p.endsWith('.dmg'))) {
    await notarize(file)
  }
  return []
}
