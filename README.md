# MDBook Editor

Локальный визуальный редактор учебников для [mdBook](https://rust-lang.github.io/mdBook/)
на Windows. Книга остаётся обычными Markdown-файлами, а сборка и
предпросмотр выполняются настоящим mdBook, встроенным в приложение:
**0.5.4** для книг с новой темой (например, collab-book) и **0.4.40** для
книг, которые собирались прежней версией редактора. После установки
интернет не нужен.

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
- визуальные HTML-блоки витрины: `hero` и сетка карточек материалов
  показываются с картинкой, кнопками и карточками, а не как HTML-код;
  текст, ссылки и номера правятся по полям, классы/обёртки/target/rel
  сохраняются;
- книги с собственной темой (папка `theme/`, `output.html.theme` или свои
  `additional-css`) открываются без изменения `book.toml` — старый
  `mdbook-editor.css` к ним не подключается; для книг без темы прежнее
  центрирование изображений остаётся;
- версия mdBook выбирается автоматически по книге и переключается в строке
  состояния (см. ниже).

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
git tag v1.1.0
git push origin v1.1.0
```

Workflow на `windows-latest`:

1. ставит зависимости (`npm ci`);
2. скачивает официальные mdBook 0.5.4 и 0.4.40 для Windows x64 в
   `resources/mdbook/<версия>/`;
3. собирает приложение (`npm run build`);
4. собирает установщик, portable и zip через `electron-builder`;
5. прикрепляет файлы к GitHub Release (для тегов `v*`).

Артефакты также доступны на странице запуска workflow.

## Сборка из исходников

Нужны Node.js 22.12+ (npm), Windows x64.

```powershell
npm ci

# mdBook 0.5.4 и 0.4.40 — в resources\mdbook\<версия>\mdbook.exe
foreach ($version in '0.5.4', '0.4.40') {
  $dir = "resources\mdbook\$version"
  New-Item -ItemType Directory -Force $dir | Out-Null
  Invoke-WebRequest "https://github.com/rust-lang/mdBook/releases/download/v$version/mdbook-v$version-x86_64-pc-windows-msvc.zip" -OutFile mdbook.zip
  Expand-Archive mdbook.zip $dir -Force
  Remove-Item mdbook.zip
  Invoke-WebRequest "https://raw.githubusercontent.com/rust-lang/mdBook/v$version/LICENSE" -OutFile "$dir\LICENSE"
}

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

## Версия mdBook

В `resources/mdbook/<версия>/` лежат два официальных бинарника. В режиме
**«авто»** (по умолчанию) редактор смотрит на книгу: если `theme/index.hbs`
использует разметку mdBook 0.5 (id вида `mdbook-content`, `mdbook-sidebar`),
или в `book.toml` есть новые поля 0.5 (`sidebar-header-nav`,
`definition-lists`, `admonitions`), берётся 0.5.4. Иначе остаётся 0.4.40 —
книги без темы собираются ровно как прежде. В строке состояния рядом с
версией mdBook можно принудительно выбрать `0.5.4` или `0.4.40`; выбор
хранится в настройках (`mdbookVersion`). Явный путь `mdbookPath` из
настроек, как и раньше, главнее встроенных бинарников.

Книги с собственной темой редактор не переоформляет: `book.toml` и файлы
темы остаются как были, `mdbook-editor.css` не создаётся. Для книг без темы
поведение прежнее — `mdbook-editor.css` подключается автоматически.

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
