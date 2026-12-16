export function makeCsv(headers: string[], rows: (string | number)[][]) {
  const escape = (value: string | number) => {
    let text = String(value)
    // 避免用户输入被电子表格识别为公式。
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }
  return '\uFEFF' + [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n')
}
