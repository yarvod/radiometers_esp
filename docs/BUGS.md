# Known Bugs

## Open

| # | Component | Description | Severity |
|---|-----------|-------------|----------|
| 1 | Firmware / WN90LP | Driver not yet wired into `app_main.cpp` — `meteo_client.initUart()` / `startTask()` not called | High |

## Closed

| # | Component | Description | Fix |
|---|-----------|-------------|-----|
| 2 | Firmware / WN90LP | `wn90lp.cpp` missing from `main/CMakeLists.txt` — file was not compiled | Added `"wn90lp.cpp"` to SRCS |
| 3 | Firmware / WN90LP | `UART_HW_FLOWCTRL_RTS` set incorrectly — RS485 direction is handled by `uart_set_mode(UART_MODE_RS485_HALF_DUPLEX)`, not flow control | Changed to `UART_HW_FLOWCTRL_DISABLE` |
| 4 | Firmware / WN90LP | `TAG` name conflict with `inline constexpr char TAG[]` in `app_state.h` | Renamed to `kTag` in `wn90lp.cpp` |
| 5 | Firmware / WN90LP | Task stack 4096 bytes — insufficient for `std::string` + file I/O | Increased to 8192 bytes |
| 6 | Firmware / GNSS | After receiver reconfiguration, COM2 emitted ZDA and RTCM but no periodic GGA, so the UI position cache stayed empty outside one-shot measurement requests | Added `GPGGA COM2 1` to periodic output setup and made NMEA sentence detection accept both GP/GN talker IDs |
| 7 | Backend / S3 recovery | ARQ jobs failed during config claim with `MissingGreenlet` because SQLAlchemy expired the server-managed `updated_at` value after flush | Set `updated_at` explicitly as part of the claim and added repository regression coverage |
| 11 | Frontend / Device page | The data tab could not be left: the URL changed but the content did not, because the mounted hook threw on the undeclared `browserTzLabel` | Declared the ref in `DeviceDataTab.vue` |
| 12 | Backend / Calibration correction | Corrected 2 mm PWV jumped by about 1 mm within two hours: the receiver signal moves by about 3 K per °C of its module, while a and b were refined once a day | Measure the influence from hourly steps of the previous 30 days and take it out of every point in `correction.py` |
