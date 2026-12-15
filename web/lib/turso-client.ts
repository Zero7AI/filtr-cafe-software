const DEFAULT_TURSO_URL =
  'https://filtr-backup-db-filtr-coffee.aws-ap-south-1.turso.io/v2/pipeline';
const DEFAULT_TURSO_TOKEN =
  'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTQ5MDc0NzMsImlkIjoiMDFhMWU4ZDEtZDIwMS03NDY2LTgyZTEtZjlhZGJjOTljYzkzIiwia2lkIjoidFdRNTFoaFNrcGJpN19CMms4bWlQWklGVGV3bE1fTGt2VVl0UldVQWhpcyIsInJpZCI6ImZkMTgwNmQzLTJlMGYtNDNlNS1hODg4LWZmNjk4YjUzZjMzYSJ9.9Gxe_yTP8gOYtWOZ2QyPh_T6XIluOAJbfN8S0LF7ludxFGyKVqsOmVBhMswXbGoKb7nx_joW7zbxlygq-7RQAQ';

const BOOLEAN_COLUMNS = new Set([
  'is_made',
  'is_paid',
  'is_delivered',
  'is_available',
  'is_default',
  'is_active',
]);

const INTEGER_COLUMNS = new Set([
  'id',
  'timestamp',
  'completed_timestamp',
  'menu_item_id',
  'quantity',
  'completed_quantity',
  'inventory_item_id',
  'total_orders',
  'last_order_timestamp',
]);

const FLOAT_COLUMNS = new Set([
  'price',
  'total_amount',
  'item_price',
  'subtotal',
  'standard_quantity',
  'default_price',
  'current_stock',
  'unit_price',
  'quantity_used',
  'total_spent',
]);

const TABLE_CONFLICT_KEYS: Record<string, string> = {
  orders: 'order_id',
  inventory_orders: 'order_id',
  sync_metadata: 'key',
  order_sequences: 'date_part',
  story_photos: 'file_name',
};

function getTursoConfig(): { url: string; token: string } {
  const url =
    process.env.TURSO_URL ||
    process.env.TURSO_DATABASE_URL ||
    DEFAULT_TURSO_URL;
  const token =
    process.env.TURSO_AUTH_TOKEN ||
    process.env.TURSO_TOKEN ||
    DEFAULT_TURSO_TOKEN;
  return { url, token };
}

function assertSafeIdent(ident: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ident)) {
    throw new Error(`Unsafe SQL identifier: ${ident}`);
  }
  return ident;
}

function toTursoArg(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) {
    return { type: 'null' };
  }
  if (typeof val === 'boolean') {
    return { type: 'integer', value: val ? '1' : '0' };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { type: 'null' };
    if (Number.isInteger(val)) {
      return { type: 'integer', value: String(val) };
    }
    return { type: 'float', value: val };
  }
  if (typeof val === 'object') {
    return { type: 'text', value: JSON.stringify(val) };
  }
  return { type: 'text', value: String(val) };
}

function coerceRowValue(
  col: string,
  rawVal: unknown,
  cellType: string
): unknown {
  if (rawVal === null || rawVal === undefined || cellType === 'null') {
    return null;
  }
  if (BOOLEAN_COLUMNS.has(col)) {
    const s = String(rawVal).trim().toLowerCase();
    return s === '1' || s === 'true';
  }
  if (INTEGER_COLUMNS.has(col)) {
    const n = Number(rawVal);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  if (FLOAT_COLUMNS.has(col)) {
    const n = Number(rawVal);
    return Number.isFinite(n) ? n : 0;
  }
  if (cellType === 'integer') {
    const n = Number(rawVal);
    return Number.isSafeInteger(n) ? n : String(rawVal);
  }
  if (cellType === 'float') {
    return Number(rawVal);
  }
  return String(rawVal);
}

export interface TursoQueryResponse<T = Record<string, unknown>> {
  data: T | null;
  error: { message: string } | null;
}

export async function executeTursoPipeline(
  stmts: Array<{ sql: string; args?: unknown[] }>
): Promise<Array<Record<string, unknown>[]>> {
  const { url, token } = getTursoConfig();
  const requests: Array<Record<string, unknown>> = stmts.map((s) => ({
    type: 'execute',
    stmt: {
      sql: s.sql,
      args: (s.args || []).map(toTursoArg),
    },
  }));
  requests.push({ type: 'close' });

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
    cache: 'no-store',
  });

  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`Turso HTTP ${resp.status}: ${txt.slice(0, 200)}`);
  }

  const json = (await resp.json()) as {
    results?: Array<{
      type?: string;
      error?: { message?: string };
      response?: {
        type?: string;
        result?: {
          cols?: Array<{ name: string }>;
          rows?: Array<Array<{ type?: string; value?: unknown }>>;
        };
      };
    }>;
  };

  const out: Array<Record<string, unknown>[]> = [];
  for (const entry of json.results || []) {
    if (entry.type === 'error') {
      throw new Error(entry.error?.message || 'Turso SQL execution error');
    }
    if (entry.type === 'ok' && entry.response?.type === 'execute') {
      const result = entry.response.result;
      const cols = (result?.cols || []).map((c) => c.name);
      const rows = (result?.rows || []).map((cells) => {
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < cols.length; i++) {
          const col = cols[i];
          const cell = cells[i];
          obj[col] = coerceRowValue(
            col,
            cell?.value,
            String(cell?.type || 'null')
          );
        }
        return obj;
      });
      out.push(rows);
    }
  }
  return out;
}

interface FilterClause {
  sql: string;
  args: unknown[];
}

function parseOrToken(token: string): FilterClause | null {
  const parts = token.trim().split('.');
  if (parts.length < 3) return null;
  const col = assertSafeIdent(parts[0]);
  const op = parts[1].toLowerCase();
  const rawVal = parts.slice(2).join('.');
  let parsedVal: unknown = rawVal;
  if (rawVal === 'true') parsedVal = true;
  else if (rawVal === 'false') parsedVal = false;
  else if (rawVal === 'null') parsedVal = null;
  else if (rawVal !== '' && !Number.isNaN(Number(rawVal))) parsedVal = Number(rawVal);

  switch (op) {
    case 'eq':
      return parsedVal === null
        ? { sql: `${col} IS NULL`, args: [] }
        : { sql: `${col} = ?`, args: [parsedVal] };
    case 'neq':
      return parsedVal === null
        ? { sql: `${col} IS NOT NULL`, args: [] }
        : { sql: `${col} != ?`, args: [parsedVal] };
    case 'gt':
      return { sql: `${col} > ?`, args: [parsedVal] };
    case 'gte':
      return { sql: `${col} >= ?`, args: [parsedVal] };
    case 'lt':
      return { sql: `${col} < ?`, args: [parsedVal] };
    case 'lte':
      return { sql: `${col} <= ?`, args: [parsedVal] };
    case 'like':
      return { sql: `${col} LIKE ?`, args: [String(rawVal)] };
    case 'ilike':
      return { sql: `LOWER(${col}) LIKE LOWER(?)`, args: [String(rawVal)] };
    default:
      return null;
  }
}

class TursoTableQueryBuilder implements PromiseLike<TursoQueryResponse<unknown>> {
  private readonly table: string;
  private mode: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectClause = '*';
  private returnAfterMutation = false;
  private payload: Record<string, unknown> | Array<Record<string, unknown>> | null =
    null;
  private upsertConflictCol: string | null = null;
  private filters: FilterClause[] = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private limitCount: number | null = null;
  private offsetCount: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(table: string) {
    this.table = assertSafeIdent(table);
  }

  select(columns = '*'): this {
    if (this.mode === 'select') {
      this.selectClause = columns;
    } else {
      this.returnAfterMutation = true;
    }
    return this;
  }

  insert(
    rows: Record<string, unknown> | Array<Record<string, unknown>>
  ): this {
    this.mode = 'insert';
    this.payload = rows;
    return this;
  }

  upsert(
    rows: Record<string, unknown> | Array<Record<string, unknown>>,
    options?: { onConflict?: string }
  ): this {
    this.mode = 'upsert';
    this.payload = rows;
    this.upsertConflictCol = options?.onConflict
      ? assertSafeIdent(options.onConflict)
      : TABLE_CONFLICT_KEYS[this.table] || 'id';
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.mode = 'update';
    this.payload = values;
    return this;
  }

  delete(): this {
    this.mode = 'delete';
    return this;
  }

  eq(col: string, val: unknown): this {
    const safeCol = assertSafeIdent(col);
    if (val === null || val === undefined) {
      this.filters.push({ sql: `${safeCol} IS NULL`, args: [] });
    } else {
      this.filters.push({ sql: `${safeCol} = ?`, args: [val] });
    }
    return this;
  }

  neq(col: string, val: unknown): this {
    const safeCol = assertSafeIdent(col);
    if (val === null || val === undefined) {
      this.filters.push({ sql: `${safeCol} IS NOT NULL`, args: [] });
    } else {
      this.filters.push({ sql: `${safeCol} != ?`, args: [val] });
    }
    return this;
  }

  gt(col: string, val: unknown): this {
    this.filters.push({ sql: `${assertSafeIdent(col)} > ?`, args: [val] });
    return this;
  }

  gte(col: string, val: unknown): this {
    this.filters.push({ sql: `${assertSafeIdent(col)} >= ?`, args: [val] });
    return this;
  }

  lt(col: string, val: unknown): this {
    this.filters.push({ sql: `${assertSafeIdent(col)} < ?`, args: [val] });
    return this;
  }

  lte(col: string, val: unknown): this {
    this.filters.push({ sql: `${assertSafeIdent(col)} <= ?`, args: [val] });
    return this;
  }

  like(col: string, pattern: string): this {
    this.filters.push({
      sql: `${assertSafeIdent(col)} LIKE ?`,
      args: [pattern],
    });
    return this;
  }

  ilike(col: string, pattern: string): this {
    this.filters.push({
      sql: `LOWER(${assertSafeIdent(col)}) LIKE LOWER(?)`,
      args: [pattern],
    });
    return this;
  }

  in(col: string, vals: unknown[]): this {
    const safeCol = assertSafeIdent(col);
    if (!vals || vals.length === 0) {
      this.filters.push({ sql: '1 = 0', args: [] });
      return this;
    }
    const placeholders = vals.map(() => '?').join(', ');
    this.filters.push({
      sql: `${safeCol} IN (${placeholders})`,
      args: vals,
    });
    return this;
  }

  or(expr: string): this {
    const clauses = expr
      .split(',')
      .map(parseOrToken)
      .filter((c): c is FilterClause => c !== null);
    if (clauses.length > 0) {
      this.filters.push({
        sql: `(${clauses.map((c) => c.sql).join(' OR ')})`,
        args: clauses.flatMap((c) => c.args),
      });
    }
    return this;
  }

  order(col: string, options?: { ascending?: boolean }): this {
    this.orders.push({
      col: assertSafeIdent(col),
      ascending: options?.ascending !== false,
    });
    return this;
  }

  limit(n: number): this {
    this.limitCount = Math.max(0, Math.trunc(n));
    return this;
  }

  range(from: number, to: number): this {
    const start = Math.max(0, Math.trunc(from));
    const end = Math.max(start, Math.trunc(to));
    this.offsetCount = start;
    this.limitCount = end - start + 1;
    return this;
  }

  single(): this {
    this.singleMode = 'single';
    this.limitCount = 1;
    return this;
  }

  maybeSingle(): this {
    this.singleMode = 'maybeSingle';
    this.limitCount = 1;
    return this;
  }

  then<TResult1 = TursoQueryResponse<unknown>, TResult2 = never>(
    onfulfilled?:
      | ((value: TursoQueryResponse<unknown>) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private buildWhere(): { sql: string; args: unknown[] } {
    if (this.filters.length === 0) return { sql: '', args: [] };
    return {
      sql: ` WHERE ${this.filters.map((f) => f.sql).join(' AND ')}`,
      args: this.filters.flatMap((f) => f.args),
    };
  }

  private async execute(): Promise<TursoQueryResponse<unknown>> {
    try {
      if (this.mode === 'select') {
        return await this.executeSelect();
      }
      if (this.mode === 'insert' || this.mode === 'upsert') {
        return await this.executeInsertOrUpsert();
      }
      if (this.mode === 'update') {
        return await this.executeUpdate();
      }
      if (this.mode === 'delete') {
        return await this.executeDelete();
      }
      return { data: null, error: { message: 'Unsupported query mode' } };
    } catch (err) {
      return {
        data: null,
        error: {
          message: err instanceof Error ? err.message : 'Turso query failed',
        },
      };
    }
  }

  private async executeSelect(): Promise<TursoQueryResponse<unknown>> {
    const includeOrderItems =
      this.table === 'orders' && /order_items\s*\(/.test(this.selectClause);
    const includeInvItems =
      this.table === 'inventory_orders' &&
      /inventory_order_items\s*\(/.test(this.selectClause);

    const cleanedCols = this.selectClause
      .replace(/,?\s*order_items\s*\([^)]*\)/g, '')
      .replace(/,?\s*inventory_order_items\s*\([^)]*\)/g, '')
      .trim()
      .replace(/^,|,$/g, '')
      .trim();

    let selectExpr = '*';
    if (cleanedCols && cleanedCols !== '*') {
      const colList = cleanedCols
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
        .map(assertSafeIdent);
      if (colList.length > 0) {
        selectExpr = colList.join(', ');
      }
    }

    const where = this.buildWhere();
    const orderSql =
      this.orders.length > 0
        ? ` ORDER BY ${this.orders
            .map((o) => `${o.col} ${o.ascending ? 'ASC' : 'DESC'}`)
            .join(', ')}`
        : '';
    const limitSql =
      this.limitCount !== null ? ` LIMIT ${this.limitCount}` : '';
    const offsetSql =
      this.offsetCount !== null ? ` OFFSET ${this.offsetCount}` : '';

    const sql = `SELECT ${selectExpr} FROM ${this.table}${where.sql}${orderSql}${limitSql}${offsetSql}`;
    const [rows] = await executeTursoPipeline([{ sql, args: where.args }]);

    if ((includeOrderItems || includeInvItems) && rows.length > 0) {
      const childTable = includeOrderItems
        ? 'order_items'
        : 'inventory_order_items';
      const orderIds = rows
        .map((r) => String(r.order_id || ''))
        .filter(Boolean);
      const childMap = new Map<string, Record<string, unknown>[]>();
      for (let i = 0; i < orderIds.length; i += 100) {
        const chunk = orderIds.slice(i, i + 100);
        const ph = chunk.map(() => '?').join(', ');
        const [childRows] = await executeTursoPipeline([
          {
            sql: `SELECT * FROM ${childTable} WHERE order_id IN (${ph}) ORDER BY id ASC`,
            args: chunk,
          },
        ]);
        for (const cr of childRows) {
          const oid = String(cr.order_id || '');
          const list = childMap.get(oid) || [];
          list.push(cr);
          childMap.set(oid, list);
        }
      }
      for (const r of rows) {
        const oid = String(r.order_id || '');
        r[childTable] = childMap.get(oid) || [];
      }
    }

    if (this.singleMode === 'single') {
      if (rows.length === 0) {
        return { data: null, error: { message: 'Row not found' } };
      }
      return { data: rows[0], error: null };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] || null, error: null };
    }
    return { data: rows, error: null };
  }

  private async executeInsertOrUpsert(): Promise<TursoQueryResponse<unknown>> {
    const rawList = Array.isArray(this.payload)
      ? this.payload
      : this.payload
        ? [this.payload]
        : [];
    if (rawList.length === 0) {
      return { data: [], error: null };
    }

    const stmts: Array<{ sql: string; args: unknown[] }> = [];
    for (const row of rawList) {
      const cols = Object.keys(row)
        .filter((k) => row[k] !== undefined)
        .map(assertSafeIdent);
      const args = cols.map((c) => row[c]);
      const ph = cols.map(() => '?').join(', ');
      let sql = `INSERT INTO ${this.table} (${cols.join(', ')}) VALUES (${ph})`;

      if (this.mode === 'upsert') {
        const conflictCol =
          this.upsertConflictCol || TABLE_CONFLICT_KEYS[this.table] || 'id';
        const updateCols = cols.filter((c) => c !== conflictCol);
        if (updateCols.length > 0) {
          const setSql = updateCols
            .map((c) => `${c} = excluded.${c}`)
            .join(', ');
          sql += ` ON CONFLICT(${conflictCol}) DO UPDATE SET ${setSql}`;
        } else {
          sql += ` ON CONFLICT(${conflictCol}) DO NOTHING`;
        }
      }

      if (this.returnAfterMutation) {
        sql += ' RETURNING *';
      }
      stmts.push({ sql, args });
    }

    const results: Record<string, unknown>[] = [];
    for (let i = 0; i < stmts.length; i += 100) {
      const batch = stmts.slice(i, i + 100);
      const res = await executeTursoPipeline(batch);
      for (const rows of res) {
        results.push(...rows);
      }
    }

    if (this.singleMode === 'single') {
      if (results.length === 0) {
        return { data: null, error: { message: 'Insert/Upsert returned no row' } };
      }
      return { data: results[0], error: null };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: results[0] || null, error: null };
    }
    return { data: this.returnAfterMutation ? results : null, error: null };
  }

  private async executeUpdate(): Promise<TursoQueryResponse<unknown>> {
    const obj =
      this.payload && !Array.isArray(this.payload) ? this.payload : null;
    if (!obj) return { data: null, error: null };
    const cols = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .map(assertSafeIdent);
    if (cols.length === 0) return { data: null, error: null };

    const setArgs = cols.map((c) => obj[c]);
    const setSql = cols.map((c) => `${c} = ?`).join(', ');
    const where = this.buildWhere();
    const returningSql = this.returnAfterMutation ? ' RETURNING *' : '';
    const sql = `UPDATE ${this.table} SET ${setSql}${where.sql}${returningSql}`;
    const [rows] = await executeTursoPipeline([
      { sql, args: [...setArgs, ...where.args] },
    ]);

    if (this.singleMode === 'single') {
      if (rows.length === 0) {
        return { data: null, error: { message: 'Row not found' } };
      }
      return { data: rows[0], error: null };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] || null, error: null };
    }
    return { data: this.returnAfterMutation ? rows : null, error: null };
  }

  private async executeDelete(): Promise<TursoQueryResponse<unknown>> {
    const where = this.buildWhere();
    const returningSql = this.returnAfterMutation ? ' RETURNING *' : '';
    const sql = `DELETE FROM ${this.table}${where.sql}${returningSql}`;
    const [rows] = await executeTursoPipeline([{ sql, args: where.args }]);
    return { data: this.returnAfterMutation ? rows : null, error: null };
  }
}

export function createTursoAdminClient() {
  return {
    from(table: string) {
      return new TursoTableQueryBuilder(table);
    },
    async rpc(fnName: string, params?: Record<string, unknown>) {
      try {
        if (fnName === 'get_next_order_sequence') {
          const datePart = String(params?.p_date_part || '').trim();
          if (!datePart) {
            return { data: null, error: { message: 'p_date_part is required' } };
          }
          const [existingOrders] = await executeTursoPipeline([
            {
              sql: 'SELECT order_id FROM orders WHERE order_id LIKE ? LIMIT 5000',
              args: [`FLT-${datePart}-%`],
            },
          ]);
          let todayMax = 1000;
          for (const row of existingOrders) {
            const oid = String(row.order_id || '');
            const seq = parseInt(oid.split('-').pop() || '1000', 10);
            if (!Number.isNaN(seq) && seq > todayMax) todayMax = seq;
          }
          const initSeq = Math.max(1001, todayMax + 1);
          const [seqRows] = await executeTursoPipeline([
            {
              sql: `INSERT INTO order_sequences (date_part, last_seq) VALUES (?, ?)
                    ON CONFLICT(date_part) DO UPDATE SET last_seq = MAX(last_seq, ?) + 1
                    RETURNING last_seq`,
              args: [datePart, initSeq, todayMax],
            },
          ]);
          const nextSeq = Number(seqRows[0]?.last_seq || initSeq);
          return { data: nextSeq, error: null };
        }
        return {
          data: null,
          error: { message: `Unsupported RPC function: ${fnName}` },
        };
      } catch (err) {
        return {
          data: null,
          error: {
            message: err instanceof Error ? err.message : 'Turso RPC failed',
          },
        };
      }
    },
    storage: {
      from(_bucket: string) {
        void _bucket;
        return {
          async list(_prefix?: string, options?: { limit?: number }) {
            try {
              const limit = Math.max(1, Math.min(200, options?.limit || 50));
              const [rows] = await executeTursoPipeline([
                {
                  sql: 'SELECT file_name, updated_at FROM story_photos ORDER BY updated_at DESC LIMIT ?',
                  args: [limit],
                },
              ]);
              return {
                data: rows.map((r) => ({
                  name: String(r.file_name || ''),
                  created_at: r.updated_at || null,
                })),
                error: null,
              };
            } catch (err) {
              return {
                data: [],
                error: {
                  message: err instanceof Error ? err.message : 'Storage list failed',
                },
              };
            }
          },
          async upload(
            path: string,
            fileBody: ArrayBuffer | Uint8Array | Buffer,
            options?: { contentType?: string }
          ) {
            try {
              const bytes =
                fileBody instanceof ArrayBuffer
                  ? Buffer.from(fileBody)
                  : Buffer.from(fileBody);
              const b64 = bytes.toString('base64');
              const contentType = options?.contentType || 'image/jpeg';
              await executeTursoPipeline([
                {
                  sql: `INSERT INTO story_photos (file_name, content_type, data_base64, updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(file_name) DO UPDATE SET
                          content_type = excluded.content_type,
                          data_base64 = excluded.data_base64,
                          updated_at = excluded.updated_at`,
                  args: [path, contentType, b64, new Date().toISOString()],
                },
              ]);
              return { data: { path }, error: null };
            } catch (err) {
              return {
                data: null,
                error: {
                  message: err instanceof Error ? err.message : 'Upload failed',
                },
              };
            }
          },
          async remove(paths: string[]) {
            try {
              if (!paths || paths.length === 0) return { data: [], error: null };
              const ph = paths.map(() => '?').join(', ');
              await executeTursoPipeline([
                {
                  sql: `DELETE FROM story_photos WHERE file_name IN (${ph})`,
                  args: paths,
                },
              ]);
              return { data: paths, error: null };
            } catch (err) {
              return {
                data: null,
                error: {
                  message: err instanceof Error ? err.message : 'Remove failed',
                },
              };
            }
          },
        };
      },
    },
  };
}
