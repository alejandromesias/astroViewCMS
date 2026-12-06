#!/usr/bin/env bash
# Runs every measurement of spike 3.0a, one process at a time. Prerequisite: both sites built (see REPORT.md).
cd "$(dirname "$0")/../../.."
H=scripts/spikes/3.0a/harness.mjs
for site in sample-site astrowind; do
  node $H main $site
  node $H cold $site
  node $H spare $site
  node $H spare $site warm
  for i in 1 2 3; do node $H mem $site $i; done
  node $H correct $site
  node $H feas $site
  node $H auto $site
  node $H trace $site fresh
  node $H trace $site shared
  WARM=1 node $H trace $site fresh
  WARM=1 SPARES=2 node $H trace $site fresh
  node $H baseline $site
  node $H churn $site
done
node scripts/spikes/3.0a/compare-html.mjs
