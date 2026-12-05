# Plan Phase 1 (v1)

Ziel: Missal deckt den Alltag der Geräteausgabe ab, sodass der Pilot an der Ziehenschule starten kann. Jeder Schritt ist für sich fertig (Code, Tests, Doku) und kommt als eigener Pull Request.

| #   | Schritt                                                                                                                                       | Stand                                               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 1   | **Inventar:** Geräte, Modelle, Standorte, Zubehör, Status, Verlauf, CSV, QR-Etiketten, Fundseite                                              | fertig                                              |
| 2   | **Ausleihe, Server:** beantragen, genehmigen, Gerät zuweisen, ausgeben, zurücknehmen, verlängern, abschließen                                 | fertig                                              |
| 3   | **Ausleihe, Oberfläche:** Liste, Antrag, Detailseite mit allen Schritten, Übergabeprotokoll                                                   | fertig                                              |
| 4   | **Überfällige Ausleihen:** täglicher Lauf, Hinweise per E-Mail an Ausleihende und Geräteausgabe                                               | fertig                                              |
| 5   | **Vertrag und Unterschrift:** Vorlage der Schule, Unterschrift am Bildschirm, Eltern bei Minderjährigen, Papier-Scan als Alternative (Garage) | fertig                                              |
| 6   | **Gerätesätze:** Koffer und Ladewagen als Einheit ausleihen                                                                                   | Sätze verwalten fertig, als Einheit ausleihen offen |
| 7   | **Probleme (Tickets):** melden mit Foto, Kommentare, Reparatur setzt den Gerätestatus                                                         | offen                                               |
| 8   | **Termine:** Sprechzeiten, Buchung, Tagesliste, Anwesenheit                                                                                   | offen                                               |
| 9   | **Schule verwalten:** Klassen, Klassenlisten per CSV, Eltern verknüpfen, Einstellungsseite                                                    | offen                                               |

## Annahmen, solange Rückfragen offen sind

- **Wer genehmigt (Rückfrage 6):** Standard ist der Schul-Admin. Jede Schule kann zusätzlich Geräteausgabe oder Klassenleitung freischalten (`approverRoles` in den Schuleinstellungen). Die Rechteprüfung kann das schon.
- **Unterschrift (Rückfrage 7, entschieden):** Eine am Bildschirm gezeichnete Unterschrift reicht. Hat die Schule eine Vertragsvorlage veröffentlicht, brauchen Dauerausleihen einen Vertrag, kurze nur mit `shortTermRequiresAgreement`. Eltern unterschreiben mit eigenem Konto oder vor Ort am Gerät der Ausgabe; ob ein Link ohne Konto reicht, ist noch offen.
- **Löschfristen:** noch keine automatischen Löschungen; das Audit-Log und abgeschlossene Ausleihen bleiben vorerst erhalten.
