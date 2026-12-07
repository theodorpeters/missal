import { describe, expect, it } from 'vitest';
import {
  agreementTemplateSchema,
  needsAgreement,
  renderAgreement,
  requiredSignerRoles,
  signAgreementSchema,
  unknownPlaceholders,
  type AgreementValues,
} from './agreements';

const values: AgreementValues = {
  name: 'Kim Beispiel',
  class: '7b',
  school: 'Beispielschule',
  devices: '- TAB-001',
  startsOn: '01.12.2026',
  dueOn: '31.07.2027',
  date: '01.12.2026',
};

describe('Vertragsvorlage', () => {
  it('füllt Platzhalter, auch mit Leerzeichen', () => {
    expect(
      renderAgreement(
        '{{name}} ({{ class }}) leiht bis {{dueOn}}:\n{{devices}}',
        values,
      ),
    ).toBe('Kim Beispiel (7b) leiht bis 31.07.2027:\n- TAB-001');
  });

  it('erkennt unbekannte Platzhalter', () => {
    expect(
      unknownPlaceholders('{{name}} {{iban}} {{iban}} {{birthday}}'),
    ).toEqual(['iban', 'birthday']);
    const res = agreementTemplateSchema.safeParse({
      title: 'Vertrag',
      bodyMarkdown: 'Hallo {{vorname}}',
    });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]).toMatchObject({
      path: ['bodyMarkdown'],
      message: 'agreements.validation.unknownPlaceholder',
    });
  });
});

describe('Unterschrift', () => {
  it('verlangt Prüfsumme und PNG', () => {
    const ok = {
      contentSha256: 'a'.repeat(64),
      image: 'data:image/png;base64,AAAA',
    };
    expect(signAgreementSchema.safeParse(ok).success).toBe(true);
    expect(
      signAgreementSchema.safeParse({
        ...ok,
        image: 'data:image/svg+xml;base64,AAAA',
      }).success,
    ).toBe(false);
    expect(
      signAgreementSchema.safeParse({ ...ok, contentSha256: 'xyz' }).success,
    ).toBe(false);
  });

  it('Minderjährige brauchen zusätzlich ein Elternteil', () => {
    expect(requiredSignerRoles(false)).toEqual(['borrower']);
    expect(requiredSignerRoles(true)).toEqual(['borrower', 'guardian']);
  });

  it('kurze Ausleihen nur mit Vertrag, wenn die Schule es will', () => {
    expect(needsAgreement('long_term', null)).toBe(true);
    expect(needsAgreement('short_term', {})).toBe(false);
    expect(
      needsAgreement('short_term', {
        loans: { shortTermRequiresAgreement: true },
      }),
    ).toBe(true);
  });
});
