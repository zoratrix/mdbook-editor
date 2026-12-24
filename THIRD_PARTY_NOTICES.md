# Сторонние компоненты

В состав установщиков входят сторонние программы и библиотеки.

## mdBook 0.4.40

- Проект: https://github.com/rust-lang/mdBook
- Лицензия: Mozilla Public License 2.0 (MPL-2.0).
- В установщик кладётся официальный `mdbook.exe` для Windows x64 из
  GitHub Releases проекта; исходный код доступен по ссылке выше.
- Текст лицензии находится рядом с исполняемым файлом
  (`resources/mdbook/LICENSE`).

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
