import {
  deviceImportTemplate,
  deviceInputSchema,
  deviceListQuerySchema,
  generateQrToken,
  MANUAL_DEVICE_EVENTS,
  normalizeSerial,
  parseCsv,
  parseDateInput,
  parseDeviceImport,
  QR_TOKEN_LENGTH,
  QR_TOKEN_PATTERN,
  qrUrl,
  toCsv,
} from './inventory';
import { deviceMachine } from './machines';

const MODEL = '0b7c6a5e-3c1f-4b57-9a3e-2f5c1d0e8a11';

describe('Seriennummern und QR-Token', () => {
  it('normalisiert Seriennummern für die Dublettenprüfung', () => {
    expect(normalizeSerial(' dmp x12 34 ')).toBe('DMPX1234');
  });

  it('erzeugt lange, zufällige Token aus Base62', () => {
    const tokens = new Set(
      Array.from({ length: 500 }, () => generateQrToken()),
    );
    expect(tokens.size).toBe(500);
    for (const t of tokens) {
      expect(t).toHaveLength(QR_TOKEN_LENGTH);
      expect(t).toMatch(/^[0-9A-Za-z]+$/);
      expect(t).toMatch(QR_TOKEN_PATTERN);
    }
  });

  it('baut den QR-Link ohne doppelte Schrägstriche', () => {
    expect(qrUrl('https://missal.example/', 'abc')).toBe(
      'https://missal.example/q/abc',
    );
  });

  it('kennt nur Statuswechsel, die es im Automaten gibt', () => {
    const events = deviceMachine.transitions.map((t) => t.event);
    for (const e of MANUAL_DEVICE_EVENTS) expect(events).toContain(e);
  });
});

describe('Datumseingaben', () => {
  it.each([
    ['2024-08-15', '2024-08-15'],
    ['15.08.2024', '2024-08-15'],
    ['1.2.2025', '2025-02-01'],
    ['29.02.2024', '2024-02-29'],
  ])('liest %s', (input, out) => {
    expect(parseDateInput(input)).toBe(out);
  });

  it.each(['31.02.2024', '2024-13-01', '15/08/2024', 'morgen', ''])(
    'lehnt %s ab',
    (input) => {
      expect(parseDateInput(input)).toBeNull();
    },
  );
});

describe('Eingaberegeln für Geräte', () => {
  const valid = {
    inventoryNumber: '  ZS-0001 ',
    serialNumber: 'dmp 123',
    modelId: MODEL,
    condition: 'good',
    locationId: null,
    purchasedOn: '15.08.2024',
    warrantyUntil: '2027-08-15',
    notes: '  ',
  };

  it('normalisiert und wandelt um', () => {
    const out = deviceInputSchema.parse(valid);
    expect(out.inventoryNumber).toBe('ZS-0001');
    expect(out.serialNumber).toBe('DMP123');
    expect(out.purchasedOn).toBe('2024-08-15');
    expect(out.notes).toBeNull();
    expect(out.mdmId).toBeNull();
  });

  it('verlangt Pflichtfelder', () => {
    const res = deviceInputSchema.safeParse({
      ...valid,
      inventoryNumber: ' ',
      modelId: '',
    });
    expect(res.success).toBe(false);
    const messages = res.error?.issues.map(
      (i) => `${i.path.join('.')}:${i.message}`,
    );
    expect(messages).toContain('inventoryNumber:validation.required');
    expect(messages).toContain('modelId:validation.required');
  });

  it('lehnt ein Garantieende vor dem Kauf ab', () => {
    const res = deviceInputSchema.safeParse({
      ...valid,
      warrantyUntil: '01.01.2020',
    });
    expect(res.error?.issues[0]).toMatchObject({
      path: ['warrantyUntil'],
      message: 'validation.warrantyBeforePurchase',
    });
  });

  it('lehnt ungültige Daten ab', () => {
    const res = deviceInputSchema.safeParse({
      ...valid,
      purchasedOn: '31.02.2024',
    });
    expect(res.error?.issues[0]?.message).toBe('validation.date');
  });

  it('hat sinnvolle Standards für die Liste', () => {
    expect(deviceListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(
      deviceListQuerySchema.parse({ page: '3', pageSize: '50', q: ' ipad ' }),
    ).toMatchObject({
      page: 3,
      pageSize: 50,
      q: 'ipad',
    });
    expect(deviceListQuerySchema.safeParse({ pageSize: '7' }).success).toBe(
      false,
    );
  });
});

describe('CSV', () => {
  it('liest Semikolon-CSV aus Excel mit BOM, Anführungszeichen und CRLF', () => {
    const text = '\uFEFFA;B;C\r\n1;"x;y";"sagt ""hallo"""\r\n\r\n2;;\r\n';
    expect(parseCsv(text)).toEqual([
      ['A', 'B', 'C'],
      ['1', 'x;y', 'sagt "hallo"'],
      ['2', '', ''],
    ]);
  });

  it('erkennt Komma als Trennzeichen', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('schreibt CSV, das sich wieder einlesen lässt', () => {
    const rows = [
      ['Name', 'Notiz'],
      ['A;1', 'mit "Zitat"\nund Zeilenumbruch'],
    ];
    const csv = toCsv(rows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(parseCsv(csv)).toEqual(rows);
  });
});

describe('Geräte-Import', () => {
  const header =
    'Inventarnummer;Seriennummer;Hersteller;Modell;Typ;Standort;Zustand;Kaufdatum;Garantie bis;Notizen';

  it('liest gültige Zeilen mit deutschen Werten', () => {
    const res = parseDeviceImport(
      `${header}\nZS-1;dmp 1;Apple;iPad;Tablet;Medienraum;neuwertig;15.08.2024;15.08.2027;`,
    );
    expect(res.missingColumns).toEqual([]);
    expect(res.lines).toEqual([
      {
        line: 2,
        errors: {},
        data: {
          inventoryNumber: 'ZS-1',
          serialNumber: 'DMP1',
          manufacturer: 'Apple',
          model: 'iPad',
          type: 'tablet',
          location: 'Medienraum',
          condition: 'as_new',
          purchasedOn: '2024-08-15',
          warrantyUntil: '2027-08-15',
          notes: null,
        },
      },
    ]);
  });

  it('meldet fehlende Pflichtspalten', () => {
    expect(
      parseDeviceImport('Inventarnummer;Modell\nA;B').missingColumns,
    ).toEqual(['serialNumber', 'manufacturer']);
  });

  it('setzt Standards für Typ und Zustand und erkennt englische Überschriften', () => {
    const res = parseDeviceImport(
      'inventory number,serial number,manufacturer,model\nX-1,S1,Lenovo,L13',
    );
    expect(res.lines[0]?.data).toMatchObject({
      type: 'other',
      condition: 'good',
      location: null,
    });
  });

  it('meldet Fehler pro Feld und Dubletten in der Datei', () => {
    const res = parseDeviceImport(
      [
        header,
        'ZS-1;S1;Apple;iPad;Fernseher;;kaputt;31.02.2024;;',
        'ZS-1;S2;Apple;iPad;;;;;;',
        'ZS-2;s 1;;iPad;;;;;;',
      ].join('\n'),
    );
    expect(res.lines.map((l) => l.errors)).toEqual([
      {
        type: 'validation.invalid',
        condition: 'validation.invalid',
        purchasedOn: 'validation.date',
      },
      { inventoryNumber: 'devices.import.duplicateInFile' },
      {
        manufacturer: 'validation.required',
        serialNumber: 'devices.import.duplicateInFile',
      },
    ]);
    expect(res.lines.every((l) => l.data === null)).toBe(true);
  });

  it('liefert eine Vorlage, die sich selbst fehlerfrei importiert', () => {
    const res = parseDeviceImport(deviceImportTemplate());
    expect(res.missingColumns).toEqual([]);
    expect(res.lines).toHaveLength(1);
    expect(res.lines[0]?.errors).toEqual({});
  });
});
