#!/usr/bin/env node
'use strict';
/* CLI entrypoint: npx github:b921603/ting-export [export|reconcile|relay] */
const argv = process.argv.slice(2);
if (argv[0] === 'relay' || argv[0] === 'channel') {
  process.argv = [process.argv[0], process.argv[1], ...argv.slice(1)];
  require('./relay-cli.cjs');
} else {
  process.argv = [process.argv[0], process.argv[1], ...argv];
  require('./ting-export.cjs');
}
