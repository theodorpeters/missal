# @missal/domain

Fachliche Regeln, die Web-App und API gleichermaßen brauchen. Reines TypeScript ohne Abhängigkeiten auf Angular, NestJS oder die Datenbank (ESLint erzwingt das).

| Datei              | Inhalt                                                                        |
| ------------------ | ----------------------------------------------------------------------------- |
| `roles.ts`         | Rollen einer Schule, wer 2FA braucht                                          |
| `permissions.ts`   | Berechtigungsmatrix Rolle × Aktion mit Reichweite, `can()`                    |
| `state-machine.ts` | kleiner Baukasten für Zustandsautomaten                                       |
| `machines.ts`      | Automaten für Ausleihe, Ticket, Termin und Gerät, inkl. wer was auslösen darf |
| `accounts.ts`      | Benutzernamen pro Schule, Platzhalter-E-Mail, Startpasswort                   |
| `schemas.ts`       | Zod-Schemas für Eingaben; Fehlermeldungen sind i18n-Schlüssel                 |
| `api-types.ts`     | Antworttypen der API und Fehlercodes                                          |

`pnpm nx test domain` testet jede Zeile der Berechtigungsmatrix und jeden Übergang der Automaten.
