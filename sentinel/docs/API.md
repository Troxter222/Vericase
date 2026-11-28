# Локальный API

[Swagger UI при запуске](http://127.0.0.1:8010/docs) · [OpenAPI JSON](http://127.0.0.1:8010/openapi.json)

| Метод | Маршрут | Назначение |
| --- | --- | --- |
| GET | /api/config | Профили, сценарии, действия, матрицы |
| GET | /api/status | Текущая телеметрия, буферы партий и последние переходы |
| GET | /api/equipment/{id}/history | Кольцевой буфер 360 измерений текущего прогона |
| GET | /api/journal | До 200 событий SQLite |
| POST | /api/equipment/{id}/fault | scenario, intensity 0,2–2,5, delay 0–120 с. null оставляет выбор симулятору |
| POST | /api/equipment/{id}/load | load от 0,2 до 1,0 |
| POST | /api/equipment/{id}/service | action из /api/config |
| POST | /api/control | paused, speed 1–5, reset |
| POST | /api/network/forward | 12 конечных нормализованных значений z |
| GET | /api/comparison | scenario, identifier, baseline reactive или threshold |
| GET | /api/experiments | Опубликованные результаты вычислений |
| WS | /ws | Текущий снимок примерно каждые 0,66 с |

Наблюдаемое состояние включает идентификатор, показания, нормированные признаки, сигнатуры, индекс, событие и гипотезу. Поля сценария и износа не включаются в текущую телеметрию. Ретроспективная трасса износа доступна в вычислительном сравнении.

## Будущий обмен с PHOENIX

Стабильный источник событий — журнал SENTINEL. Адаптер пилота сопоставляет виртуальные ID с производственными ресурсами площадки. Для передачи пригоден контракт ниже. Система планирования должна принимать только подтверждённые оператором интервалы. Повторная доставка определяется по `event_id`.

```json
{
  "event_id": "sentinel-pilot/mixer-02/approved-window-01",
  "equipment_id": "MX-02",
  "state": "warning",
  "hypothesis": "bearing",
  "action": "inspect_bearing_and_drive",
  "requested_duration_min": 20,
  "approved": false
}
```

Формат предлагаемого адаптера показан как пример. Текущий локальный API не отправляет событий в PHOENIX и не управляет физическим оборудованием.
