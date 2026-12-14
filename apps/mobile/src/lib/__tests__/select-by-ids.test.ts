import type { PostgrestError } from '@supabase/supabase-js';
import { selectByIds } from '../select-by-ids';

type Row = { id: string };

const ids = (count: number) => Array.from({ length: count }, (_, i) => `id-${i}`);

const ok = (data: Row[] | null) => Promise.resolve({ data, error: null });

describe('selectByIds', () => {
  it('does not query for an empty id list', async () => {
    const queryChunk = jest.fn((chunk: string[]) => ok(chunk.map((id) => ({ id }))));

    await expect(selectByIds([], queryChunk)).resolves.toEqual([]);
    expect(queryChunk).not.toHaveBeenCalled();
  });

  it('splits 250 ids into chunks of 100, 100 and 50, in order', async () => {
    const all = ids(250);
    const queryChunk = jest.fn((chunk: string[]) => ok(chunk.map((id) => ({ id }))));

    await selectByIds(all, queryChunk);

    const chunks = queryChunk.mock.calls.map(([chunk]) => chunk);
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
    expect(chunks.flat()).toEqual(all);
  });

  it('concatenates results in chunk order, not completion order', async () => {
    const all = ids(250);
    let call = 0;
    const queryChunk = (chunk: string[]) => {
      // Later chunks finish first.
      const delay = (3 - call++) * 5;
      return new Promise<{ data: Row[]; error: null }>((resolve) =>
        setTimeout(() => resolve({ data: chunk.map((id) => ({ id })), error: null }), delay),
      );
    };

    const rows = await selectByIds(all, queryChunk);

    expect(rows.map((row) => row.id)).toEqual(all);
  });

  it('treats a null data payload as no rows', async () => {
    const queryChunk = jest.fn((chunk: string[]) =>
      ok(chunk[0] === 'id-0' ? null : chunk.map((id) => ({ id }))),
    );

    const rows = await selectByIds(ids(150), queryChunk);

    expect(rows.map((row) => row.id)).toEqual(ids(150).slice(100));
  });

  it('throws the error of a failing chunk', async () => {
    const error = { message: 'URI Too Long', details: '', hint: '', code: '414' } as PostgrestError;
    const queryChunk = jest.fn((chunk: string[]) =>
      chunk[0] === 'id-100'
        ? Promise.resolve({ data: null, error })
        : ok(chunk.map((id) => ({ id }))),
    );

    await expect(selectByIds(ids(250), queryChunk)).rejects.toBe(error);
  });
});
