<div align="center">

<img src="docs/media/banner.svg" alt="Wakizashi (脇差) — эстетичная оболочка для Flowseal Zapret" width="100%" />

<br /><br />

# Wakizashi (`脇差`)

**Эстетичная десктопная оболочка с кастомным Sakura-установщиком для [`Flowseal/zapret-discord-youtube`](https://github.com/Flowseal/zapret-discord-youtube)**  
Поддержка **Discord · YouTube · Игр** на базе `winws2.exe` и классического `winws.exe`

<p>
  <a href="https://github.com/zondaxxx/Wakizashi/releases/latest">
    <img src="https://img.shields.io/github/v/release/zondaxxx/Wakizashi?style=for-the-badge&color=e86f9a&label=Release&logo=github" alt="Latest Release" />
  </a>
  <a href="https://github.com/zondaxxx/Wakizashi/releases">
    <img src="https://img.shields.io/github/downloads/zondaxxx/Wakizashi/total?style=for-the-badge&color=9a7cff&label=Downloads" alt="Downloads" />
  </a>
  <a href="https://github.com/zondaxxx/Wakizashi/actions/workflows/windows.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/zondaxxx/Wakizashi/windows.yml?branch=main&style=for-the-badge&label=Windows%20CI&logo=githubactions" alt="Windows CI" />
  </a>
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4?style=for-the-badge&logo=windows" alt="Windows 10/11 x64" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-4bc091?style=for-the-badge" alt="MIT License" />
  </a>
</p>

<p>
  <a href="#быстрая-загрузка">Скачать</a> ·
  <a href="#скриншоты-интерфейса">Скриншоты</a> ·
  <a href="#ключевые-возможности">Возможности</a> ·
  <a href="#профили-и-автоподбор">Профили</a> ·
  <a href="#сборка-из-исходников">Сборка</a> ·
  <a href="#безопасность-и-лицензии">Безопасность</a>
</p>

</div>

---

## Быстрая загрузка

> Движок (`winws2.exe` / `winws.exe`) и драйвер `WinDivert` не хранятся внутри репозитория или скомпилированного `.exe` — они скачиваются напрямую из официальных релизов [`Flowseal/zapret-discord-youtube`](https://github.com/Flowseal/zapret-discord-youtube/releases) с обязательной проверкой **SHA-256**.

| Вариант | Что внутри | Кому подойдёт | Ссылка |
|---|---|---|---|
| **Кастомный Sakura-установщик** | Ставит Wakizashi в `Program Files`, создаёт ярлыки с запуском от администратора, умеет **сразу докачать Flowseal `2.0.0` / `1.10.4` / `1.9.9d`**, провести **послеустановочный автофикс сети** и настроить автозапуск без UAC | Обычная установка «в два клика» | [**Скачать `Wakizashi-Setup-1.3.0.exe`**](https://github.com/zondaxxx/Wakizashi/releases/latest/download/Wakizashi-Setup-1.3.0.exe) |
| **Портативная сборка (ZIP)** | Распакованное приложение без инсталлятора, встроенный запрос прав UAC | Переносной запуск / ручная установка | [**Скачать `Wakizashi-win32-x64.zip`**](https://github.com/zondaxxx/Wakizashi/releases/latest/download/Wakizashi-win32-x64.zip) |
| **Контрольные суммы** | Хэши релизных файлов | Проверка целостности сборок | [**`SHA256SUMS.txt`**](https://github.com/zondaxxx/Wakizashi/releases/latest/download/SHA256SUMS.txt) |

---

## Скриншоты интерфейса

### Главная панель · Ночная сакура (*Yozakura*)
<p align="center">
  <img src="docs/media/dashboard-yozakura.png" alt="Wakizashi Yozakura Dark Dashboard" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <b>Светлая тема рисовой бумаги (<i>Washi</i>)</b><br /><br />
      <img src="docs/media/dashboard-washi.png" alt="Wakizashi Washi Light Theme" width="100%" />
    </td>
    <td width="50%" align="center">
      <b>Диагностика, фикс превью YouTube и детектор туннелей</b><br /><br />
      <img src="docs/media/diagnostics.png" alt="Wakizashi Diagnostics & Tunnel Guard" width="100%" />
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <b>Кастомный Sakura-установщик с выбором и предзагрузкой стратегий прямо с GitHub</b><br /><br />
      <img src="docs/media/installer.png" alt="Wakizashi Custom Sakura Installer" width="76%" />
    </td>
  </tr>
</table>

---

## Ключевые возможности

### 1. Два поколения Flowseal в одном окне (`winws2` + `winws`)
- **Полная поддержка Flowseal `2.0.0` (`winws2.exe` + Lua)** и классических проверенных веток **`1.10.4` / `1.9.9d` (`winws.exe`)**, если у вашего провайдера лучше работают старые стратегии.
- **Параллельная установка и быстрое переключение** версий во вкладке «Настройки» — пакеты загружаются прямо с официального GitHub Flowseal и проверяются по **SHA-256**.
- **Никаких `.bat`-консолей на экране** и никакого «деморежима»: приложение компилирует точные аргументы для `winws2.exe` / `winws.exe` и управляет процессом напрямую.

### 2. Доп. проверка превью YouTube и настройка `GooglevideoWS`
- **Дополнительная проверка и починка обложек YouTube (`i.ytimg.com`)** по мотивам [Flowseal Discussion #19465](https://github.com/Flowseal/zapret-discord-youtube/discussions/19465): входит в YouTube-проверку как доп. сигнал (не блокирует выбор стратегии при рабочем видео/сайте), сканирует CDN IP-адреса через `curl.exe --resolve` и позволяет обратимо прописать рабочий IP в `hosts` (+ `ipconfig /flushdns`).
- **Переключатель режима `GooglevideoWS`** для видеопотоков YouTube (`ws-disorder`, `ws-disorder2`, `ws-fake`, `disabled`).

### 3. Tunnel Guard — защита от конфликтующих туннелей и DPI
Перед запуском и в диагностике Wakizashi проверяет окружение на конфликты:
- **VPN/TUN-клиенты и Smart VPN Pause:** `Happ`, `Sing-Box`, `Hiddify`, `Nekoray` / `Nekobox`, `Clash` / `Clash Verge` / `Mihomo`, `AmneziaVPN` / `AmneziaWG`, `WireGuard`, `Cloudflare WARP`, `OpenVPN`, `Tailscale`, `ZeroTier`, `v2rayN`. При активном **Smart VPN Pause** Wakizashi ставит обход на паузу, пока работает VPN-адаптер, и сам возобновляет его после отключения туннеля.
- **Авто-fallback стратегий и сброс WinDivert:** если стратегия перестаёт отвечать после 3 переподключений watchdog, движок автоматически переключается на следующую рабочую стратегию из пакета; в Диагностике доступна кнопка **«Сброс WinDivert и DNS»**.
- **Виртуальные сетевые адаптеры (`Wintun`, `Sing-Tun`, `WireGuard`)** через PowerShell `Get-NetAdapter` (исключая безопасные адаптеры Hyper-V / WSL / VMware / VirtualBox).
- **Сторонние DPI-утилиты и фильтры трафика:** чужие `winws.exe` / `winws2.exe`, `GoodbyeDPI`, службы WinDivert, `AdGuard`, `Killer`, `cFosSpeed`, `GameFirst`, а также активный системный прокси Windows.

### 4. Автоподбор, диагностика и управление
- **Три режима проверки:** **Быстрый** (4 базовые стратегии), **Полный** (все найденные `general*.bat` из папки Flowseal) и проверка **одной выбранной стратегии**.
- **Двойная верификация целей, STUN UDP и 1-клик Автофикс:** проверяет `YouTube · HTTPS` (плюс доп. проверку превью `i.ytimg.com`), `Discord · HTTPS`, голосовую связь по **UDP/STUN** и (при указании сервера) игровой порт. Кнопка **«Автофикс проблем»** (в Диагностике, на Главной, в `Ctrl+K` и при установке) сама чистит зависший `WinDivert`, подбирает и запускает рабочую стратегию, прописывает быстрый IP для `i.ytimg.com` в `hosts` и при геоблоке ChatGPT на DHCP предлагает/включает `Xbox DNS`. Доступна быстрая живая проверка прямо с главной без остановки `winws2`.
- **Палитра команд `Ctrl+K` и управление из трея:** смена вкладок `Alt+1`–`Alt+5`, мини-виджет `380×500`, выбор стратегии прямо из меню трея, пинг сервисов в тултипе трея, горячая клавиша (`Ctrl+Shift+Z`), автообновление самого Wakizashi с GitHub Releases по `SHA256SUMS.txt`, автоперезапуск при падении `winws`/`winws2`, выход из сна и **тихий автозапуск без окна UAC**.
- **Пользовательские списки, 25+ пресетов и Xbox DNS (для нейросетей):** категории пресетов для РФ (OpenAI / ChatGPT, Claude, Gemini, Grok / Midjourney, Copilot / Cursor, Instagram, Facebook, X, TikTok, Telegram Web, WhatsApp / Signal, Reddit / LinkedIn, Twitch, Spotify, SoundCloud, Netflix / Anime, RuTracker, Steam, Roblox / Brawl, Epic / Riot / EA / Battle.net, Xbox / PS, Notion / Figma / Canva, GitHub / Docker + исключения для банков, маркетплейсов и кинотеатров РФ), а также встроенный 1-клик переключатель **Xbox DNS (`176.99.11.77`) / Comss.one DNS / Cloudflare / DHCP** с тестом пинга для работы ИИ-сервисов и консолей без VPN.

### 5. Японская эстетика *Yozakura* и *Washi*
- Две темы (**Ёдзакура** / **Васи**), **5 цветовых акцентов** (`Сакура`, `Киноварь`, `Матча`, `Индиго`, `Кинцуги`), **3 пресета локальной вариативной типографики** (`Cormorant Garamond`, `Lora`, `Manrope`, `JetBrains Mono` — self-hosted WOFF2 без запросов в сеть).
- Каллиграфический индикатор *Энсо*, трёхслойный 3D-листопад сакуры (*Hanafubuki*), плавные переходы *сёдзи* и опциональные пентатонические звуковые отклики Web Audio.

---

## Профили и автоподбор

| Профиль | Область действия |
|---|---|
| **Для всего** | Штатные правила `general` (плюс выбранный игровой сервер, если он задан). |
| **Только игры** | Изолированные TCP/UDP-правила **строго для одного `IP:порт`** (`--ipset-ip`), не затрагивающие YouTube, Discord и браузерный трафик. Поддерживает сохраняемые пресеты серверов. |
| **Видео** | Домены YouTube (`youtube.com`, `youtu.be`, `googlevideo.com`, `ytimg.com`) + `GooglevideoWS`. |
| **Мессенджеры** | Discord: веб-домены, CDN медиа и голосовые каналы / STUN (`19294-19344`). |

---

## Быстрый старт

1. Скачайте [**`Wakizashi-Setup-1.0.1.exe`**](https://github.com/zondaxxx/Wakizashi/releases/latest/download/Wakizashi-Setup-1.0.1.exe) и запустите установщик.
2. Отметьте нужные пакеты стратегий (по умолчанию выбран актуальный **Flowseal `2.0.0`**; при желании сразу добавьте **`1.10.4`** или **`1.9.9d`**).
3. Нажмите **«Установить Wakizashi»** — инсталлятор скопирует файлы, скачает и проверит стратегии по SHA-256, создаст ярлыки с правами администратора и при желании настроит автозапуск.
4. Запустите **Wakizashi**, при первом запуске откройте **Автоподбор** или выберите стратегию вручную.

> Если вы используете VPN-клиенты вроде **Happ**, **Sing-Box** или **Cloudflare WARP**, отключайте их туннель перед запуском `winws`/`winws2` — встроенный сканер подскажет о конфликте.

---

## Сборка из исходников

Требуется **Node.js 22+** и **npm**:

```sh
git clone https://github.com/zondaxxx/Wakizashi.git
cd Wakizashi
npm install
npm test
```

Запуск интерфейса в режиме разработки:

```sh
npm start
```

Сборка релиза для Windows x64 (`Wakizashi-Setup-1.0.1.exe`, `Wakizashi-win32-x64.zip`, `SHA256SUMS.txt`):

```sh
npm run build:win
```

---

## Безопасность и лицензии

- Исходный код **Wakizashi** распространяется под лицензией [MIT](LICENSE).
- Локальные шрифты распространяются по лицензии SIL Open Font License 1.1 — см. [OFL-LICENSES.txt](assets/fonts/OFL-LICENSES.txt).
- **Изоляция рендерера:** во всех окнах включены `contextIsolation: true` и `nodeIntegration: false`, настроен строгий `Content-Security-Policy` (`default-src 'self'; script-src 'self'; style-src 'self'`), все IPC-вызовы проверяют локальный `file://`-источник.
- **Прозрачная загрузка:** все архивы Flowseal проверяются по встроенным эталонным хэшам SHA-256 до распаковки.

---

<details>
<summary>Поисковые теги / SEO Keywords (RU &amp; EN)</summary>

`zapret`, `zapret-discord-youtube`, `flowseal zapret`, `zapret gui`, `запрет гуи`, `wakizashi zapret`, `вакидзаси запрет`, `обход блокировок discord youtube`, `починить дискорд ютуб windows 11`, `превью youtube i.ytimg.com fix`, `winws2 gui`, `winws gui`, `windivert`, `goodbyedpi альтернатива`, `автоподбор стратегий zapret`, `sakura gui`, `dpi bypass windows 10 11`, `discord voice fix`, `googlevideo ws`.

</details>
