import ts from 'typescript'

/**
 * What the product's queries name: every column of a `.from('table')…` chain and every function and argument of an
 * `.rpc(…)`, read from the source. The typed client takes any string where a column goes, and a test's stand-in for the
 * database holds whatever columns the test gave it, so only the schema can say whether one exists.
 */
export type Named = { readonly of: string; readonly name: string; readonly at: string }
export type NamedInQueries = { readonly columns: readonly Named[]; readonly functions: readonly Named[]; readonly args: readonly Named[] }

/** The methods whose first argument is a column. */
const BY_COLUMN: ReadonlySet<string> = new Set([
  'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'containedBy', 'overlaps', 'not', 'filter', 'order',
])
const WRITES: ReadonlySet<string> = new Set(['insert', 'update', 'upsert'])

const bare = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)
    ? bare(node.expression)
    : node

/** The declaration a name stands for, looked for outward from where it is used. */
function declared(name: ts.Identifier): ts.Expression | null {
  for (let scope: ts.Node = name.parent; scope; scope = scope.parent) {
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue
    for (const statement of scope.statements) {
      if (!ts.isVariableStatement(statement)) continue
      const found = statement.declarationList.declarations.find((one) => ts.isIdentifier(one.name) && one.name.text === name.text)
      if (found) return found.initializer ? bare(found.initializer) : null
    }
  }
  return null
}

function textOf(node: ts.Expression | undefined): string | null {
  const value = node && bare(node)
  if (!value) return null
  if (ts.isStringLiteralLike(value)) return value.text
  if (ts.isBinaryExpression(value)) {
    const [left, right] = [textOf(value.left), textOf(value.right)]
    return left === null || right === null ? null : left + right
  }
  const stood = ts.isIdentifier(value) ? declared(value) : null
  return stood ? textOf(stood) : null
}

/** The table a chain began at; null for any other chain, an array's or a storage bucket's among them. */
function tableOf(node: ts.Expression): string | null {
  const step = bare(node)
  if (ts.isIdentifier(step)) {
    const stood = declared(step)
    return stood && !ts.isIdentifier(stood) ? tableOf(stood) : null
  }
  if (!ts.isCallExpression(step) || !ts.isPropertyAccessExpression(step.expression)) return null
  const { name, expression } = step.expression
  if (name.text !== 'from') return tableOf(expression)
  const isStorage = ts.isPropertyAccessExpression(expression) && expression.name.text === 'storage'
  const table = step.arguments[0]
  return !isStorage && table && ts.isStringLiteralLike(table) ? table.text : null
}

/** A column as PostgREST takes it: without its alias, its cast or the path into its JSON. */
const plain = (part: string): string => part.trim().replace(/^\w+:(?!:)/, '').split(/::|->/)[0]?.trim() ?? ''

/** The columns of a select's list, those of a table it embeds with that table's name. */
function selected(table: string, list: string): { of: string; name: string }[] {
  const embedded = /(?:\w+:)?(\w+)(?:!\w+)*\(([^()]*)\)/g
  const inner = [...list.matchAll(embedded)].flatMap(([, of = '', columns = '']) => selected(of, columns))
  const own = list.replace(embedded, '').split(',').map(plain).filter((name) => name !== '' && name !== '*' && name !== 'count')
  return [...own.map((name) => ({ of: table, name })), ...inner]
}

/** The members an object literal writes; what is spread into it is another object's to name. */
function membersOf(node: ts.Expression | undefined): string[] {
  const value = node && bare(node)
  if (!value) return []
  if (ts.isArrayLiteralExpression(value)) return value.elements.flatMap(membersOf)
  if (!ts.isObjectLiteralExpression(value)) return []
  return value.properties.flatMap((member) => (member.name && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) ? [member.name.text] : []))
}

/** The columns an upsert settles a repeated row by, in the options it is given. */
function conflictOf(options: ts.Expression | undefined): string[] {
  const value = options && bare(options)
  if (!value || !ts.isObjectLiteralExpression(value)) return []
  return value.properties.flatMap((member) => {
    if (!member.name || !ts.isIdentifier(member.name) || member.name.text !== 'onConflict') return []
    const by = ts.isPropertyAssignment(member) ? textOf(member.initializer) : ts.isShorthandPropertyAssignment(member) ? textOf(member.name) : null
    return by === null ? [] : by.split(',').map(plain)
  })
}

/** What is named in one file, by where it stands. */
export function namedInQueries(file: string, source: string): NamedInQueries {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const found = { columns: [] as Named[], functions: [] as Named[], args: [] as Named[] }

  const read = (call: ts.CallExpression, method: string, on: ts.Expression): void => {
    const at = `${file}:${tree.getLineAndCharacterOfPosition(call.getEnd()).line + 1}`
    const [first, second] = call.arguments
    if (method === 'rpc') {
      const name = textOf(first)
      if (name === null) return
      found.functions.push({ of: name, name, at })
      found.args.push(...membersOf(second).map((arg) => ({ of: name, name: arg, at })))
      return
    }
    const isAsked = BY_COLUMN.has(method) || WRITES.has(method) || method === 'select'
    const table = isAsked ? tableOf(on) : null
    if (table === null) return
    const text = textOf(first)
    if (method === 'select' && text !== null) found.columns.push(...selected(table, text).map((one) => ({ ...one, at })))
    if (BY_COLUMN.has(method) && text !== null) found.columns.push({ of: table, name: plain(text), at })
    if (WRITES.has(method)) found.columns.push(...[...membersOf(first), ...conflictOf(second)].map((name) => ({ of: table, name, at })))
  }

  const walk = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) read(node, node.expression.name.text, node.expression.expression)
    node.forEachChild(walk)
  }
  walk(tree)
  return found
}
