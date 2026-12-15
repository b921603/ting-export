#!/usr/bin/env node
'use strict';
/* CLI entrypoint: npx github:b921603/ting-export [export|reconcile|relay] */
const argv = process.argv.slice(2);
if (argv[0] === 'relay' || argv[0] === 'channel') {
  require('./relay-cli.cjs').startServer();
} else {
  require('./ting-export.cjs').main(argv).catch((e) => {
    console.error('✗', e && e.message ? e.message : String(e));
    process.exit(1);
  });
}
