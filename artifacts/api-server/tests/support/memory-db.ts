// A deliberately small Drizzle test double. It evaluates predicates/projections
// passed by the REAL route; it never returns pre-baked HTTP responses.
// No import of @workspace/db, pg, env files, or a real connection is permitted here.
export const table = (name: string) => Object.assign(
  { tableName: name },
  Object.fromEntries(['id', 'name', 'product', 'details', 'price', 'category', 'description', 'location', 'sellerId',
    'image', 'images', 'createdAt', 'updatedAt', 'whatsapp', 'buyerId', 'status', 'total',
    'deliveryLocation', 'checkoutAttemptId', 'cartId', 'productId', 'orderId', 'quantity', 'unitPrice',
    'ownerCredentialHash', 'recoveryCodeHash']
    .map((key) => [key, { table: name, key }])),
)
export const schema: any = Object.fromEntries(
  ['products', 'sellers', 'buyers', 'cartItems', 'carts', 'orderItems', 'orders'].map((name) => [name, table(name)]),
)
const value = (column: any, row: any) => column?.table ? row[column.table]?.[column.key] : column
export const eq = (left: any, right: any) => (row: any) => value(left, row) === value(right, row)
export const inArray = (left: any, values: any[]) => (row: any) => values.includes(value(left, row))
export const isNotNull = (column: any) => (row: any) => value(column, row) !== null && value(column, row) !== undefined
export const isNull = (column: any) => (row: any) => value(column, row) === null || value(column, row) === undefined
export const and = (...conditions: any[]) => (row: any) => conditions.every((c) => !c || c(row))
export const or = (...conditions: any[]) => (row: any) => conditions.some((c) => c(row))
export const ilike = (column: any, pattern: string) => (row: any) =>
  new RegExp(`^${pattern.split('%').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i').test(value(column, row) || '')
export const desc = (column: any) => ({ descending: column })
export const count = () => ({ aggregate: 'count' })
export const countDistinct = (column: any) => ({ aggregate: 'countDistinct', column })
export const sql = (strings: TemplateStringsArray, ...columns: any[]) => {
  const text = strings.join('?')
  if (text === 'random()') return { random: true }
  if (text.includes("case when") && text.includes("data:image/%")) {
    return { evaluate: (row: any) => String(value(columns[0], row)).startsWith('data:image/') ? '' : value(columns[0], row) }
  }
  if (text.includes("like 'data:image/%'")) {
    return { evaluate: (row: any) => String(value(columns[0], row)).startsWith('data:image/') }
  }
  throw new Error(`Unsupported SQL in isolated test double: ${text}`)
}

const project = (selection: any, row: any): any => {
  if (selection?.tableName) return { ...row[selection.tableName] }
  if (selection?.table) return value(selection, row)
  if (selection?.evaluate) return selection.evaluate(row)
  return Object.fromEntries(Object.entries(selection).map(([key, entry]) => [key, project(entry, row)]))
}

export function memoryDb() {
  const state: any = {
    products: [], sellers: [], buyers: [], carts: [], cartItems: [], orders: [], orderItems: [],
    writes: [], selections: [], locks: [], failOnInsertTable: null,
  }
  let transactionTail = Promise.resolve()
  class Query implements PromiseLike<any[]> {
    source: any
    condition: any
    orders: any[] = []
    maximum?: number
    start = 0
    joins: any[] = []
    lockMode?: string
    constructor(public selection?: any, public operation = 'select', public changes?: any) {}
    from(source: any) { this.source = source; return this }
    innerJoin(source: any, on: any) { this.joins.push({ source, on }); return this }
    where(condition: any) { this.condition = condition; return this }
    orderBy(...orders: any[]) { this.orders = orders; return this }
    limit(n: number) { this.maximum = n; return this }
    offset(n: number) { this.start = n; return this }
    for(lock: string) { this.lockMode = lock; return this }
    $dynamic() { return this }
    set(changes: any) { this.changes = changes; return this }
    values(changes: any) { this.changes = changes; return this }
    returning() { return this }
    async execute() {
      if (this.operation === 'insert') {
        const target = this.source.tableName
        if (state.failOnInsertTable === target) throw new Error(`Synthetic ${target} insert failure`)
        const changes = Array.isArray(this.changes) ? this.changes : [this.changes]
        const rows = changes.map((entry: any) => {
          const row = {
            id: Math.max(0, ...(state[target] || []).map((record: any) => record.id)) + 1,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...entry,
          }
          state[target].push(row)
          state.writes.push({ ...entry })
          return { ...row }
        })
        return rows
      }
      if (this.lockMode) state.locks.push({ table: this.source.tableName, mode: this.lockMode })
      let rows = (state[this.source.tableName] || []).map((record: any) => ({ [this.source.tableName]: record }))
      for (const { source, on } of this.joins) {
        rows = rows.flatMap((row: any) => (state[source.tableName] || [])
          .map((joined: any) => ({ ...row, [source.tableName]: joined })).filter(on))
      }
      rows = rows.filter((row: any) => !this.condition || this.condition(row))
      if (this.operation === 'update') {
        const defined = Object.fromEntries(Object.entries(this.changes).filter(([, v]) => v !== undefined))
        state.writes.push(defined)
        rows.forEach((row: any) => Object.assign(row[this.source.tableName], defined))
        return rows.map((row: any) => ({ ...row[this.source.tableName] }))
      }
      if (this.operation === 'delete') {
        const deleted = rows.map((row: any) => row[this.source.tableName])
        const deletedSet = new Set(deleted)
        state[this.source.tableName] = (state[this.source.tableName] || []).filter((r: any) => !deletedSet.has(r))
        return deleted.map((r: any) => ({ ...r }))
      }
      if (this.selection?.count?.aggregate === 'count') return [{ count: rows.length }]
      if (this.selection?.count?.aggregate === 'countDistinct') {
        const col = this.selection.count.column
        return [{ count: new Set(rows.map((row: any) => value(col, row))).size }]
      }
      // Use a repeatable alternate order for the random homepage sample.
      if (this.orders.some((o) => o.random)) rows.reverse()
      else rows.sort((a: any, b: any) => {
        for (const order of this.orders) {
          const av = value(order.descending, a), bv = value(order.descending, b)
          if (av < bv) return 1
          if (av > bv) return -1
        }
        return 0
      })
      rows = rows.slice(this.start, this.maximum === undefined ? undefined : this.start + this.maximum)
      return rows.map((row: any) => this.selection ? project(this.selection, row) : { ...row[this.source.tableName] })
    }
    then<TResult1 = any[], TResult2 = never>(
      fulfilled?: ((value: any[]) => TResult1 | PromiseLike<TResult1>) | null,
      rejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ): PromiseLike<TResult1 | TResult2> { return this.execute().then(fulfilled, rejected) }
  }
  const db: any = {
    select(selection?: any) { state.selections.push(selection); return new Query(selection) },
    insert(source: any) { return new Query(undefined, 'insert').from(source) },
    update(source: any) { return new Query(undefined, 'update').from(source) },
    delete(source: any) { return new Query(undefined, 'delete').from(source) },
    async transaction(callback: (transaction: any) => Promise<any>) {
      const previous = transactionTail
      let release: () => void = () => {}
      const turn = new Promise<void>((resolve) => { release = resolve })
      transactionTail = previous.then(() => turn)
      await previous
      const snapshot = structuredClone(state)
      try {
        return await callback(db)
      } catch (error) {
        for (const [key, value] of Object.entries(snapshot)) state[key] = value
        throw error
      } finally {
        release()
      }
    },
  }
  return { state, db }
}
