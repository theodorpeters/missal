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

## Nachtrag 19.12.2026

Das Repository ist inzwischen **öffentlich** (Entscheidung im Dezember 2026). Damit setzt GitHub Regelsätze (Rulesets) kostenlos durch, und der Grund für diese Entscheidung fällt weg. Vorbereitet ist ein Regelsatz für den Standard-Branch: kein Löschen, kein Force-Push, nur per Pull Request, Pflicht-Checks „Lint, Typen, Tests, Build“ und „Ende-zu-Ende (Playwright)“, keine Ausnahmen. Bis er aktiv ist, gilt die Team-Regel oben.

Öffentlich heißt nicht Open Source: Der Code ist lesbar, aber alle Rechte bleiben beim Team (siehe `LICENSE`). Echte Personendaten und Secrets gehören erst recht nie ins Repo.
