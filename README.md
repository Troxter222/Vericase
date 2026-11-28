<div align="center">

# Vericase · SAFIA

### Планирование производства и надёжность оборудования

Два инженерных прототипа для кондитерской фабрики. **PHOENIX** пересчитывает производственный план при отказе. **SENTINEL** ищет ранние признаки деградации и помогает выбрать проверку.

[Быстрый запуск](#быстрый-запуск) · [Демонстрация](#демонстрация) · [Результаты](#результаты) · [Презентации](#презентации)

</div>

| **SAFIA PHOENIX** | **SAFIA SENTINEL** |
| :--- | :--- |
| Цифровой двойник и диспетчерская | 3D-фабрика и диагностика оборудования |
| [![Диспетчерская SAFIA PHOENIX](phoenix/presentation/screenshots/01-overview.png)](phoenix/README.md) | [![Интерактивная модель фабрики SAFIA SENTINEL](sentinel/presentation/assets/factory.png)](sentinel/README.md) |
| Строит расписание партий на CP-SAT. При изменении доступности ресурсов пересчитывает назначения с учётом уже начатых операций, сроков и ограничений линии. | Моделирует температуру, вибрацию и ток. Сеть SANN с фиксированными весами показывает, какие измерения повлияли на предупреждение. |
| [Документация PHOENIX](phoenix/README.md) | [Документация SENTINEL](sentinel/README.md) |

## Быстрый запуск

Команды рассчитаны на запуск из корня репозитория. Приложения работают на разных портах и запускаются независимо.

### PHOENIX

Нужны Node.js 22.12+ и `uv`. Скрипт подготовит Python-окружение, соберёт интерфейс и запустит сервер.

```bash
./phoenix/scripts/dev.sh
```

[Диспетчерская · порт 8000](http://127.0.0.1:8000/) · [Веб-презентация](http://127.0.0.1:8000/presentation/) · [OpenAPI](http://127.0.0.1:8000/docs)

### SENTINEL

Нужны Python 3.12, Node.js 22.12+ и браузер с WebGL2. Установка зависимостей требует сети, собранное приложение работает локально.

```bash
cd sentinel
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
./scripts/start.sh
```

[Панель мониторинга · порт 8010](http://127.0.0.1:8010/) · [Живое демо](http://127.0.0.1:8010/demo) · [OpenAPI](http://127.0.0.1:8010/docs)

## Демонстрация

**Когда оборудование выходит из строя.** В PHOENIX загрузите `Normal Production`, откройте «Демо для жюри» и инициируйте отказ тестомеса. Сравните расписание, выпуск и затраты двух стратегий на одной ленте событий. [Сценарий показа](phoenix/presentation/DEMO_SCRIPT.md)

**Пока оборудование ещё работает.** В SENTINEL выберите тестомес `MX-02` и запустите деградацию подшипников. Проследите за телеметрией и активациями SANN, затем назначьте диагностику и сравните простой с реактивным ремонтом. [Сценарий показа](sentinel/presentation/DEMO_SCRIPT.md)

Согласованное окно обслуживания в будущем можно передать из SENTINEL в PHOENIX для пересчёта расписания. [Проект контракта интеграции](sentinel/docs/API.md#будущий-обмен-с-phoenix)

## Результаты

| Проект | Что показали синтетические эксперименты |
| :--- | :--- |
| **PHOENIX** | В одном контрольном прогоне CP-SAT снизил взвешенное опоздание с **1 147 до 783** относительно EDD. В парной серии из 30 прогонов CP-SAT выиграл у адаптивного FIFO по затратам в 12 случаях. [Исследовательский отчёт](phoenix/docs/SCIENTIFIC_REPORT.md) |
| **SENTINEL** | В 2 700 эпизодах SANN предупредила до **1 770 из 1 800** модельных отказов. Медианное опережение — **30 модельных секунд**, доля предупреждений в эпизодах без физического отказа — **16,7%**. [Экспериментальный отчёт](sentinel/docs/EXPERIMENTAL_REPORT.md) |

Для проверки на площадке нужны реальные журналы отказов, телеметрия и производственные затраты. [Данные для пилота PHOENIX](phoenix/docs/SAFIA_DATA_REQUIREMENTS.md) · [Данные для пилота SENTINEL](sentinel/docs/SAFIA_DATA_REQUIREMENTS.md)

## Презентации

| Проект | Основная презентация | Техническое приложение | Материалы защиты |
| :--- | :--- | :--- | :--- |
| **PHOENIX** | [PDF](phoenix/presentation/PHOENIX_MAIN.pdf) · [PPTX](phoenix/presentation/PHOENIX_MAIN.pptx) | [PDF](phoenix/presentation/PHOENIX_TECHNICAL_APPENDIX.pdf) · [PPTX](phoenix/presentation/PHOENIX_TECHNICAL_APPENDIX.pptx) | [Речь, демо и вопросы жюри](phoenix/presentation/README.md) |
| **SENTINEL** | [PDF](sentinel/presentation/SENTINEL_MAIN.pdf) · [PPTX](sentinel/presentation/SENTINEL_MAIN.pptx) | [PDF](sentinel/presentation/SENTINEL_TECHNICAL_APPENDIX.pdf) · [PPTX](sentinel/presentation/SENTINEL_TECHNICAL_APPENDIX.pptx) | [Речь, демо и вопросы жюри](sentinel/presentation/README.md) |
