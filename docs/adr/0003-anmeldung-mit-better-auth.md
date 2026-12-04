# 0003: Anmeldung mit Better Auth

- **Status:** angenommen
- **Datum:** 04.12.2026
- **Beteiligt:** Rasmus, Theo

## Kontext

Missal braucht: E-Mail und Passwort, Magic Link, Zwei-Faktor-Anmeldung (Pflicht für Admins), Konten ohne E-Mail für jüngere Kinder, Einladungen, Sperre nach Fehlversuchen. Eine eigene Umsetzung (Passport, Argon2, TOTP) wäre lehrreich, aber jeder Fehler dort ist eine Sicherheitslücke.

## Entscheidung

Wir nutzen **Better Auth** mit den Plugins `username`, `magicLink` und `twoFactor`, angebunden an NestJS über `@thallesp/nestjs-better-auth`.

- Better Auth schreibt über eine eigene Datenbankrolle (`missal_auth`) in die Tabellen `users`, `sessions`, `accounts`, `verifications`, `two_factors`, `rate_limits`.
- Öffentliche Registrierung ist aus. Konten entstehen über Einladungen (`InvitationsService`) oder als Konto ohne E-Mail durch die Schule.
- Benutzernamen sind pro Schule eindeutig: intern `<schulkürzel>~<name>`, angezeigt nur `<name>`.
- Sperre pro Konto nach `LOGIN_MAX_ATTEMPTS` Fehlversuchen für `LOGIN_LOCK_MINUTES` (Hooks in `auth.factory.ts`); Rate-Limit pro IP zusätzlich, aber großzügig wegen Schul-NAT.
- Unser eigener `AccessGuard` liest die Sitzung von Better Auth und prüft danach Pflichten, Schule und Berechtigungen.

## Folgen

- Passwort-Hashing, Sitzungen, TOTP und Magic Links kommen aus einer verbreiteten, geprüften Bibliothek.
- Die NestJS-Anbindung ist ein Community-Paket. Bei Updates von Better Auth oder NestJS prüfen, ob es mitzieht; zur Not ist die Anbindung schnell selbst geschrieben (ein Controller, der an `auth.handler` weiterreicht).
- Better Auth gibt Tabellen- und Feldnamen teilweise vor. Eigene Felder (z. B. `mustChangePassword`, `lockedUntil`) hängen als `additionalFields` an.

## Verworfene Alternativen

- **Eigenes Modul:** mehr Lerneffekt, mehr Risiko, deutlich mehr Arbeit.
- **Keycloak o. Ä.:** mächtig, aber ein weiterer Dienst, der betrieben und abgesichert werden muss.
