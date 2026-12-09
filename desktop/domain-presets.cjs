'use strict';

const DOMAIN_PRESET_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'all', label: 'Все' }),
  Object.freeze({ id: 'ai', label: 'Нейросети' }),
  Object.freeze({ id: 'social', label: 'Соцсети' }),
  Object.freeze({ id: 'media', label: 'Видео / Музыка' }),
  Object.freeze({ id: 'games', label: 'Игры' }),
  Object.freeze({ id: 'dev', label: 'Работа / Dev' }),
]);

const INCLUDE_DOMAIN_PRESETS = Object.freeze([
  // Нейросети и ИИ
  Object.freeze({
    id: 'openai',
    category: 'ai',
    label: 'OpenAI / ChatGPT',
    domains: Object.freeze([
      'openai.com',
      'chatgpt.com',
      'oaistatic.com',
      'oaiusercontent.com',
      'auth0.openai.com',
    ]),
  }),
  Object.freeze({
    id: 'claude',
    category: 'ai',
    label: 'Claude / Anthropic',
    domains: Object.freeze(['claude.ai', 'anthropic.com', 'claudeusercontent.com']),
  }),
  Object.freeze({
    id: 'gemini',
    category: 'ai',
    label: 'Google Gemini / AI Studio',
    domains: Object.freeze([
      'gemini.google.com',
      'aistudio.google.com',
      'generativelanguage.googleapis.com',
      'notebooklm.google.com',
    ]),
  }),
  Object.freeze({
    id: 'ai-misc',
    category: 'ai',
    label: 'Grok / Midjourney / Perplexity',
    domains: Object.freeze([
      'grok.com',
      'x.ai',
      'midjourney.com',
      'perplexity.ai',
      'huggingface.co',
      'hf.co',
    ]),
  }),
  Object.freeze({
    id: 'ai-code',
    category: 'ai',
    label: 'Copilot / Cursor / Windsurf',
    domains: Object.freeze([
      'githubcopilot.com',
      'copilot.microsoft.com',
      'cursor.sh',
      'cursor.com',
      'codeium.com',
    ]),
  }),

  // Соцсети и мессенджеры
  Object.freeze({
    id: 'instagram',
    category: 'social',
    label: 'Instagram / Threads',
    domains: Object.freeze(['instagram.com', 'cdninstagram.com', 'threads.net', 'threads.com']),
  }),
  Object.freeze({
    id: 'facebook',
    category: 'social',
    label: 'Facebook / Meta',
    domains: Object.freeze(['facebook.com', 'fb.com', 'fbcdn.net', 'fbsbx.com', 'messenger.com']),
  }),
  Object.freeze({
    id: 'x-twitter',
    category: 'social',
    label: 'X / Twitter',
    domains: Object.freeze(['x.com', 'twitter.com', 'twimg.com', 't.co']),
  }),
  Object.freeze({
    id: 'tiktok',
    category: 'social',
    label: 'TikTok',
    domains: Object.freeze(['tiktok.com', 'tiktokcdn.com', 'tiktokv.com', 'musical.ly']),
  }),
  Object.freeze({
    id: 'telegram',
    category: 'social',
    label: 'Telegram Web / Media',
    domains: Object.freeze([
      't.me',
      'telegram.org',
      'web.telegram.org',
      'kws1.web.telegram.org',
      'kws2.web.telegram.org',
      'kws3.web.telegram.org',
      'kws4.web.telegram.org',
      'kws5.web.telegram.org',
      'telesco.pe',
      'tdesktop.com',
    ]),
  }),
  Object.freeze({
    id: 'messengers',
    category: 'social',
    label: 'WhatsApp / Signal / Viber',
    domains: Object.freeze(['whatsapp.com', 'whatsapp.net', 'signal.org', 'viber.com']),
  }),
  Object.freeze({
    id: 'reddit-social',
    category: 'social',
    label: 'Reddit / LinkedIn / Pinterest',
    domains: Object.freeze([
      'reddit.com',
      'redd.it',
      'redditmedia.com',
      'linkedin.com',
      'licdn.com',
      'pinterest.com',
      'pinimg.com',
    ]),
  }),
  Object.freeze({
    id: 'blogs',
    category: 'social',
    label: 'Patreon / Medium / Substack',
    domains: Object.freeze(['patreon.com', 'patreonusercontent.com', 'medium.com', 'substack.com']),
  }),

  // Видео, стримы и музыка
  Object.freeze({
    id: 'twitch',
    category: 'media',
    label: 'Twitch',
    domains: Object.freeze(['twitch.tv', 'ttvnw.net', 'jtvnw.net', 'twitchcdn.net']),
  }),
  Object.freeze({
    id: 'spotify',
    category: 'media',
    label: 'Spotify',
    domains: Object.freeze(['spotify.com', 'scdn.co', 'spotifycdn.com']),
  }),
  Object.freeze({
    id: 'soundcloud',
    category: 'media',
    label: 'SoundCloud',
    domains: Object.freeze(['soundcloud.com', 'sndcdn.com']),
  }),
  Object.freeze({
    id: 'streaming',
    category: 'media',
    label: 'Netflix / Crunchyroll / Anime',
    domains: Object.freeze([
      'netflix.com',
      'nflxvideo.net',
      'crunchyroll.com',
      'shikimori.one',
      'myanimelist.net',
    ]),
  }),
  Object.freeze({
    id: 'torrents',
    category: 'media',
    label: 'RuTracker / Rutor / Flibusta',
    domains: Object.freeze([
      'rutracker.org',
      'rutor.info',
      'kinozal.tv',
      'nnmclub.to',
      'flibusta.is',
    ]),
  }),

  // Игры и лаунчеры
  Object.freeze({
    id: 'steam',
    category: 'games',
    label: 'Steam',
    domains: Object.freeze([
      'steamcommunity.com',
      'steampowered.com',
      'steamstatic.com',
      'steamcontent.com',
    ]),
  }),
  Object.freeze({
    id: 'roblox-mobile',
    category: 'games',
    label: 'Roblox / Brawl / Supercell',
    domains: Object.freeze([
      'roblox.com',
      'rbxcdn.com',
      'supercell.com',
      'brawlstars.com',
      'clashroyale.com',
    ]),
  }),
  Object.freeze({
    id: 'launchers',
    category: 'games',
    label: 'Epic / Riot / EA / Battle.net',
    domains: Object.freeze([
      'epicgames.com',
      'unrealengine.com',
      'riotgames.com',
      'ea.com',
      'ubisoft.com',
      'battle.net',
      'blizzard.com',
    ]),
  }),
  Object.freeze({
    id: 'consoles',
    category: 'games',
    label: 'Xbox / PlayStation / Nintendo',
    domains: Object.freeze([
      'xbox.com',
      'xboxlive.com',
      'playstation.com',
      'playstation.net',
      'nintendo.com',
    ]),
  }),
  Object.freeze({
    id: 'mods-esports',
    category: 'games',
    label: 'Faceit / NexusMods / Modrinth',
    domains: Object.freeze([
      'faceit.com',
      'nexusmods.com',
      'curseforge.com',
      'modrinth.com',
    ]),
  }),

  // Работа и разработка
  Object.freeze({
    id: 'design-work',
    category: 'dev',
    label: 'Notion / Figma / Canva / Miro',
    domains: Object.freeze([
      'notion.so',
      'notion.site',
      'figma.com',
      'canva.com',
      'miro.com',
      'slack.com',
      'trello.com',
    ]),
  }),
  Object.freeze({
    id: 'dev-cloud',
    category: 'dev',
    label: 'GitHub / Docker / Vercel',
    domains: Object.freeze([
      'github.com',
      'githubusercontent.com',
      'docker.com',
      'docker.io',
      'vercel.com',
      'npmjs.org',
    ]),
  }),
  Object.freeze({
    id: 'net-tools',
    category: 'dev',
    label: 'Speedtest / Fast / 2IP',
    domains: Object.freeze(['speedtest.net', 'ookla.com', 'fast.com', '2ip.ru']),
  }),
]);

const EXCLUDE_DOMAIN_PRESETS = Object.freeze([
  Object.freeze({
    id: 'ru-gov-banks',
    label: 'Банки и Госуслуги (.ru)',
    domains: Object.freeze([
      'gosuslugi.ru',
      'sberbank.ru',
      'tbank.ru',
      'vtb.ru',
      'alfabank.ru',
      'nalog.ru',
    ]),
  }),
  Object.freeze({
    id: 'ru-services',
    label: 'РФ-сервисы и маркеты',
    domains: Object.freeze([
      'yandex.ru',
      'ya.ru',
      'vk.com',
      'ozon.ru',
      'wildberries.ru',
      'avito.ru',
      'kinopoisk.ru',
    ]),
  }),
  Object.freeze({
    id: 'ru-cinema',
    label: 'Онлайн-кинотеатры РФ',
    domains: Object.freeze([
      'ivi.ru',
      'okko.tv',
      'wink.ru',
      'kion.ru',
      'rutube.ru',
      'premier.one',
    ]),
  }),
]);

const STARTER_RF_PRESET_IDS = Object.freeze([
  'telegram',
  'instagram',
  'x-twitter',
  'twitch',
  'spotify',
  'steam',
  'design-work',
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

/** Add domains missing from listText while preserving comments and formatting. */
function appendMissingDomains(listText, domains) {
  const normalizedTargets = (domains || []).map((d) => String(d).trim().toLowerCase()).filter(Boolean);
  const existing = new Set();
  const kept = [];
  for (const line of String(listText || '').split(/\r?\n/)) {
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
      existing.add(d);
      kept.push(d);
    }
  }
  return kept.length > 0 ? `${kept.join('\n')}\n` : '';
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

  return appendMissingDomains(listText, normalizedTargets);
}

/** Apply multiple preset domain arrays in one pass without duplicates. */
function applyManyPresets(listText, domainArrays) {
  let out = String(listText || '');
  for (const arr of Array.isArray(domainArrays) ? domainArrays : []) {
    out = appendMissingDomains(out, arr);
  }
  return out;
}

module.exports = {
  DOMAIN_PRESET_CATEGORIES,
  INCLUDE_DOMAIN_PRESETS,
  EXCLUDE_DOMAIN_PRESETS,
  STARTER_RF_PRESET_IDS,
  isPresetActive,
  toggleDomainPreset,
  applyManyPresets,
};
