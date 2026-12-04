# 0004: Mandantentrennung mit Row-Level Security und getrennten Datenbankrollen

- **Status:** angenommen
- **Datum:** 04.12.2026
- **Beteiligt:** Theo, Rasmus

## Kontext

Mehrere Schulen nutzen dieselbe Installation. Daten von Kindern dürfen unter keinen Umständen bei einer anderen Schule auftauchen. Ein vergessenes `where school_id = …` in einer einzigen Abfrage darf dafür nicht reichen.

## Entscheidung

- Eine Datenbank, alle Schulen in denselben Tabellen, jede Schultabelle mit `school_id`.
- **Row-Level Security** auf jeder Tabelle. Die Policies lesen `current_setting('app.school_id')`, das die API pro Anfrage in einer Transaktion setzt (`withTenant`).
- **Zusammengesetzte Fremdschlüssel** `(id, school_id)`, damit Verweise nie über Schulgrenzen gehen, auch nicht für den Owner.
- **Vier Rollen:** `missal_owner` (Migrationen), `missal_app` (Schuldaten unter RLS), `missal_auth` (Better Auth), `missal_platform` (Schulen anlegen). Die API hält je Rolle einen eigenen Verbindungspool.
- Zwei `SECURITY DEFINER`-Funktionen für Fälle ohne Schulkontext: QR-Code auflösen (nur Schulname) und Einladung finden.
- RLS trennt **Schulen**. Was innerhalb einer Schule welche Rolle sieht, prüft die API.
- Ein Test prüft jede Tabelle automatisch auf aktive RLS und Grants.

## Folgen

- Selbst ein Fehler in der API kann keine fremden Schuldaten lesen.
- Jede neue Tabelle braucht Policy und Grants in der Migration; der Test erzwingt das.
- Jede Abfrage auf Schuldaten muss in `TenantDb.run` laufen. Direkter Zugriff auf den Pool liefert nichts.

## Verworfene Alternativen

- **Eine Datenbank pro Schule:** stärkste Trennung, aber Migrationen, Backups und Plattform-Auswertungen werden mit jeder Schule aufwendiger.
- **Nur `where`-Bedingungen in der API:** ein vergessener Filter genügt für ein Datenleck.
