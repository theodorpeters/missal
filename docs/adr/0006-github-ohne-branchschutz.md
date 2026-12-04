# 0006: Privates GitHub-Repo ohne Branchschutz, Team-Regel statt Technik

- **Status:** angenommen
- **Datum:** 04.12.2026
- **Beteiligt:** Sebastian, Davyd, Rasmus, Theo

## Kontext

Geschützte Branches gibt es für private Repositories nur mit einem bezahlten GitHub-Plan. Missal soll privat bleiben und nichts kosten.

## Entscheidung

- Privates Repository ohne Branchschutz, am besten in einer kostenlosen GitHub-Organisation mit allen vieren als Owner.
- **Team-Regel:** Nach `main` kommt Code nur per Pull Request mit mindestens einem Review. Niemand pusht direkt nach `main`.
- Die CI läuft an jedem Pull Request und zeigt, ob Lint, Typen, Tests, Build und die Ende-zu-Ende-Tests grün sind. Rot wird nicht gemergt.
- Commit-Nachrichten folgen Conventional Commits; `commitlint` prüft das lokal beim Commit.

## Folgen

- Die Regel hält nur, wenn alle sich daran halten. Wer sie aus Versehen bricht, macht den Commit per Revert-PR rückgängig und erklärt es im Team.
- Sobald es einen bezahlten Plan gibt (z. B. über die Stiftung), aktivieren wir Branchschutz mit Pflicht-Review und Pflicht-Checks.

## Verworfene Alternativen

- **Öffentliches Repo:** dann wäre Branchschutz kostenlos, aber Missal ist kein Open Source.
- **Bezahlter Plan:** derzeit kein Budget.
