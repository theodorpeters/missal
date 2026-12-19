# 0007: Hintergrundaufgaben ohne Job-Queue

- **Status:** umgesetzt mit PR #7 und #18, nachträglich aufgeschrieben am 19.12.2026; Bestätigung durch das Team offen
- **Datum:** 07.12.2026
- **Beteiligt:** vorgeschlagen und umgesetzt mit Claude

## Kontext

Missal muss jeden Tag Ausleihen auf „überfällig“ setzen, Erinnerungen verschicken und Löschfristen durchsetzen. Der Projektkontext schlägt dafür eine Job-Queue vor, die jeden Job auch bei mehreren API-Instanzen nur einmal ausführt, z. B. BullMQ mit Redis. Für den Pilot läuft eine einzige API-Instanz, und jeder zusätzliche Dienst muss betrieben, gesichert und aktualisiert werden.

## Entscheidung

- Die API startet die Aufgaben selbst (`apps/api/src/modules/loans/loan-reminders.scheduler.ts`): einmal am Tag ab `REMINDER_HOUR` (Europe/Berlin) Überfällig-Prüfung, Erinnerungen und danach Löschfristen, alle zehn Minuten der Versand offener E-Mails.
- Doppelte Arbeit verhindert die Datenbank: Läuft die API mehrfach, bearbeitet nur eine Instanz eine Schule, und Nachrichten werden über `notifications` und `notification_deliveries` so angelegt, dass ein zweiter Lauf am selben Tag nichts erneut verschickt.
- Mit `JOBS_ENABLED=false` ist der Lauf aus, z. B. in Tests.

## Folgen

- Kein Redis im Betrieb, eine Sache weniger zu sichern.
- Lange oder viele Aufgaben laufen im selben Prozess wie die API. Für den Pilot reicht das; wächst die Last, kommt eine echte Queue (BullMQ oder pg-boss auf Postgres) dazu, ohne die Fachlogik zu ändern.

## Verworfene Alternativen

- **BullMQ mit Redis:** bewährt, aber ein zusätzlicher Dienst für wenige Aufgaben am Tag.
- **pg-boss (Queue in Postgres):** kein neuer Dienst, aber eine neue Abhängigkeit, die wir für den Pilot nicht brauchen.
- **Cronjob außerhalb der API:** braucht einen eigenen Container und doppelte Konfiguration.
