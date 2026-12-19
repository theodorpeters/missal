# Abgleich mit dem Projektkontext

Stand: 19.12.2026, Branch `main`. Verglichen wird der Code mit dem Original-Prompt in [projektkontext.md](projektkontext.md). Diese Seite beantwortet zwei Fragen: Was aus dem Projektkontext fehlt noch, und wo ist Missal bewusst oder unbesprochen anders gebaut?

**Kurz:** Die neun Schritte aus [phase-1.md](phase-1.md) sind fertig und getestet. Gemessen an der Phase-1-Definition im Projektkontext („MVP“) fehlen aber noch einige Teile, vor allem In-App-Benachrichtigungen, die Audit-Log-Ansicht, Betroffenenrechte und Kleinigkeiten in Terminen und Tickets. Außerdem gilt eine Phase laut Roadmap erst als fertig, wenn **jemand außerhalb des Teams** sie ausprobiert hat. Das steht für Phase 1 noch aus.

## 1. Noch offen aus Phase 1 (MVP)

| Abschnitt | Anforderung                                                                  | Stand in Missal                                                                                                                      |
| --------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 5.6       | Benachrichtigungen **in der App** (MVP: E-Mail und In-App)                   | Nur E-Mail. Die Tabelle `notifications` und der `NotificationsService` sind da, eine Anzeige in der Web-App fehlt.                   |
| 5.8       | Profil: Benachrichtigungen einstellen                                        | `notification_preferences` wird beim Versand beachtet, es gibt aber keine Seite dafür.                                               |
| 5.9       | Audit-Log mit Filter, lesbar für Schul-Admins                                | Das Audit-Log wird geschrieben (Recht `audit.view` existiert), Endpunkt und Seite fehlen.                                            |
| 5.7       | Plattform-Admin: Systemstatus, Fehlerrate                                    | Recht `platform.status.view` existiert, Endpunkt und Anzeige fehlen.                                                                 |
| 2         | Support-Zugriff nur nach Freigabe der Schule, zeitlich begrenzt              | Tabelle `support_grants` und die Prüfung im Kontext sind da; Seite und Endpunkt zum Freigeben fehlen.                                |
| 6         | Betroffenenrechte: Daten einer Person exportieren (Auskunft) und berichtigen | Löschen geht (Austritt mit Anonymisierung). Export und Berichtigung fehlen (Rechte `user.export_own`, `user.rectify` sind angelegt). |
| 6         | Vorlage für den Auftragsverarbeitungsvertrag (Schule ↔ Stiftung)             | fehlt (Dokument, kein Code)                                                                                                          |
| 5.4       | Termin-Bestätigung per E-Mail **mit .ics-Datei**                             | E-Mail ohne Kalenderdatei.                                                                                                           |
| 5.4       | Termin **verschieben**                                                       | Absagen und neu buchen geht; der Automat kennt `reschedule`, ein Endpunkt fehlt.                                                     |
| 5.5       | Ersatzgerät ausgeben, Tausch an beiden Geräten dokumentieren                 | fehlt                                                                                                                                |
| 5.5       | Verlust/Diebstahl: Anzeige als Dokument hochladen                            | Fotos gehen (JPEG, PNG, WebP, HEIC), PDF-Dokumente nicht.                                                                            |
| 5.2       | Schuljahresende: Rückgabe-Aktion mit Liste offener Geräte und Abgänger       | fehlt                                                                                                                                |
| 5.3       | Formular-Entwürfe zwischenspeichern                                          | fehlt (Tabelle `form_submissions` und Löschfrist `formDraftsDays` sind vorbereitet)                                                  |
| 5.8       | Schuleinstellungen: Logo und Farbe                                           | fehlt; Ansprechpartner, Datenschutz- und Impressums-Link gibt es (`privacy.*`).                                                      |
| 5.9       | Hilfeseiten pro Rolle                                                        | fehlt; leere Zustände erklären schon den nächsten Schritt.                                                                           |
| 5.9       | Seed mit **realistischen** Demo-Daten für die Präsentation                   | Personen, Klassen, Geräte in verschiedenen Zuständen. Ausleihen, Verträge, Tickets und Termine legt der Seed nicht an.               |
| 5.1       | QR-Etiketten als druckfertiges **PDF**                                       | Druckansicht im Browser (`/devices/labels`), kein PDF.                                                                               |
| 5.1       | Import aus CSV **und Excel**                                                 | Nur CSV (Excel kann CSV speichern).                                                                                                  |
| 3         | QR-Scan im Browser über die Kamera                                           | Kein eigener Scanner; die Handy-Kamera öffnet den Link im QR-Code, das reicht für den Ablauf.                                        |

## 2. Anders gebaut als im Projektkontext

| Thema                     | Projektkontext                                  | Missal                                                                                                      | Status                                                                                                           |
| ------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Objektspeicher            | z. B. MinIO                                     | Garage                                                                                                      | entschieden, [ADR 0005](adr/0005-objektspeicher-garage.md) (MinIO im Wartungsmodus)                              |
| Wiederkehrende Aufgaben   | Job-Queue, z. B. BullMQ mit Redis               | täglicher Lauf in der API, ohne Redis                                                                       | entschieden, [ADR 0007](adr/0007-hintergrundaufgaben-ohne-job-queue.md)                                          |
| Zwei-Faktor-Anmeldung     | Einmal-Code per **E-Mail**                      | **TOTP** mit Authenticator-App und Notfall-Codes                                                            | mit dem Team klären: Better Auth kann auch Codes per E-Mail (`twoFactor` mit OTP)                                |
| Kinder ohne eigene E-Mail | Eltern-Adresse, eine Adresse für mehrere Konten | Konto mit Schulkürzel + Benutzername, ohne E-Mail                                                           | mit dem Team klären; Kinder können später eine eigene E-Mail bekommen                                            |
| Sprachen                  | Mehrsprachigkeit bewusst gestrichen             | Deutsch und Englisch (ADR 0002 nennt beides)                                                                | mit dem Team klären; Englisch kostet bei jedem Text einen Schlüssel mehr                                         |
| Garantie und MDM          | bewusst gestrichen                              | Felder `warrantyUntil` und `mdmId` an Geräten                                                               | mit dem Team klären (schaden nicht, werden aber gepflegt)                                                        |
| Icons                     | Tabler Icons                                    | Material Icons                                                                                              | klein; passt zu Angular Material                                                                                 |
| PDF                       | z. B. pdfmake                                   | pdf-lib                                                                                                     | in Ordnung („z. B.“)                                                                                             |
| Dateizugriff              | kurzlebige signierte Links                      | Download nur über die API mit Rechteprüfung                                                                 | in Ordnung, eher strenger                                                                                        |
| Repository                | `main` geschützt, kein Open Source              | öffentlich auf GitHub, Regelsatz für `main` vorbereitet                                                     | `main` schützen ([ADR 0006](adr/0006-github-ohne-branchschutz.md)); Lizenz „alle Rechte vorbehalten“ (`LICENSE`) |
| Aufgaben                  | GitHub Issues auf einem Projekt-Board           | Kanban in Obsidian und ein Board außerhalb von GitHub                                                       | Team-Sache                                                                                                       |
| Projektkontext im Repo    | Teil A als `CLAUDE.md`                          | `AGENTS.md` (Kurzfassung) + `CLAUDE.md` verweist darauf; Original in [projektkontext.md](projektkontext.md) | erledigt                                                                                                         |

## 3. Phase 2 laut Projektkontext

Installierbare PWA und Capacitor-Apps mit QR-Scanner, Push und Offline-Ansicht der eigenen Geräte; Klassensatz-Reservierung im Kalender; Formular-Baukasten; Berichte und Exporte; Assistent für den Schuljahreswechsel; Hilfe-Artikel beim Melden. **Ergebnis: Pilotbetrieb an der Ziehenschule, vorerst mit Testdaten.** Dafür braucht es außerdem einen Server (Dockerfile, HTTPS, eigene Secrets, Backups mit getesteter Wiederherstellung) und eine Demo-/Staging-Umgebung.

## 4. Noch offen beim Team (aus dem Projektkontext)

- Ansprechpartner an der Ziehenschule: IT-Beauftragte/r und Datenschutzbeauftragte/r.
- Logo der App.
- App-Store-Konten (später; Apple und Google verlangen volljährige Kontoinhaber).
