import { describe, expect, it } from 'vitest';
import { currentSchoolYear, parseClassList, usernameFor } from './classes';

describe('Schuljahr', () => {
  it('wechselt am 1. August', () => {
    expect(currentSchoolYear('2026-07-31')).toBe('2025/26');
    expect(currentSchoolYear('2026-08-01')).toBe('2026/27');
    expect(currentSchoolYear('2099-12-01')).toBe('2099/00');
  });
});

describe('Klassenliste', () => {
  it('liest Semikolon-CSV mit deutschen Spalten', () => {
    const csv =
      '﻿Vorname;Nachname;Klasse;E-Mail;minderjährig\n' +
      'Kim;Beispiel;7b;;\n' +
      'Alex;"Muster; Jr.";7B;alex@example.test;nein\n' +
      '\n' +
      ';Ohne;7b;;\n' +
      'Pat;Falsch;7b;keine-mail;ja\n';
    const res = parseClassList(csv);
    expect(res.rows).toEqual([
      {
        line: 2,
        givenName: 'Kim',
        familyName: 'Beispiel',
        className: '7b',
        email: null,
        minor: true,
      },
      {
        line: 3,
        givenName: 'Alex',
        familyName: 'Muster; Jr.',
        className: '7B',
        email: 'alex@example.test',
        minor: false,
      },
    ]);
    expect(res.errors).toEqual([
      { line: 5, key: 'classes.import.missingValue' },
      { line: 6, key: 'validation.email' },
    ]);
  });

  it('meldet fehlende Spalten', () => {
    expect(parseClassList('first name,class\nKim,7b').errors).toEqual([
      { line: 1, key: 'classes.import.missingColumns' },
    ]);
  });

  it('englische Spalten mit Komma', () => {
    const res = parseClassList('First name,Last name,Class\nKim,Beispiel,5a');
    expect(res.rows[0]).toMatchObject({ givenName: 'Kim', className: '5a' });
  });
});

describe('Benutzername', () => {
  it('nur Kleinbuchstaben, Umlaute umgeschrieben', () => {
    expect(usernameFor('Jörg-Özlem', 'Müßig')).toBe('joerg-oezlem.muessig');
    expect(usernameFor('Zoë', 'Ng')).toBe('zoe.ng');
    expect(usernameFor('A', '')).toBe('a.sus');
  });
});
