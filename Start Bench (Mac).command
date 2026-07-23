#!/bin/bash
cd "$(dirname "$0")"
echo "Starting Bench..."
( sleep 2 && open http://localhost:3000 ) &
node server.js
