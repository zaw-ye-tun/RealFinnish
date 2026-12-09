<h1 align="center"><u>RealFinnish Spoken Finnish Learning PWA</u></h1>

<h3 align="center">A mobile-first Finnish vocabulary practice app built with HTML, CSS, JavaScript, JSON lesson data, Google Sheets publishing, and offline PWA support.</h3>

<br>

<table>
  <tr>
    <td width="52%" valign="top">

I created RealFinnish as a practical language-learning web app for beginners who want to learn spoken Finnish used in everyday life. The app helps learners compare spoken Finnish forms, standard Finnish forms, and English meanings through short study sets and typing practice.

The important design choice is that the lesson content is data-driven. Words, definitions, lesson metadata, and language notes can be maintained as JSON files in the repository, while the app can also load published Google Sheets data for easier content updates without changing the main application code.

The current version runs as a static website and progressive web app. It can be installed on mobile, caches core assets through a service worker, remembers learned words and best scores locally, and is configured for the custom domain `realfinnish.com`.

<br>

<p align="center">
  <a href="https://realfinnish.com">realfinnish.com</a>
</p>

    </td>
    <td width="48%" valign="top">

### <u>Core Features</u>

- Lesson selection for multiple Finnish vocabulary sets
- Spoken Finnish / standard Finnish comparison practice
- 100 common `puhekieli` words
- 85 additional spoken Finnish words
- 131 Helsinki slang words and expressions
- English definitions with Myanmar-language support
- EN / Myanmar interface language switcher
- Study-first flow before answer practice
- Typing-based practice with score tracking
- Learned-word saving with automatic skipping
- Best-score saving through browser `localStorage`
- Language notes explaining `puhekieli`, `kirjakieli`, and slang
- Google Sheets CSV loading with local JSON fallback data
- Facebook, Messenger, and LinkedIn share actions
- Installable PWA manifest and app icons
- Service worker caching for offline-friendly use
- Google Analytics integration
- Static deployment with custom domain support

    </td>
  </tr>
</table>

<br>

<p align="center">
  HTML - CSS - JavaScript - JSON Data - Google Sheets - PWA - Service Worker - LocalStorage - GitHub Pages
</p>
