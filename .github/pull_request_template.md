## Was ändert sich?

<!-- Ein, zwei Sätze. Verlinke das Issue: Closes #123 -->

## Wie getestet?

- [ ] `pnpm check` lokal grün (Lint, Typen, Tests, Build)
- [ ] neue Logik hat Tests (Berechtigungen, Zustände, Mandantentrennung)
- [ ] bei UI: hell/dunkel, Smartphone-Breite und Tastatur ausprobiert

## Checkliste

- [ ] keine echten Personendaten, keine Secrets
- [ ] neue Tabelle? Policy, Grants und `school_id` vorhanden (der Mandanten-Test prüft das)
- [ ] neue Texte in `de.ts` und `en.ts`
- [ ] Architekturentscheidung? ADR in `docs/adr/` ergänzt
