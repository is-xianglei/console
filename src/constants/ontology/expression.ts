// 哨兵条件 / 过滤表达式的极简求值器：支持 alias.prop、数字、字符串、布尔、
// 比较、&& || !、四则运算与 minutes_since(t)。用于试跑命中与灌入后的哨兵评估。

type Token = { type: 'num' | 'str' | 'ident' | 'op'; value: string }

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  while (index < source.length) {
    const char = source[index]
    if (/\s/.test(char)) { index += 1; continue }
    if (/\d/.test(char)) {
      const match = source.slice(index).match(/^\d+(?:\.\d+)?/)!
      tokens.push({ type: 'num', value: match[0] })
      index += match[0].length
      continue
    }
    if (char === '\'' || char === '"') {
      const end = source.indexOf(char, index + 1)
      if (end < 0) throw new Error('字符串未闭合')
      tokens.push({ type: 'str', value: source.slice(index + 1, end) })
      index = end + 1
      continue
    }
    if (/[A-Za-z_一-龥]/.test(char)) {
      const match = source.slice(index).match(/^[A-Za-z_一-龥][\w一-龥]*/)!
      tokens.push({ type: 'ident', value: match[0] })
      index += match[0].length
      continue
    }
    const two = source.slice(index, index + 2)
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two })
      index += 2
      continue
    }
    if ('<>+-*/()!,.'.includes(char)) {
      tokens.push({ type: 'op', value: char })
      index += 1
      continue
    }
    throw new Error(`无法识别的字符：${char}`)
  }
  return tokens
}

export type ExpressionScope = Record<string, Record<string, unknown> | undefined>

/** 求值；表达式非法或引用缺失时返回 undefined。 */
export function evaluateExpression(source: string, scope: ExpressionScope, now: Date = new Date()): unknown {
  let tokens: Token[]
  try {
    tokens = tokenize(source)
  } catch {
    return undefined
  }
  let index = 0
  const peek = () => tokens[index]
  const take = () => tokens[index++]
  const isOp = (value: string) => peek()?.type === 'op' && peek()?.value === value

  const toNumber = (value: unknown) => (typeof value === 'number' ? value : Number(value))

  const parseOr = (): unknown => {
    let left = parseAnd()
    while (isOp('||')) { take(); const right = parseAnd(); left = Boolean(left) || Boolean(right) }
    return left
  }
  const parseAnd = (): unknown => {
    let left = parseCompare()
    while (isOp('&&')) { take(); const right = parseCompare(); left = Boolean(left) && Boolean(right) }
    return left
  }
  const parseCompare = (): unknown => {
    const left = parseAdd()
    const token = peek()
    if (token?.type === 'op' && ['>', '>=', '<', '<=', '==', '!='].includes(token.value)) {
      take()
      const right = parseAdd()
      switch (token.value) {
        case '==': return left === right || (left != null && right != null && String(left) === String(right))
        case '!=': return !(left === right || (left != null && right != null && String(left) === String(right)))
        case '>': return toNumber(left) > toNumber(right)
        case '>=': return toNumber(left) >= toNumber(right)
        case '<': return toNumber(left) < toNumber(right)
        default: return toNumber(left) <= toNumber(right)
      }
    }
    return left
  }
  const parseAdd = (): unknown => {
    let left = parseMul()
    while (isOp('+') || isOp('-')) {
      const op = take().value
      const right = parseMul()
      left = op === '+' ? toNumber(left) + toNumber(right) : toNumber(left) - toNumber(right)
    }
    return left
  }
  const parseMul = (): unknown => {
    let left = parseUnary()
    while (isOp('*') || isOp('/')) {
      const op = take().value
      const right = parseUnary()
      left = op === '*' ? toNumber(left) * toNumber(right) : toNumber(left) / toNumber(right)
    }
    return left
  }
  const parseUnary = (): unknown => {
    if (isOp('!')) { take(); return !parseUnary() }
    if (isOp('-')) { take(); return -toNumber(parseUnary()) }
    return parsePrimary()
  }
  const parsePrimary = (): unknown => {
    const token = take()
    if (!token) throw new Error('表达式不完整')
    if (token.type === 'num') return Number(token.value)
    if (token.type === 'str') return token.value
    if (token.type === 'op' && token.value === '(') {
      const value = parseOr()
      if (!isOp(')')) throw new Error('缺少右括号')
      take()
      return value
    }
    if (token.type === 'ident') {
      if (token.value === 'true') return true
      if (token.value === 'false') return false
      if (token.value === 'null') return null
      if (isOp('(')) {
        take()
        const args: unknown[] = []
        while (!isOp(')')) {
          args.push(parseOr())
          if (isOp(',')) take()
          else if (!isOp(')')) throw new Error('参数列表不完整')
        }
        take()
        if (token.value === 'minutes_since') {
          const time = Date.parse(String(args[0] ?? ''))
          return Number.isNaN(time) ? undefined : (now.getTime() - time) / 60000
        }
        throw new Error(`不支持的函数：${token.value}`)
      }
      if (isOp('.')) {
        take()
        const prop = take()
        if (prop?.type !== 'ident') throw new Error('属性名缺失')
        return scope[token.value]?.[prop.value]
      }
      throw new Error(`未知标识：${token.value}`)
    }
    throw new Error(`意外的符号：${token.value}`)
  }

  try {
    const result = parseOr()
    return index === tokens.length ? result : undefined
  } catch {
    return undefined
  }
}
