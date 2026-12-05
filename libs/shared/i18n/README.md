# @missal/i18n

Alle Texte von Missal auf Deutsch (`de.ts`, Quelle) und Englisch (`en.ts`). Web-App, API und E-Mails nutzen dieselben Texte.

- Neue Texte zuerst in `de.ts`. `en.ts` hat den Typ `Translations`; fehlt dort ein Schlüssel, meldet TypeScript einen Fehler.
- Platzhalter schreiben sich `{{name}}`, z. B. `translate('de', 'dashboard.greeting', { name: 'Lena' })`.
- Fehlercodes der API stehen unter `errors.<CODE>`, Feldfehler unter `validation.<schlüssel>`.
- `formatDate()` zeigt Daten einheitlich als `TT.MM.JJJJ` bzw. `TT.MM.JJJJ, HH:mm` in Europe/Berlin. In der Web-App gibt es dafür die Pipe `missalDate`.
- Sprache in der Oberfläche: einfach, freundlich, Du-Form.
