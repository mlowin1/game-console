const { launchGame } = require('../integrations/epic/legendary.cjs')

function launchEpic(appId, lifecycle, installPath, options) {
  return launchGame(appId, lifecycle, installPath, options)
}

module.exports = {
  launchEpic,
}
