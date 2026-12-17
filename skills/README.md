# Хилинг · локальный набор навыков

Копия от 16.12.2026. Чат открывает файлы из проекта по [AGENTS.md](../AGENTS.md).
Установка в пользовательский профиль для чтения инструкций не требуется.
Появление имён в меню Codex отдельно не проверялось.

| Задача | Инструкция |
|---|---|
| От результата к реализации | [result-first-strategy](result-first-strategy/SKILL.md) |
| Проверка требований и журнал | [ai-checkup](ai-checkup/SKILL.md) |
| Дизайн | [frontend-design](frontend-design/SKILL.md) |
| Перенос согласованного макета | [design-to-code](design-to-code/SKILL.md) |
| Приёмка сайта | [site-acceptance](site-acceptance/SKILL.md) |
| Браузер | [playwright](playwright/SKILL.md) |
| Передача между чатами | [project-handoff](project-handoff/SKILL.md) |
| Поиск в документах | [check-context](check-context/SKILL.md) |
| Связи в исходниках | [check-memory](check-memory/SKILL.md) |
| Поиск заглушек | [check-ast](check-ast/SKILL.md) |
| Планирование, диагностика и тестирование | [check-superpowers](check-superpowers/SKILL.md) |
| Проверка требований защиты данных | [check-security](check-security/SKILL.md) |

## Запуск из корня Хилинга

```sh
./skills/ai-checkup/check status
./skills/ai-checkup/check search "Д-46" DECISIONS.md
./skills/playwright/scripts/playwright_cli.sh --version
```

Журнал остаётся в `.checkup/`. Локальная команда учитывает файлы навыков в снимке проекта,
но при анализе кода приложения пропускает сам набор инструментов. Для журнала нужен
Python 3.11+ на macOS или Linux. Для браузера нужны Node.js 20+, npm и установленный
браузер. Обёртка использует установленный CLI, кеш npm или получает версию 0.1.25
через npx. Без кеша для первого запуска может понадобиться сеть.

## Что переносится вместе с проектом

Инструкции, шаблоны, справка, лицензии, команды журнала, локальные проверки и
материалы [пяти инструментов](ai-checkup/sources.json) лежат здесь обычными файлами.
Пути инструкций и запуск скриптов адаптированы для проекта. Копии независимы от
последующих обновлений глобальных навыков. При смене пути проекта журнал потребует
сверки корня. Не удалять историю для обхода этой проверки.

Серверы MCP и браузеры устанавливаются отдельно. Команда `ai-checkup/mcp` ищет
среду в `CHECKUP_RUNTIME`, затем в `skills/ai-checkup/.runtime` и в существующей
установке на этом Mac. Если сервер недоступен, из корня доступны
`./skills/ai-checkup/check search`, `./skills/ai-checkup/check map` и
`./skills/ai-checkup/check scan`. Статическая карта не подтверждает динамические
вызовы. Для разбора TypeScript локальный анализатор использует Node и TypeScript из VS Code.
