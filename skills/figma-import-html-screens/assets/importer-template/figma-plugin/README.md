# Reusable HTML Screens Importer

Локальный Figma Development Plugin для пакетного импорта HTML-экранов как редактируемых слоёв.

Все настройки проекта находятся в `../screens.json`: название, viewport, сетка и список экранов.

## Установка

1. Откройте Figma Desktop.
2. Выберите `Plugins` → `Development` → `Import plugin from manifest...`.
3. Укажите файл `figma-plugin/manifest.json` текущего проекта.

## Импорт

1. Откройте любой Figma Design-файл.
2. Запустите импортёр с названием из `screens.json`.
3. Нажмите `Импортировать выбранные`.

Плагин использует встроенный локальный пакет, создаёт новую страницу и размещает выбранные редактируемые фреймы. Сервер и подключение к интернету во время импорта не требуются.

## Обновление пакета после правок HTML

```bash
node figma-plugin/generate-import-data.mjs
```

Генератор читает `screens.json`, временно запускает локальный сервер, снимает структуру HTML через headless Chrome, сохраняет `figma-import-data.json` и встраивает данные в `ui.html`. Изменять HTML для подключения bridge не нужно.

Пример конфигурации:

```json
{
  "project": {
    "name": "My Dashboard",
    "pluginName": "My Dashboard HTML Importer",
    "pageName": "My Dashboard",
    "locale": "ru-RU"
  },
  "sourceDir": "to-import",
  "viewport": { "width": 1440, "height": 960 },
  "layout": { "columns": 2, "gapX": 120, "gapY": 120 },
  "screens": [
    { "id": "dashboard", "name": "01 · Главная", "file": "dashboard.html" }
  ]
}
```

У экрана дополнительно поддерживаются `viewport`, `waitForSelector`, `waitAfterLoadMs` и `waitUntil`.

## Ограничения

- Импортируются прямоугольники, заливки, границы, тени, текст и SVG.
- Сложные CSS-эффекты могут быть упрощены.
- Для текста используется Inter, с запасным вариантом Roboto.
- Плагин не обращается к облачному сервису и не имеет квот на количество импортов.

## Проверка разработчиком

```bash
node figma-plugin/smoke-test.js
```
