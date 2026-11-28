#!/usr/bin/env node
'use strict';
/* 進入點：npx github:b921603/ting-export [relay|匯出參數…] */
const argv = process.argv.slice(2);
if (argv[0] === 'relay' || argv[0] === 'channel') {
  process.argv = [process.argv[0], process.argv[1], ...argv.slice(1)];
  require('./relay-cli.cjs');
} else {
  process.argv = [process.argv[0], process.argv[1], ...argv];
  require('./ting-export.cjs');
}
