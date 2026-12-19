# Plan Phase 1 (v1)

Ziel: Missal deckt den Alltag der Geräteausgabe ab, sodass der Pilot an der Ziehenschule starten kann. Jeder Schritt ist für sich fertig (Code, Tests, Doku) und kommt als eigener Pull Request.

| #   | Schritt                                                                                                                                       | Stand  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | **Inventar:** Geräte, Modelle, Standorte, Zubehör, Status, Verlauf, CSV, QR-Etiketten, Fundseite                                              | fertig |
| 2   | **Ausleihe, Server:** beantragen, genehmigen, Gerät zuweisen, ausgeben, zurücknehmen, verlängern, abschließen                                 | fertig |
| 3   | **Ausleihe, Oberfläche:** Liste, Antrag, Detailseite mit allen Schritten, Übergabeprotokoll                                                   | fertig |
| 4   | **Überfällige Ausleihen:** täglicher Lauf, Hinweise per E-Mail an Ausleihende und Geräteausgabe                                               | fertig |
| 5   | **Vertrag und Unterschrift:** Vorlage der Schule, Unterschrift am Bildschirm, Eltern bei Minderjährigen, Papier-Scan als Alternative (Garage) | fertig |
| 6   | **Gerätesätze:** Koffer und Ladewagen als Einheit ausleihen                                                                                   | fertig |
| 7   | **Probleme (Tickets):** melden mit Foto, Kommentare, Reparatur setzt den Gerätestatus                                                         | fertig |
| 8   | **Termine:** Sprechzeiten, Buchung, Tagesliste, Anwesenheit                                                                                   | fertig |
| 9   | **Schule verwalten:** Klassen, Klassenlisten per CSV, Eltern verknüpfen, Einstellungsseite                                                    | fertig |

## Annahmen, solange Rückfragen offen sind

- **Wer genehmigt (Rückfrage 6):** Standard ist der Schul-Admin. Jede Schule kann zusätzlich Geräteausgabe oder Klassenleitung freischalten (`approverRoles` in den Schuleinstellungen). Die Rechteprüfung kann das schon.
- **Unterschrift (Rückfrage 7, entschieden):** Eine am Bildschirm gezeichnete Unterschrift reicht. Hat die Schule eine Vertragsvorlage veröffentlicht, brauchen Dauerausleihen einen Vertrag, kurze nur mit `shortTermRequiresAgreement`. Eltern unterschreiben mit eigenem Konto, vor Ort am Gerät der Ausgabe oder ohne Konto über einen Link, den die Geräteausgabe erstellt (entschieden).
- **Lehrkräfte (entschieden):** Sie sehen Personen, Geräte, Ausleihen und Meldungen der ganzen Schule; ihre Startseite zeigt weiter die Geräte ihrer Klassen. Eine Schule kann sie auf ihre Klassen beschränken.
- **Gerätesätze (entschieden):** Die Geräteausgabe legt Sätze an und ändert sie.
- **Löschfristen (umgesetzt, Bestätigung durch die Datenschutzbeauftragte offen):** täglicher Lauf mit Standardwerten nach DSGVO, SchDSV und § 606 BGB, siehe [loeschfristen.md](loeschfristen.md).

## Was aus dem Projektkontext noch fehlt

Die neun Schritte oben sind fertig. Der Projektkontext ([projektkontext.md](projektkontext.md), Abschnitt 8) zählt zu Phase 1 aber auch In-App-Benachrichtigungen und das Audit-Log, und die Module 5.1 bis 5.9 nennen weitere MVP-Punkte (.ics bei Terminen, Ersatzgerät, Schuljahresende, Betroffenenrechte u. a.). Die Liste steht in [abgleich-projektkontext.md](abgleich-projektkontext.md). Außerdem gilt Phase 1 erst als abgeschlossen, wenn jemand außerhalb des Teams die Abläufe ausprobiert hat.
