'use strict';

const os = require('node:os');
const path = require('node:path');

function osArchName() {
  if (process.arch === 'x64') return 'x86_64';
  if (process.arch === 'ia32') return 'x86';
  return process.arch;
}

function compareVersions(a, b) {
  const left = String(a).split(/[._-]/).map((part) => Number(part) || 0);
  const right = String(b).split(/[._-]/).map((part) => Number(part) || 0);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function versionRangeMatches(range, version) {
  if (!range || typeof range !== 'object') return true;
  if (range.min && compareVersions(version, range.min) < 0) return false;
  if (range.max && compareVersions(version, range.max) > 0) return false;
  return true;
}

const WINDOWS_ENV = {
  osName: 'windows',
  osVersion: os.release() || '10.0',
  osArch: osArchName(),
  features: {
    is_demo_user: false,
    has_custom_resolution: false,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  },
};

function ruleMatches(rule, env = WINDOWS_ENV) {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== env.osName) return false;
    if (rule.os.arch && rule.os.arch !== env.osArch) return false;
    if (rule.os.version) {
      try {
        if (!new RegExp(rule.os.version).test(env.osVersion)) return false;
      } catch {
        return false;
      }
    }
    if (rule.os.versionRange && !versionRangeMatches(rule.os.versionRange, env.osVersion)) return false;
  }
  if (rule.features) {
    for (const [key, expected] of Object.entries(rule.features)) {
      if (Boolean(env.features[key]) !== Boolean(expected)) return false;
    }
  }
  return true;
}

function evaluateRules(rules, env = WINDOWS_ENV) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (ruleMatches(rule, env)) allowed = rule.action === 'allow';
  }
  return allowed;
}

function flattenArguments(list, env = WINDOWS_ENV) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const entry of list) {
    if (typeof entry === 'string') {
      out.push(entry);
      continue;
    }
    if (entry && typeof entry === 'object') {
      if (!evaluateRules(entry.rules, env)) continue;
      if (typeof entry.value === 'string') out.push(entry.value);
      else if (Array.isArray(entry.value)) out.push(...entry.value.filter((value) => typeof value === 'string'));
    }
  }
  return out;
}

function splitLegacyArguments(value) {
  if (!value) return [];
  return String(value).match(/"[^"]*"|\S+/g)?.map((part) => part.replace(/^"|"$/g, '')) || [];
}

function mavenPath(name) {
  let base = String(name || '');
  let extension = 'jar';
  const at = base.indexOf('@');
  if (at >= 0) {
    extension = base.slice(at + 1);
    base = base.slice(0, at);
  }
  const parts = base.split(':');
  if (parts.length < 3) throw new Error(`Invalid Maven coordinate: ${name}`);
  const [group, artifact, version, classifier] = parts;
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${extension}`;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

function libraryArtifact(lib) {
  return lib?.downloads?.artifact || null;
}

function nativeClassifier(lib, env = WINDOWS_ENV) {
  if (!lib) return null;
  if (lib.natives && lib.natives[env.osName]) return lib.natives[env.osName];
  const parts = String(lib.name || '').split(':');
  const classifier = parts[3];
  if (!classifier) return null;
  if (classifier === 'natives-windows') return classifier;
  return null;
}

function unsupportedNativeVariant(lib) {
  const parts = String(lib?.name || '').split(':');
  const classifier = parts[3];
  return Boolean(classifier && classifier.startsWith('natives-') && classifier !== 'natives-windows');
}

function isNativeLibrary(lib, env = WINDOWS_ENV) {
  return Boolean(nativeClassifier(lib, env)) || unsupportedNativeVariant(lib);
}

function nativeDownload(lib, env = WINDOWS_ENV) {
  const classifier = nativeClassifier(lib, env);
  if (!classifier) return null;
  const classifiers = lib.downloads?.classifiers || {};
  if (classifiers[classifier]) return classifiers[classifier];
  if (lib.downloads?.artifact) return lib.downloads.artifact;
  const coordinate = `${lib.name}:${classifier}`;
  return {
    path: mavenPath(coordinate),
    url: `${(lib.url || 'https://libraries.minecraft.net/').replace(/\/?$/, '/')}${mavenPath(coordinate)}`,
  };
}

function nativeCategory(lib) {
  const [group, artifact] = String(lib?.name || '').split(':');
  if (group === 'org.lwjgl') return artifact === 'lwjgl' ? 'java' : 'lwjgl';
  if (group === 'net.java.dev.jna') return 'jna';
  if (group === 'io.netty') return 'netty';
  return 'java';
}

function normalLibraryDownload(lib) {
  const artifact = libraryArtifact(lib);
  if (artifact) return artifact;
  const maven = mavenPath(lib.name);
  return {
    path: maven,
    url: `${(lib.url || 'https://libraries.minecraft.net/').replace(/\/?$/, '/')}${maven}`,
  };
}

function versionKey(details) {
  return details?.id || 'unknown';
}

function safeAssetName(name) {
  const normalized = path.posix.normalize(String(name).replace(/\\/g, '/'));
  if (normalized.startsWith('../') || path.posix.isAbsolute(normalized) || normalized.includes('\0')) {
    throw new Error(`Unsafe asset name: ${name}`);
  }
  return normalized;
}

module.exports = {
  WINDOWS_ENV,
  ruleMatches,
  evaluateRules,
  flattenArguments,
  splitLegacyArguments,
  mavenPath,
  nativeClassifier,
  nativeCategory,
  isNativeLibrary,
  nativeDownload,
  normalLibraryDownload,
  libraryArtifact,
  versionKey,
  safeAssetName,
  compareVersions,
  versionRangeMatches,
};
