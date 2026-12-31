# Active workplan: device page rollout smoke

## Daily full infrastructure backup rollout

- [x] Replace the service-stopping snapshot with online PostgreSQL, MinIO, Redis and MQTT capture; validate a real archive, Drive readback, isolated restore and uninterrupted dev3 logging (2026-10-18: 0s interruption, 1,839,643 restored measurements, S3 object counts and bytes matched the archive).
- [x] Implement full data/configuration/image archive and fresh-project restore.
- [x] Enable Drive API in the user's dedicated `radiometer-511512` project.
- [x] Finish private OAuth client with `drive.file` and connect server rclone.
- [x] Verify first local archive, checksum and isolated restore.
- [x] Verify Google Drive size/hash readback.
- [x] Install and verify daily 04:00 Moscow timer on `ru1`.
- [x] Deploy graceful MQTT worker shutdown and verify shorter backup pause (104.8s to 62.3s).
- [x] Remove already uploaded local archives after switching retention to zero.

## Public site, demo and device map

Released on 2026-12-31.

- [x] Deploy backend and frontend together: the new frontend takes the MQTT
  credentials from the API. Migration `00024` only adds nullable columns.
- [ ] After the deploy open `https://astro-lab.space` and `https://yoowee.ru`, sign
  in on both and check live data: the page must use the API of its own domain.
- [x] Check on production that coordinates of the devices appear after the first
  messages with a GNSS fix. Two of three devices have them on 2026-12-31.

## Device page rollout

S3 recovery backend and migration `00023` are deployed on production. The API,
MQTT worker, and ARQ worker are healthy; timestamp-only uniqueness has been
replaced with content fingerprints without deleting same-second measurements.
The remaining rollout validation must cover production MinIO access and a real
recovery run:

- [x] Apply migration `00023` and verify healthy backend, MQTT, and ARQ
  containers after the restart-safe recovery from the partial first attempt.
- [ ] Confirm `APP_S3_ENDPOINT`, `APP_S3_ACCESS_KEY`, and `APP_S3_SECRET_KEY`
  against the production MinIO bucket for the pilot device.
- [ ] Enable recovery for one device through the Nuxt Settings tab, trigger an
  immediate run, and verify that the cursor/object ledger advances for both
  `radiometers/` and `meteo/`.
- [ ] Confirm an MQTT-present content fingerprint is skipped, an offline-only
  CSV row is inserted once, and two distinct rows in one ISO second are retained.

The corrective code pass has no open P1 findings after independent backend and
frontend review. Automated checks are green. One deployment-level verification
remains because it requires an authenticated running stack and real device data:

- [ ] Deploy the PostgreSQL wind-direction normalization fix and confirm the real
  `/api/meteo-readings` request no longer returns 500 in `ru1` backend logs.
- [ ] Exercise restart/external-power confirmations, PID state, calibration tab
  switching, GNSS import/refresh, and empty/populated meteo ranges in the browser.

This smoke check is not reproducible against the current local login page without a
running backend and test account. It must be completed before production rollout.
