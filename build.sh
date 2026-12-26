#!/bin/sh
set -eu
cd "$(dirname "$0")"
npm --prefix web ci --no-fund --no-audit
npm --prefix web run build
mvn -ntp clean verify
