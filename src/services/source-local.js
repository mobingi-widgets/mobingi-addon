// source - the add-on list from a local apps.json-shaped file (feeds/apps.local.json). The real source reads the feeds
// repo's signed apps.json (download + minisign, as the overlays' updater does) and hands the same shape back.
'use strict';

const catalog = require('../catalog');

function create({ file }) {
  return {
    file,
    list: ({ host } = {}) => catalog.load(file, { host }),
  };
}

module.exports = { create };
