/** Forms that take one entry at a time and only show the latest (see one-by-one.js) */
'use strict';

const { fillEach } = require('./one-by-one');

module.exports = fillEach([
  ['kind=folded', 'blocks that fold up when the next one opens'],
  ['kind=folded&gone=1', 'the same, with the folded ones taken out of the page'],
  ['kind=tabs', 'a tab for each entry'],
  ['kind=tabs&gone=1', 'the same, with only the open tab in the page'],
  ['kind=page', 'a page of its own for each entry'],
  ['kind=number', '"How many companies have you worked for?" draws the blocks']
]);
