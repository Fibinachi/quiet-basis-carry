#!/bin/sh
export CT_API_KEY=$(cat /home/hermes/.secrets/quiet-basis-carry.key)
export RACE_COMMIT8=3aa4b343
export BOT_STATE=/home/hermes/makefun/perp/repo/run/bot-state.json
exec /home/hermes/.hermes/tools/node-26.12.1-linux-x64/bin/node /home/hermes/makefun/perp/repo/bot/runner.mjs
