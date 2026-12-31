'use strict';

/**
 * Minimal Valve KeyValues (VDF / ACF) parser.
 * Handles quoted strings, escapes, nested objects and `//` comments.
 */
function tokenize(text) {
  const tokens = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '\ufeff' || ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '{' || ch === '}') {
      tokens.push({ type: ch });
      i += 1;
      continue;
    }
    if (ch === '"') {
      let out = '';
      i += 1;
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) {
          const nx = text[i + 1];
          out += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx;
          i += 2;
        } else {
          out += text[i];
          i += 1;
        }
      }
      if (i >= n) break;
      i += 1;
      tokens.push({ type: 'string', value: out });
      continue;
    }
    let start = i;
    while (i < n && !/[\s{}"]/.test(text[i])) i += 1;
    if (i > start) tokens.push({ type: 'string', value: text.slice(start, i) });
    else i += 1;
  }
  return tokens;
}

function parseVdf(text) {
  const tokens = tokenize(String(text ?? ''));
  let pos = 0;

  function parseObject(untilBrace) {
    const obj = {};
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === '}') {
        if (untilBrace) {
          pos += 1;
          return obj;
        }
        pos += 1;
        continue;
      }
      if (tok.type !== 'string') {
        pos += 1;
        continue;
      }
      const key = tok.value;
      pos += 1;
      if (pos >= tokens.length) break;
      const next = tokens[pos];
      if (next.type === '{') {
        pos += 1;
        obj[key] = parseObject(true);
      } else if (next.type === 'string') {
        obj[key] = next.value;
        pos += 1;
      } else {
        pos += 1;
      }
    }
    return obj;
  }

  // Some files wrap everything in a root object, others start directly with keys.
  if (tokens[0]?.type === 'string' && tokens[1]?.type === '{') {
    const root = {};
    const key = tokens[0].value;
    pos = 2;
    root[key] = parseObject(true);
    return root;
  }
  return parseObject(false);
}

/** Case-insensitive property lookup. */
function getCI(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (key in obj) return obj[key];
  const lower = String(key).toLowerCase();
  for (const k of Object.keys(obj)) {
    if (k.toLowerCase() === lower) return obj[k];
  }
  return undefined;
}

/** Extract all library folder paths from a libraryfolders.vdf object. */
function collectLibraryPaths(parsed) {
  const paths = [];
  const root = parsed && typeof parsed === 'object' ? parsed : {};
  const folders = root.libraryfolders || root.LibraryFolders || root;
  if (!folders || typeof folders !== 'object') return paths;
  // New format: { "0": { "path": "D:\\SteamLibrary", ... }, ... }
  for (const value of Object.values(folders)) {
    if (typeof value === 'string') {
      if (/^[A-Za-z]:[\\/]/.test(value)) paths.push(value);
    } else if (value && typeof value === 'object') {
      const p = getCI(value, 'path');
      if (typeof p === 'string' && p.trim()) paths.push(p.trim());
    }
  }
  if (typeof folders.path === 'string') paths.push(folders.path);
  return paths;
}

/** Extract the game list from a Steam libraryfolders.vdf (new format with `apps`). */
function collectLibraryEntries(parsed) {
  const entries = [];
  const folders = parsed?.libraryfolders || parsed?.LibraryFolders || {};
  for (const value of Object.values(folders)) {
    if (value && typeof value === 'object' && typeof getCI(value, 'path') === 'string') {
      entries.push({ path: getCI(value, 'path'), apps: getCI(value, 'apps') || {} });
    }
  }
  return entries;
}

module.exports = { parseVdf, getCI, collectLibraryPaths, collectLibraryEntries };
