# Сторонние компоненты

В состав установщиков входят сторонние программы и библиотеки.

## mdBook 0.5.4 и 0.4.40

- Проект: https://github.com/rust-lang/mdBook
- Лицензия: Mozilla Public License 2.0 (MPL-2.0).
- В установщик кладутся официальные `mdbook.exe` для Windows x64 из
  GitHub Releases проекта: 0.5.4 — для книг с новой темой и 0.4.40 — для
  книг, которые собирались прежней версией редактора; исходный код доступен
  по ссылке выше.
- Текст лицензии находится рядом с каждым исполняемым файлом
  (`resources/mdbook/<версия>/LICENSE`).

## Electron 44.7.0 и Chromium

- Проект: https://www.electronjs.org/, https://www.chromium.org/
- Electron распространяется по лицензии MIT; сведения о лицензиях Chromium
  и других компонентов включены в состав установленного приложения
  (`LICENSE`, `LICENSES.chromium.html`).

## Библиотеки JavaScript

Приложение использует open-source библиотеки из `package-lock.json`
(React, TipTap, CodeMirror, unified/remark, lowlight/highlight.js,
chokidar, smol-toml и другие). Их лицензии указаны в соответствующих
пакетах npm.
