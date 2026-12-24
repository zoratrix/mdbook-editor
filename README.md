# MDBook Editor

Локальный визуальный редактор учебников для [mdBook](https://rust-lang.github.io/mdBook/)
на Windows. Книга остаётся обычными Markdown-файлами, а сборка и
предпросмотр выполняются настоящим **mdBook 0.4.40**, встроенным в
приложение. После установки интернет не нужен.

## Возможности

- визуальный редактор с заголовками, списками, чек-листами, таблицами,
  картинками, цитатами, блоками кода с подсветкой и языками
  (Bash, PowerShell, Python, C, C++, JavaScript), раскрывающимися блоками
  `<details>`;
- панель форматирования и меню вставки «/»;
- дерево содержимого из `SUMMARY.md`: разделы, страницы, перетаскивание
  с вложением, создание/переименование/удаление/перемещение;
- вкладки страниц, поиск по книге, светлая и тёмная темы;
- байт-бережное сохранение: нетронутые блоки Markdown записываются как были,
  неизвестные конструкции сохраняются;
- предпросмотр и сборка встроенным mdBook, журнал восстановления после сбоя;
- создание новой книги и достройка обычной папки с `.md`-файлами в книгу;
- центрирование изображений в книге (файл `mdbook-editor.css` +
  `additional-css` в `book.toml`).

## Скачать и установить

Готовые сборки публикуются в разделе **Releases** этого репозитория:

- `MDBook-Editor-<версия>-setup.exe` — обычный установщик (ярлыки на рабочем
  столе и в меню «Пуск»);
- `MDBook-Editor-<версия>-portable.exe` — переносимый запуск одним файлом;
- `MDBook-Editor-<версия>-x64.zip` — просто распаковать и запустить
  `MDBook Editor.exe`.

Требуется Windows 10/11 x64. Сборки не подписаны сертификатом, поэтому
SmartScreen может показать предупреждение — выберите «Подробнее» →
«Выполнить в любом случае».

## Сборка на GitHub Actions

Workflow [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml)
запускается вручную (Actions → Build Windows installers → Run workflow) или
при пуше тега версии:

```powershell
git tag v1.0.1
git push origin v1.0.1
```

Workflow на `windows-latest`:

1. ставит зависимости (`npm ci`);
2. скачивает официальный mdBook 0.4.40 для Windows x64 в `resources/mdbook/`;
3. собирает приложение (`npm run build`);
4. собирает установщик, portable и zip через `electron-builder`;
5. прикрепляет файлы к GitHub Release (для тегов `v*`).

Артефакты также доступны на странице запуска workflow.

## Сборка из исходников

Нужны Node.js 22.12+ (npm), Windows x64.

```powershell
npm ci

# mdBook 0.4.40 — положить в resources/mdbook/mdbook.exe
New-Item -ItemType Directory -Force resources\mdbook | Out-Null
Invoke-WebRequest 'https://github.com/rust-lang/mdBook/releases/download/v0.4.40/mdbook-v0.4.40-x86_64-pc-windows-msvc.zip' -OutFile mdbook.zip
Expand-Archive mdbook.zip resources\mdbook -Force

npm run build
npx electron-builder --win nsis portable zip
```

Результат — в папке `release/`.

Полезные команды:

```powershell
npm run dev          # разработка
npm run typecheck    # проверка типов
npm test             # тесты (требуют локальные тестовые книги в tests/)
```

## Структура

- `src/core` — Markdown-ядро (разбор, сериализация, проверка), `SUMMARY.md`;
- `src/main` — Electron main: окна, IPC, файлы, mdBook, создание книги;
- `src/preload` — мост `window.api`;
- `src/renderer` — React + TipTap + CodeMirror интерфейс;
- `src/server` — резервный локальный веб-вариант (не используется в
  установщике);
- `electron-builder.yml` — сборка установщиков;
- `.github/workflows/build-windows.yml` — CI-сборка.

## Лицензии

Сведения о mdBook (MPL-2.0), Electron/Chromium и библиотеках —
в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
