import { describe, expect, it } from 'vitest';
import {
  CSV_COLUMNS,
  csvField,
  envelopeToJson,
  sessionsToCsv,
} from '../../../src/persistence/export';
import { migrate } from '../../../src/persistence/migrate';
import {
  DEFAULT_SETTINGS,
  parseEnvelope,
  type Envelope,
  type StoredSession,
} from '../../../src/persistence/schema';
import { COLORS_PRIMARY, ZENER } from '../../support/pools';
import { PROTOTYPE_DATA, engineRecord } from './fixtures';

/** A strict RFC 4180 reader, to check that what we write parses back to the same fields. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  let quoted = false;
  while (i < text.length) {
    const c = text[i] ?? '';
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (c === '"') {
        quoted = false;
        i += 1;
        continue;
      }
      field += c;
      i += 1;
      continue;
    }
    if (c === '"' && field === '') {
      quoted = true;
      i += 1;
    } else if (c === ',') {
      row.push(field);
      field = '';
      i += 1;
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 2;
    } else {
      if (c === '"' || c === '\n' || c === '\r') throw new Error(`Unescaped ${JSON.stringify(c)}`);
      field += c;
      i += 1;
    }
  }
  if (field !== '' || row.length > 0) throw new Error('Missing final CRLF');
  return rows;
}

const stored = (
  record: ReturnType<typeof engineRecord>,
  extra: Partial<StoredSession> = {},
): StoredSession => ({ ...record, schemaVersion: 1, appVersion: '0.1.0', notes: '', ...extra });

const TRICKY_NOTES = 'Calm, then "noisy" neighbours;\nsecond line\r\nthird, with comma';

describe('csvField (RFC 4180)', () => {
  it.each([
    ['plain', 'plain'],
    ['', ''],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['line\nbreak', '"line\nbreak"'],
    ['cr\r\nlf', '"cr\r\nlf"'],
    [' padded ', ' padded '],
  ])('%j → %j', (input, output) => {
    expect(csvField(input)).toBe(output);
  });
});

describe('sessionsToCsv', () => {
  const practice = stored(
    engineRecord(COLORS_PRIMARY, {
      id: 'p1',
      targets: [0, 1, 2],
      answers: ['red', 'blue', 'pass'],
    }),
    { notes: TRICKY_NOTES },
  );
  const empty = stored(
    engineRecord(ZENER, { id: 'z1', targets: [0], answers: [], planned: 10, end: 'early' }),
  );

  it('writes a header and one row per trial, with CRLF line endings', () => {
    const csv = sessionsToCsv([practice]);
    expect(csv.endsWith('\r\n')).toBe(true);
    const rows = parseCsv(csv);
    expect(rows[0]).toEqual([...CSV_COLUMNS]);
    expect(rows).toHaveLength(1 + 3);
    for (const row of rows) expect(row).toHaveLength(CSV_COLUMNS.length);
  });

  it('round-trips notes with commas, quotes and newlines exactly', () => {
    const rows = parseCsv(sessionsToCsv([practice]));
    const notesCol = CSV_COLUMNS.indexOf('notes');
    for (const row of rows.slice(1)) expect(row[notesCol]).toBe(TRICKY_NOTES);
  });

  it('records raw trial data, including passes and missing confidence', () => {
    const rows = parseCsv(sessionsToCsv([practice]));
    const col = (name: (typeof CSV_COLUMNS)[number]) => CSV_COLUMNS.indexOf(name);
    const pick = (row: string[] | undefined, names: (typeof CSV_COLUMNS)[number][]) =>
      names.map((n) => row?.[col(n)]);
    const names = [
      'trial',
      'target_id',
      'target_label',
      'response_id',
      'response_label',
      'outcome',
      'confidence',
    ] as const;
    expect(pick(rows[1], [...names])).toEqual(['1', 'red', 'Red', 'red', 'Red', 'match', '']);
    expect(pick(rows[2], [...names])).toEqual([
      '2',
      'yellow',
      'Yellow',
      'blue',
      'Blue',
      'non-match',
      '',
    ]);
    expect(pick(rows[3], [...names])).toEqual(['3', 'blue', 'Blue', 'pass', 'Pass', 'pass', '']);
    expect(pick(rows[1], ['mode', 'level', 'pool', 'pool_size', 'protocol', 'status'])).toEqual([
      'colors',
      'primary',
      'Red|Yellow|Blue',
      '3',
      'practice',
      'complete',
    ]);
    expect(Number(rows[1]?.[col('chance_baseline')])).toBeCloseTo(1 / 3, 15);
  });

  it('keeps a session with no locked trials as one row', () => {
    const rows = parseCsv(sessionsToCsv([empty]));
    expect(rows).toHaveLength(2);
    expect(rows[1]?.[CSV_COLUMNS.indexOf('status')]).toBe('incomplete');
    expect(rows[1]?.[CSV_COLUMNS.indexOf('trial')]).toBe('');
  });

  it('exports raw data only: no hit rates or intervals', () => {
    const header = CSV_COLUMNS.join(',');
    expect(header).not.toMatch(/hit|rate|interval|wilson|score/i);
  });
});

describe('JSON export', () => {
  it('round-trips the full envelope through the schema', () => {
    const migrated = migrate(PROTOTYPE_DATA);
    if (migrated.kind !== 'migrated') throw new Error('expected migration');
    const legacy = parseEnvelope(migrated.data);
    const envelope: Envelope = {
      schemaVersion: 1,
      sessions: [
        stored(
          engineRecord(COLORS_PRIMARY, { id: 'a', targets: [0, 1, 2], answers: ['red', 'pass'] }),
          { notes: TRICKY_NOTES },
        ),
        ...(legacy?.sessions ?? []),
      ],
      settings: { ...DEFAULT_SETTINGS, protocol: 'blind', levelByMode: { colors: 'six' } },
      unreadable: [{ anything: ['kept', 1, null] }],
    };
    const json = envelopeToJson(envelope);
    expect(parseEnvelope(JSON.parse(json))).toEqual(envelope);
  });

  it('adds backup copies when there are any', () => {
    const envelope: Envelope = {
      schemaVersion: 1,
      sessions: [],
      settings: DEFAULT_SETTINGS,
      unreadable: [],
    };
    expect(JSON.parse(envelopeToJson(envelope))).not.toHaveProperty('backups');
    const withBackup = JSON.parse(envelopeToJson(envelope, [{ key: 'k', raw: '{broken' }])) as {
      backups: unknown;
    };
    expect(withBackup.backups).toEqual([{ key: 'k', raw: '{broken' }]);
    expect(parseEnvelope(withBackup)).toEqual(envelope);
  });
});
