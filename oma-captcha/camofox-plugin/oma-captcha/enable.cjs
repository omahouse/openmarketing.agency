'use strict';
// Preloaded into Camofox's server (NODE_OPTIONS=--require …/enable.cjs) when OMA_CAPTCHA_PLUGIN is on. Camofox only
// loads plugins named in its camofox.config.json and passes no other environment to plugins, so this adds
// "oma-captcha" to the image's own list before the server reads it. Everything else in the file stays the image's.
// Idempotent and atomic: other node processes in the container (the health check) may run it at the same time.
const fs = require('node:fs');
const path = require('node:path');

function enable(configPath, name = 'oma-captcha') {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  } catch {
    return false;                                   // no readable config: Camofox then loads every plugin folder
  }
  if (!config || typeof config !== 'object') return false;
  const plugins = config.plugins;
  if (Array.isArray(plugins)) {
    if (plugins.includes(name)) return false;
    plugins.push(name);
  } else if (plugins && typeof plugins === 'object') {
    if (plugins[name] && plugins[name].enabled !== false) return false;
    plugins[name] = { enabled: true };
  } else {
    return false;                                   // no list: every plugin folder already loads
  }
  const temporary = `${configPath}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`);
  fs.renameSync(temporary, configPath);
  return true;
}

const on = ['1', 'true', 'yes', 'on'].includes(String(process.env.OMA_CAPTCHA_PLUGIN || '').toLowerCase());
if (on && require.main !== module) {
  try {
    enable(process.env.OMA_CAPTCHA_CAMOFOX_CONFIG || path.join(process.cwd(), 'camofox.config.json'));
  } catch (error) {
    process.stderr.write(`oma-captcha: could not enable the plugin: ${error && error.message}\n`);
  }
}

module.exports = { enable };
