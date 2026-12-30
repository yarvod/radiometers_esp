# Nuxt3 фронт для ESP (MQTT + MinIO)

Структура:
- `nuxt.config.ts` — конфиг с включением Nitro dev серверов.
- `package.json` — зависимости (`nuxt`, `mqtt`, `pinia`).
- `plugins/mqtt.client.ts` — подключение MQTT по WebSocket.
- `stores/devices.ts` — состояние устройств, подключение/подписки.
- `pages/index.vue` — публичная главная страница.
- `pages/devices/index.vue` — список устройств и карта.
- `pages/devices/[deviceId].vue` — страница устройства.
- `composables/useLocale.ts` — два языка: русский на `/`, английский на `/en`, в кабинете по выбору.
- `utils/instrumentScene.ts` — трёхмерная модель прибора на главной (`public/site/wmk23.glb`).
- `demo/` — данные и команды демо-кабинета (`/demo`), бэкенд для него не нужен.

Запуск:
```bash
cd infra/frontend
npm install
npm run dev
# или через Docker (из корня infra)
# docker-compose up -d frontend
```

Брокер MQTT:
- Локально `ws://localhost:9001` (Mosquitto из docker-compose), на сервере `/mqtt` того же домена.
- Топики: `<deviceId>/cmd` для команд, `<deviceId>/resp` для ответов (reqId эхо).
- ESP уже реализует эти топики.

MinIO:
- Для скачивания логов лучше использовать пресайны от бэкенда; тут не реализовано.

Безопасность:
- В проде не оставляйте брокер открытым — добавьте auth/ACL или прокси.
