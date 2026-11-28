# Происхождение цифр и материалов

| Материал | Источник и условия |
| --- | --- |
| Формулировка проблемы, 95% ручной работы и последующие около 50% автоматизации процессов | Учебный кейс в брифе пользователя. Доли передают разные утверждения; историческая частота отказов и финансовые показатели SAFIA не переданы |
| Исходный одиночный отказ и 253 изделия, 1 147 → 783, 66 844 → 43 105 UZS | [scenario_results.json](../results/scenario_results.json) → original_demo. Single Mixer Failure, 8 партий, один поток, 2 с на решение, solver seed 101 |
| Средние по алгоритмам, win/tie/loss и интервалы | [raw_results.csv](../results/raw_results.csv), [aggregated_results.csv](../results/aggregated_results.csv), [statistical_analysis.json](../results/statistical_analysis.json). 420 прогонов, 30 парных входов, 3 семейства, 10 seeds; бюджет 0,35 с, 1 поток |
| Ограничение мощностей и J‑006 | [SCIENTIFIC_REPORT.md](../docs/SCIENTIFIC_REPORT.md) и результаты диагностики в scenario_results.json |
| Масштаб, память, пределы | [scaling_results.csv](../results/scaling_results.csv); для графика использован вариант standard. Поля request_ms относятся к циклу обработки сценария, peak_process_rss_mib включает процесс |
| Абляция и чувствительность ремонта | [ablation_results.csv](../results/ablation_results.csv), [repair_sensitivity.csv](../results/repair_sensitivity.csv); строки с ослаблением ограничения персонала имеют отдельную подпись |
| Реализованные функции и качество | [README](../README.md), [модель](../docs/MATHEMATICAL_MODEL.md), [аудит](../docs/AUDIT_REPORT.md), [ограничения](../docs/LIMITATIONS.md), [параметры эксперимента](../results/benchmark_config.json), [окружение](../results/environment.json) |
| Восемь экранов продукта и запись | Фактические захваты браузера локальной сборки V0.4. В [demo_run.json](demo/demo_run.json) сохранены условия и ответ API. Экран benchmark показывает локальный запуск одной семьи, а основной слайд — опубликованную трёхсемейную серию |
| Экономические допущения | Демонстрационная модель на слайде 10 и в приложении. Допущения раскрыты, результаты не представляют фактическую окупаемость SAFIA |

Файлы графиков в `charts/` построены по сохранённым CSV/JSON; исходные вычисления описаны в [научном отчёте](../docs/SCIENTIFIC_REPORT.md). Для нового измерения используйте `.venv/bin/python -m phoenix benchmark --study --time-limit .35` из каталога `phoenix`.
