"""Publish measured episode and maintenance results as Markdown."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
data = json.loads((ROOT / "results/experiments.json").read_text())
methods = data["methods"]
sann = methods["SANN"]
base = methods["Пороги"]


def display(x, digits=1):
    return "—" if x is None else f"{x:,.{digits}f}".replace(",", " ").replace(".", ",")


def percent(x):
    return display(x * 100) + "%"


def detection_row(name, m):
    return (f"| {name} | {m['early']} / {m['failures']} | {m['missed']} | {m['false_alerts']} | "
            f"{percent(m['precision']) if (m['early'] + m['false_alerts']) else '—'} | "
            f"{percent(m['recall']) if m['failures'] else '—'} | "
            f"{percent(m['f1']) if m['failures'] else '—'} | "
            f"{percent(m['false_positive_rate']) if m['runs'] > m['failures'] else '—'} | "
            f"{percent(m['false_negative_rate']) if m['failures'] else '—'} | "
            f"{display(m['lead']['median'])} | {display(m['latency']['median'])} |")


header = """| Группа | Ранние / отказы | Пропуски | Ложные | Precision | Recall | F1 | FPR | FNR | Lead, медиана с | Latency, медиана с |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"""
paragraph = f"""# Экспериментальный отчёт SANN {data['version']}

## Результат

Раннее предупреждение возникло в **{sann['early']} из {sann['failures']}** модельных отказов. SANN пропустила **{sann['missed']}**. Частота ложных предупреждений на эпизодах без физического отказа составила **{percent(sann['false_positive_rate'])}**. Медианное опережение **{display(sann['lead']['median'],0)} с**. Между 10-м и 90-м процентилями прошло от {display(sann['lead']['p10'])} до {display(sann['lead']['p90'])} модельных секунд.

Обычные фиксированные границы обнаружили {base['early']} из {base['failures']} отказов с FPR {percent(base['false_positive_rate'])}. Z-score и EWMA обнаружили больше эпизодов с отказом и чаще подавали предупреждение в эпизодах без отказа. Отключение производной температуры и теплового остатка снизило количество ранних предупреждений с {sann['early']} до {methods['SANN без времени']['early']}. Результат отражает выбранный набор сценариев и допуски эксперимента.

## Протокол

{data['runs']} эпизодов по комбинациям пяти профилей, 18 сценариев и {data['seeds']} seed. Один и тот же отсчёт подаётся каждому из шести детекторов. В каждом эпизоде до 220 модельных секунд с шагом 2 с, сценарий начинается на 20-й секунде. Фактический отказ получен из симуляции без обслуживания.

Положительный эпизод — физический отказ до конца прогона. Истинное раннее предупреждение — первое устойчивое предупреждение от начала сценария до отказа. Эпизод без отказа входит в знаменатель FPR. Предупреждение в эпизоде с дрейфом датчика формально ложный для задачи прогноза отказа и полезный как указание проверить измерение. Отрицательные эпизоды включают штатную нагрузку, шум, потерю датчика, дрейф и вариации профиля. Предупреждение до начала сценария также помечается как ложное, а отказ в таком эпизоде считается пропущенным. Latency отсчитывается от начала сценария, lead time — от предупреждения до отказа. Обе статистики используют только ранние предупреждения.

Пороговый метод использует RMS > 0,93 мм/с, температуру выше паспортного критического предела минус 15 °C или ток выше 128% номинала на полной нагрузке. Z-score использует max |z| ≥ 3. EWMA имеет новое наблюдение с весом 0,28 и границу 2,6. Тепловой baseline реагирует при |zₜ| ≥ 3. Все методы используют одинаковое подтверждение устойчивости. Коэффициенты и допуски SANN заданы инженерно.

Средний CPU forward pass по 2 000 одиночным вычислениям после 150 прогревочных занял **{display(data['inference_us']['mean'],2)} мкс**, медиана {display(data['inference_us']['median'],2)} мкс и p90 {display(data['inference_us']['p90'],2)} мкс, один поток PyTorch. Замер выполнен на x86-64, Intel Core i5-9400F, Python 3.12 и PyTorch CPU. Время извлечения признаков, передачи и отрисовки не входит в замер.

## Методы

{header}
"""
parts = [paragraph, "\n".join(detection_row(name,m) for name,m in methods.items())]
for section, group in (("Профили SANN", "devices"), ("Сценарии SANN", "cases")):
    parts.extend((f"\n\n## {section}\n\n{header}\n", "\n".join(detection_row(name,m) for name,m in data[group].items())))
parts.append("""

## Парные экономические прогоны

Тестомес MX-02, 30 общих seed на сочетание сценария и baseline. Принятая политика ждёт 6 с до планового действия. Интервал и стоимость относятся к сжатому синтетическому прогону. Суммы приведены в условных UZS. Общие seed обеспечивают сопоставимый экзогенный шум. В столбце «Потеря» учтён условный недовыпуск относительно номинальной подачи.

| Сценарий | Baseline | Стратегия | Плановый простой, с | Аварийный простой, с | Отказы | Потеря | Плановый сервис, сум | Общие затраты, сум |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
""")
for m in data["maintenance"]:
    parts.append(f"| {m['case']} | {m['baseline']} | {m['side']} | {display(m['planned'])} | {display(m['unplanned'])} | {display(m['failures'],2)} | {display(m['lost'],2)} | {display(m['maintenance_cost'],0)} | {display(m['cost'],0)} |\n")
parts.append("""
## Повторение

```bash
PYTHONPATH=backend .venv/bin/python scripts/experiment.py
PYTHONPATH=backend .venv/bin/python scripts/make_report.py
```

[Эпизоды](../results/episodes.csv) · [Парные прогоны](../results/maintenance.csv) · [Агрегаты JSON](../results/experiments.json) · [Ограничения](LIMITATIONS.md)
""")
(ROOT / "docs/EXPERIMENTAL_REPORT.md").write_text("".join(parts), encoding="utf-8")
