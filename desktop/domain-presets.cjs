'use strict';

const INCLUDE_DOMAIN_PRESETS = Object.freeze([
  Object.freeze({
    id: 'openai',
    label: 'OpenAI / ChatGPT',
    domains: Object.freeze(['openai.com', 'chatgpt.com', 'oaistatic.com', 'oaiusercontent.com']),
  }),
  Object.freeze({
    id: 'twitch',
    label: 'Twitch',
    domains: Object.freeze(['twitch.tv', 'ttvnw.net', 'jtvnw.net']),
  }),
  Object.freeze({
    id: 'instagram',
    label: 'Instagram / Meta',
    domains: Object.freeze(['instagram.com', 'cdninstagram.com', 'fbcdn.net', 'threads.net']),
  }),
  Object.freeze({
    id: 'spotify',
    label: 'Spotify',
    domains: Object.freeze(['spotify.com', 'scdn.co', 'spotifycdn.com']),
  }),
  Object.freeze({
    id: 'steam',
    label: 'Steam / Игры',
    domains: Object.freeze(['steamcommunity.com', 'steampowered.com', 'steamstatic.com']),
  }),
  Object.freeze({
    id: 'soundcloud-x',
    label: 'SoundCloud / X',
    domains: Object.freeze(['soundcloud.com', 'sndcdn.com', 'x.com', 'twitter.com', 'twimg.com']),
  }),
]);

const EXCLUDE_DOMAIN_PRESETS = Object.freeze([
  Object.freeze({
    id: 'ru-gov-banks',
    label: 'Банки и Госуслуги (.ru)',
    domains: Object.freeze(['gosuslugi.ru', 'sberbank.ru', 'tbank.ru', 'vtb.ru', 'alfabank.ru', 'nalog.ru']),
  }),
  Object.freeze({
    id: 'ru-services',
    label: 'РФ-сервисы',
    domains: Object.freeze(['yandex.ru', 'ya.ru', 'vk.com', 'ozon.ru', 'wildberries.ru', 'kinopoisk.ru']),
  }),
]);

/** Return true when all domains in the preset exist as active lines in listText. */
function isPresetActive(listText, domains) {
  if (!Array.isArray(domains) || domains.length === 0) return false;
  const active = new Set();
  for (const rawLine of String(listText || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim().toLowerCase();
    if (!trimmed || trimmed.startsWith('#')) continue;
    active.add(trimmed);
  }
  return domains.every((d) => active.has(String(d).trim().toLowerCase()));
}

/**
 * Toggle a preset's domain list inside user domain list text, preserving comments
 * and unrelated custom entries.
 */
function toggleDomainPreset(listText, domains) {
  if (!Array.isArray(domains) || domains.length === 0) {
    return String(listText || '');
  }
  const normalizedTargets = domains.map((d) => String(d).trim().toLowerCase()).filter(Boolean);
  const targetSet = new Set(normalizedTargets);
  const rawLines = String(listText || '').split(/\r?\n/);

  if (isPresetActive(listText, normalizedTargets)) {
    const kept = rawLines.filter((line) => {
      const clean = line.trim().toLowerCase();
      if (!clean || clean.startsWith('#')) return true;
      return !targetSet.has(clean);
    });
    return kept
      .join('\n')
      .replace(/^\n+|\n+$/g, '')
      .concat(kept.some((l) => l.trim().length > 0) ? '\n' : '');
  }

  const existing = new Set();
  const kept = [];
  for (const line of rawLines) {
    const clean = line.trim().toLowerCase();
    if (clean && !clean.startsWith('#')) {
      existing.add(clean);
    }
    if (line.trim() !== '' || kept.length > 0) {
      kept.push(line.replace(/\r$/, ''));
    }
  }
  while (kept.length > 0 && kept[kept.length - 1].trim() === '') {
    kept.pop();
  }
  for (const d of normalizedTargets) {
    if (!existing.has(d)) {
      kept.push(d);
    }
  }
  return kept.length > 0 ? `${kept.join('\n')}\n` : '';
}

module.exports = {
  INCLUDE_DOMAIN_PRESETS,
  EXCLUDE_DOMAIN_PRESETS,
  isPresetActive,
  toggleDomainPreset,
};
