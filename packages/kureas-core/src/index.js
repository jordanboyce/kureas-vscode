'use strict';
const engines = require('./engines');
const zip = require('./zip');
const htsw = require('./htsw');
const project = require('./project');
const solver = require('./solver');
const reldb = require('./reldb');
const editor = require('./editor');
const jades = require('./jades');

module.exports = {
  ...engines,
  ...zip,
  ...htsw,
  ...project,
  ...solver,
  ...reldb,
  ...editor,
  ...jades,
};
