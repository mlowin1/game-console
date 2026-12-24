const CONTROLLER_MAPPINGS = {
  dualsense: {
    id: 'dualsense',
    name: 'PlayStation DualSense',

    match: (deviceName) => {
      const name = deviceName.toLowerCase()

      return (
        name.includes('sony') &&
        name.includes('dualsense') &&
        !name.includes('motion sensors')
      )
    },

    buttons: {
      0: 'select',
      1: 'back',
      2: 'menu',
      3: 'secondary',
      4: 'topbar',
      5: 'enter',
      8: 'external',
      9: 'menu', // DualSense Options. Leave the PS button to Steam.
    },

    axes: {
      leftStickX: 0,
      leftStickY: 1,
      rightStickY: 4,
      dpadX: 6,
      dpadY: 7,
    },
  },

  /*
   * Used when we don't have a specific mapping
   * for the controller yet.
   *
   * We deliberately do NOT guess button/axis
   * numbers here. Unsupported controllers
   * shouldn't produce incorrect commands.
   */
  generic: {
    id: 'generic',
    name: 'Generic Controller',

    match: () => true,

    buttons: {},

    axes: {
      leftStickX: null,
      leftStickY: null,
      dpadX: null,
      dpadY: null,
    },
  },
}

function getControllerMapping(
  deviceName
) {
  for (
    const mapping of
    Object.values(
      CONTROLLER_MAPPINGS
    )
  ) {
    if (
      mapping.id !== 'generic' &&
      mapping.match(deviceName)
    ) {
      return mapping
    }
  }

  return CONTROLLER_MAPPINGS.generic
}

module.exports = {
  CONTROLLER_MAPPINGS,
  getControllerMapping,
}
