# 0005: Objektspeicher Garage

- **Status:** angenommen
- **Datum:** 04.12.2026
- **Beteiligt:** Sebastian, Davyd, Rasmus, Theo

## Kontext

Ab Phase 1 speichert Missal Fotos (Schäden, Geräte) und unterschriebene Verträge als PDF. Die erste Planung sah MinIO vor. MinIO ist seit Dezember 2025 im Wartungsmodus und veröffentlicht keine offiziellen Images mehr. Wir brauchen S3-kompatiblen Speicher mit signierten Links (presigned URLs) und Multipart-Uploads, den wir selbst betreiben können.

## Entscheidung

Wir nutzen **Garage**, lokal über `compose.yaml` und später auf dem eigenen Server.

- Lokal startet ein einzelner Knoten mit `--single-node --default-bucket`. Bucket und Zugangsschlüssel kommen aus `.env` (`pnpm env:init` erzeugt sie).
- Secrets (`GARAGE_RPC_SECRET`, `GARAGE_ADMIN_TOKEN`) stehen nur in `.env`, nicht in `infra/garage/garage.toml`.
- Die API greift über das S3-Protokoll zu (`S3_*`-Variablen). Ein Wechsel zu einem anderen S3-Anbieter ändert nur die Konfiguration.

## Folgen

- Ein einzelnes Programm ohne Zusatzdienste, für kleine selbst gehostete Installationen gebaut.
- Garage steht unter AGPLv3. Nach gängiger Lesart betrifft das Missal nicht, solange wir Garage unverändert als eigenen Dienst betreiben.
- Garage kann weniger als große Systeme (z. B. keine Versionierung von Objekten); für Missal reicht der Funktionsumfang.

## Verworfene Alternativen

- **MinIO:** im Wartungsmodus.
- **SeaweedFS:** mehr Funktionen, aber mehrere Dienste (Master, Volume, Filer, S3) und damit mehr Betrieb.
- **Dateien im Dateisystem der API:** einfach, aber keine signierten Links und schwer zu sichern und zu skalieren.
